const { createHmac, randomUUID, timingSafeEqual } = require("node:crypto");

const minimumCheckoutSeconds = 60;
const paymobOrigin = "https://accept.paymob.com";

function readTestConfig(env) {
  const secretKey = env.PAYMOB_SECRET_KEY;
  const publicKey = env.PAYMOB_PUBLIC_KEY;
  const integrationId = Number(env.PAYMOB_INTEGRATION_ID);
  if (!/^(?:egy_)?sk_test_\S+$/.test(secretKey ?? "") ||
      !/^(?:egy_)?pk_test_\S+$/.test(publicKey ?? "") ||
      !/^[1-9]\d*$/.test(env.PAYMOB_INTEGRATION_ID ?? "") ||
      !Number.isSafeInteger(integrationId)) {
    throw new Error("Paymob requires matching Egypt test credentials and a test integration ID.");
  }
  return { secretKey, publicKey, integrationId };
}

async function createTestCheckout({
  amountPiasters, description, billingData, callbackUrl, returnUrl, expiresInSeconds,
  reference = randomUUID(),
}, { env = process.env, request = fetch } = {}) {
  const config = readTestConfig(env);
  if (!Number.isSafeInteger(amountPiasters) || amountPiasters <= 0 ||
      !Number.isSafeInteger(expiresInSeconds) || expiresInSeconds < minimumCheckoutSeconds) {
    throw new Error("Paymob checkout requires a positive amount and at least 60 seconds before expiry.");
  }
  if (callbackUrl && new URL(callbackUrl).protocol !== "https:") {
    throw new Error("Paymob requires an HTTPS callback URL.");
  }

  const response = await request(paymobOrigin + "/v1/intention/", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Token " + config.secretKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPiasters,
      currency: "EGP",
      payment_methods: [config.integrationId],
      items: [{ name: description, amount: amountPiasters, quantity: 1 }],
      billing_data: billingData,
      special_reference: reference,
      expiration: expiresInSeconds,
      notification_url: callbackUrl,
      redirection_url: returnUrl,
    }),
  });
  if (!response.ok) throw new Error("Paymob checkout request failed (" + response.status + ").");

  const { client_secret: clientSecret, intention_order_id: orderId } = await response.json();
  if (typeof clientSecret !== "string" || !clientSecret ||
      !Number.isSafeInteger(orderId) || orderId <= 0) {
    throw new Error("Paymob returned an incomplete checkout session.");
  }

  const url = new URL("/unifiedcheckout/", paymobOrigin);
  url.searchParams.set("publicKey", config.publicKey);
  url.searchParams.set("clientSecret", clientSecret);
  return { orderId: String(orderId), reference, checkoutUrl: url.href };
}

function hasTestCheckout(env = process.env) {
  try {
    readTestConfig(env);
    return true;
  } catch {
    return false;
  }
}

// Paymob signs these transaction fields in this exact order.
function verifyTransaction(body, signature, secret) {
  const tx = body?.obj;
  if (body?.type !== "TRANSACTION" || !tx || !secret ||
      typeof signature !== "string" || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const fields = [
    tx.amount_cents, tx.created_at, tx.currency, tx.error_occured,
    tx.has_parent_transaction, tx.id, tx.integration_id, tx.is_3d_secure,
    tx.is_auth, tx.is_capture, tx.is_refunded, tx.is_standalone_payment,
    tx.is_voided, tx.order?.id, tx.owner, tx.pending,
    tx.source_data?.pan, tx.source_data?.sub_type, tx.source_data?.type, tx.success,
  ];
  if (fields.some(value => value !== null &&
      !["string", "boolean", "number"].includes(typeof value))) return false;
  const message = fields.map(value => String(value)).join("");
  const expected = createHmac("sha512", secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

function webhookConfig(env = process.env) {
  try {
    const url = new URL(env.PAYMOB_CALLBACK_URL);
    if (url.protocol === "https:" && url.pathname === "/api/paymob/webhook" &&
        !url.search && !url.hash && !url.username && !url.password && env.PAYMOB_HMAC_SECRET?.trim()) {
      return { url: url.href, secret: env.PAYMOB_HMAC_SECRET.trim() };
    }
  } catch {
    return null;
  }
  return null;
}

module.exports = { createTestCheckout, hasTestCheckout, minimumCheckoutSeconds, verifyTransaction, webhookConfig };

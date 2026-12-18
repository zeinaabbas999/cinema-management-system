const { randomUUID } = require("node:crypto");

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
      !Number.isSafeInteger(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new Error("Paymob checkout requires a positive amount and expiry.");
  }
  if (new URL(callbackUrl).protocol !== "https:") {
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

module.exports = { createTestCheckout };

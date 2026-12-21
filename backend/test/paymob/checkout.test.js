const assert = require("node:assert/strict");
const test = require("node:test");
const { createTestCheckout } = require("../../paymob");

const env = {
  PAYMOB_SECRET_KEY: "egy_sk_test_example",
  PAYMOB_PUBLIC_KEY: "egy_pk_test_example",
  PAYMOB_INTEGRATION_ID: "123",
};
const input = {
  amountPiasters: 15000,
  description: "CNC ticket",
  billingData: { email: "customer@example.test" },
  callbackUrl: "https://cnc.example.test/api/paymob/webhook",
  returnUrl: "http://localhost:5173/",
  expiresInSeconds: 300,
  reference: "test-booking-reference",
};

test("creates an EGP test checkout and returns its order ID and hosted URL", async () => {
  const result = await createTestCheckout(input, {
    env,
    async request(url, options) {
      assert.equal(url, "https://accept.paymob.com/v1/intention/");
      assert.equal(options.headers.Authorization, "Token " + env.PAYMOB_SECRET_KEY);
      const body = JSON.parse(options.body);
      assert.equal(body.amount, 15000);
      assert.equal(body.currency, "EGP");
      assert.deepEqual(body.payment_methods, [123]);
      assert.equal(body.special_reference, input.reference);
      assert.equal(body.expiration, 300);
      return Response.json({ client_secret: "session-token", intention_order_id: 42 });
    },
  });
  const url = new URL(result.checkoutUrl);
  assert.equal(url.origin, "https://accept.paymob.com");
  assert.equal(url.pathname, "/unifiedcheckout/");
  assert.equal(url.searchParams.get("clientSecret"), "session-token");
  assert.equal(url.searchParams.get("publicKey"), env.PAYMOB_PUBLIC_KEY);
  assert.equal(result.orderId, "42");
});

test("rejects live credentials before contacting Paymob", async () => {
  await assert.rejects(createTestCheckout(input, {
    env: { ...env, PAYMOB_SECRET_KEY: "egy_sk_live_example" },
    request: () => assert.fail("Unexpected request"),
  }), /test credentials/);
});

test("does not include gateway error details in the returned error", async () => {
  await assert.rejects(createTestCheckout(input, {
    env,
    request: async () => Response.json({ detail: "sensitive value" }, { status: 400 }),
  }), { message: "Paymob checkout request failed (400)." });
});

test("starts a sandbox session with payment verification deferred", async () => {
  await createTestCheckout({ ...input, callbackUrl: undefined, returnUrl: undefined }, {
    env,
    async request(_url, options) {
      const body = JSON.parse(options.body);
      assert.equal(Object.hasOwn(body, "notification_url"), false);
      assert.equal(Object.hasOwn(body, "redirection_url"), false);
      assert.equal(body.currency, "EGP");
      return Response.json({ client_secret: "session-token", intention_order_id: 42 });
    },
  });
});

test("rejects a checkout with less than one minute remaining", async () => {
  await assert.rejects(createTestCheckout({ ...input, expiresInSeconds: 59 }, {
    env,
    request: () => assert.fail("Unexpected request"),
  }), /at least 60 seconds/);
});

test("accepts a signed Paymob callback and rejects an altered amount", () => {
  const { createHmac } = require("node:crypto");
  const { verifyTransaction } = require("../../paymob");
  const secret = "fixture-only";
  const obj = {
    amount_cents: 15000, created_at: "2026-12-19T00:00:00Z", currency: "EGP",
    error_occured: false, has_parent_transaction: false, id: 100, integration_id: 200,
    is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false,
    is_standalone_payment: true, is_voided: false, order: { id: 300 }, owner: 400,
    pending: false, source_data: { pan: "4242", sub_type: "Visa", type: "card" },
    success: true,
  };
  const fields = [
    15000, obj.created_at, "EGP", false, false, 100, 200, true, false, false,
    false, true, false, 300, 400, false, "4242", "Visa", "card", true,
  ];
  const signature = createHmac("sha512", secret).update(fields.join("")).digest("hex");
  const body = { type: "TRANSACTION", obj };
  assert.equal(verifyTransaction(body, signature, secret), true);
  assert.equal(verifyTransaction({ ...body, obj: { ...obj, amount_cents: 1 } }, signature, secret), false);
  assert.equal(verifyTransaction(body, "invalid", secret), false);
});

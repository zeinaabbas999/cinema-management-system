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

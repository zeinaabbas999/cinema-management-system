const assert = require("node:assert/strict");
const { createHmac, randomInt, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const url = process.env.TEST_DATABASE_URL;
test("checkout and e-tickets", { skip: !url && "Set TEST_DATABASE_URL to a separate migrated database" }, async t => {
  assert.notEqual(new URL(url).pathname, "/cinema_db");
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  process.env.PAYMOB_SECRET_KEY = "egy_sk_test_fixture";
  process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fixture";
  process.env.PAYMOB_INTEGRATION_ID = "200";
  process.env.PAYMOB_HMAC_SECRET = randomUUID();
  process.env.PAYMOB_CALLBACK_URL = "https://cnc.example.test/api/paymob/webhook";
  const prisma = require("../../db");
  const jwt = require("jsonwebtoken");
  const app = require("../../server");
  const ids = Object.fromEntries(["buyer","other","staff","otherStaff","movie","hall","showtime","snack","seat1","seat2","seat3","seat4","seat5","seat6","seat7","seat8","seat9","seat10","seat11"].map(k => [k,randomUUID()]));
  const users = [ids.buyer, ids.other, ids.staff, ids.otherStaff];
  const server = app.listen(0,"127.0.0.1");
  t.after(async () => {
    try {
      await new Promise((resolve,reject) => { server.close(e => e ? reject(e) : resolve()); server.closeAllConnections(); });
      const booking = { showtimeId: ids.showtime };
      await prisma.$transaction([
        prisma.auditLog.deleteMany({where:{actorId:{in:users}}}),
        prisma.ticket.deleteMany({where:{bookingSeat:{booking}}}),
        prisma.payment.deleteMany({where:{booking}}),
        prisma.snackOrder.deleteMany({where:{booking}}),
        prisma.seatAllocation.deleteMany({where:{showtimeId:ids.showtime}}),
        prisma.bookingSeat.deleteMany({where:{booking}}),
        prisma.booking.deleteMany({where:booking}),
        prisma.seat.deleteMany({where:{hallId:ids.hall}}),
        prisma.showtime.deleteMany({where:{id:ids.showtime}}),
        prisma.movie.deleteMany({where:{id:ids.movie}}),
        prisma.hall.deleteMany({where:{id:ids.hall}}),
        prisma.snack.deleteMany({where:{id:ids.snack}}),
        prisma.notification.deleteMany({where:{userId:{in:users}}}),
        prisma.user.deleteMany({where:{id:{in:users}}}),
      ]);
    } finally { await prisma.$disconnect(); }
  });
  await once(server,"listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/bookings";
  const token = id => jwt.sign({},process.env.JWT_SECRET,{subject:id,algorithm:"HS256"});
  async function request(path, body, user = ids.buyer, method = "POST") {
    const r = await fetch(endpoint + path,{method:body === undefined ? "GET" : method,headers:{
      ...(user ? {Authorization:"Bearer "+token(user)} : {}),"Content-Type":"application/json"},
      body:body === undefined ? undefined : JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  }
  await prisma.user.createMany({data:users.map(id=>({id,name:"Checkout test",email:id+"@example.test",passwordHash:"unused",role:[ids.staff,ids.otherStaff].includes(id)?"STAFF":"CUSTOMER"}))});
  await prisma.movie.create({data:{id:ids.movie,title:"Checkout test",durationMin:90,status:"NOW_SHOWING"}});
  await prisma.hall.create({data:{id:ids.hall,name:ids.hall}});
  await prisma.seat.createMany({data:Array.from({length:11},(_,i)=>({id:ids[`seat${i+1}`],hallId:ids.hall,rowLabel:"A",seatNumber:i+1}))});
  await prisma.showtime.create({data:{id:ids.showtime,movieId:ids.movie,hallId:ids.hall,startTime:new Date(Date.now()+3600000),endTime:new Date(Date.now()+10800000),basePrice:"125.50"}});
  await prisma.snack.create({data:{id:ids.snack,name:"Test popcorn",price:"25.25",stockQuantity:3}});
  async function hold(seatIds, customer = ids.buyer) {
    const r=await request("",{showtimeId:ids.showtime,seatIds},customer); assert.equal(r.status,201); return r.data.booking.id;
  }
  const bookingId=await hold([ids.seat1,ids.seat2]);
  const path="/"+bookingId+"/checkout";
  const pay={method:"SIMULATED_CARD",outcome:"SUCCESS"};
  await t.test("legacy simulation is unavailable outside automated tests", async()=>{
    process.env.NODE_ENV = "production";
    try { assert.equal((await request(path+"/confirm",pay)).status,404); }
    finally { process.env.NODE_ENV = "test"; }
  });
  await t.test("ownership and booking details",async()=>{
    assert.equal((await request(path,undefined,null)).status,401);
    assert.equal((await request(path,undefined,ids.other)).status,404);
    assert.equal((await request(path+"/confirm",pay,ids.other)).status,404);
    const r=await request(path); assert.equal(r.status,200); assert.equal(r.data.booking.total,"251.00"); assert.equal(r.data.booking.tickets.length,0);
  });
  await t.test("failed payment leaves hold and stock untouched",async()=>{
    assert.equal((await request(path+"/confirm",{...pay,outcome:"FAILED"})).status,402);
    assert.equal((await prisma.booking.findUnique({where:{id:bookingId}})).status,"PENDING");
    assert.equal(await prisma.ticket.count({where:{bookingSeat:{bookingId}}}),0);
    assert.equal(await prisma.notification.count({where:{userId:ids.buyer,type:"BOOKING_CONFIRMED"}}),0);
    assert.equal(await prisma.payment.count({where:{bookingId,status:"FAILED"}}),1);
  });
  await t.test("stock conflict rolls back; valid checkout confirms and issues tickets once",async()=>{
    assert.equal((await request("/"+bookingId+"/snacks",{items:[{snackId:ids.snack,quantity:2}]},ids.buyer,"PUT")).status,200);
    await prisma.snack.update({where:{id:ids.snack},data:{stockQuantity:1}});
    assert.equal((await request(path+"/confirm",pay)).status,409);
    assert.equal((await prisma.booking.findUnique({where:{id:bookingId}})).status,"PENDING");
    await prisma.snack.update({where:{id:ids.snack},data:{stockQuantity:3}});
    const r=await request(path+"/confirm",pay);
    assert.equal(r.status,200,JSON.stringify(r.data)); assert.equal(r.data.booking.status,"CONFIRMED"); assert.equal(r.data.booking.total,"301.50");
    assert.equal(r.data.booking.tickets.length,2); assert.equal(new Set(r.data.booking.tickets.map(t=>t.code)).size,2);
    assert.equal(await prisma.seatAllocation.count({where:{bookingId,status:"CONFIRMED"}}),2);
    assert.equal((await prisma.snack.findUnique({where:{id:ids.snack}})).stockQuantity,1);
    assert.equal((await request(path+"/confirm",pay)).status,200);
    assert.equal(await prisma.payment.count({where:{bookingId,status:"SUCCESS"}}),1);
    assert.equal(await prisma.ticket.count({where:{bookingSeat:{bookingId}}}),2);
    assert.equal(await prisma.notification.count({where:{userId:ids.buyer,type:"BOOKING_CONFIRMED",message:{contains:bookingId}}}),1);
    assert.match((await prisma.notification.findFirst({ where: { userId: ids.buyer, type: "BOOKING_CONFIRMED", message: { contains: bookingId } } })).message, /Seats: A[12], A[12]/);
  });
  await t.test("expired holds cannot be paid",async()=>{
    const id=await hold([ids.seat3]);
    await prisma.booking.update({where:{id},data:{holdExpiresAt:new Date(Date.now()-1000)}});
    assert.equal((await request("/"+id+"/checkout/confirm",pay)).status,409);
    assert.equal(await prisma.payment.count({where:{bookingId:id}}),0);
  });
  await t.test("concurrent confirmation issues only one payment and ticket",async()=>{
    const id=await hold([ids.seat4]); const p="/"+id+"/checkout/confirm";
    const r=await Promise.all([request(p,pay),request(p,pay)]);
    assert.ok(r.some(x=>x.status===200)); assert.ok(r.every(x=>[200,409].includes(x.status)));
    assert.equal(await prisma.payment.count({where:{bookingId:id,status:"SUCCESS"}}),1);
    assert.equal(await prisma.ticket.count({where:{bookingSeat:{bookingId:id}}}),1);
  });
  async function paymobFixture(id, existingPayment) {
    const orderId = existingPayment ? Number(existingPayment.paymobOrderId) : randomInt(1, 2 ** 40);
    const transactionId = randomInt(1, 2 ** 40);
    const payment = existingPayment ?? await prisma.payment.create({
      data: {
        bookingId: id,
        method: "PAYMOB_CARD",
        amount: "125.50",
        paymobOrderId: String(orderId),
        paymobIntegrationId: 200,
      },
    });
    const event = {
      amount_cents: 12550, created_at: new Date().toISOString(), currency: "EGP",
      error_occured: false, has_parent_transaction: false, id: transactionId,
      integration_id: 200, is_3d_secure: true, is_auth: false, is_capture: false,
      is_refunded: false, is_standalone_payment: true, is_voided: false,
      order: { id: orderId }, owner: 400, pending: false,
      source_data: { pan: "4242", sub_type: "Visa", type: "card" }, success: true,
    };
    function send(changes = {}, invalid = false) {
      const callbackEvent = { ...event, ...changes };
      const signedFields = [
        callbackEvent.amount_cents, event.created_at, "EGP", callbackEvent.error_occured, false,
        transactionId, 200, true, false, false, false, true, false, orderId, 400, false,
        "4242", "Visa", "card", callbackEvent.success,
      ];
      const hmac = invalid ? "invalid" : createHmac("sha512", process.env.PAYMOB_HMAC_SECRET)
        .update(signedFields.join("")).digest("hex");
      return fetch(
      "http://127.0.0.1:" + server.address().port + "/api/paymob/webhook?hmac=" + hmac,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "TRANSACTION", obj: callbackEvent }),
      },
      );
    }
    return { send, payment, transactionId };
  }

  await t.test("Paymob webhook verifies payment and issues exactly one ticket", async () => {
    const id = await hold([ids.seat5]);
    const { send, payment, transactionId } = await paymobFixture(id);
    const checkoutPath = "/" + id + "/checkout";
    assert.equal((await send({}, true)).status, 401);
    assert.equal((await send({ amount_cents: 1 })).status, 400);
    const declined = await paymobFixture(id);
    assert.equal((await declined.send({ success: false, error_occured: true })).status, 200);
    assert.equal((await prisma.payment.findUnique({ where: { id: declined.payment.id } })).status, "FAILED");
    const pending = (await request(checkoutPath)).data.booking;
    assert.equal(pending.status, "PENDING");
    assert.equal(pending.tickets.length, 0);

    assert.equal((await send()).status, 200);
    const confirmed = (await request(checkoutPath)).data.booking;
    assert.equal(confirmed.status, "CONFIRMED");
    assert.equal(confirmed.tickets.length, 1);
    assert.ok(confirmed.tickets[0].code);
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId: id, status: "CONFIRMED" } }), 1);
    const settled = await prisma.payment.findUnique({ where: { id: payment.id } });
    assert.equal(settled.status, "SUCCESS");
    assert.equal(settled.paymobTransactionId, String(transactionId));

    assert.equal((await send()).status, 200);
    assert.deepEqual((await request(checkoutPath)).data.booking.tickets, confirmed.tickets);
    assert.equal(await prisma.notification.count({where:{userId:ids.buyer,type:"BOOKING_CONFIRMED",message:{contains:id}}}),1);
  });

  await t.test("declined Paymob checkout allows editing and cannot confirm the edited booking", async () => {
    const id = await hold([ids.seat3]);
    const { send, payment } = await paymobFixture(id);
    assert.equal((await request("/" + id + "/seats", { seatIds: [ids.seat8] }, ids.buyer, "PATCH")).status, 409);
    assert.equal((await send({ success: false, error_occured: true })).status, 200);
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, "FAILED");
    assert.equal((await request("/" + id + "/checkout")).data.booking.paymentStatus, "FAILED");
    assert.equal((await request("/" + id + "/seats", { seatIds: [ids.seat8] }, ids.buyer, "PATCH")).status, 200);
    assert.equal((await send()).status, 200);
    assert.equal((await request("/" + id + "/checkout")).data.booking.status, "PENDING");
    assert.equal((await request("/" + id + "/checkout")).data.booking.paymentStatus, "SUCCESS");
    await prisma.booking.update({ where: { id }, data: { holdExpiresAt: new Date(0) } });
  });

  await t.test("Paymob returns to checkout and blocks duplicate payment sessions and draft edits", async subtest => {
    const id = await hold([ids.seat3]);
    const originalExpiry = (await prisma.booking.findUnique({ where: { id } })).holdExpiresAt;
    const checkoutPath = "/" + id + "/checkout";
    const realFetch = globalThis.fetch;
    let calls = 0;
    subtest.mock.method(globalThis, "fetch", async (url, options) => {
      if (url !== "https://accept.paymob.com/v1/intention/") return realFetch(url, options);
      calls++;
      assert.equal(JSON.parse(options.body).redirection_url, "https://cnc.example.test/bookings/" + id + "/checkout");
      return Response.json({ client_secret: "test-session", intention_order_id: randomInt(1, 2 ** 40) });
    });
    assert.equal((await request(checkoutPath + "/paymob-test", {})).status, 200);
    const extended = (await prisma.booking.findUnique({ where: { id } })).holdExpiresAt;
    assert.equal(extended.getTime(), originalExpiry.getTime() + 120000);
    assert.equal((await prisma.seatAllocation.findFirst({ where: { bookingId: id } })).expiresAt.getTime(), extended.getTime());
    assert.equal((await request(checkoutPath)).data.booking.paymentStatus, "PENDING");
    assert.equal((await request(checkoutPath + "/paymob-test", {})).status, 409);
    assert.equal(calls, 1);
    assert.equal((await request("/" + id + "/snacks", { items: [] }, ids.buyer, "PUT")).status, 409);
    assert.equal((await request("/" + id + "/release", {})).status, 409);
    const payment = await prisma.payment.findFirst({ where: { bookingId: id, status: "PENDING" } });
    const declined = await paymobFixture(id, payment);
    assert.equal((await declined.send({ success: false, error_occured: true })).status, 200);
    assert.equal((await prisma.booking.findUnique({ where: { id } })).holdExpiresAt.getTime(), originalExpiry.getTime());
    assert.equal((await request(checkoutPath + "/paymob-test", {})).status, 200);
    assert.equal(calls, 2);
    const retry = await prisma.payment.findFirst({ where: { bookingId: id, status: "PENDING" } });
    const expiredOriginal = Date.now() - 1000;
    const graceDeadline = new Date(expiredOriginal + 120000);
    await prisma.$transaction([
      prisma.payment.update({ where: { id: retry.id }, data: { transactionRef: `cnc-${expiredOriginal}-${randomUUID()}` } }),
      prisma.booking.update({ where: { id }, data: { holdExpiresAt: graceDeadline } }),
      prisma.seatAllocation.updateMany({ where: { bookingId: id }, data: { expiresAt: graceDeadline } }),
    ]);
    assert.equal((await request(checkoutPath)).data.booking.status, "PENDING");
    const callback = await paymobFixture(id, retry);
    assert.equal((await callback.send({ success: false, error_occured: true })).status, 200);
    assert.equal((await request(checkoutPath)).data.booking.status, "EXPIRED");
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId: id } }), 0);
  });

  await t.test("successful Paymob verification during the grace period confirms the original seats", async () => {
    const id = await hold([ids.seat3]);
    const { send, payment } = await paymobFixture(id);
    const originalDeadline = Date.now() - 1000;
    const graceDeadline = new Date(originalDeadline + 120000);
    await prisma.$transaction([
      prisma.payment.update({ where: { id: payment.id }, data: { transactionRef: `cnc-${originalDeadline}-${randomUUID()}` } }),
      prisma.booking.update({ where: { id }, data: { holdExpiresAt: graceDeadline } }),
      prisma.seatAllocation.updateMany({ where: { bookingId: id }, data: { expiresAt: graceDeadline } }),
    ]);
    assert.equal((await request("/" + id + "/release", {})).status, 409);
    assert.equal((await send()).status, 200);
    assert.equal((await request("/" + id + "/checkout")).data.booking.status, "CONFIRMED");
    assert.equal(await prisma.ticket.count({ where: { bookingSeat: { bookingId: id } } }), 1);
  });

  await t.test("late Paymob callback cannot confirm a seat reassigned to another customer", async () => {
    const id = await hold([ids.seat6]);
    const { send } = await paymobFixture(id);
    await prisma.booking.update({ where: { id }, data: { holdExpiresAt: new Date(0) } });
    const replacement = await hold([ids.seat6], ids.other);
    assert.equal((await send()).status, 200);
    assert.equal((await request("/" + id + "/checkout")).data.booking.status, "EXPIRED");
    assert.equal(await prisma.ticket.count({ where: { bookingSeat: { bookingId: id } } }), 0);
    const allocation = await prisma.seatAllocation.findFirst({ where: { seatId: ids.seat6 } });
    assert.equal(allocation.bookingId, replacement);
    assert.equal(allocation.status, "HELD");
  });

  await t.test("Paymob session is discarded after a same-price seat swap during gateway setup", async subtest => {
    const id = await hold([ids.seat7]);
    const realFetch = globalThis.fetch;
    subtest.mock.method(globalThis, "fetch", async (url, options) => {
      if (url !== "https://accept.paymob.com/v1/intention/") return realFetch(url, options);
      await prisma.$transaction([
        prisma.bookingSeat.updateMany({ where: { bookingId: id }, data: { seatId: ids.seat8 } }),
        prisma.seatAllocation.updateMany({ where: { bookingId: id }, data: { seatId: ids.seat8 } }),
        prisma.booking.update({ where: { id }, data: { updatedAt: new Date() } }),
      ]);
      return Response.json({ client_secret: "test-session", intention_order_id: randomInt(1, 2 ** 40) });
    });
    const result = await request("/" + id + "/checkout/paymob-test", {});
    assert.equal(result.status, 409);
    assert.match(result.data.message, /booking changed/i);
    assert.equal(await prisma.payment.count({ where: { bookingId: id } }), 0);
  });

  await t.test("staff counter cash and card checkout is authorized, idempotent and recorded correctly", async () => {
    const cashId = await hold([ids.seat9], ids.staff);
    const cashPath = `/${cashId}/checkout/counter-payment`;
    const cash = { method: "CASH", outcome: "SUCCESS", confirmed: true, expectedTotal: "125.50" };
    assert.equal((await request(cashPath, cash, ids.buyer)).status, 403);
    assert.equal((await request(cashPath, cash, ids.otherStaff)).status, 404);
    assert.equal((await request(cashPath, {...cash, confirmed:false}, ids.staff)).status, 400);
    assert.equal((await request(cashPath, {...cash, expectedTotal:"1.00"}, ids.staff)).status, 409);
    assert.equal((await request(`/${cashId}/checkout/paymob-test`, {}, ids.staff)).status, 403);
    const staffCheckout = (await request(`/${cashId}/checkout`, undefined, ids.staff)).data;
    assert.equal(staffCheckout.staffCounterAvailable, true);
    assert.equal(staffCheckout.paymobTestAvailable, false);
    assert.equal((await request(path)).data.staffCounterAvailable, false);
    const concurrent = await Promise.all([request(cashPath,cash,ids.staff), request(cashPath,cash,ids.staff)]);
    assert.ok(concurrent.some(r => r.status === 200));
    assert.ok(concurrent.every(r => [200,409].includes(r.status)));
    assert.equal(await prisma.payment.count({where:{bookingId:cashId,status:"SUCCESS"}}),1);
    assert.equal(await prisma.ticket.count({where:{bookingSeat:{bookingId:cashId}}}),1);
    assert.equal((await request(cashPath,cash,ids.staff)).data.booking.paymentMethod,"CASH");
    assert.equal(await prisma.auditLog.count({where:{actorId:ids.staff,entityId:cashId,action:"STAFF_COUNTER_PAYMENT"}}),1);
    const cardId = await hold([ids.seat10],ids.staff);
    const cardPath = `/${cardId}/checkout/counter-payment`;
    await prisma.snack.update({where:{id:ids.snack},data:{stockQuantity:5}});
    assert.equal((await request(`/${cardId}/snacks`,{items:[{snackId:ids.snack,quantity:1}]},ids.staff,"PUT")).status,200);
    const card = {...cash,method:"CARD",expectedTotal:"150.75"};
    const declined = await request(cardPath,{...card,outcome:"FAILED"},ids.staff);
    assert.equal(declined.status,402);
    assert.equal(declined.data.booking.status,"PENDING");
    assert.equal(await prisma.ticket.count({where:{bookingSeat:{bookingId:cardId}}}),0);
    assert.equal((await prisma.snack.findUnique({where:{id:ids.snack}})).stockQuantity,5);
    const approved = await request(cardPath,card,ids.staff);
    assert.equal(approved.status,200);
    assert.equal(approved.data.booking.paymentMethod,"CARD");
    assert.equal(approved.data.booking.tickets.length,1);
    assert.equal((await prisma.snack.findUnique({where:{id:ids.snack}})).stockQuantity,4);
    const adminUrl = endpoint.replace("/api/bookings", "/api/admin/bookings/") + cardId;
    const admin = await fetch(adminUrl,{headers:{Authorization:"Bearer "+token(ids.staff)}});
    const details=(await admin.json()).booking;
    assert.equal(details.walkIn,true);
    assert.equal(details.canOpenCheckout,true);
    assert.ok(details.payments.every(payment=>payment.method==="CARD"));
    assert.equal(await prisma.notification.count({where:{userId:ids.staff,type:"BOOKING_CONFIRMED"}}),0);
    const abandoned = await hold([ids.seat11], ids.staff);
    assert.equal((await request(`/${abandoned}/release`, {}, ids.staff)).status,200);
  });

});

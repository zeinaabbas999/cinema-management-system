const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const url = process.env.TEST_DATABASE_URL;
test("admin booking management", { skip: !url && "Set TEST_DATABASE_URL to a separate migrated database" }, async t => {
  assert.notEqual(new URL(url).pathname, "/cinema_db");
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  const prisma = require("../../db");
  const jwt = require("jsonwebtoken");
  const server = require("../../server").listen(0,"127.0.0.1");
  const ids = Object.fromEntries(["admin","staff","buyer","movie","hall","showtime","seat1","seat2","booking","pending"].map(k=>[k,randomUUID()]));
  t.after(async () => {
    try {
      await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});
      await prisma.$transaction([
        prisma.auditLog.deleteMany({where:{actorId:{in:[ids.admin,ids.staff]}}}),
        prisma.ticket.deleteMany({where:{bookingSeat:{bookingId:{in:[ids.booking,ids.pending]}}}}),
        prisma.notification.deleteMany({where:{userId:ids.buyer}}),
        prisma.payment.deleteMany({where:{bookingId:{in:[ids.booking,ids.pending]}}}),
        prisma.seatAllocation.deleteMany({where:{showtimeId:ids.showtime}}),
        prisma.bookingSeat.deleteMany({where:{bookingId:{in:[ids.booking,ids.pending]}}}),
        prisma.booking.deleteMany({where:{id:{in:[ids.booking,ids.pending]}}}),
        prisma.seat.deleteMany({where:{hallId:ids.hall}}),
        prisma.showtime.deleteMany({where:{id:ids.showtime}}),
        prisma.movie.deleteMany({where:{id:ids.movie}}),
        prisma.hall.deleteMany({where:{id:ids.hall}}),
        prisma.user.deleteMany({where:{id:{in:[ids.admin,ids.staff,ids.buyer]}}}),
      ]);
    } finally { await prisma.$disconnect(); }
  });
  await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port+"/api";
  async function request(path,user=ids.admin,method="GET",body){
    const response=await fetch(base+path,{method,headers:{...(user?{Authorization:"Bearer "+jwt.sign({},process.env.JWT_SECRET,{subject:user})}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,data:await response.json()};
  }
  await prisma.user.createMany({data:[{id:ids.admin,role:"ADMIN"},{id:ids.staff,role:"STAFF"},{id:ids.buyer,role:"CUSTOMER"}].map(u=>({...u,name:"Customer "+u.id,email:u.id+"@example.test",passwordHash:"unused"}))});
  await prisma.movie.create({data:{id:ids.movie,title:"Booking test "+ids.movie,durationMin:90,status:"NOW_SHOWING"}});
  await prisma.hall.create({data:{id:ids.hall,name:ids.hall}});
  await prisma.seat.createMany({data:[ids.seat1,ids.seat2].map((id,i)=>({id,hallId:ids.hall,rowLabel:"A",seatNumber:i+1}))});
  const start=new Date(Date.now()+48*3600000);
  await prisma.showtime.create({data:{id:ids.showtime,movieId:ids.movie,hallId:ids.hall,startTime:start,endTime:new Date(start.getTime()+5400000),basePrice:"120.50"}});
  for(const [id,seatId,status] of [[ids.booking,ids.seat1,"CONFIRMED"],[ids.pending,ids.seat2,"PENDING"]]){
    const expiry=new Date(Date.now()+600000);
    await prisma.booking.create({data:{id,userId:ids.buyer,showtimeId:ids.showtime,status,totalAmount:"120.50",holdExpiresAt:status==="PENDING"?expiry:null,bookingSeats:{create:{seatId,priceAtBooking:"120.50"}},allocations:{create:{showtimeId:ids.showtime,seatId,status:status==="CONFIRMED"?"CONFIRMED":"HELD",expiresAt:status==="PENDING"?expiry:null}}}});
  }
  await prisma.payment.create({data:{bookingId:ids.booking,amount:"120.50",method:"SIMULATED_CARD",status:"SUCCESS",paidAt:new Date()}});
  const route="/admin/bookings";
  await t.test("requires staff or admin authentication",async()=>{
    assert.equal((await request(route,null)).status,401);assert.equal((await request(route,ids.buyer)).status,403);
    assert.equal((await request(route+"/"+ids.booking,ids.buyer)).status,403);
    assert.equal((await request(route,ids.staff)).status,200);
  });
  await t.test("searches and filters booking results",async()=>{
    const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Cairo",year:"numeric",month:"2-digit",day:"2-digit"}).format(start);
    const r=await request(route+"?search="+ids.movie+"&status=CONFIRMED&date="+date);
    assert.equal(r.status,200);assert.deepEqual(r.data.bookings.map(b=>b.id),[ids.booking]);assert.equal(r.data.total,1);
    assert.equal((await request(route+"?search="+ids.buyer)).data.total,2);
    assert.equal((await request(route+"?search="+ids.booking)).data.total,1);
    assert.equal((await request(route+"?search="+ids.movie+"&page=2")).data.bookings.length,0);
    const screening = await request(route + "?showtimeId=" + ids.showtime, ids.staff);
    assert.equal(screening.status, 200);
    assert.equal(screening.data.screening.id, ids.showtime);
    assert.deepEqual(new Set(screening.data.bookings.map(b => b.id)), new Set([ids.booking, ids.pending]));
    assert.equal((await request(route + "?showtimeId=" + randomUUID())).status, 404);
    const otherScreening = await prisma.showtime.create({ data: { movieId: ids.movie, hallId: ids.hall, startTime: new Date(start.getTime() + 7200000), endTime: new Date(start.getTime() + 12600000), basePrice: "120.50" } });
    try {
      const empty = await request(route + "?showtimeId=" + otherScreening.id);
      assert.equal(empty.status, 200);
      assert.equal(empty.data.total, 0);
    } finally { await prisma.showtime.delete({ where: { id: otherScreening.id } }); }
  });
  await t.test("returns booking details and payment status",async()=>{
    const r=await request(route+"/"+ids.booking);
    assert.equal(r.status,200);const b=r.data.booking;
    assert.equal(b.totalAmount,"120.50");assert.equal(b.payments[0].status,"SUCCESS");assert.equal(b.bookingSeats[0].seat.rowLabel,"A");
    assert.equal((await request(route+"/"+randomUUID())).status,404);
  });
  await t.test("rejects invalid filters",async()=>{
    for(const q of ["status=INVALID","date=2026-02-30","page=0","page=-1","search=a&search=b","review=invalid"])assert.equal((await request(route+"?"+q)).status,400);
  });
  await t.test("flags and filters late successful Paymob payments for review", async () => {
    const orderId = randomUUID(), transactionId = randomUUID();
    await prisma.payment.create({ data: { bookingId: ids.pending, amount: "120.50", method: "PAYMOB_CARD", status: "SUCCESS", paidAt: new Date(), paymobOrderId: orderId, paymobTransactionId: transactionId } });
    const pending = (await request(route + "/" + ids.pending)).data.booking;
    assert.equal(pending.paymentRequiresReview, true);
    assert.equal(pending.payments[0].paymobOrderId, orderId);
    assert.equal(pending.payments[0].paymobTransactionId, transactionId);
    assert.equal((await request("/bookings/" + ids.pending + "/cancel", ids.staff, "POST")).status, 409);
    await prisma.booking.update({ where: { id: ids.pending }, data: { status: "EXPIRED" } });
    const normal = await request(route + "?search=" + ids.movie);
    assert.deepEqual(normal.data.bookings.map(booking => booking.id), [ids.booking]);
    const expired = await request(route + "?status=EXPIRED&search=" + ids.movie);
    assert.deepEqual(expired.data.bookings.map(booking => booking.id), [ids.pending]);
    const all = await request(route + "?status=ALL&search=" + ids.movie);
    assert.equal(all.data.total, 2);
    const results = await request(route + "?review=true&search=" + ids.movie);
    assert.equal(results.status, 200);
    assert.deepEqual(results.data.bookings.map(booking => booking.id), [ids.pending]);
    assert.equal(results.data.bookings[0].paymentRequiresReview, true);
    assert.equal((await request(route + "/" + ids.booking)).data.booking.paymentRequiresReview, false);
    const duplicate = await prisma.payment.create({ data: { bookingId: ids.booking, amount: "120.50", method: "PAYMOB_CARD", status: "SUCCESS", paidAt: new Date(), paymobOrderId: randomUUID(), paymobTransactionId: randomUUID() } });
    try {
      assert.equal((await request(route + "/" + ids.booking)).data.booking.paymentRequiresReview, true);
      const filtered = await request(route + "?review=true&search=" + ids.movie);
      assert.equal(filtered.status, 200);
      assert.deepEqual(new Set(filtered.data.bookings.map(booking => booking.id)), new Set([ids.pending, ids.booking]));
      assert.equal((await request("/bookings/" + ids.booking + "/cancel", ids.staff, "POST")).status, 409);
    } finally {
      await prisma.payment.delete({ where: { id: duplicate.id } });
    }
  });
  await t.test("staff cancellation reuses existing rules and refreshes booking details",async()=>{
    assert.equal((await request("/bookings/"+ids.booking+"/cancel",ids.staff,"POST")).status,200);
    const r=await request(route+"/"+ids.booking,ids.staff);
    assert.equal(r.data.booking.status,"CANCELLED");assert.equal(r.data.booking.payments[0].status,"REFUNDED");
    assert.equal(await prisma.seatAllocation.count({where:{bookingId:ids.booking}}),0);
  });
  await t.test("administrator can confirm only a verified selection and record a reviewed refund", async () => {
    const path = route + "/" + ids.pending + "/review";
    const confirmation = { action: "CONFIRM", confirmed: true, reason: "Verified test payment" };
    assert.equal((await request(path, ids.staff, "POST", confirmation)).status, 403);
    assert.equal((await request(path, ids.admin, "POST", confirmation)).status, 409);
    const payment = await prisma.payment.findFirst({ where: { bookingId: ids.pending, status: "SUCCESS" } });
    await prisma.auditLog.create({ data: { actorId: ids.admin, action: "PAYMOB_CHECKOUT_STARTED", entityType: "Payment", entityId: payment.id, details: { seatIds: [ids.seat2], snacks: [] } } });
    assert.equal((await request(path, ids.admin, "POST", confirmation)).status, 200);
    assert.equal((await request(route + "/" + ids.pending)).data.booking.status, "CONFIRMED");
    assert.equal(await prisma.ticket.count({ where: { bookingSeat: { bookingId: ids.pending } } }), 1);
    assert.equal((await request(path, ids.admin, "POST", confirmation)).status, 409);
    const duplicate = await prisma.payment.create({ data: { bookingId: ids.pending, amount: "120.50", method: "PAYMOB_CARD", status: "SUCCESS", paymobTransactionId: randomUUID(), paidAt: new Date() } });
    assert.equal((await request(path, ids.admin, "POST", { action: "RECORD_REFUND", confirmed: true, reason: "Verified test refund", paymentId: duplicate.id })).status, 200);
    assert.equal((await request(route + "/" + ids.pending)).data.booking.paymentRequiresReview, false);
    await prisma.booking.update({ where: { id: ids.booking }, data: { status: "EXPIRED", cancelledAt: null } });
    const deniedPayment = await prisma.payment.create({ data: { bookingId: ids.booking, amount: "120.50", method: "PAYMOB_CARD", status: "SUCCESS", paymobTransactionId: randomUUID() } });
    const denyPath = route + "/" + ids.booking + "/review";
    assert.equal((await request(denyPath, ids.admin, "POST", { action: "DENY", confirmed: true, reason: "Original selection unverifiable" })).status, 200);
    const denied = (await request(route + "/" + ids.booking)).data.booking;
    assert.equal(denied.status, "CANCELLED");
    assert.equal(denied.paymentRequiresReview, true);
    assert.equal((await request(denyPath, ids.admin, "POST", { action: "RECORD_REFUND", confirmed: true, reason: "Refund checked", paymentId: deniedPayment.id })).status, 200);
    assert.equal((await request(route + "/" + ids.booking)).data.booking.paymentRequiresReview, false);
  });
});

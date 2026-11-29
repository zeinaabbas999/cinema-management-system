const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const url = process.env.TEST_DATABASE_URL;
test("checkout and e-tickets", { skip: !url && "Set TEST_DATABASE_URL to a separate migrated database" }, async t => {
  assert.notEqual(new URL(url).pathname, "/cinema_db");
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  const prisma = require("../../db");
  const jwt = require("jsonwebtoken");
  const app = require("../../server");
  const ids = Object.fromEntries(["buyer","other","movie","hall","showtime","snack","seat1","seat2","seat3","seat4"].map(k => [k,randomUUID()]));
  const server = app.listen(0,"127.0.0.1");
  t.after(async () => {
    try {
      await new Promise((resolve,reject) => { server.close(e => e ? reject(e) : resolve()); server.closeAllConnections(); });
      const booking = { showtimeId: ids.showtime };
      await prisma.$transaction([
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
        prisma.user.deleteMany({where:{id:{in:[ids.buyer,ids.other]}}}),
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
  await prisma.user.createMany({data:[ids.buyer,ids.other].map(id=>({id,name:"Checkout test",email:id+"@example.test",passwordHash:"unused"}))});
  await prisma.movie.create({data:{id:ids.movie,title:"Checkout test",durationMin:90,status:"NOW_SHOWING"}});
  await prisma.hall.create({data:{id:ids.hall,name:ids.hall}});
  await prisma.seat.createMany({data:[ids.seat1,ids.seat2,ids.seat3,ids.seat4].map((id,i)=>({id,hallId:ids.hall,rowLabel:"A",seatNumber:i+1}))});
  await prisma.showtime.create({data:{id:ids.showtime,movieId:ids.movie,hallId:ids.hall,startTime:new Date(Date.now()+3600000),endTime:new Date(Date.now()+10800000),basePrice:"125.50"}});
  await prisma.snack.create({data:{id:ids.snack,name:"Test popcorn",price:"25.25",stockQuantity:3}});
  async function hold(seatIds) {
    const r=await request("",{showtimeId:ids.showtime,seatIds}); assert.equal(r.status,201); return r.data.booking.id;
  }
  const bookingId=await hold([ids.seat1,ids.seat2]);
  const path="/"+bookingId+"/checkout";
  const pay={method:"SIMULATED_CARD",outcome:"SUCCESS"};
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
});

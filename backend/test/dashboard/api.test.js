const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");

const url = process.env.TEST_DATABASE_URL;
test("admin dashboard reporting", { skip: !url && "Set TEST_DATABASE_URL to a separate migrated database" }, async t => {
  assert.notEqual(new URL(url).pathname, "/cinema_db");
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  const prisma = require("../../db");
  const jwt = require("jsonwebtoken");
  const server = require("../../server").listen(0, "127.0.0.1");
  const ids = Object.fromEntries(["admin","buyer","movie","hall","showtime","seat1","seat2","booking","pending"].map(k=>[k,randomUUID()]));
  t.after(async () => {
    try {
      await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});
      await prisma.$transaction([
        prisma.payment.deleteMany({where:{bookingId:ids.booking}}),
        prisma.seatAllocation.deleteMany({where:{showtimeId:ids.showtime}}),
        prisma.bookingSeat.deleteMany({where:{bookingId:{in:[ids.booking,ids.pending]}}}),
        prisma.booking.deleteMany({where:{id:{in:[ids.booking,ids.pending]}}}),
        prisma.seat.deleteMany({where:{hallId:ids.hall}}),
        prisma.showtime.deleteMany({where:{id:ids.showtime}}),
        prisma.movie.deleteMany({where:{id:ids.movie}}),
        prisma.hall.deleteMany({where:{id:ids.hall}}),
        prisma.user.deleteMany({where:{id:{in:[ids.admin,ids.buyer]}}}),
      ]);
    } finally { await prisma.$disconnect(); }
  });
  await once(server,"listening");
  const endpoint="http://127.0.0.1:"+server.address().port+"/api/admin/dashboard";
  const request=(id)=>fetch(endpoint,{headers:id?{Authorization:"Bearer "+jwt.sign({},process.env.JWT_SECRET,{subject:id})}:{}});
  await prisma.user.createMany({data:[{id:ids.admin,role:"ADMIN"},{id:ids.buyer,role:"CUSTOMER"}].map(u=>({...u,name:u.id,email:u.id+"@example.test",passwordHash:"unused"}))});
  await t.test("rejects unauthenticated and non-admin requests",async()=>{
    assert.equal((await request()).status,401); assert.equal((await request(ids.buyer)).status,403);
  });
  const now=new Date();
  await prisma.movie.create({data:{id:ids.movie,title:"Dashboard test",durationMin:90}});
  await prisma.hall.create({data:{id:ids.hall,name:ids.hall}});
  await prisma.seat.createMany({data:[ids.seat1,ids.seat2].map((id,i)=>({id,hallId:ids.hall,rowLabel:"A",seatNumber:i+1}))});
  await prisma.showtime.create({data:{id:ids.showtime,movieId:ids.movie,hallId:ids.hall,startTime:now,endTime:new Date(now.getTime()+5400000),basePrice:"120.50"}});
  await prisma.booking.create({data:{id:ids.booking,userId:ids.buyer,showtimeId:ids.showtime,status:"CONFIRMED",totalAmount:"120.50",bookingSeats:{create:{seatId:ids.seat1,priceAtBooking:"120.50"}},allocations:{create:{showtimeId:ids.showtime,seatId:ids.seat1,status:"CONFIRMED"}}}});
  await prisma.booking.create({data:{id:ids.pending,userId:ids.buyer,showtimeId:ids.showtime,holdExpiresAt:new Date(now.getTime()+600000),bookingSeats:{create:{seatId:ids.seat2,priceAtBooking:"120.50"}},allocations:{create:{showtimeId:ids.showtime,seatId:ids.seat2,status:"HELD",expiresAt:new Date(now.getTime()+600000)}}}});
  await prisma.payment.createMany({data:[
    {bookingId:ids.booking,method:"SIMULATED_CARD",status:"SUCCESS",amount:"120.50",paidAt:now},
    {bookingId:ids.booking,method:"SIMULATED_CARD",status:"FAILED",amount:"10000",paidAt:now},
    {bookingId:ids.booking,method:"SIMULATED_CARD",status:"SUCCESS",amount:"20000",paidAt:new Date(now.getTime()-172800000)},
  ]});
  await t.test("reports confirmed occupancy and excludes held seats",async()=>{
    const r=await request(ids.admin);assert.equal(r.status,200);const b=await r.json();
    assert.equal(b.timeZone,"Africa/Cairo");
    const s=b.showtimes.find(x=>x.id===ids.showtime);
    assert.ok(s);assert.equal(s.booked,1);assert.equal(s.capacity,2);assert.equal(s.occupancy,50);
    const h=b.halls.find(x=>x.id===ids.hall);assert.equal(h.booked,1);assert.equal(h.occupancy,50);
    assert.ok(b.metrics.totalBookings>=2);assert.ok(Number(b.metrics.revenue)>=120.50);
    assert.ok(b.metrics.occupancy>=0&&b.metrics.occupancy<=100);
    assert.ok(b.recentBookings.length<=10);
  });
  await t.test("counts only successful payments today",async()=>{
    const first=await (await request(ids.admin)).json();
    await prisma.payment.create({data:{bookingId:ids.booking,method:"SIMULATED_CARD",status:"FAILED",amount:"12345",paidAt:now}});
    const second=await (await request(ids.admin)).json();
    // Other test files may be creating fixtures; the controlled hall remains stable.
    assert.equal(second.showtimes.find(x=>x.id===ids.showtime).occupancy,50);
    assert.ok(Number(second.metrics.revenue)<Number(first.metrics.revenue)+12345);
  });
  await t.test("hides expired reservations and retains cancelled screenings without counting their occupancy", async () => {
    await prisma.booking.update({ where: { id: ids.pending }, data: { status: "EXPIRED" } });
    await prisma.showtime.update({ where: { id: ids.showtime }, data: { status: "CANCELLED" } });
    const data = await (await request(ids.admin)).json();
    assert.ok(data.recentBookings.every(booking => booking.status !== "EXPIRED"));
    assert.equal(data.showtimes.find(showtime => showtime.id === ids.showtime).status, "CANCELLED");
    assert.equal(data.showtimes.find(showtime => showtime.id === ids.showtime).capacity, 0);
    assert.ok(!data.halls.some(hall => hall.id === ids.hall));
  });
});

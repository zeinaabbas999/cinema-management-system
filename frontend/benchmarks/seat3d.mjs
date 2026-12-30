import { fork } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const url = new URL(process.env.TEST_DATABASE_URL || "postgresql://localhost/");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !/^\/cinema_test(?:_[a-z0-9_]+)?$/.test(url.pathname)) {
  throw new Error("Set TEST_DATABASE_URL to a dedicated, migrated local cinema_test database.");
}
process.env.DATABASE_URL = url.href;
const fixture = fork(fileURLToPath(new URL("../e2e/fixture.cjs",import.meta.url)));
let browser, prisma;
const measurements = [];

async function measure(page,data,capacity,device) {
  await page.goto(data.origin+"/login");
  await page.getByLabel("Email").fill(data.email);
  await page.getByLabel("Password").fill(data.password);
  await page.getByRole("button",{name:"Log in"}).click();
  await page.getByRole("button",{name:"Log out"}).waitFor();
  await page.goto(`${data.origin}/showtimes/${data.showtimeId}/seats?movie=${data.movieId}`);
  const seat = page.getByRole("button",{name:"Seat A1, available"});
  await seat.waitFor();
  const selectedAt = performance.now();
  if (device==="mobile") await seat.tap();
  else await seat.click();
  const open = page.getByRole("button",{name:"View from seat A1"});
  await open.waitFor();
  const selectMs = Math.round(performance.now()-selectedAt);

  const started = performance.now();
  await open.click();
  await page.locator(".seat-preview-scene[data-visible=true]").waitFor({timeout:30000});
  const firstFrameMs = Math.round(performance.now()-started);
  await page.locator(".seat-preview-scene[data-ready=true]").waitFor({timeout:30000});
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const readyMs = Math.round(performance.now()-started);
  const canvas = page.locator(".seat-preview-scene canvas");
  const before = await canvas.screenshot({animations:"disabled"});
  let bounds = await canvas.boundingBox();
  let sx = bounds.x+bounds.width/2, sy = bounds.y+bounds.height/2;

  // A pinch or a scroll at the selected seat must retain the fixed lens.
  if (device==="mobile") {
    const session = await page.context().newCDPSession(page);
    const points = spacing => [{x:sx-spacing,y:sy,id:1},{x:sx+spacing,y:sy,id:2}];
    await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:points(25)});
    await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:points(75)});
    await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await session.detach();
  } else {
    await page.mouse.move(sx,sy);
    await page.mouse.wheel(0,-300);
  }
  if (!before.equals(await canvas.screenshot({animations:"disabled"}))) throw new Error(`${device} zoom changed the seated view.`);
  bounds = await canvas.boundingBox();
  sx = bounds.x+bounds.width/2;
  sy = bounds.y+bounds.height/2;
  const frames = page.evaluate(() => new Promise(resolve => {
    const times = [];
    const start = performance.now();
    function sample(time) {
      times.push(time);
      if (time-start < 900) requestAnimationFrame(sample);
      else resolve(times.slice(1).map((time,i) => time-times[i]));
    }
    requestAnimationFrame(sample);
  }));
  if (device==="mobile") {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:sx,y:sy,id:1}]});
    for(let i=1;i<=14;i++) {
      await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:sx+i*4,y:sy+i*1.5,id:1}]});
    }
    await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await session.detach();
  } else {
    await page.mouse.move(sx,sy);
    await page.mouse.down();
    await page.mouse.move(sx+56,sy+21,{steps:14});
    await page.mouse.up();
  }
  const frameTimes = await frames;
  const mean = frameTimes.reduce((sum,value) => sum+value,0)/Math.max(1,frameTimes.length);
  if (before.equals(await canvas.screenshot({animations:"disabled"}))) throw new Error(`${device} seated look failed.`);
  const gpu = await canvas.evaluate(element => {
    const gl = element.getContext("webgl2");
    const extension = gl?.getExtension("WEBGL_debug_renderer_info");
    return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : "renderer unavailable";
  });
  if (await page.getByRole("dialog").count()) throw new Error("The seat preview must stay inline.");
  await page.getByRole("button",{name:"Back to seat map"}).click();
  await page.getByRole("button",{name:"Seat A1, selected"}).waitFor();
  const measurement = {capacity,device,firstFrameMs,readyMs,meanFrameMs:Math.round(mean*10)/10,
    estimatedFps:Math.round(1000/mean),selectMs,gpu};
  measurements.push(measurement);
  console.log(`${capacity} seats, ${device}: ${firstFrameMs} ms first frame, ${readyMs} ms ready, ${measurement.estimatedFps} estimated FPS, ${selectMs} ms selection`);
}

try {
  const [data] = await Promise.race([
    once(fixture,"message"),
    once(fixture,"exit").then(([code]) => { throw new Error("Fixture exited: "+code); }),
  ]);
  prisma = require("../../backend/db");
  const showtime = await prisma.showtime.findUnique({where:{id:data.showtimeId}});
  browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined,headless:true});
  for (const [capacity,rows,columns] of [[50,5,10],[150,10,15],[300,15,20]]) {
    // Only isolated fixture data is edited. The fixture cleanup removes these seats.
    await prisma.seat.deleteMany({where:{hallId:showtime.hallId}});
    const seats = Array.from({length:rows},(_,row) =>
      Array.from({length:columns},(_,column) => ({
        hallId:showtime.hallId,rowLabel:String.fromCharCode(65+row),seatNumber:column+1,
      }))).flat();
    await prisma.seat.createMany({data:seats});
    for (const [device,viewport] of [["desktop",{width:1366,height:768}],["mobile",{width:390,height:844}]]) {
      const context = await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:device==="mobile",isMobile:device==="mobile"});
      try { await measure(await context.newPage(),data,capacity,device); }
      finally { await context.close(); }
    }
  }
  console.table(measurements.map(({gpu,...measurement}) => measurement));
  console.log("Browser GPU:",measurements[0]?.gpu);
} finally {
  if (browser) await browser.close();
  if (prisma) await prisma.$disconnect();
  if (fixture.connected) {
    const exited = once(fixture,"exit");
    fixture.send("cleanup");
    await exited;
  }
}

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

async function measure(page, data, capacity, device) {
  await page.goto(data.origin+"/login");
  await page.getByLabel("Email").fill(data.email);
  await page.getByLabel("Password").fill(data.password);
  await page.getByRole("button",{name:"Log in"}).click();
  await page.getByRole("button",{name:"Log out"}).waitFor();
  await page.goto(`${data.origin}/showtimes/${data.showtimeId}/seats?movie=${data.movieId}`);
  const open3D = page.getByRole("button",{name:"3D auditorium"});
  await open3D.waitFor();
  const started = performance.now();
  await open3D.click();
  await page.locator(".auditorium-3d[data-ready=true]").waitFor({timeout:30000});
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const loadMs = Math.round(performance.now()-started);
  const canvas = page.locator(".auditorium-3d-viewport canvas");
  await canvas.scrollIntoViewIfNeeded();
  let bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("Auditorium canvas was not visible.");
  let center = {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};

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
  await page.mouse.move(center.x,center.y);
  await page.mouse.down();
  await page.mouse.move(center.x+Math.min(bounds.width*.12,70),center.y+30,{steps:14});
  await page.mouse.up();
  const frameTimes = await frames;
  const mean = frameTimes.reduce((sum,value) => sum+value,0)/Math.max(1,frameTimes.length);
  await page.getByRole("button",{name:"Reset view"}).click();

  const before = await canvas.screenshot();
  bounds = await canvas.boundingBox();
  center = {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
  if (device === "mobile") {
    const session = await page.context().newCDPSession(page);
    const points = spacing => [
      {x:center.x-spacing,y:center.y,id:1},
      {x:center.x+spacing,y:center.y,id:2},
    ];
    await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:points(32)});
    await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:points(78)});
    await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await session.detach();
  } else {
    await page.mouse.move(center.x,center.y);
    await page.mouse.wheel(0,-340);
  }
  const after = await canvas.screenshot();
  if (before.equals(after)) throw new Error(`${device} zoom did not change the scene.`);
  await page.getByRole("button",{name:"Reset view"}).click();
  await canvas.scrollIntoViewIfNeeded();
  bounds = await canvas.boundingBox();

  let selectMs = null;
  // The canvas is a real GPU-rendered scene. Try a handful of points within
  // its seating area until an actual chair reports its seat number.
  const samplePoints = [.56,.48,.64,.40,.70].flatMap(y => [.42,.58,.35,.65,.50].map(x => [x,y]));
  for (const [relativeX,relativeY] of samplePoints) {
    const x = bounds.x+bounds.width*relativeX;
    const y = bounds.y+bounds.height*relativeY;
    await page.mouse.move(x,y);
    const label = await page.locator(".auditorium-3d-caption").innerText();
    if (!/Seat .*available/i.test(label)) continue;
    const selectedAt = performance.now();
    if (device === "mobile") await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    const deselect = page.getByRole("button",{name:/Deselect seat [A-Z]/});
    await deselect.waitFor({timeout:3000});
    selectMs = Math.round(performance.now()-selectedAt);
    await page.getByRole("button",{name:"View from seat"}).click();
    await page.getByText(/Seat .* · Screen view/).waitFor();
    const seatedBefore = await canvas.screenshot();
    let viewBounds = await canvas.boundingBox();
    let sx = viewBounds.x+viewBounds.width/2, sy = viewBounds.y+viewBounds.height/2;
    if (device === "mobile") {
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
    const seatedAfterZoomAttempt = await canvas.screenshot();
    if (!seatedBefore.equals(seatedAfterZoomAttempt)) throw new Error(`${device} seated view changed on a zoom gesture.`);
    viewBounds = await canvas.boundingBox();
    sx = viewBounds.x+viewBounds.width/2;
    sy = viewBounds.y+viewBounds.height/2;
    if (device === "mobile") {
      const session = await page.context().newCDPSession(page);
      await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:sx,y:sy,id:1}]});
      await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:sx+60,y:sy+24,id:1}]});
      await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await session.detach();
    } else {
      await page.mouse.move(sx,sy);
      await page.mouse.down();
      await page.mouse.move(sx+60,sy+24,{steps:5});
      await page.mouse.up();
    }
    const seatedAfter = await canvas.screenshot();
    if (seatedBefore.equals(seatedAfter)) throw new Error(`${device} seated look did not change the viewing angle.`);
    if (!await deselect.isVisible()) throw new Error("Looking around changed the selected seat.");
    await page.getByRole("button",{name:"Reset view"}).click();
    await deselect.click();
    break;
  }
  if (selectMs === null) throw new Error(`No selectable chair was found in the ${capacity}-seat ${device} view.`);
  const gpu = await canvas.evaluate(element => {
    const gl = element.getContext("webgl2");
    const extension = gl?.getExtension("WEBGL_debug_renderer_info");
    return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : "renderer unavailable";
  });
  const measurement = {capacity,device,loadMs,meanFrameMs:Math.round(mean*10)/10,
    estimatedFps:Math.round(1000/mean),selectMs,gpu};
  measurements.push(measurement);
  console.log(`${capacity} seats, ${device}: ${loadMs} ms load, ${measurement.estimatedFps} estimated FPS, ${selectMs ?? "unmeasured"} ms selection`);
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
    // Only isolated fixture data is edited. The existing fixture cleanup deletes these seats.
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

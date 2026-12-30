import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { createAuditoriumLayout, createSeatGrid, seatState } from "../src/seat3d/auditoriumLayout.js";
import { attachSeatedLook, seatedCameraPose, setCameraFov } from "../src/seat3d/seatCamera.js";

test("the 3D auditorium uses each real seat once and raises successive rows", () => {
  const seats = [
    { id: "a1", rowLabel: "A", seatNumber: 1, available: true },
    { id: "a2", rowLabel: "A", seatNumber: 2, available: false },
    { id: "b1", rowLabel: "B", seatNumber: 1, available: true },
  ];
  const layout = createAuditoriumLayout(seats);
  assert.deepEqual(layout.positions.map(position => position.seat.id), seats.map(seat => seat.id));
  assert.equal(layout.positions[0].y, layout.positions[1].y);
  assert.ok(layout.positions[2].y > layout.positions[1].y);
  assert.ok(layout.positions[2].z > layout.positions[1].z);
  assert.ok(layout.positions[0].z > layout.screenZ);
  assert.equal(seatState(seats[0], ["a1"]), "selected");
  assert.equal(seatState(seats[1], ["a2"]), "unavailable");
  assert.equal(seatState(seats[2], []), "available");
  assert.ok(Math.abs(layout.rowPitch - (layout.positions[2].z - layout.positions[0].z)) < 1e-9);
});

test("every row shares a central aisle, even when some seat positions are missing", () => {
  const seats = [1,2,3,4,5,6].map(seatNumber => ({id:`a${seatNumber}`,rowLabel:"A",seatNumber}));
  seats.push(...[1,3,4,6].map(seatNumber => ({id:`b${seatNumber}`,rowLabel:"B",seatNumber})));
  const grid = createSeatGrid(seats);
  assert.equal(grid.aisleAfter,3);
  assert.ok(grid.rows.every(row => row.cells[3].kind === "aisle"));
  assert.equal(grid.rows[1].cells[1].seat,undefined);
  const layout = createAuditoriumLayout(seats);
  const x = id => layout.positions.find(position => position.seat.id === id).x;
  assert.equal(x("a3"),x("b3"));
  assert.equal(x("a4"),x("b4"));
  assert.ok(x("a4")-x("a3") >= layout.aisleWidth);
});

test("the full screen fits from the front row in standard, 4DX and IMAX capacity layouts", () => {
  for (const [rows,columns] of [[5,10],[10,15],[15,20]]) {
    const seats = Array.from({length:rows},(_,r) => Array.from({length:columns},(_,c) => ({
      id:`${r}-${c}`,rowLabel:String.fromCharCode(65+r),seatNumber:c+1,
    }))).flat();
    const layout = createAuditoriumLayout(seats);
    for (const aspect of [2.4, .87]) {
      for (const position of [layout.positions[0],layout.positions[Math.floor(columns/2)],layout.positions[columns-1]]) {
        const pose = seatedCameraPose(layout,position,aspect);
        const camera = new PerspectiveCamera(64,aspect,.05,200);
        camera.position.set(...pose.eye);
        setCameraFov(camera,pose.fov);
        camera.lookAt(...pose.target);
        camera.updateMatrixWorld();
        for (const side of [-1,1]) for (const edge of [-1,1]) {
          const corner = new Vector3(side*layout.screenWidth/2,layout.screenY+edge*layout.screenHeight/2,layout.screenZ+.049).project(camera);
          assert.ok(Math.abs(corner.x)<1 && Math.abs(corner.y)<1,`Screen clipping: ${rows}x${columns}, aspect ${aspect}`);
        }
      }
    }
  }
});

test("seated navigation rotates the eye without moving it or changing the lens", () => {
  const layout = createAuditoriumLayout([{id:"a1",rowLabel:"A",seatNumber:1}]);
  const pose = seatedCameraPose(layout,layout.positions[0],1.5);
  const camera = new PerspectiveCamera(64,1.5,.05,200);
  camera.position.set(...pose.eye);
  setCameraFov(camera,pose.fov);
  camera.lookAt(...pose.target);
  const originalPosition = camera.position.clone(), originalRotation = camera.quaternion.clone();
  const originalFov = camera.fov;
  const element = new EventTarget();
  element.focus = () => {};
  element.setPointerCapture = () => {};
  element.hasPointerCapture = () => false;
  const emit = (type,properties) => element.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),properties));
  const detach = attachSeatedLook(element,camera,pose,() => {});
  emit("wheel",{deltaY:-300});
  emit("keydown",{key:"+"});
  emit("pointerdown",{pointerType:"touch",pointerId:1,clientX:10,clientY:20});
  emit("pointerdown",{pointerType:"touch",pointerId:2,clientX:40,clientY:20});
  emit("pointermove",{pointerId:2,clientX:90,clientY:20});
  emit("pointerup",{pointerId:2});
  emit("pointermove",{pointerId:1,clientX:0,clientY:40});
  emit("pointerup",{pointerId:1});
  assert.equal(camera.fov,originalFov);
  assert.ok(camera.quaternion.equals(originalRotation));
  emit("keydown",{key:"ArrowRight"});
  assert.ok(!camera.quaternion.equals(originalRotation));
  assert.ok(camera.position.equals(originalPosition));
  assert.equal(camera.fov,originalFov);
  detach();
});

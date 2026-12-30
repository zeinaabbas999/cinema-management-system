const radians = degrees => degrees*Math.PI/180;
const degrees = angle => angle*180/Math.PI;
const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
const dot = (a,b) => a.reduce((sum,value,index) => sum+value*b[index],0);
const subtract = (a,b) => a.map((value,index) => value-b[index]);
const unit = v => v.map(value => value/Math.hypot(...v));
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

export function seatedCameraPose(layout,position,aspect) {
  const eye = [position.x,position.y+1.18,position.z-.13];
  const target = [0,layout.screenY,layout.screenZ+.05];
  const dx = target[0]-eye[0], dy = target[1]-eye[1], dz = target[2]-eye[2];
  // Fit the actual screen corners into the lens from this exact seat. This is
  // especially important for the front corners and portrait phone screens.
  const forward = unit(subtract(target,eye));
  const right = unit(cross(forward,[0,1,0]));
  const up = cross(right,forward);
  const viewportAspect = Math.max(.3,aspect);
  let required = Math.tan(radians(41))/viewportAspect;
  for(const side of [-1,1]) for(const edge of [-1,1]) {
    const corner = [side*layout.screenWidth/2,layout.screenY+edge*layout.screenHeight/2,layout.screenZ+.049];
    const relative = subtract(corner,eye);
    const depth = dot(relative,forward);
    required = Math.max(required,Math.abs(dot(relative,right))/(depth*viewportAspect)*1.06,
      Math.abs(dot(relative,up))/depth*1.06);
  }
  const fov = clamp(degrees(2*Math.atan(required)),35,125);
  return {eye,target,fov,yaw:Math.atan2(dx,-dz),pitch:Math.atan2(dy,Math.hypot(dx,dz))};
}

export function setCameraFov(camera,fov) {
  camera.setFocalLength(camera.getFilmHeight()/(2*Math.tan(radians(fov)/2)));
  camera.updateProjectionMatrix();
}

// The camera eye stays at the chosen seat; dragging changes only its orientation.
export function attachSeatedLook(element,camera,pose,invalidate) {
  const pointers = new Map();
  let yaw = pose.yaw, pitch = pose.pitch;
  let multiTouch = false;
  const draw = () => {
    camera.lookAt(
      pose.eye[0]+Math.sin(yaw)*Math.cos(pitch),
      pose.eye[1]+Math.sin(pitch),
      pose.eye[2]-Math.cos(yaw)*Math.cos(pitch),
    );
    invalidate();
  };
  const rotate = (dx,dy) => {
    yaw = clamp(yaw+dx,pose.yaw-radians(85),pose.yaw+radians(85));
    pitch = clamp(pitch+dy,radians(-65),radians(75));
    draw();
  };
  const down = event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    element.focus({preventScroll:true});
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if (pointers.size > 1) multiTouch = true;
    element.setPointerCapture(event.pointerId);
  };
  const move = event => {
    const old = pointers.get(event.pointerId);
    if (!old) return;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if (pointers.size === 1 && !multiTouch) {
      rotate((old.x-event.clientX)*.0045,(event.clientY-old.y)*.0045);
    }
  };
  const up = event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) multiTouch = false;
  };
  const ignoreWheel = event => event.preventDefault();
  const key = event => {
    const delta = radians(6);
    const actions = {
      ArrowLeft:() => rotate(-delta,0), ArrowRight:() => rotate(delta,0),
      ArrowUp:() => rotate(0,delta), ArrowDown:() => rotate(0,-delta),
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    actions[event.key]();
  };
  const handlers = [
    ["pointerdown",down],["pointermove",move],["pointerup",up],
    ["pointercancel",up],["lostpointercapture",up],["wheel",ignoreWheel],["keydown",key],
  ];
  handlers.forEach(([name,handler]) => element.addEventListener(name,handler,{passive:false}));
  return () => {
    handlers.forEach(([name,handler]) => element.removeEventListener(name,handler));
    for (const id of pointers.keys()) if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
    pointers.clear();
  };
}

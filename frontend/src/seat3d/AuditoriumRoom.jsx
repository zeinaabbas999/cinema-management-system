import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Object3D, RepeatWrapping, SRGBColorSpace } from "three";

function carpetTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  const image = context.createImageData(128,128);
  let seed = 73;
  for(let i=0;i<image.data.length;i+=4) {
    seed = (seed*1664525+1013904223)>>>0;
    const shade = 36+((seed>>>24)%35);
    image.data.set([shade+8,shade,shade+4,255],i);
  }
  context.putImageData(image,0,0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(12,6);
  texture.anisotropy = 4;
  return texture;
}

function screenTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 224;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(256,112,25,256,112,295);
  gradient.addColorStop(0,"#fffdf7");
  gradient.addColorStop(.65,"#eeeae3");
  gradient.addColorStop(1,"#c8c4bc");
  context.fillStyle = gradient;
  context.fillRect(0,0,512,224);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function RoomBoxes({ boxes, map, glowing = false }) {
  const mesh = useRef(null);
  useLayoutEffect(() => {
    const transform = new Object3D();
    boxes.forEach(({position,size,color},index) => {
      transform.position.set(...position);
      transform.scale.set(...size);
      transform.updateMatrix();
      mesh.current.setMatrixAt(index,transform.matrix);
      mesh.current.setColorAt(index,new Color(color));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  },[boxes]);
  return (
    <instancedMesh ref={mesh} args={[undefined,undefined,boxes.length]}>
      <boxGeometry />
      {glowing ? <meshBasicMaterial toneMapped={false} /> :
        <meshStandardMaterial color="white" map={map} roughness={.95} />}
    </instancedMesh>
  );
}

export default function AuditoriumRoom({ layout }) {
  const { width, depth, rows, screenZ, rowPitch, rowRise, firstRowZ, aisleWidth,
    screenY,screenWidth,screenHeight } = layout;
  const carpet = useMemo(() => carpetTexture(), []);
  const screen = useMemo(() => screenTexture(),[]);
  useEffect(() => () => carpet.dispose(), [carpet]);
  useEffect(() => () => screen.dispose(),[screen]);
  const rise = Math.max(0,rows.length-1)*rowRise;
  const wallHeight = Math.max(screenY*2,rise+4);
  const scene = useMemo(() => {
    const structure = [], carpeted = [], lights = [];
    const box = (group,position,size,color) => group.push({position,size,color});
    box(structure,[0,-.22,0],[width,.4,depth+.65],"#17151b");
    const apronDepth = firstRowZ-rowPitch/2-screenZ;
    box(carpeted,[0,-.085,screenZ+apronDepth/2],[width-.48,.14,apronDepth],"#ffffff");
    rows.forEach((_,index) => {
      const z = firstRowZ+index*rowPitch;
      const elevation = index*rowRise;
      const h = elevation+.15;
      box(carpeted,[0,h/2-.15,z],[width-.48,h,rowPitch],"#ffffff");
      box(structure,[0,elevation-.023,z-rowPitch/2+.015],[width-.48,.045,.04],"#1b1719");
      for(const side of [-1,1]) box(lights,[side*(width/2-.6),elevation-.012,z],[.045,.045,rowPitch-.04],"#d4a66b");
      if (aisleWidth) {
        box(carpeted,[0,elevation+.012,z],[aisleWidth,.025,rowPitch],"#858088");
        for(const side of [-1,1]) {
          box(lights,[side*(aisleWidth/2-.045),elevation+.027,z-rowPitch/2+.04],
            [.045,.035,.23],"#d4a66b");
        }
      }
    });
    box(structure,[0,.20,screenZ+.15],[width-.18,.40,1.25],"#161317");
    box(structure,[0,screenY,screenZ-.14],[screenWidth+.42,screenHeight+.4,.35],"#151318");
    box(structure,[0,screenY+screenHeight/2+.34,screenZ-.28],[width,.31,.41],"#36171b");
    box(structure,[0,wallHeight/2,screenZ-.55],[width+.3,wallHeight,.30],"#19151b");
    // Complete the interior so looking up or back reveals a real room.
    box(structure,[0,wallHeight+.08,0],[width+.4,.18,depth+.7],"#25232b");
    box(structure,[0,wallHeight/2,depth/2+.14],[width+.36,wallHeight,.24],"#282027");
    for(const side of [-1,1]) {
      box(structure,[side*(width/2-1.07),1.27,depth/2-.025],[1.02,2.48,.09],"#151419");
      box(lights,[side*(width/2-1.07),2.58,depth/2-.10],[.45,.10,.035],"#729b77");
      box(structure,[side*(width/2-.20),wallHeight-.18,0],[.32,.3,depth+.3],"#18171d");
      box(structure,[side*(width/2-.12),.43,0],[.22,.85,depth+.3],"#211a20");
    }
    for(const side of [-1,1]) {
      box(structure,[side*(width/2+.11),wallHeight/2-.1,0],[.24,wallHeight,depth+.35],"#292129");
      const panelCount = Math.max(2,Math.ceil(depth/2.35));
      const panelWidth = depth/panelCount;
      for(let index=0; index<panelCount; index++) {
        const z = -depth/2+(index+.5)*panelWidth;
        box(structure,[side*(width/2-.05),wallHeight*.55,z],[.12,wallHeight*.75,panelWidth-.1],
          index%2===0?"#4a3038":"#412b33");
        box(structure,[side*(width/2-.13),wallHeight*.64,z],[.13,.38,.37],"#242027");
        if (index%2===0) {
          box(lights,[side*(width/2-.205),wallHeight*.64,z],[.045,.25,.27],"#e0be88");
        }
        // Recessed ceiling fixtures along the aisles, aimed downward.
        if (index%2===0) {
          box(structure,[side*(width*.34),wallHeight-.06,z],[.50,.12,.38],"#19181e");
          box(lights,[side*(width*.34),wallHeight-.125,z],[.32,.035,.24],"#dbc8a4");
        }
      }
    }
    for(let index=1; index<4; index++) {
      box(structure,[0,wallHeight-.12,-depth/2+depth*index/4],[width,.19,.13],"#1b1920");
    }
    return {structure,carpeted,lights};
  },[width,depth,rows,screenZ,rowPitch,rowRise,firstRowZ,aisleWidth,screenY,screenWidth,screenHeight,wallHeight]);

  return (
    <group>
      <RoomBoxes boxes={scene.structure} />
      <RoomBoxes boxes={scene.carpeted} map={carpet} />
      <RoomBoxes boxes={scene.lights} glowing />
      <mesh position={[0,screenY,screenZ+.049]}>
        <planeGeometry args={[screenWidth,screenHeight]} />
        <meshBasicMaterial map={screen} toneMapped={false} />
      </mesh>
    </group>
  );
}

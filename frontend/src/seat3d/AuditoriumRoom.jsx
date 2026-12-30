import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, Object3D, SRGBColorSpace } from "three";

function carpetTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  context.fillStyle = "#30292d";
  context.fillRect(0,0,64,64);
  // A tiny procedural weave, repeated by material UVs. No external image request.
  for (let y=0;y<64;y+=2) for (let x=0;x<64;x+=2) {
    const shade = 38 + ((x*17+y*23)%23);
    context.fillStyle = `rgb(${shade+8},${shade},${shade+3})`;
    context.fillRect(x,y,2,1);
  }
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

function RowMarker({ row, position }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    context.fillStyle = "#242126";
    context.fillRect(0,0,64,64);
    context.fillStyle = "#e9dfcf";
    context.font = "bold 35px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(row,32,32);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [row]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[.42,.42,1]} raycast={() => null}>
      <spriteMaterial map={texture} transparent={false} depthTest={false} />
    </sprite>
  );
}

export default function AuditoriumRoom({ layout, screenView }) {
  const { width, depth, rows, screenZ, rowPitch, rowRise, firstRowZ, aisleWidth,
    screenY,screenWidth,screenHeight } = layout;
  const carpet = useMemo(() => carpetTexture(), []);
  useEffect(() => () => carpet.dispose(), [carpet]);
  const rise = Math.max(0,rows.length-1)*rowRise;
  const wallHeight = screenView ? Math.max(screenY*2, rise+4) : Math.max(.75,rise+.7);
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
    box(structure,[0,screenY,screenZ-.55],[width+.3,screenHeight+2.0,.30],"#19151b");
    for(const side of [-1,1]) {
      box(structure,[side*(width/2+.11),wallHeight/2-.1,0],[.24,wallHeight,depth+.35],"#3d2026");
      for(let index=0; index<Math.max(2,Math.ceil(depth/2.65)); index++) {
        const z = -depth/2+1.4+index*2.65;
        box(structure,[side*width/2,wallHeight/2-.1,z],[.12,wallHeight-.1,.10],"#21191d");
        box(lights,[side*(width/2-.16),wallHeight*.76,z],[.06,.22,.22],"#d3a568");
      }
    }
    return {structure,carpeted,lights};
  },[width,depth,rows,screenZ,rowPitch,rowRise,firstRowZ,aisleWidth,screenY,screenWidth,screenHeight,wallHeight]);

  return (
    <group>
      <RoomBoxes boxes={scene.structure} />
      <RoomBoxes boxes={scene.carpeted} map={carpet} />
      <RoomBoxes boxes={scene.lights} glowing />
      {!screenView && rows.map((row,index) => [-1,1].map(side => (
        <RowMarker key={row+side} row={row} position={[side*(width/2-.42),index*rowRise+.43,firstRowZ+index*rowPitch]} />
      )))}
      <mesh position={[0,screenY,screenZ+.049]}>
        <planeGeometry args={[screenWidth,screenHeight]} />
        <meshStandardMaterial color="#dfdbd5" emissive="#9b9994" emissiveIntensity={.48} roughness={.87} />
      </mesh>
    </group>
  );
}

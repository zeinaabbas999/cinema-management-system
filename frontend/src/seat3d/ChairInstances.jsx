import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, CylinderGeometry, Object3D, RepeatWrapping, SRGBColorSpace, TorusGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const colors = {
  fabric: new Color("#91343b"),
  frame: new Color("#242329"),
  trim: new Color("#302e33"),
  cup: new Color("#121217"),
};
// Center-to-center spacing is 0.64 m in the illustrative hall layout.
const chairScale = [.72,.93,.86];

// Every part is one instanced mesh for the entire hall. Ordinary cinema chairs
// have upholstered backs and cushions, armrests, cup holders and pedestal feet.
const parts = [
  { name:"pedestal", size:[.36,.29,.44], offset:[0,.145,0], radius:.065, finish:"frame" },
  { name:"mounting plate", size:[.50,.055,.48], offset:[0,.035,0], radius:.025, finish:"frame" },
  { name:"base", size:[.65,.10,.65], offset:[0,.30,-.055], radius:.04, finish:"frame" },
  { name:"cushion", size:[.65,.23,.66], offset:[0,.425,-.075], radius:.095, finish:"fabric", shape:"cushion" },
  { name:"back support", size:[.59,.12,.13], offset:[0,.39,.285], radius:.045, finish:"frame" },
  { name:"continuous upholstered back", size:[.66,.82,.26], offset:[0,.80,.27], radius:.115, finish:"fabric", tilt:.11, shape:"back" },
  { name:"left support", size:[.095,.50,.19], offset:[-.35,.32,.075], radius:.035, finish:"frame" },
  { name:"right support", size:[.095,.50,.19], offset:[.35,.32,.075], radius:.035, finish:"frame" },
  { name:"left armrest", size:[.145,.10,.64], offset:[-.355,.575,-.035], radius:.045, finish:"trim" },
  { name:"right armrest", size:[.145,.10,.64], offset:[.355,.575,-.035], radius:.045, finish:"trim" },
  { name:"cup recess", size:[.047,.045,.047], offset:[.355,.61,-.28], finish:"cup", cylinder:true },
  { name:"cup holder rim", size:[.049,.012,.049], offset:[.355,.63,-.28], finish:"frame", ring:true },
];

function upholsteryTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  const pixels = context.createImageData(128,128);
  let seed = 31;
  for (let i=0;i<pixels.data.length;i+=4) {
    seed = (seed*1664525+1013904223)>>>0;
    const pixel = i/4;
    const shade = 206 + ((seed>>>24)%32) + ((pixel+Math.floor(pixel/128))%2)*7;
    pixels.data.set([shade,shade,shade,255],i);
  }
  context.putImageData(pixels,0,0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(3,3);
  texture.anisotropy = 4;
  return texture;
}

function createChairGeometry(part) {
  if (part.ring) {
    const geometry = new TorusGeometry(part.size[0],part.size[1],8,16);
    geometry.rotateX(Math.PI/2);
    return geometry;
  }
  if (part.cylinder) return new CylinderGeometry(part.size[0],part.size[0],part.size[1],16);
  const geometry = new RoundedBoxGeometry(...part.size,part.shape ? 2 : 1,part.radius);
  const position = geometry.attributes.position;
  if (part.shape === "back") {
    for(let i=0;i<position.count;i++) {
      const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
      const widthRatio = x/(part.size[0]/2);
      const heightRatio = y/(part.size[1]/2);
      position.setXYZ(i,x*(1-.055*heightRatio),y,z-.025*widthRatio*widthRatio);
    }
  } else if (part.shape === "cushion") {
    for(let i=0;i<position.count;i++) {
      const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
      const front = Math.max(0,-z/(part.size[2]/2));
      position.setXYZ(i,x*(1-.04*front),y-.018*front,z);
    }
  }
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

function ChairPart({ part, positions, fabric }) {
  const mesh = useRef(null);
  const geometry = useMemo(() => createChairGeometry(part),[part]);
  useEffect(() => () => geometry.dispose(),[geometry]);

  useLayoutEffect(() => {
    const instance = mesh.current;
    const transform = new Object3D();
    positions.forEach(({ x, y, z }, index) => {
      transform.position.set(x+part.offset[0]*chairScale[0],y+part.offset[1]*chairScale[1],z+part.offset[2]*chairScale[2]);
      transform.scale.set(...chairScale);
      transform.rotation.x = part.tilt || 0;
      transform.updateMatrix();
      instance.setMatrixAt(index, transform.matrix);
    });
    instance.instanceMatrix.needsUpdate = true;
    instance.computeBoundingSphere();
  }, [part, positions]);

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, positions.length]}>
      <meshStandardMaterial color={colors[part.finish]} map={part.finish === "fabric" ? fabric : null}
        bumpMap={part.finish === "fabric" ? fabric : null} bumpScale={.018}
        roughness={part.finish === "fabric" ? .94 : .65} metalness={part.finish === "frame" ? .09 : 0} />
    </instancedMesh>
  );
}

export default function ChairInstances({ positions }) {
  const fabric = useMemo(() => upholsteryTexture(),[]);
  useEffect(() => () => fabric.dispose(),[fabric]);
  return parts.map(part => <ChairPart key={part.name} part={part} positions={positions} fabric={fabric} />);
}

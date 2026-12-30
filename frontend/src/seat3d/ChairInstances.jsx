import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, CylinderGeometry, Object3D } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const colors = {
  available: new Color("#862e32"),
  selected: new Color("#f1b85c"),
  unavailable: new Color("#36383f"),
  frame: new Color("#18191c"),
  trim: new Color("#222328"),
};

// Every part is one instanced mesh for the entire hall. Ordinary cinema chairs
// have upholstered backs and cushions, armrests, cup holders and pedestal feet.
const parts = [
  { name:"pedestal", size:[.42,.29,.44], offset:[0,.145,0], radius:.065, finish:"frame" },
  { name:"base", size:[.66,.11,.67], offset:[0,.30,-.04], radius:.04, finish:"frame" },
  { name:"cushion", size:[.66,.19,.65], offset:[0,.41,-.065], radius:.085, finish:"fabric" },
  { name:"back shell", size:[.68,.73,.19], offset:[0,.79,.27], radius:.06, finish:"frame", tilt:-.08 },
  { name:"back upholstery", size:[.62,.66,.155], offset:[0,.79,.17], radius:.075, finish:"fabric", tilt:-.08 },
  { name:"rear upholstery", size:[.60,.60,.08], offset:[0,.77,.37], radius:.034, finish:"fabric", tilt:-.08 },
  { name:"headrest", size:[.63,.23,.19], offset:[0,1.075,.245], radius:.075, finish:"fabric", tilt:-.08 },
  { name:"left support", size:[.09,.44,.18], offset:[-.355,.34,.07], radius:.025, finish:"frame" },
  { name:"right support", size:[.09,.44,.18], offset:[.355,.34,.07], radius:.025, finish:"frame" },
  { name:"left armrest", size:[.15,.11,.63], offset:[-.355,.57,-.035], radius:.045, finish:"trim" },
  { name:"right armrest", size:[.15,.11,.63], offset:[.355,.57,-.035], radius:.045, finish:"trim" },
  { name:"cup holder", size:[.059,.014,.059], offset:[.355,.632,-.28], finish:"frame", round:true },
];

function ChairPart({ part, positions, selected }) {
  const mesh = useRef(null);
  // Fixed dimensions make the repeated geometry compact and keep the model fast.
  const geometry = useMemo(() => part.round
    ? new CylinderGeometry(part.size[0],part.size[0],part.size[1],12)
    : new RoundedBoxGeometry(...part.size,1,part.radius),[part]);

  useLayoutEffect(() => {
    const instance = mesh.current;
    const transform = new Object3D();
    positions.forEach(({ x, y, z }, index) => {
      transform.position.set(x+part.offset[0], y+part.offset[1], z+part.offset[2]);
      transform.rotation.x = part.tilt || 0;
      transform.updateMatrix();
      instance.setMatrixAt(index, transform.matrix);
    });
    instance.instanceMatrix.needsUpdate = true;
    instance.computeBoundingSphere();
  }, [part, positions]);

  useLayoutEffect(() => {
    if (part.finish !== "fabric") return;
    const instance = mesh.current;
    positions.forEach(({seat},index) => {
      const state = !seat.available ? "unavailable" : selected.has(seat.id) ? "selected" : "available";
      instance.setColorAt(index,colors[state]);
    });
    if (instance.instanceColor) instance.instanceColor.needsUpdate = true;
  }, [part.finish, positions, selected]);

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, positions.length]}>
      <meshStandardMaterial color={part.finish === "fabric" ? "white" : colors[part.finish]}
        roughness={part.finish === "fabric" ? .91 : .62} metalness={part.finish === "frame" ? .15 : 0} />
    </instancedMesh>
  );
}

// Picking uses one low-poly instance per seat rather than raycasting the
// upholstered geometry and every armrest individually.
function SeatHitTargets({ positions, onSeat, onHover, selectable }) {
  const mesh = useRef(null);
  useLayoutEffect(() => {
    const transform = new Object3D();
    positions.forEach(({x,y,z},index) => {
      transform.position.set(x,y+.59,z);
      transform.updateMatrix();
      mesh.current.setMatrixAt(index,transform.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  },[positions]);

  const seatAt = event => positions[event.instanceId]?.seat;
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, positions.length]}
      onClick={event => {
        if (!selectable || event.delta > 5) return;
        event.stopPropagation();
        const seat = seatAt(event);
        if (seat) onSeat(seat);
      }}
      onPointerMove={event => {
        if (!selectable) return;
        event.stopPropagation();
        onHover(seatAt(event)?.id ?? "");
      }}
      onPointerOut={() => onHover("")}>
      <boxGeometry args={[.85,1.18,.75]} />
      <meshBasicMaterial visible={false} />
    </instancedMesh>
  );
}

export default function ChairInstances({ positions, selectedIds, onSeat, onHover, selectable }) {
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  return <>
    {parts.map(part => <ChairPart key={part.name} part={part} positions={positions} selected={selected} />)}
    <SeatHitTargets positions={positions} onSeat={onSeat} onHover={onHover} selectable={selectable} />
  </>;
}

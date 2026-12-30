import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { ACESFilmicToneMapping } from "three";
import ChairInstances from "./ChairInstances";
import AuditoriumRoom from "./AuditoriumRoom";
import AuditoriumBoundary from "./AuditoriumBoundary";
import { createAuditoriumLayout } from "./auditoriumLayout";
import { attachSeatedLook, seatedCameraPose, setCameraFov } from "./seatCamera";

function SeatCamera({ layout, position, onVisible, onReady, onUnavailable }) {
  const { camera, size, gl, invalidate } = useThree();
  const ready = useRef(false);
  const aspect = size.width/Math.max(1,size.height);
  useEffect(() => {
    const element = gl.domElement;
    element.setAttribute("tabindex","0");
    element.setAttribute("aria-label","Seat perspective. Use arrow keys or drag to look around.");
    const pose = seatedCameraPose(layout,position,aspect);
    setCameraFov(camera,pose.fov);
    let detach;
    let frame;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = !ready.current && !reducedMotion;
    const start = [pose.eye[0],pose.eye[1]+.78,pose.eye[2]+.88];
    const moveCamera = progress => {
      const ease = 1-Math.pow(1-progress,3);
      camera.position.set(...pose.eye.map((value,index) => animate ? start[index]+(value-start[index])*ease : value));
      camera.lookAt(...pose.target);
      invalidate();
    };
    const finish = () => {
      moveCamera(1);
      detach = attachSeatedLook(element,camera,pose,invalidate);
      frame = requestAnimationFrame(() => {
        if (!ready.current) {
          ready.current = true;
          onReady();
        }
      });
    };
    if (animate) {
      moveCamera(0);
      let startTime;
      const step = time => {
        if (startTime === undefined) {
          startTime = time;
          onVisible();
        }
        const progress = Math.min(1,(time-startTime)/620);
        moveCamera(progress);
        if (progress<1) frame=requestAnimationFrame(step);
        else finish();
      };
      frame = requestAnimationFrame(step);
    } else {
      onVisible();
      finish();
    }
    return () => {
      cancelAnimationFrame(frame);
      detach?.();
    };
  }, [aspect,camera,gl,invalidate,layout,onReady,onVisible,position]);

  useEffect(() => {
    const element = gl.domElement;
    const lost = event => {
      event.preventDefault();
      onUnavailable();
    };
    element.addEventListener("webglcontextlost",lost);
    return () => element.removeEventListener("webglcontextlost",lost);
  }, [gl,onUnavailable]);
  return null;
}

export default function SeatAuditorium3D({ seats, seatId }) {
  const [ready,setReady] = useState(false);
  const [visible,setVisible] = useState(false);
  const [error,setError] = useState(false);
  const layout = useMemo(() => createAuditoriumLayout(seats),[seats]);
  const position = layout.positions.find(item => item.seat.id===seatId);
  const onReady = useCallback(() => setReady(true),[]);
  const onVisible = useCallback(() => setVisible(true),[]);
  const onUnavailable = useCallback(() => setError(true),[]);
  if (!position) return <p role="alert">Seat view unavailable.</p>;

  return (
    <div className="seat-preview-scene" data-ready={ready && !error} data-visible={visible && !error}>
      {!error && (
        <AuditoriumBoundary onUnavailable={onUnavailable}>
          <Canvas frameloop="demand" dpr={[1,1.5]} camera={{position:[0,1.26,2],fov:64,near:.05,far:200}}
            gl={{antialias:true,toneMapping:ACESFilmicToneMapping,powerPreference:"high-performance"}}
            fallback={<p className="seat-preview-unavailable" role="alert">3D preview unavailable.</p>}>
            <color attach="background" args={["#141217"]} />
            <ambientLight intensity={.52} />
            <hemisphereLight args={["#e3d9cc","#302637",1.06]} />
            <directionalLight color="#f4ddd0" intensity={1.85} position={[-layout.width*.28,layout.depth*.60,layout.depth*.48]} />
            <directionalLight color="#a9b9d3" intensity={.85} position={[layout.width*.45,layout.depth*.25,layout.screenZ]} />
            <AuditoriumRoom layout={layout} />
            <ChairInstances positions={layout.positions} />
            <SeatCamera layout={layout} position={position} onVisible={onVisible} onReady={onReady} onUnavailable={onUnavailable} />
          </Canvas>
        </AuditoriumBoundary>
      )}
      {error && <p className="seat-preview-unavailable" role="alert">3D preview unavailable.</p>}
      {!visible && !error && <p className="seat-preview-loading" role="status">Loading seat view…</p>}
    </div>
  );
}

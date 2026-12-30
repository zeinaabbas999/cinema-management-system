import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { ACESFilmicToneMapping, TOUCH } from "three";
import ChairInstances from "./ChairInstances";
import AuditoriumRoom from "./AuditoriumRoom";
import AuditoriumBoundary from "./AuditoriumBoundary";
import { createAuditoriumLayout, seatLabel, seatState } from "./auditoriumLayout";
import { attachSeatedLook, seatedCameraPose, setCameraFov } from "./seatCamera";

function ControlIcon({ type }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {type === "view" && <><path d="M2 12c2.5-4.5 5.8-7 10-7s7.5 2.5 10 7c-2.5 4.5-5.8 7-10 7s-7.5-2.5-10-7Z" /><circle cx="12" cy="12" r="3" /></>}
      {type === "reset" && <><path d="M4 10a8 8 0 1 1 1.8 7.1M4 4v6h6" /></>}
      {type === "deselect" && <path d="m6 6 12 12M18 6 6 18" />}
    </svg>
  );
}

function CameraRig({ layout, perspective, resetVersion, onReady, onUnavailable }) {
  const controls = useRef(null);
  const { camera, size, gl, invalidate } = useThree();
  const ready = useRef(false);
  const aspect = size.width / Math.max(1,size.height);
  useEffect(() => {
    const element = gl.domElement;
    element.setAttribute("tabindex","0");
    let detachNavigation;
    if (perspective) {
      const pose = seatedCameraPose(layout,perspective,aspect);
      camera.position.set(...pose.eye);
      setCameraFov(camera,pose.fov);
      camera.lookAt(...pose.target);
      if (controls.current) {
        controls.current.target.set(...pose.target);
      }
      detachNavigation = attachSeatedLook(element,camera,pose,invalidate);
    } else {
      const distance = Math.max(layout.width,layout.depth)*Math.max(1.20,1.36/aspect);
      camera.position.set(distance*.13,distance*.54,distance*.88);
      setCameraFov(camera,46);
      camera.lookAt(0,layout.rows.length*.12,-layout.depth*.05);
      if (controls.current) {
        const navigation = controls.current;
        navigation.target.set(0,layout.rows.length*.12,-layout.depth*.05);
        navigation.update();
        navigation.listenToKeyEvents(element);
        detachNavigation = () => navigation.stopListenToKeyEvents();
      }
    }
    camera.updateProjectionMatrix();
    invalidate();
    const frame = requestAnimationFrame(() => {
      if (!ready.current) {
        ready.current = true;
        onReady();
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      detachNavigation?.();
    };
  }, [aspect, camera, gl, invalidate, layout, onReady, perspective, resetVersion]);
  useEffect(() => {
    const element = gl.domElement;
    const lost = event => {
      event.preventDefault();
      onUnavailable();
    };
    element.addEventListener("webglcontextlost",lost);
    return () => element.removeEventListener("webglcontextlost",lost);
  }, [gl, onUnavailable]);
  return (
    <OrbitControls ref={controls} enabled={!perspective} makeDefault enablePan
      screenSpacePanning touches={{ONE:TOUCH.ROTATE,TWO:TOUCH.DOLLY_PAN}}
      enableDamping={false} minAzimuthAngle={-Math.PI*.42} maxAzimuthAngle={Math.PI*.42}
      minPolarAngle={.22} maxPolarAngle={Math.PI*.48} minDistance={3}
      maxDistance={Math.max(layout.width,layout.depth)*3.1} rotateSpeed={.70} zoomSpeed={.8} />
  );
}

export default function SeatAuditorium3D({ seats, selectedIds, onSelect, disabled }) {
  const [activeId, setActiveId] = useState("");
  const [hoveredId, setHoveredId] = useState("");
  const [perspectiveId, setPerspectiveId] = useState("");
  const [resetVersion, setResetVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const layout = useMemo(() => createAuditoriumLayout(seats), [seats]);
  const viewed = layout.positions.find(position => position.seat.id === perspectiveId);
  const active = seats.find(seat => seat.id === activeId && selectedIds.includes(seat.id)) ||
    seats.find(seat => seat.id === selectedIds.at(-1));
  const hovered = seats.find(seat => seat.id === hoveredId);
  const onReady = useCallback(() => setReady(true), []);
  const onUnavailable = useCallback(() => setError(true), []);

  function chooseSeat(seat) {
    if (!ready || disabled || !seat.available || viewed) return;
    setActiveId(seat.id);
    onSelect(seat);
  }

  function resetView() {
    setPerspectiveId("");
    setResetVersion(version => version+1);
  }

  function deselectSeat() {
    if (!active?.available || disabled) return;
    onSelect(active);
    setActiveId("");
    if (perspectiveId === active.id) resetView();
  }

  return (
    <div className="auditorium-3d" aria-label="3D auditorium" data-ready={ready && !error}>
      <div className="auditorium-3d-viewport">
        {!error && (
          <AuditoriumBoundary onUnavailable={onUnavailable}>
            <Canvas aria-label="Interactive three-dimensional auditorium" role="img" frameloop="demand"
              dpr={[1,1.5]} camera={{position:[0,10,16],fov:46,near:.05,far:200}}
              gl={{antialias:true,toneMapping:ACESFilmicToneMapping,powerPreference:"high-performance"}}
              fallback={<p className="auditorium-3d-unavailable" role="alert">3D unavailable. Select the 2D seat map.</p>}>
              <color attach="background" args={["#141217"]} />
              <ambientLight intensity={.85} />
              <hemisphereLight args={["#e3d9cc","#302637",1.5]} />
              <directionalLight color="#f4ddd0" intensity={2.4} position={[-layout.width*.28,layout.depth*.60,layout.depth*.48]} />
              <directionalLight color="#98a5c2" intensity={1.1} position={[layout.width*.45,layout.depth*.25,layout.screenZ]} />
              <AuditoriumRoom layout={layout} screenView={Boolean(viewed)} />
              <ChairInstances positions={layout.positions} selectedIds={selectedIds} onSeat={chooseSeat}
                onHover={setHoveredId} selectable={!viewed} />
              <CameraRig layout={layout} perspective={viewed} resetVersion={resetVersion} onReady={onReady} onUnavailable={onUnavailable} />
            </Canvas>
          </AuditoriumBoundary>
        )}
        {error && <p className="auditorium-3d-unavailable" role="alert">3D unavailable. Select the 2D seat map.</p>}
        {ready && !error && (
          <div className="auditorium-3d-caption" aria-live="polite">
            {viewed ? `Seat ${seatLabel(viewed.seat)} · Screen view` : hovered ?
              `Seat ${seatLabel(hovered)} · ${seatState(hovered,selectedIds)}` :
              active ? `Seat ${seatLabel(active)} · Selected` : "Screen"}
          </div>
        )}
      </div>
      <div className="auditorium-3d-toolbar">
        <div className="auditorium-3d-actions">
          <button type="button" className="auditorium-primary" aria-pressed={Boolean(viewed)}
            disabled={!ready || error || !active} onClick={() => setPerspectiveId(active.id)}>
            <ControlIcon type="view" />View from seat
          </button>
          <button type="button" className="auditorium-secondary" disabled={!ready || error} onClick={resetView}>
            <ControlIcon type="reset" />Reset view
          </button>
          <button type="button" className="auditorium-secondary auditorium-deselect"
            disabled={!active?.available || disabled} onClick={deselectSeat}>
            <ControlIcon type="deselect" />Deselect seat{active ? ` ${seatLabel(active)}` : ""}
          </button>
        </div>
        <ul className="seat-legend auditorium-3d-legend" aria-label="3D seat legend">
          <li><span data-color="available" aria-hidden="true" />Available</li>
          <li><span data-color="selected" aria-hidden="true" />Selected</li>
          <li><span data-color="unavailable" aria-hidden="true" />Unavailable</li>
        </ul>
      </div>
    </div>
  );
}

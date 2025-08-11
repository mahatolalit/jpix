import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import axios from "axios";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGLTF, useAnimations } from "@react-three/drei";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

function useRealtimeAudioChat() {
  const pcRef = useRef(null);
  const audioElRef = useRef(null);
  const [state, setState] = useState("idle"); // idle | connecting | connected | missing_key | error
  const [error, setError] = useState("");

  const cleanup = () => {
    try {
      if (pcRef.current) pcRef.current.close();
    } catch (_) {}
    pcRef.current = null;
    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
    }
  };

  useEffect(() => () => cleanup(), []);

  const init = async () => {
    setError("");
    setState("connecting");
    try {
      const tokenResponse = await fetch(`${API}/realtime/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      if (!tokenResponse.ok) {
        const info = await tokenResponse.json().catch(() => ({}));
        if (info?.error === "OPENAI_API_KEY missing") {
          setState("missing_key");
          setError(info?.detail || "OPENAI_API_KEY missing on backend");
          return;
        }
        throw new Error(info?.detail || `Backend responded ${tokenResponse.status}`);
      }

      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      audioElRef.current = audioEl;
      document.body.appendChild(audioEl);
      pc.ontrack = (event) => {
        audioEl.srcObject = event.streams[0];
      };

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      pc.createDataChannel("oai-events");

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const negotiateResp = await fetch(`${API}/realtime/negotiate`, {
        method: "POST",
        headers: { "Content-Type": "application/sdp" },
        body: offer.sdp,
      });

      if (!negotiateResp.ok) {
        const info = await negotiateResp.json().catch(() => ({}));
        if (info?.error === "OPENAI_API_KEY missing") {
          setState("missing_key");
          setError(info?.detail || "OPENAI_API_KEY missing on backend");
          cleanup();
          return;
        }
        throw new Error(info?.detail || `Negotiate failed ${negotiateResp.status}`);
      }

      const { sdp: answerSdp } = await negotiateResp.json();
      const answer = { type: "answer", sdp: answerSdp };
      await pc.setRemoteDescription(answer);
      setState("connected");
    } catch (err) {
      console.error("Realtime init failed", err);
      setError(err?.message || String(err));
      setState("error");
      cleanup();
    }
  };

  const disconnect = () => {
    cleanup();
    setState("idle");
  };

  return { init, disconnect, state, error };
}

// Theme presets for stage/spotlight variants
const THEMES = {
  studio: {
    label: "Studio",
    bg: "#0e1726",
    fog: { start: 9, end: 26 },
    ground: "#0e1726",
    lights: {
      hemi: 0.9,
      ambient: 0.65,
      spot: { color: "#ffffff", intensity: 1.6, position: [2.5, 5, 4] },
      key: { color: "#a78bfa", intensity: 0.7, position: [-4, 3, -2] },
      fill: { color: "#7dd3fc", intensity: 0.8, position: [-3, 1.5, 2] },
    },
  },
  cyber: {
    label: "Cyber Blue",
    bg: "#05121f",
    fog: { start: 7, end: 20 },
    ground: "#081626",
    lights: {
      hemi: 0.7,
      ambient: 0.5,
      spot: { color: "#39ff14", intensity: 1.4, position: [1.8, 4.8, 3.6] },
      key: { color: "#00f0ff", intensity: 0.9, position: [-4, 2.6, -1.5] },
      fill: { color: "#7c3aed", intensity: 0.7, position: [-3.2, 1.2, 2] },
    },
  },
  warm: {
    label: "Warm Spotlight",
    bg: "#120b0b",
    fog: { start: 8, end: 22 },
    ground: "#1b0f0f",
    lights: {
      hemi: 0.85,
      ambient: 0.55,
      spot: { color: "#fde68a", intensity: 1.5, position: [2.4, 5.2, 3.5] },
      key: { color: "#f59e0b", intensity: 0.8, position: [-4, 3, -2] },
      fill: { color: "#ef4444", intensity: 0.6, position: [-3, 1.5, 2] },
    },
  },
};

function Stage({ themeKey = "studio", perfLow = false, children }) {
  const t = THEMES[themeKey] || THEMES.studio;
  const spotIntensity = perfLow ? t.lights.spot.intensity * 0.8 : t.lights.spot.intensity;
  const keyIntensity = perfLow ? t.lights.key.intensity * 0.8 : t.lights.key.intensity;
  const fillIntensity = perfLow ? t.lights.fill.intensity * 0.8 : t.lights.fill.intensity;

  return (
    <>
      <color attach="background" args={[t.bg]} />
      <fog attach="fog" args={[t.bg, t.fog.start, t.fog.end]} />
      {children}
      <hemisphereLight intensity={perfLow ? t.lights.hemi * 0.8 : t.lights.hemi} groundColor={t.ground} />
      <ambientLight intensity={perfLow ? t.lights.ambient * 0.8 : t.lights.ambient} />
      <spotLight
        position={t.lights.spot.position}
        angle={0.6}
        penumbra={0.6}
        intensity={spotIntensity}
        color={t.lights.spot.color}
        castShadow={!perfLow}
        shadow-bias={-0.0001}
      />
      <directionalLight position={t.lights.key.position} intensity={keyIntensity} color={t.lights.key.color} castShadow={!perfLow} />
      <pointLight position={t.lights.fill.position} intensity={fillIntensity} color={t.lights.fill.color} />
    </>
  );
}

function Robot3D({ speaking, perfLow, themeKey }) {
  const group = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const head = useRef();
  const mouth = useRef();
  const chest = useRef();
  const hips = useRef();
  const leftLeg = useRef();
  const rightLeg = useRef();
  const leftEye = useRef();
  const rightEye = useRef();
  const leftFoot = useRef();
  const rightFoot = useRef();

  const themeMouthColor = useMemo(() => {
    if (themeKey === "cyber") return "#00e5ff";
    if (themeKey === "warm") return "#f59e0b";
    return "#38bdf8";
  }, [themeKey]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const perfMul = perfLow ? 0.8 : 1.0;
    const amp = (speaking ? 1.0 : 0.35) * perfMul;
    const speed = (speaking ? 2.4 : 1.1) * perfMul;

    if (group.current) {
      group.current.rotation.y = Math.sin(t * 0.22 * perfMul) * 0.24;
      group.current.position.y = Math.sin(t * 1.1 * perfMul) * 0.05 + 0.05;
    }
    if (hips.current) {
      hips.current.rotation.y = Math.sin(t * 0.9 * perfMul) * 0.1;
      hips.current.position.x = Math.sin(t * 0.9 * perfMul) * 0.05;
    }
    if (leftArm.current) {
      leftArm.current.rotation.z = Math.sin(t * speed) * amp * 0.65 - 0.1;
      leftArm.current.rotation.x = Math.cos(t * speed * 0.6) * amp * 0.25;
    }
    if (rightArm.current) {
      rightArm.current.rotation.z = -Math.sin(t * speed + Math.PI / 2) * amp * 0.65 + 0.1;
      rightArm.current.rotation.x = Math.cos(t * speed * 0.6 + 0.6) * amp * 0.25;
    }
    if (head.current) {
      head.current.rotation.x = Math.sin(t * (0.95 + (speaking ? 0.6 : 0)) * perfMul) * 0.17;
      head.current.rotation.z = Math.sin(t * 0.7 * perfMul) * 0.07;
    }
    if (chest.current) {
      const breathe = 1 + Math.sin(t * 1.15 * perfMul) * 0.03;
      chest.current.scale.set(1, breathe, 1);
    }
    if (mouth.current) {
      const open = speaking ? 0.36 + (Math.sin(t * 18 * perfMul) * 0.3 + 0.3) : 0.1;
      mouth.current.scale.y = open;
      mouth.current.material.emissiveIntensity = speaking ? (perfLow ? 0.9 : 1.25) : 0.25;
    }
    const legAmp = (speaking ? 0.18 : 0.06) * perfMul;
    if (leftLeg.current) leftLeg.current.rotation.x = Math.sin(t * 1.6 * perfMul) * legAmp;
    if (rightLeg.current) rightLeg.current.rotation.x = -Math.sin(t * 1.6 * perfMul) * legAmp;
    if (leftFoot.current) leftFoot.current.rotation.x = Math.max(0, -Math.sin(t * 3 * perfMul)) * 0.25;
    if (rightFoot.current) rightFoot.current.rotation.x = Math.max(0, Math.sin(t * 3 * perfMul)) * 0.25;
    const blinkPhase = (Math.sin(t * 2.1 * perfMul) + 1) / 2;
    const blink = blinkPhase > 0.96 ? 0.12 : 1;
    if (leftEye.current) leftEye.current.scale.y = blink;
    if (rightEye.current) rightEye.current.scale.y = blink;
  });

  return (
    <group ref={group} position={[0, 0, 0]} scale={[1.05, 1.05, 1.05]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.01, 0]}>
        <circleGeometry args={[3.2, 64]} />
        <meshStandardMaterial color="#121a2d" />
      </mesh>

      <group ref={hips}>
        <mesh position={[0, 0.6, 0]} castShadow={!perfLow}>
          <boxGeometry args={[0.68, 0.28, 0.44]} />
          <meshStandardMaterial color="#23324b" metalness={0.25} roughness={0.55} />
        </mesh>

        <mesh ref={chest} position={[0, 1.2, 0]} castShadow={!perfLow}>
          <boxGeometry args={[0.95, 1.25, 0.52]} />
          <meshStandardMaterial color="#2c3a55" metalness={0.25} roughness={0.45} />
        </mesh>

        <group ref={head} position={[0, 2.0, 0]}>
          <mesh castShadow={!perfLow}>
            <sphereGeometry args={[0.38, 24, 24]} />
            <meshStandardMaterial color="#1b263a" metalness={0.2} roughness={0.55} />
          </mesh>
          <mesh ref={leftEye} position={[-0.13, 0.02, 0.33]}>
            <sphereGeometry args={[0.042, 16, 16]} />
            <meshStandardMaterial color="#67e8f9" emissive="#22d3ee" emissiveIntensity={1.6} />
          </mesh>
          <mesh ref={rightEye} position={[0.13, 0.02, 0.33]}>
            <sphereGeometry args={[0.042, 16, 16]} />
            <meshStandardMaterial color="#67e8f9" emissive="#22d3ee" emissiveIntensity={1.6} />
          </mesh>
          <mesh ref={mouth} position={[0, -0.12, 0.35]}>
            <boxGeometry args={[0.2, 0.06, 0.02]} />
            <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0.4} />
          </mesh>
        </group>

        <group ref={leftArm} position={[-0.63, 1.4, 0]}>
          <mesh castShadow={!perfLow}>
            <boxGeometry args={[0.18, 0.18, 0.18]} />
            <meshStandardMaterial color="#1b263a" />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow={!perfLow} position={[0, -0.05, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 0.6, 16]} />
            <meshStandardMaterial color="#22304a" metalness={0.25} roughness={0.5} />
          </mesh>
          <mesh position={[0.38, -0.02, 0]} castShadow={!perfLow}>
            <sphereGeometry args={[0.11, 16, 16]} />
            <meshStandardMaterial color="#f472b6" metalness={0.1} roughness={0.4} />
          </mesh>
        </group>

        <group ref={rightArm} position={[0.63, 1.4, 0]}>
          <mesh castShadow={!perfLow}>
            <boxGeometry args={[0.18, 0.18, 0.18]} />
            <meshStandardMaterial color="#1b263a" />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow={!perfLow} position={[0, -0.05, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 0.6, 16]} />
            <meshStandardMaterial color="#22304a" metalness={0.25} roughness={0.5} />
          </mesh>
          <mesh position={[-0.38, -0.02, 0]} castShadow={!perfLow}>
            <sphereGeometry args={[0.11, 16, 16]} />
            <meshStandardMaterial color="#f472b6" metalness={0.1} roughness={0.4} />
          </mesh>
        </group>

        <group ref={leftLeg} position={[-0.22, 0.4, 0]}>
          <mesh castShadow={!perfLow}>
            <cylinderGeometry args={[0.09, 0.09, 0.85, 16]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
          <group ref={leftFoot} position={[0, -0.5, 0.17]}>
            <mesh castShadow={!perfLow}>
              <boxGeometry args={[0.24, 0.1, 0.36]} />
              <meshStandardMaterial color="#0f172a" />
            </mesh>
          </group>
        </group>
        <group ref={rightLeg} position={[0.22, 0.4, 0]}>
          <mesh castShadow={!perfLow}>
            <cylinderGeometry args={[0.09, 0.09, 0.85, 16]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
          <group ref={rightFoot} position={[0, -0.5, 0.17]}>
            <mesh castShadow={!perfLow}>
              <boxGeometry args={[0.24, 0.1, 0.36]} />
              <meshStandardMaterial color="#0f172a" />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

// 4th enhancement: GLTF humanoid rig with skeletal animations
function useGLBAvailable(url) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    fetch(url, { method: "HEAD" })
      .then((res) => {
        if (!mounted) return;
        setReady(res.ok);
      })
      .catch(() => mounted && setReady(false));
    return () => (mounted = false);
  }, [url]);
  return ready;
}

function HumanoidRig({ url = "/robot.glb", speaking }) {
  const { scene, animations } = useGLTF(url);
  const group = useRef();
  const { actions, mixer } = useAnimations(animations, group);

  useEffect(() => {
    // Play Idle animation if available, otherwise first clip
    const idle = actions?.["Idle"] || (actions && Object.values(actions)[0]);
    if (idle) idle.play();
    return () => mixer && mixer.stopAllAction();
  }, [actions, mixer]);

  useFrame(({ clock }) => {
    if (!mixer) return;
    mixer.update(0.016);
    // Optionally: modulate a head bone or a material emissive based on speaking
    // This is asset-specific; left generic for now
  });

  return <primitive ref={group} object={scene} position={[0, 0, 0]} />;
}

function App() {
  const { init, disconnect, state, error } = useRealtimeAudioChat();

  // UX state: theme + performance
  const [themeKey, setThemeKey] = useState("studio");
  const [perfMode, setPerfMode] = useState("auto"); // auto | high | low

  const perfLow = useMemo(() => {
    if (perfMode === "low") return true;
    if (perfMode === "high") return false;
    const mem = (navigator && navigator.deviceMemory) || 4;
    const cores = (navigator && navigator.hardwareConcurrency) || 4;
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    return mem <= 4 || cores <= 4 || dpr > 2.5;
  }, [perfMode]);

  useEffect(() => {
    axios.get(`${API}/`).catch(() => {});
  }, []);

  const cta = useMemo(() => {
    if (state === "connected") return { label: "Disconnect", action: disconnect };
    if (state === "connecting") return { label: "Connecting...", action: null };
    return { label: "Start Voice Chat", action: init };
  }, [state, init, disconnect]);

  const hasRig = useGLBAvailable("/robot.glb");

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 to-slate-900 text-white">
      <div className="max-w-6xl mx-auto px-6 py-10">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Humanoid Voice Bot</h1>
          <a className="text-sky-400 hover:text-sky-300 transition" href="https://emergent.sh" target="_blank" rel="noreferrer">
            emergent.sh
          </a>
        </header>

        {/* Controls Bar */}
        <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Theme</span>
            <select
              value={themeKey}
              onChange={(e) => setThemeKey(e.target.value)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 focus:outline-none"
            >
              {Object.entries(THEMES).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Performance</span>
            <select
              value={perfMode}
              onChange={(e) => setPerfMode(e.target.value)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 focus:outline-none"
            >
              <option value="auto">Auto</option>
              <option value="high">High</option>
              <option value="low">Low</option>
            </select>
            <span className="text-slate-500">({perfLow ? "Low" : "High"} active)</span>
          </div>
        </div>

        <main className="mt-8 grid lg:grid-cols-2 gap-10 items-center">
          <section>
            <h2 className="text-4xl font-bold leading-tight">Talk to your 3D robot in real time</h2>
            <p className="mt-4 text-slate-300">
              Click the button to start a live conversation. The robot performs full 3D gestures while it speaks.
            </p>

            <div className="mt-6 flex items-center gap-3">
              <button
                disabled={state === "connecting"}
                onClick={cta.action || undefined}
                className={`px-5 py-3 rounded-md font-medium shadow-lg transition ${
                  state === "connected" ? "bg-rose-500 hover:bg-rose-600" : "bg-sky-500 hover:bg-sky-600"
                } ${state === "connecting" ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                {cta.label}
              </button>
              <span className="text-sm text-slate-400">
                Status: <strong className="text-slate-200">{state}</strong>
              </span>
            </div>

            {error && (
              <div className="mt-4 text-amber-300 bg-amber-950/30 border border-amber-800 rounded p-3">{error}</div>
            )}

            {state === "missing_key" && (
              <ul className="mt-4 text-slate-300 text-sm list-disc pl-5 space-y-1">
                <li>Add OPENAI_API_KEY to backend/.env</li>
                <li>Run: sudo supervisorctl restart backend</li>
                <li>Then click Start Voice Chat again</li>
              </ul>
            )}

            <footer className="mt-10 text-xs text-slate-500">Backend: {API}</footer>
          </section>

          <section className="h-[520px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950/40">
            <Canvas
              shadows={!perfLow}
              dpr={perfLow ? [0.75, 1] : [1, 2]}
              camera={{ position: [0, 1.8, 5.2], fov: perfLow ? 42 : 40 }}
              gl={{
                toneMapping: THREE.ACESFilmicToneMapping,
                outputColorSpace: THREE.SRGBColorSpace,
                antialias: !perfLow,
                powerPreference: perfLow ? "low-power" : "high-performance",
              }}
            >
              <Stage themeKey={themeKey} perfLow={perfLow}>
                <Suspense fallback={
                  <group>
                    <Robot3D speaking={state === "connecting" || state === "connected"} perfLow={perfLow} themeKey={themeKey} />
                  </group>
                }>
                  {hasRig ? (
                    <HumanoidRig url="/robot.glb" speaking={state === "connecting" || state === "connected"} />
                  ) : (
                    <Robot3D speaking={state === "connecting" || state === "connected"} perfLow={perfLow} themeKey={themeKey} />
                  )}
                </Suspense>
              </Stage>
            </Canvas>
            {!hasRig && (
              <div className="text-xs text-slate-500 p-3 border-t border-slate-800 bg-slate-950/60">
                Tip: add a GLB humanoid file at public/robot.glb to use a rigged model with skeletal animations.
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
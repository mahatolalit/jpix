import React, { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import axios from "axios";
import { Canvas, useFrame } from "@react-three/fiber";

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

function Robot3D({ speaking }) {
  const group = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const head = useRef();
  const mouth = useRef();
  const chest = useRef();

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const amp = speaking ? 0.9 : 0.35;
    const speed = speaking ? 2.2 : 1.2;

    // Idle orbit of the whole robot
    if (group.current) {
      group.current.rotation.y = Math.sin(t * 0.2) * 0.2;
      group.current.position.y = Math.sin(t * 0.8) * 0.05 + 0.05;
    }

    // Arms wave animation
    if (leftArm.current) {
      leftArm.current.rotation.z = Math.sin(t * speed) * amp * 0.6 - 0.2;
      leftArm.current.rotation.x = Math.cos(t * speed * 0.7) * amp * 0.2;
    }
    if (rightArm.current) {
      rightArm.current.rotation.z = -Math.sin(t * speed + Math.PI / 2) * amp * 0.6 + 0.2;
      rightArm.current.rotation.x = Math.cos(t * speed * 0.7 + 0.6) * amp * 0.2;
    }

    // Head nod and tilt
    if (head.current) {
      head.current.rotation.x = Math.sin(t * (0.8 + (speaking ? 0.6 : 0))) * 0.15;
      head.current.rotation.z = Math.sin(t * 0.6) * 0.06;
    }

    // Breathing (chest scale)
    if (chest.current) {
      const breathe = 1 + Math.sin(t * 1.1) * 0.02;
      chest.current.scale.set(1, breathe, 1);
    }

    // Mouth talking
    if (mouth.current) {
      const open = speaking ? 0.3 + (Math.sin(t * 18) * 0.25 + 0.25) : 0.08;
      mouth.current.scale.y = open;
      mouth.current.material.emissiveIntensity = speaking ? 1.1 : 0.2;
    }
  });

  return (
    <group ref={group} position={[0, 0.3, 0]}>
      {/* Ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[3.2, 64]} />
        <meshStandardMaterial color="#0b1220" />
      </mesh>

      {/* Body core */}
      <group>
        {/* Chest */}
        <mesh ref={chest} position={[0, 1.1, 0]} castShadow>
          <boxGeometry args={[0.9, 1.2, 0.5]} />
          <meshStandardMaterial color="#1f2937" metalness={0.2} roughness={0.5} />
        </mesh>

        {/* Head */}
        <group ref={head} position={[0, 1.9, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.36, 32, 32]} />
            <meshStandardMaterial color="#111827" metalness={0.15} roughness={0.6} />
          </mesh>
          {/* Eyes */}
          <mesh position={[-0.12, 0.02, 0.31]}>
            <sphereGeometry args={[0.04, 16, 16]} />
            <meshStandardMaterial color="#67e8f9" emissive="#22d3ee" emissiveIntensity={0.8} />
          </mesh>
          <mesh position={[0.12, 0.02, 0.31]}>
            <sphereGeometry args={[0.04, 16, 16]} />
            <meshStandardMaterial color="#67e8f9" emissive="#22d3ee" emissiveIntensity={0.8} />
          </mesh>
          {/* Mouth */}
          <mesh ref={mouth} position={[0, -0.12, 0.33]}>
            <boxGeometry args={[0.18, 0.06, 0.02]} />
            <meshStandardMaterial color="#0ea5e9" emissive="#0ea5e9" emissiveIntensity={0.3} />
          </mesh>
        </group>

        {/* Left Arm */}
        <group ref={leftArm} position={[-0.6, 1.3, 0]}>
          {/* Upper arm */}
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.08, 0.08, 0.6, 16]} />
            <meshStandardMaterial color="#111827" metalness={0.2} roughness={0.5} />
          </mesh>
          {/* Hand */}
          <mesh position={[0.35, 0, 0]} castShadow>
            <sphereGeometry args={[0.11, 16, 16]} />
            <meshStandardMaterial color="#f472b6" metalness={0.1} roughness={0.4} />
          </mesh>
        </group>

        {/* Right Arm */}
        <group ref={rightArm} position={[0.6, 1.3, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.08, 0.08, 0.6, 16]} />
            <meshStandardMaterial color="#111827" metalness={0.2} roughness={0.5} />
          </mesh>
          <mesh position={[-0.35, 0, 0]} castShadow>
            <sphereGeometry args={[0.11, 16, 16]} />
            <meshStandardMaterial color="#f472b6" metalness={0.1} roughness={0.4} />
          </mesh>
        </group>

        {/* Hips */}
        <mesh position={[0, 0.45, 0]} castShadow>
          <boxGeometry args={[0.6, 0.25, 0.4]} />
          <meshStandardMaterial color="#111827" metalness={0.2} roughness={0.6} />
        </mesh>

        {/* Legs */}
        <group position={[-0.2, 0.1, 0]}>
          <mesh rotation={[0, 0, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 0.8, 16]} />
            <meshStandardMaterial color="#1f2937" />
          </mesh>
          <mesh position={[0, -0.45, 0.12]} castShadow>
            <boxGeometry args={[0.22, 0.1, 0.35]} />
            <meshStandardMaterial color="#0f172a" />
          </mesh>
        </group>
        <group position={[0.2, 0.1, 0]}>
          <mesh rotation={[0, 0, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 0.8, 16]} />
            <meshStandardMaterial color="#1f2937" />
          </mesh>
          <mesh position={[0, -0.45, 0.12]} castShadow>
            <boxGeometry args={[0.22, 0.1, 0.35]} />
            <meshStandardMaterial color="#0f172a" />
          </mesh>
        </group>
      </group>

      {/* Lights */}
      <hemisphereLight intensity={0.6} groundColor={"#0b1220"} />
      <directionalLight
        position={[4, 6, 6]}
        intensity={1.2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-4, 2, -2]} intensity={0.3} color="#7dd3fc" />
      <ambientLight intensity={0.2} />
    </group>
  );
}

function App() {
  const { init, disconnect, state, error } = useRealtimeAudioChat();

  useEffect(() => {
    axios.get(`${API}/`).catch(() => {});
  }, []);

  const cta = useMemo(() => {
    if (state === "connected") return { label: "Disconnect", action: disconnect };
    if (state === "connecting") return { label: "Connecting...", action: null };
    return { label: "Start Voice Chat", action: init };
  }, [state, init, disconnect]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 to-slate-900 text-white">
      <div className="max-w-6xl mx-auto px-6 py-10">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Humanoid Voice Bot</h1>
          <a
            className="text-sky-400 hover:text-sky-300 transition"
            href="https://emergent.sh"
            target="_blank"
            rel="noreferrer"
          >
            emergent.sh
          </a>
        </header>

        <main className="mt-10 grid lg:grid-cols-2 gap-10 items-center">
          <section>
            <h2 className="text-4xl font-bold leading-tight">
              Talk to your 3D robot in real time
            </h2>
            <p className="mt-4 text-slate-300">
              Click the button to start a live conversation. The robot performs full 3D gestures while it speaks.
            </p>

            <div className="mt-6 flex items-center gap-3">
              <button
                disabled={state === "connecting"}
                onClick={cta.action || undefined}
                className={`px-5 py-3 rounded-md font-medium shadow-lg transition ${
                  state === "connected"
                    ? "bg-rose-500 hover:bg-rose-600"
                    : "bg-sky-500 hover:bg-sky-600"
                } ${state === "connecting" ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                {cta.label}
              </button>
              <span className="text-sm text-slate-400">
                Status: <strong className="text-slate-200">{state}</strong>
              </span>
            </div>

            {error && (
              <div className="mt-4 text-amber-300 bg-amber-950/30 border border-amber-800 rounded p-3">
                {error}
              </div>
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
            <Canvas shadows camera={{ position: [0, 1.8, 4], fov: 45 }} dpr={[1, 2]}>
              <color attach="background" args={["#0a0f1a"]} />
              <fog attach="fog" args={["#0a0f1a", 6, 18]} />
              <Robot3D speaking={state === "connecting" || state === "connected"} />
            </Canvas>
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
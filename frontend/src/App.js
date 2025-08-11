import React, { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import axios from "axios";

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
      // Session token is optional in some setups; here we just probe the backend readiness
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

      // Create Peer Connection
      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      // Setup audio element for remote stream
      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      audioElRef.current = audioEl;
      document.body.appendChild(audioEl);
      pc.ontrack = (event) => {
        audioEl.srcObject = event.streams[0];
      };

      // Get microphone and add track
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      // Data channel (optional for events)
      pc.createDataChannel("oai-events");

      // Negotiate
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

const Robot = ({ speaking = false }) => {
  return (
    <div className="robot-container">
      <div className="robot">
        <div className="head">
          <div className="eyes">
            <span className="eye left" />
            <span className="eye right" />
          </div>
          <div className={`mouth ${speaking ? "mouth-talk" : ""}`} />
        </div>
        <div className="body" />
        <div className="arm left-arm">
          <div className={`hand ${speaking ? "wave" : ""}`} />
        </div>
        <div className="arm right-arm">
          <div className={`hand ${speaking ? "wave" : ""}`} />
        </div>
      </div>
    </div>
  );
};

function App() {
  const { init, disconnect, state, error } = useRealtimeAudioChat();

  useEffect(() => {
    // Ping basic API to verify routing
    axios.get(`${API}/`).catch(() => {});
  }, []);

  const cta = useMemo(() => {
    if (state === "connected") return { label: "Disconnect", action: disconnect };
    if (state === "connecting") return { label: "Connecting...", action: null };
    return { label: "Start Voice Chat", action: init };
  }, [state, init, disconnect]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 to-slate-900 text-white">
      <div className="max-w-5xl mx-auto px-6 py-10">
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
              Talk to your robot in real time
            </h2>
            <p className="mt-4 text-slate-300">
              Click the button to start a live, low-latency conversation. While speaking, the
              robot will animate simple hand gestures.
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
          </section>

          <section className="flex items-center justify-center">
            <Robot speaking={state === "connecting" || state === "connected"} />
          </section>
        </main>

        <footer className="mt-16 text-xs text-slate-500">
          Backend: {API}
        </footer>
      </div>
    </div>
  );
}

export default App;
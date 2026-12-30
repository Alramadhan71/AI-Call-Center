import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Call, Customer, Line, Stage } from "./types";

export type VoiceState = "idle" | "connecting" | "listening" | "speaking" | "ending";
type Voice = {
  state: VoiceState; muted: boolean; seconds: number; stage: Stage; verified: boolean; attemptsLeft: number | null;
  lines: Line[]; customer: Customer | null; offerSaved: boolean; ended: Call | null; error: string | null;
  level: { current: number };
  start: (dialect: string) => void; end: () => void; transfer: () => void; toggleMute: () => void; reset: () => void;
};
const Context = createContext<Voice | null>(null);
export const useVoice = () => useContext(Context)!;

const blank = {
  stage: "identity" as Stage, verified: false, attemptsLeft: null as number | null, lines: [] as Line[],
  customer: null as Customer | null, offerSaved: false, ended: null as Call | null, error: null as string | null,
};

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toPcm16(input: Float32Array) {
  const view = new DataView(new ArrayBuffer(input.length * 2));
  input.forEach((sample, index) => {
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
  });
  return new Uint8Array(view.buffer);
}

type Session = { stream: MediaStream; input: AudioContext; output: AudioContext; socket: WebSocket; sources: Set<AudioBufferSourceNode>; playUntil: number; failed: boolean; ended: boolean };

// Lives above the pages, so a call keeps going while the user looks elsewhere.
export function VoiceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<VoiceState>("idle");
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [info, setInfo] = useState(blank);
  const session = useRef<Session | null>(null);
  const run = useRef(0);
  const mutedRef = useRef(false);
  const level = useRef(0);
  const running = state !== "idle" && state !== "connecting";

  const patch = (change: Partial<typeof blank>) => setInfo((old) => ({ ...old, ...change }));

  function silence(current: Session) {
    current.sources.forEach((source) => source.stop());
    current.sources.clear();
    current.playUntil = 0;
  }

  function release(current: Session) {
    silence(current);
    current.stream.getTracks().forEach((track) => track.stop());
    if (current.input.state !== "closed") void current.input.close();
    if (current.output.state !== "closed") void current.output.close();
    level.current = 0;
  }

  function play(current: Session, base64: string, mimeType: string) {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
    if (!samples.length || current.output.state === "closed") return;
    const buffer = current.output.createBuffer(1, samples.length, Number(mimeType.match(/rate=(\d+)/)?.[1] ?? 24000));
    buffer.getChannelData(0).set(Float32Array.from(samples, (sample) => sample / 32768));
    const source = current.output.createBufferSource();
    source.buffer = buffer;
    source.connect(current.output.destination);
    const startAt = Math.max(current.output.currentTime + 0.025, current.playUntil);
    source.start(startAt);
    current.playUntil = startAt + buffer.duration;
    current.sources.add(source);
    source.onended = () => {
      current.sources.delete(source);
      if (!current.sources.size) setState((old) => (old === "speaking" ? "listening" : old));
    };
    setState((old) => (old === "ending" ? old : "speaking"));
  }

  function onMessage(current: Session, message: any) {
    if (message.type === "ready") setState("listening");
    if (message.type === "audio") play(current, message.data, message.mimeType);
    if (message.type === "interrupted") {
      silence(current);
      setState("listening");
    }
    if (message.type === "line") setInfo((old) => ({ ...old, lines: [...old.lines, message.line] }));
    if (message.type === "stage") {
      patch({ stage: message.stage, attemptsLeft: null, ...(message.customer ? { customer: message.customer, verified: true } : {}), ...(message.stage === "pin" ? { customer: null, verified: false } : {}) });
    }
    if (message.type === "attempts") patch({ attemptsLeft: message.left });
    if (message.type === "offer") patch({ offerSaved: true });
    if (message.type === "error") {
      current.failed = true;
      patch({ error: message.code });
    }
    if (message.type === "ended") {
      current.ended = true;
      patch({ ended: message.call });
    }
  }

  async function start(dialect: string) {
    if (state !== "idle") return;
    const id = ++run.current;
    setInfo(blank);
    setSeconds(0);
    setMuted(false);
    mutedRef.current = false;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) return patch({ error: "mic_unsupported" });
    setState("connecting");

    // Created inside the click, so the browser allows sound.
    const output = new AudioContext();
    const input = new AudioContext();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      void output.close();
      void input.close();
      if (id !== run.current) return;
      setState("idle");
      return patch({ error: (error as DOMException).name === "NotAllowedError" ? "mic_denied" : "mic_missing" });
    }
    if (id !== run.current) {
      stream.getTracks().forEach((track) => track.stop());
      void output.close();
      void input.close();
      return;
    }

    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/gemini-live`);
    const current: Session = { stream, input, output, socket, sources: new Set(), playUntil: 0, failed: false, ended: false };
    session.current = current;

    socket.onopen = () => {
      socket.send(JSON.stringify({ type: "setup", dialect }));
      void input.resume();
      const microphone = input.createMediaStreamSource(stream);
      const processor = input.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => {
        if (socket.readyState !== WebSocket.OPEN) return;
        // While muted, send silence so the agent knows the caller stopped talking.
        const samples = mutedRef.current ? new Float32Array(event.inputBuffer.length) : event.inputBuffer.getChannelData(0);
        level.current = Math.min(1, Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length) * 12);
        socket.send(JSON.stringify({ type: "audio", data: toBase64(toPcm16(samples)), mimeType: `audio/pcm;rate=${input.sampleRate}` }));
      };
      microphone.connect(processor);
      processor.connect(input.destination);
    };
    socket.onmessage = (event) => onMessage(current, JSON.parse(event.data));
    socket.onclose = () => {
      release(current);
      if (session.current !== current) return;
      session.current = null;
      setState("idle");
      if (!current.failed && !current.ended) patch({ error: "voice_dropped" });
    };
  }

  function end() {
    const current = session.current;
    run.current += 1;
    if (!current) return setState("idle");
    release(current);
    setState("ending");
    if (current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "end" }));
    else {
      current.ended = true;
      current.socket.close();
    }
  }

  function transfer() {
    session.current?.socket.send(JSON.stringify({ type: "transfer" }));
  }

  function toggleMute() {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
  }

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("beforeunload", warn);
    };
  }, [running]);

  useEffect(() => () => {
    run.current += 1;
    const current = session.current;
    session.current = null;
    if (current) {
      release(current);
      current.socket.close();
    }
  }, []);

  const value = useMemo<Voice>(
    () => ({ state, muted, seconds, ...info, level, start: (dialect) => void start(dialect), end, transfer, toggleMute, reset: () => setInfo(blank) }),
    [state, muted, seconds, info],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

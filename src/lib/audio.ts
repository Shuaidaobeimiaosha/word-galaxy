import { duck } from "./sound";

let current: HTMLAudioElement | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let audioContext: AudioContext | null = null;
let token = 0;
const decoded = new Map<string, Promise<AudioBuffer | null>>();

// The pronunciation recordings are quieter than the app's UI sounds on some
// iPad speakers. Decode same-origin/CORS-enabled recordings and apply modest
// gain with compression; retain HTMLAudio as a compatibility fallback.
function getAudioContext() {
  if (audioContext?.state === "closed") audioContext = null;
  if (!audioContext) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    audioContext = new C();
  }
  return audioContext;
}

/** Resume the pronunciation context directly inside a user gesture (e.g. Start button). */
export function unlockAudio() {
  const context = getAudioContext();
  if (!context) return;
  if (context.state !== "running") void context.resume().catch(() => undefined);
}

function loadBuffer(url: string, context: AudioContext) {
  let pending = decoded.get(url);
  if (!pending) {
    pending = fetch(url, { mode: "cors" })
      .then((response) => {
        if (!response.ok) throw new Error(`Audio request failed (${response.status})`);
        return response.arrayBuffer();
      })
      .then((data) => context.decodeAudioData(data))
      .catch(() => null);
    decoded.set(url, pending);
  }
  return pending;
}

export function stopAudio() {
  token++;
  current?.pause();
  current = null;
  if (currentSource) {
    try { currentSource.stop(); } catch { /* already stopped */ }
    currentSource = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

/** Play a recording, falling back to the device voice. Resolves when playback ends. */
export async function play(url: string | null | undefined, text: string, accent: "uk" | "us" = "uk", rate = 1) {
  duck(true);
  try {
    return await speak(url, text, accent, rate);
  } finally {
    duck(false);
  }
}

async function speak(url: string | null | undefined, text: string, accent: "uk" | "us", rate: number) {
  stopAudio();
  const mine = ++token;
  if (url) {
    const context = getAudioContext();
    if (context) {
      try {
        // Request resume before awaiting network/decode. On iPadOS the user-gesture
        // activation can expire while the recording is being fetched.
        const resume = context.state !== "running" ? context.resume() : Promise.resolve();
        const buffer = await loadBuffer(url, context);
        await resume;
        if (mine !== token) return "stopped" as const;
        if (buffer) {
          if (context.state !== "running") await context.resume();
          if (mine !== token) return "stopped" as const;
          const source = context.createBufferSource();
          const gain = context.createGain();
          const compressor = context.createDynamicsCompressor();
          source.buffer = buffer;
          gain.gain.value = 1.8;
          compressor.threshold.value = -4;
          compressor.knee.value = 6;
          compressor.ratio.value = 4;
          compressor.attack.value = 0.003;
          compressor.release.value = 0.15;
          source.connect(gain).connect(compressor).connect(context.destination);
          currentSource = source;
          await new Promise<void>((resolve) => {
            source.onended = () => resolve();
            try { source.start(); } catch { resolve(); }
          });
          if (mine === token) currentSource = null;
          return "recorded" as const;
        }
      } catch {
        // CORS, decoding, or iOS autoplay restrictions: use HTMLAudio below.
      }
    }
    if (mine !== token) return "stopped" as const;
    const a = new Audio(url);
    a.volume = 1;
    a.playbackRate = rate;
    current = a;
    try {
      await a.play();
      const playback = await new Promise<"ended" | "error" | "stopped">((resolve) => {
        a.onended = () => resolve("ended");
        a.onerror = () => resolve("error");
        a.onpause = () => resolve(mine === token ? "stopped" : "stopped");
      });
      if (playback === "ended") return "recorded" as const;
      // Some iPad Safari builds resolve play() even when the file later fails
      // to load. Treat media errors as a failed recording and speak the word
      // with the device voice instead of leaving the question silent.
      if (mine !== token) return "stopped" as const;
      current = null;
    } catch {
      if (mine !== token) return "stopped" as const;
      current = null;
    }
  }
  if (!("speechSynthesis" in window)) return "unsupported" as const;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = accent === "uk" ? "en-GB" : "en-US";
  u.rate = rate * 0.95;
  u.volume = 1;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-") === u.lang);
  const best = voices.find((v) => /premium|enhanced|natural|google/i.test(v.name)) || voices[0];
  if (best) u.voice = best;
  await new Promise<void>((resolve) => {
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
  return "device" as const;
}

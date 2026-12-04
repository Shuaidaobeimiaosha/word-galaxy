import { duck } from "./sound";

let current: HTMLAudioElement | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let audioContext: AudioContext | null = null;
let token = 0;
const decoded = new Map<string, Promise<AudioBuffer | null>>();

function getAudioContext() {
  if (audioContext?.state === "closed") {
    audioContext = null;
    decoded.clear();
  }
  if (!audioContext) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    audioContext = new C();
  }
  return audioContext;
}

/** Call synchronously from a user gesture, such as the Start button. */
export function unlockAudio() {
  const context = getAudioContext();
  if (!context || context.state === "running") return;
  // Keep the resume request attached to the gesture; do not await network work first.
  void context.resume().catch(() => undefined);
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

/** Fetch and decode this round's recordings while the question screen is being prepared. */
export async function primeAudio(urls: Array<string | null | undefined>) {
  const context = getAudioContext();
  if (!context) return;
  if (context.state !== "running") void context.resume().catch(() => undefined);
  const unique = [...new Set(urls.filter((url): url is string => !!url))];
  await Promise.all(unique.map((url) => loadBuffer(url, context)));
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

/** Play a recording, falling back to HTMLAudio and then the device voice. */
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
        // Start resuming immediately. The recording may already be decoded by primeAudio.
        const resume = context.state === "running" ? Promise.resolve() : context.resume();
        const buffer = await loadBuffer(url, context);
        await resume;
        if (mine !== token) return "stopped" as const;
        if (buffer) {
          if (context.state !== "running") await context.resume();
          if (mine !== token) return "stopped" as const;
          if (context.state !== "running") throw new Error("AudioContext is not running");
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
          await new Promise<void>((resolve, reject) => {
            source.onended = () => resolve();
            try { source.start(); } catch (error) { reject(error); }
          });
          if (mine === token) currentSource = null;
          return "recorded" as const;
        }
      } catch {
        // Try the native media element if Web Audio is suspended or decoding failed.
      }
    }

    // iPad Safari can intermittently reject the first media-element play request.
    // A fresh element gets one immediate retry before we fall back to system speech.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (mine !== token) return "stopped" as const;
      const audio = new Audio(url);
      audio.preload = "auto";
      audio.volume = 1;
      audio.playbackRate = rate;
      audio.setAttribute("playsinline", "");
      current = audio;
      try {
        await audio.play();
        const outcome = await new Promise<"ended" | "error" | "stopped">((resolve) => {
          audio.onended = () => resolve("ended");
          audio.onerror = () => resolve("error");
          audio.onpause = () => {
            if (mine !== token) resolve("stopped");
          };
        });
        if (outcome === "ended") return "recorded" as const;
        if (outcome === "stopped" || mine !== token) return "stopped" as const;
      } catch {
        if (mine !== token) return "stopped" as const;
      }
      if (current === audio) current = null;
    }
  }

  if (!("speechSynthesis" in window)) return "unsupported" as const;
  const speakWithDeviceVoice = () => new Promise<"ended" | "error">((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent === "uk" ? "en-GB" : "en-US";
    utterance.rate = rate * 0.95;
    utterance.volume = 1;
    const voices = window.speechSynthesis.getVoices().filter((voice) => voice.lang.replace("_", "-") === utterance.lang);
    const preferred = voices.find((voice) => /premium|enhanced|natural|google/i.test(voice.name)) || voices[0];
    if (preferred) utterance.voice = preferred;
    utterance.onend = () => resolve("ended");
    utterance.onerror = () => resolve("error");
    window.speechSynthesis.speak(utterance);
  });

  // Retry once: on iPad the speech engine can occasionally drop the first utterance.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (mine !== token) return "stopped" as const;
    const outcome = await speakWithDeviceVoice();
    if (outcome === "ended") return "device" as const;
    if (mine !== token) return "stopped" as const;
    window.speechSynthesis.cancel();
  }
  return "unsupported" as const;
}

import { ArrowRight, Check, Lightbulb, Mic, MicOff, RotateCcw, Share2, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { prefetch, useAtlas, useEntry } from "../atlas/context";
import type { Entry, WordRef } from "../atlas/types";
import { play, stopAudio } from "../lib/audio";
import { burst } from "../lib/burst";
import { cue, primeCues, scoreCue } from "../lib/sound";
import { go } from "../lib/router";
import { gap, normalize } from "../lib/text";
import { answer, advance, buildSession, gradeFor, sessionStats } from "../store/session";
import { Rating } from "../store/srs";
import { store, useStore, type ActiveSession, type QuizKind, type Step } from "../store/store";
import { EntryView, Highlight } from "../ui/EntryView";
import { Illustration } from "../ui/Illustration";
import { Galaxy } from "../galaxy/Galaxy";
import { AmbiencePicker } from "../ui/Ambience";
import { Ring } from "../ui/Ring";
import { Speak } from "../ui/Speak";
import { shareSession } from "../ui/shareSession";

export function Learn() {
  const atlas = useAtlas();
  const session = useStore((s) => s.progress.session);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const { progress, settings } = store.get();
    if (!progress.session) {
      const s = buildSession(atlas, progress, settings);
      if (!s.steps.length) {
        go({ page: "today" }, null, true);
        return;
      }
      store.progress((p) => ({ ...p, session: s }));
    }
  }, [atlas]);

  const ids = useMemo(() => [...new Set(session?.steps.map((s) => s.id) ?? [])], [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    // Load the first chunk before rendering, the rest in the background.
    prefetch(atlas, ids.slice(0, 6)).then(() => live && setReady(true));
    void prefetch(atlas, ids);
    return () => {
      live = false;
    };
  }, [atlas, ids]);

  useEffect(() => () => stopAudio(), []);

  if (!session || !ready) return <div className="learn learn-loading"><span className="spinner" /></div>;
  if (session.finished || session.index >= session.steps.length) return <Summary session={session} />;
  return <Runner session={session} />;
}

function Runner({ session }: { session: ActiveSession }) {
  const step = session.steps[session.index];
  const total = session.steps.length;
  const exit = () => {
    stopAudio();
    go({ page: "today" });
  };
  return (
    <div className="learn">
      <header className="learn-top">
        <button className="icon-btn" onClick={exit} aria-label="暂停并返回">
          <X size={22} />
        </button>
        <div className="learn-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={session.index}>
          <span style={{ width: `${(session.index / total) * 100}%` }} />
        </div>
        <span className="learn-count">
          {session.index + 1}
          <small>/{total}</small>
        </span>
        <AmbiencePicker />
      </header>
      <main className="learn-stage" key={`${session.id}-${session.index}`}>
        {step.kind === "sentence-read-along" ? (
          <DailySentenceReadAlong step={step} />
        ) : step.kind === "intro" ? (
          <Intro step={step} />
        ) : (
          <Quiz step={step as Step & { kind: QuizKind }} session={session} />
        )}
      </main>
    </div>
  );
}

function useStepTimer() {
  const t = useRef(performance.now());
  return () => (performance.now() - t.current) / 1000;
}

function sentenceMatchScore(expectedText: string, actualText: string) {
  const tokens = (value: string) => value.toLocaleLowerCase().match(/[a-z0-9']+/g) ?? [];
  const expected = tokens(expectedText);
  const actual = tokens(actualText);
  if (!actual.length) return 0;
  let previous = Array.from({ length: actual.length + 1 }, (_, i) => i);
  for (let i = 1; i <= expected.length; i++) {
    const current = [i];
    for (let j = 1; j <= actual.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (expected[i - 1] === actual[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return Math.max(0, Math.round((1 - previous[actual.length] / Math.max(expected.length, actual.length, 1)) * 100));
}

function DailySentenceReadAlong({ step }: { step: Step & { kind: "sentence-read-along" } }) {
  const { entry } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const recognition = useRef<RecognitionLike | null>(null);
  const scoreRef = useRef<number | null>(null);
  const elapsed = useStepTimer();
  const SpeechRecognition = typeof window !== "undefined"
    ? (window as RecognitionWindow).SpeechRecognition || (window as RecognitionWindow).webkitSpeechRecognition
    : undefined;

  // Automatically play the standard English sentence when this journey step appears.
  // The speaker button remains available for replay.
  useEffect(() => {
    const sentence = entry?.ex[0]?.en;
    if (!sentence) return;
    void play(null, sentence, settings.accent);
    return () => stopAudio();
  }, [entry?.id, entry?.ex?.[0]?.en, settings.accent]);

  useEffect(() => () => {
    recognition.current?.stop();
    recognition.current = null;
    stopAudio();
  }, []);

  const stop = () => {
    recognition.current?.stop();
    setListening(false);
  };

  const start = () => {
    if (!entry || !SpeechRecognition || listening) return;
    stopAudio();
    if (settings.sfx) primeCues();
    recognition.current?.stop();
    setHeard("");
    setScore(null);
    scoreRef.current = null;
    setMessage("正在听，请完整、自然地读出这条例句……");
    try {
      const instance = new SpeechRecognition();
      recognition.current = instance;
      instance.lang = settings.accent === "uk" ? "en-GB" : "en-US";
      instance.continuous = false;
      instance.interimResults = false;
      instance.onstart = () => setListening(true);
      instance.onresult = (event) => {
        const transcript = Array.from(event.results).map((r) => r[0]?.transcript ?? "").join(" ").trim();
        const result = sentenceMatchScore(entry.ex[0]?.en ?? "", transcript);
        scoreRef.current = result;
        setHeard(transcript);
        setScore(result);
        setMessage(result >= 90
          ? "太棒了！整条例句读得很完整。"
          : result >= 70
            ? "不错！再听一遍，试着把整句话读得更连贯。"
            : "别着急，慢慢读。先听标准朗读，再试一次。");
        if (settings.sfx) scoreCue(result >= 85);
      };
      instance.onerror = (event) => {
        setListening(false);
        setMessage(event.error === "not-allowed"
          ? "麦克风权限未开启，请允许词光使用麦克风。"
          : "这次没有听清，请检查麦克风后再试一次。");
      };
      instance.onend = () => setListening(false);
      instance.start();
    } catch {
      setListening(false);
      setMessage("暂时无法启动麦克风，请检查浏览器权限后重试。");
    }
  };

  const next = () => {
    stop();
    stopAudio();
    store.progress((p) => ({
      ...p,
      practiceRounds: [...p.practiceRounds, {
        at: Date.now(),
        mode: "sentence-read-along" as const,
        items: 1,
        correct: scoreRef.current !== null && scoreRef.current >= 85 ? 1 : 0,
        duration: Math.max(0, Math.round(elapsed())),
      }].slice(-1000),
    }));
    advance(elapsed());
  };

  if (!entry || !entry.ex[0]) return <span className="spinner" />;
  const example = entry.ex[0];
  return (
    <div className="intro sentence-journey-step">
      <p className="stage-label"><span className="dot dot-new" /> 今日例句跟读</p>
      <section className="panel sentence-read-along">
        <p className="eyebrow">SPEAK ALOUD · DAILY SENTENCE</p>
        <h2 className="display" lang="en">{example.en}</h2>
        <p className="lede">{example.zh}</p>
        <div className="read-along-controls">
          <Speak url={null} text={example.en} accent={settings.accent} label="听标准朗读" />
          {SpeechRecognition ? (
            <button type="button" className={`btn ${listening ? "btn-terra" : "btn-ghost"}`} onClick={listening ? stop : start} aria-pressed={listening}>
              {listening ? <MicOff size={17} /> : <Mic size={17} />} {listening ? "停止" : "我来跟读"}
            </button>
          ) : <span className="muted">当前浏览器不支持自动识别，可听标准朗读后自行练习。</span>}
        </div>
        {score !== null && (
          <div className={`read-along-score ${score >= 85 ? "is-high" : score >= 70 ? "is-mid" : "is-practice"}`} role="status" aria-live="polite">
            <div className="read-along-score-number"><strong>{score}</strong><span>分</span></div>
            <div className="read-along-score-copy"><b>{score >= 90 ? "太棒了！" : score >= 70 ? "继续加油！" : "再试一次！"}</b><span>本次语音识别匹配度</span></div>
          </div>
        )}
        {heard && <p className="read-along-heard">识别结果：{heard}</p>}
        {message && <p className="read-along-message" role="status">{message}</p>}
        <p className="read-along-privacy">评分依据语音识别文本与例句的匹配程度，不代表专业发音测评；词光不会保存录音。</p>
      </section>
      <footer className="learn-actions">
        <button className="btn btn-primary btn-xl" onClick={next}>完成跟读，继续 <ArrowRight size={20} /></button>
      </footer>
    </div>
  );
}

function Intro({ step }: { step: Step }) {
  const atlas = useAtlas();
  const { entry } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const elapsed = useStepTimer();
  useEffect(() => {
    if (entry && settings.autoplay) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
  }, [entry, atlas, settings.autoplay, settings.accent]);
  const next = useCallback(() => {
    stopAudio();
    if (store.get().settings.sfx) void cue("flip");
    advance(elapsed());
  }, [elapsed]);
  useKeys({ Enter: next, " ": next });
  if (!entry) return <span className="spinner" />;
  return (
    <div className="intro">
      <p className="stage-label">
        <span className="dot dot-new" /> 初次见面
      </p>
      <EntryView entry={entry} mode="intro" />
      <ReadAlong entry={entry} accent={settings.accent} />
      <footer className="learn-actions">
        <button className="btn btn-primary btn-xl" onClick={next} autoFocus>
          认识了 <ArrowRight size={20} />
        </button>
        <span className="hint-keys">
          <kbd>Enter</kbd> 继续
        </span>
      </footer>
    </div>
  );
}

const KIND_LABEL: Record<QuizKind, string> = {
  meaning: "它是什么意思？",
  picture: "看图，补全这句话",
  listen: "听，是哪个词？",
  spell: "拼出这个词",
};

type RecognitionResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResult) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => RecognitionLike;
  webkitSpeechRecognition?: new () => RecognitionLike;
};

/** Browser-native read-along; the app does not record or store microphone audio. */
function ReadAlong({ entry, accent }: { entry: Entry; accent: "uk" | "us" }) {
  const atlas = useAtlas();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [message, setMessage] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const sfx = useStore((s) => s.settings.sfx);
  const recognition = useRef<RecognitionLike | null>(null);
  const target = entry.w;
  const SpeechRecognition = typeof window !== "undefined"
    ? (window as RecognitionWindow).SpeechRecognition || (window as RecognitionWindow).webkitSpeechRecognition
    : undefined;

  useEffect(() => () => {
    recognition.current?.stop();
    recognition.current = null;
  }, []);

  const stop = () => {
    recognition.current?.stop();
    setListening(false);
  };

  const start = () => {
    if (!SpeechRecognition || listening) return;
    // Stop any word/example playback before opening the microphone.
    stopAudio();
    // Unlock Web Audio during the microphone button gesture, before recognition returns asynchronously.
    if (sfx) primeCues();
    recognition.current?.stop();
    setHeard("");
    setScore(null);
    setMessage("正在听，请清晰地读出来……");
    try {
      const instance = new SpeechRecognition();
      recognition.current = instance;
      instance.lang = accent === "uk" ? "en-GB" : "en-US";
      instance.continuous = false;
      instance.interimResults = false;
      instance.onstart = () => setListening(true);
      instance.onresult = (event) => {
        const transcript = Array.from(event.results).map((r) => r[0]?.transcript ?? "").join(" ").trim();
        setHeard(transcript);
        const tokens = (value: string) => value.toLocaleLowerCase().match(/[a-z0-9']+/g) ?? [];
        const expected = tokens(target);
        const actual = tokens(transcript);
        const distance = (a: string[], b: string[]) => {
          let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
          for (let i = 1; i <= a.length; i++) {
            const current = [i];
            for (let j = 1; j <= b.length; j++) {
              current[j] = Math.min(
                current[j - 1] + 1,
                previous[j] + 1,
                previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
              );
            }
            previous = current;
          }
          return previous[b.length];
        };
        const total = Math.max(expected.length, actual.length, 1);
        const result = Math.max(0, Math.round((1 - distance(expected, actual) / total) * 100));
        setScore(result);
        store.progress((p) => ({ ...p, practiceRounds: [...p.practiceRounds, { at: Date.now(), mode: "word-read-along" as const, items: 1, correct: result >= 85 ? 1 : 0, duration: 0 }].slice(-1000) }));
        setMessage(result >= 90
          ? "太棒了！识别结果和目标内容非常接近。"
          : result >= 70
            ? "不错！再听一遍标准发音，试着把每个词读清楚。"
            : "别着急，已经勇敢开口啦。听一遍标准发音，再慢慢试一次。");
        if (sfx) scoreCue(result >= 85);
      };
      instance.onerror = (event) => {
        setListening(false);
        setMessage(event.error === "not-allowed"
          ? "麦克风权限未开启，请在浏览器地址栏允许使用麦克风。"
          : "这次没有听清，请检查麦克风后再试一次。");
      };
      instance.onend = () => setListening(false);
      instance.start();
    } catch {
      setListening(false);
      setMessage("暂时无法启动麦克风，请检查浏览器权限后重试。");
    }
  };

  return (
    <section className="read-along" aria-label="单词跟读练习">
      <div className="read-along-head">
        <div>
          <p className="eyebrow">SPEAK ALOUD</p>
          <h3>单词跟读</h3>
        </div>
        <span className="read-along-hint">先听单词，再开口</span>
      </div>
      <div className="read-along-target" lang="en">{target}</div>
      <div className="read-along-controls">
        <Speak url={atlas.audio(entry, accent)} text={target} accent={accent} label="听标准发音" />
        {SpeechRecognition ? (
          <button type="button" className={`btn ${listening ? "btn-terra" : "btn-ghost"}`} onClick={listening ? stop : start} aria-pressed={listening}>
            {listening ? <MicOff size={17} /> : <Mic size={17} />} {listening ? "停止" : "我来跟读"}
          </button>
        ) : (
          <span className="read-along-unsupported">当前浏览器不支持自动识别，可听读后自行练习</span>
        )}
      </div>
      {score !== null && (
        <div className={`read-along-score ${score >= 85 ? "is-high" : score >= 70 ? "is-mid" : "is-practice"}`} role="status" aria-live="polite">
          <div className="read-along-score-number"><strong>{score}</strong><span>分</span></div>
          <div className="read-along-score-copy">
            <b>{score >= 90 ? "太棒了！" : score >= 70 ? "继续加油！" : "再试一次！"}</b>
            <span>本次语音识别匹配度</span>
          </div>
        </div>
      )}
      {heard && <p className="read-along-heard">识别结果：{heard}</p>}
      {message && <p className="read-along-message" role="status">{message}</p>}
      {score !== null && (
        <button type="button" className="btn btn-ghost read-along-retry" onClick={start}>再读一次</button>
      )}
      <p className="read-along-privacy">评分根据语音识别文本与目标内容的匹配程度计算，不代表专业发音测评；识别由浏览器或系统服务提供，词光不会保存录音。</p>
    </section>
  );
}

function Quiz({ step, session }: { step: Step & { kind: QuizKind }; session: ActiveSession }) {
  const atlas = useAtlas();
  const ref = atlas.byId.get(step.id)!;
  const { entry } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const pending = session.pending;
  const elapsed = useStepTimer();
  const [hints, setHints] = useState(0);
  const options = useMemo(() => (step.options ?? []).map((id) => atlas.byId.get(id)!).filter(Boolean), [atlas, step.options]);

  const submit = useCallback(
    (value: string, correct: boolean) => {
      if (pending) return;
      const ms = elapsed() * 1000;
      if (correct) {
        const el = document.querySelector<HTMLElement>(step.kind === "spell" ? ".slots" : `[data-option="${value}"]`);
        const r = el?.getBoundingClientRect();
        if (r) burst(r.left + r.width / 2, r.top + r.height / 2);
      }
      if (settings.sfx) void cue(correct ? "correct" : "wrong");
      answer(atlas, step, correct, gradeFor(step.kind, correct, ms, hints > 0), value);
      if (entry) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
    },
    [pending, elapsed, settings, atlas, step, hints, entry],
  );

  const next = useCallback(() => {
    stopAudio();
    advance(elapsed());
  }, [elapsed]);

  useEffect(() => {
    if (step.kind === "listen" && entry && !pending) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
  }, [step.kind, entry, atlas, settings.accent, pending]);

  const keys: Record<string, () => void> = {};
  if (pending) {
    keys.Enter = next;
    keys[" "] = next;
  } else if (step.kind !== "spell") {
    options.forEach((o, i) => (keys[String(i + 1)] = () => submit(o.id, o.id === ref.id)));
  }
  useKeys(keys);

  if (!entry) return <span className="spinner" />;
  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;

  return (
    <div className={`quiz quiz-${step.kind} ${pending ? (pending.correct ? "is-right" : "is-wrong") : ""}`}>
      <p className="stage-label">
        <span className={`dot ${step.retry ? "dot-retry" : "dot-review"}`} />
        {step.retry ? "再见一面 · " : ""}
        {KIND_LABEL[step.kind]}
      </p>

      <section className="prompt">
        {step.kind === "meaning" && (
          <div className="prompt-word">
            <h2 className="headword" lang="en">
              {entry.w}
            </h2>
            <Speak url={atlas.audio(entry, settings.accent)} text={entry.w} accent={settings.accent} label={<span className="ipa">{settings.accent === "us" ? entry.us || entry.uk : entry.uk || entry.us}</span>} />
          </div>
        )}
        {step.kind === "picture" && (
          <div className="prompt-picture">
            <Illustration src={atlas.img(entry)} word={entry.w} topic={ref.topic} eager />
            <p className="cloze" lang="en">
              {sentence ? (
                <>
                  {sentence.before}
                  <span className="blank">{pending ? sentence.hidden : "　　　"}</span>
                  {sentence.after}
                </>
              ) : (
                entry.senses[0].zh
              )}
            </p>
            {sentence && pending && <p className="cloze-zh">{entry.ex[0].zh}</p>}
          </div>
        )}
        {step.kind === "listen" && (
          <div className="prompt-listen">
            <button className="listen-orb" onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent)} aria-label="再听一遍">
              <Volume2 size={40} strokeWidth={1.6} />
              <span />
            </button>
            <button className="link" onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent, 0.7)}>
              慢速再听
            </button>
          </div>
        )}
        {step.kind === "spell" && <SpellPrompt entry={entry} refw={ref} hints={hints} />}
      </section>

      {step.kind === "spell" ? (
        <SpellInput entry={entry} pending={pending} hints={hints} onHint={() => setHints((h) => Math.min(entry.w.length - 1, h + 1))} onSubmit={(v) => submit(v, normalize(v) === normalize(entry.w))} />
      ) : (
        <ul className={`options ${step.kind === "meaning" ? "options-zh" : "options-en"}`}>
          {options.map((o, i) => {
            const isAnswer = o.id === ref.id;
            const chosen = pending?.value === o.id;
            const cls = pending ? (isAnswer ? "is-answer" : chosen ? "is-chosen" : "is-dim") : "";
            return (
              <li key={o.id}>
                <button className={`option ${cls}`} data-option={o.id} onClick={() => submit(o.id, isAnswer)} disabled={!!pending}>
                  <kbd>{i + 1}</kbd>
                  <span lang={step.kind === "meaning" ? "zh" : "en"}>{step.kind === "meaning" ? o.zh : o.word}</span>
                  {pending && isAnswer && <Check size={20} className="option-mark" />}
                  {pending && chosen && !isAnswer && <X size={20} className="option-mark" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {pending && <Feedback entry={entry} refw={ref} correct={pending.correct} onNext={next} />}
    </div>
  );
}

function SpellPrompt({ entry, refw, hints }: { entry: Entry; refw: WordRef; hints: number }) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;
  void hints;
  return (
    <div className="prompt-spell">
      <Illustration src={atlas.img(entry)} word={entry.w} topic={refw.topic} eager className="spell-art" />
      <div>
        <p className="spell-zh">
          <span className="pos">{entry.senses[0].pos}</span> {entry.senses[0].zh}
        </p>
        {sentence && (
          <p className="cloze cloze-sm" lang="en">
            {sentence.before}
            <span className="blank">　　　</span>
            {sentence.after}
          </p>
        )}
        <Speak url={atlas.audio(entry, accent)} text={entry.w} accent={accent} size="sm" label="听发音" />
      </div>
    </div>
  );
}

function SpellInput({ entry, pending, hints, onHint, onSubmit }: { entry: Entry; pending?: { correct: boolean; value: string }; hints: number; onHint: () => void; onSubmit: (v: string) => void }) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const target = entry.w;
  const prefix = target.slice(0, hints);
  useEffect(() => {
    if (hints && !normalize(value).startsWith(normalize(prefix))) setValue(prefix);
    input.current?.focus();
  }, [hints]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = pending ? pending.value : value;
  return (
    <form
      className="spell"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending && value.trim()) onSubmit(value);
      }}
    >
      <div className="slots" aria-hidden="true" onClick={() => input.current?.focus()}>
        {Array.from(target).map((ch, i) => {
          const typed = shown[i];
          const ok = typed !== undefined && typed.toLowerCase() === ch.toLowerCase();
          return (
            <span key={i} className={`slot ${ch === " " ? "slot-space" : ""} ${typed !== undefined ? (pending ? (ok ? "is-ok" : "is-bad") : "is-filled") : ""} ${!pending && i === shown.length ? "is-caret" : ""}`}>
              {pending && !pending.correct ? ch : typed ?? ""}
            </span>
          );
        })}
      </div>
      <input
        ref={input}
        className="spell-input"
        value={shown}
        onChange={(e) => !pending && setValue(e.target.value.slice(0, target.length + 6))}
        autoFocus
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-label={`拼写，${target.length} 个字符`}
        readOnly={!!pending}
      />
      {!pending && (
        <div className="spell-actions">
          <button type="button" className="btn btn-ghost" onClick={onHint} disabled={hints >= target.length - 1}>
            <Lightbulb size={17} /> 提示字母
          </button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
            确认 <kbd>Enter</kbd>
          </button>
        </div>
      )}
    </form>
  );
}

function Feedback({ entry, refw, correct, onNext }: { entry: Entry; refw: WordRef; correct: boolean; onNext: () => void }) {
  const atlas = useAtlas();
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus({ preventScroll: true }), []);
  return (
    <div className={`feedback ${correct ? "is-right" : "is-wrong"}`} role="status">
      <div className="feedback-inner">
        <Illustration src={atlas.img(entry, "thumb")} word={entry.w} topic={refw.topic} className="feedback-art" />
        <div className="feedback-text">
          <p className="feedback-verdict">{correct ? "答对了" : "没关系，记住它"}</p>
          <p className="feedback-word">
            <b lang="en">{entry.w}</b>
            <span className="ipa">{entry.uk || entry.us}</span>
          </p>
          <p className="feedback-zh">
            {entry.senses
              .slice(0, 2)
              .map((s) => `${s.pos} ${s.zh}`)
              .join("　")}
          </p>
          {entry.ex[0] && (
            <p className="feedback-ex" lang="en">
              <Highlight text={entry.ex[0].en} word={entry.w} />
            </p>
          )}
        </div>
        <button ref={btn} className={`btn btn-xl ${correct ? "btn-sage" : "btn-terra"}`} onClick={onNext}>
          继续 <ArrowRight size={20} />
        </button>
      </div>
    </div>
  );
}

function Summary({ session }: { session: ActiveSession }) {
  const atlas = useAtlas();
  useEffect(() => {
    if (store.get().settings.sfx) void cue("complete");
  }, []);
  const stats = sessionStats(session);
  const words = [...new Set(session.steps.map((s) => s.id))].map((id) => atlas.byId.get(id)!).filter(Boolean);
  const wrong = words.filter((w) => session.graded[w.id] === Rating.Again);
  const minutes = Math.max(1, Math.round(((session.finished ?? Date.now()) - session.started) / 60000));
  const done = () => {
    store.progress((p) => ({ ...p, session: null }));
    go({ page: "today" });
  };
  const again = () => {
    const { progress, settings } = store.get();
    store.progress((p) => ({ ...p, session: buildSession(atlas, progress, settings, { ids: wrong.map((w) => w.id) }) }));
  };
  return (
    <div className="learn summary">
      <div className="summary-card">
        <div className="summary-sky">
          <Galaxy mode="mini" highlight={words.map((w) => w.id)} ignite />
          <p>今天点亮了 {words.length} 颗星</p>
        </div>
        <p className="eyebrow">这一程结束了</p>
        <h1 className="display">{stats.accuracy >= 90 ? "漂亮的一程。" : stats.accuracy >= 60 ? "稳稳向前。" : "错过的，会再相遇。"}</h1>
        <div className="summary-stats">
          <Ring value={stats.accuracy / 100} size={128} tone={stats.accuracy >= 60 ? "sage" : "terra"}>
            <b>{stats.accuracy}%</b>
            <small>首次正确</small>
          </Ring>
          <dl>
            <div>
              <dt>新词</dt>
              <dd>{session.newIds.length}</dd>
            </div>
            <div>
              <dt>复习</dt>
              <dd>{session.reviewIds.length}</dd>
            </div>
            <div>
              <dt>用时</dt>
              <dd>
                {minutes}
                <small>分钟</small>
              </dd>
            </div>
          </dl>
        </div>
        <ul className="summary-words">
          {words.map((w) => (
            <li key={w.id} className={session.graded[w.id] === Rating.Again ? "is-wrong" : ""}>
              <Illustration src={atlas.img(w, "thumb")} word={w.word} topic={w.topic} />
              <span lang="en">{w.word}</span>
              <small>{w.zh}</small>
            </li>
          ))}
        </ul>
        <p className="summary-note">FSRS 已为每个词排好下次相遇的时间。答错的词，会更早回来。</p>
        <div className="summary-actions">
          {wrong.length > 0 && (
            <button className="btn btn-ghost" onClick={again}>
              <RotateCcw size={18} /> 再练 {wrong.length} 个错词
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => shareSession(atlas, session)}>
            <Share2 size={18} /> 分享成绩卡
          </button>
          <button className="btn btn-primary btn-xl" onClick={done} ref={(b) => b?.focus({ preventScroll: true })}>
            完成 <ArrowRight size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Page-level shortcuts that ignore typing in inputs (except Enter, which forms handle). */
export function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (typing && !(e.key === "Enter" && (t as HTMLInputElement).readOnly)) return;
      if (t.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      const fn = ref.current[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

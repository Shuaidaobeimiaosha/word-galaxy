import { Headphones, Keyboard, Mic, MicOff, RotateCcw, Type, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { prefetch, useAtlas } from "../atlas/context";
import type { Entry } from "../atlas/types";
import { distractors } from "../store/session";
import { play, primeAudio, stopAudio, unlockAudio } from "../lib/audio";
import { primeCues, scoreCue } from "../lib/sound";
import { Speak } from "../ui/Speak";
import { cue } from "../lib/sound";
import { hashSeed } from "../lib/text";
import { clean, correctCharacterCount, practiceBatch, same, typingDelta, typingMetrics } from "../lib/typing";
import { recordMistakeAnswer, store, useStore } from "../store/store";
import { AmbiencePicker } from "../ui/Ambience";
import { Illustration } from "../ui/Illustration";

type Mode = "word" | "sentence" | "dictation" | "listen" | "spell" | "read-along";
type Source = "recent" | "mistakes" | "saved" | "path" | "random";
type PracticeAnswerResult = { prompt: string; answer: string; correct: boolean };
type PracticeStageResult = { mode: string; title: string; items: number; correct: number; accuracy?: number; wpm?: number; duration: number; answers?: PracticeAnswerResult[] };
const JOURNEY_MODES: Mode[] = ["word", "listen", "read-along", "spell"];

const REQUIRED_MODES: [Mode, string, string, typeof Type][] = [
  ["word", "单词拼写", "看图写出单词", Type],
  ["listen", "听音辨词", "听发音，选出正确单词", Headphones],
  ["read-along", "例句跟读", "听标准朗读，再开口练习", Mic],
  ["spell", "单词听写", "听单词发音，拼出单词", Headphones],
];
const OPTIONAL_MODES: [Mode, string, string, typeof Type][] = [
  ["sentence", "例句抄写", "先听标准朗读，再抄写例句", Keyboard],
  ["dictation", "句子听写", "听声音，写下整句", Headphones],
];
function formatDictationAnswer(prompt: string, answer: string) {
  const pattern = Array.from(prompt.replace(/[.]$/, ""));
  const typed = Array.from(answer);
  let index = 0;
  return pattern.map((char) => /\\s/.test(char) ? char : typed[index++] ?? "·").join("");
}

const SOURCES: [Source, string][] = [
  ["path", "学习路线"],
  ["mistakes", "错词本"],
  ["recent", "最近学过"],
  ["saved", "收藏"],
  ["random", "随机"],
];

export function Practice() {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);
  const startLevel = useStore((s) => s.settings.startLevel);
  const practiceWords = useStore((s) => s.settings.practiceWords);
  const accent = useStore((s) => s.settings.accent);
  const [mode, setMode] = useState<Mode>("word");
  const [source, setSource] = useState<Source>(() => window.location.hash.includes("source=mistakes") ? "mistakes" : "path");
  const [round, setRound] = useState<{ entries: Entry[]; key: number } | null>(null);
  const [listenRound, setListenRound] = useState<{ entries: Entry[]; key: number } | null>(null);
  const [readRound, setReadRound] = useState<{ entries: Entry[]; key: number } | null>(null);
  const [journey, setJourney] = useState<{ entries: Entry[]; stage: number; results: PracticeStageResult[] } | null>(null);

  // 错词强化只包含尚未掌握的错词；掌握状态由所有客观单词答题模式共同更新。
  const mistakePool = useMemo(
    () => progress.mistakes.filter((id) => progress.mistakeStats[id]?.status !== "mastered" && atlas.byId.has(id)),
    [atlas, progress.mistakes, progress.mistakeStats],
  );
  const mistakeCounts = useMemo(() => ({
    review: mistakePool.filter((id) => (progress.mistakeStats[id]?.status ?? "review") === "review").length,
    learning: mistakePool.filter((id) => progress.mistakeStats[id]?.status === "learning").length,
    mastered: progress.mistakes.filter((id) => progress.mistakeStats[id]?.status === "mastered" && atlas.byId.has(id)).length,
  }), [atlas, mistakePool, progress.mistakes, progress.mistakeStats]);

  const pool = useMemo(() => {
    const learned = Object.entries(progress.cards)
      .sort((a, b) => (b[1].last ?? 0) - (a[1].last ?? 0))
      .map(([id]) => id);
    const pathIds: string[] = [];
    const addUnseenFromLevel = (minimumLevel: number) => {
      for (const word of atlas.words) {
        if (word.cefr < minimumLevel || progress.cards[word.id] || pathIds.includes(word.id)) continue;
        pathIds.push(word.id);
      }
    };
    // Match today's learning journey: follow the full atlas order, skip learned
    // words, start at the selected level, then wrap to earlier levels if needed.
    addUnseenFromLevel(startLevel);
    if (pathIds.length < practiceWords) addUnseenFromLevel(0);
    const ids =
      source === "recent" ? learned : source === "mistakes" ? mistakePool : source === "saved" ? progress.bookmarks : source === "random" ? atlas.words.map((w) => w.id) : pathIds;
    return ids.filter((id) => atlas.byId.has(id));
  }, [atlas, progress.cards, progress.bookmarks, source, startLevel, mistakePool]);

  const startJourney = async () => {
    // Unlock iPadOS Web Audio synchronously from the user's Start tap,
    // before the async vocabulary prefetch begins.
    unlockAudio();
    const ids = source === "path" ? pool.slice(0, practiceWords) : practiceBatch(pool, hashSeed(String(Date.now())), practiceWords);
    const entries = (await prefetch(atlas, ids)).filter((e): e is Entry => !!e && e.ex.length > 0);
    // Warm this round's word recordings before the first question effect tries to play them.
    void primeAudio(entries.map((entry) => atlas.audio(entry, accent)));
    if (entries.length) setJourney({ entries, stage: 0, results: [] });
  };
  const finishJourneyStage = (result: PracticeStageResult) => setJourney((current) => current ? { ...current, stage: current.stage + 1, results: [...current.results, result] } : current);
  if (journey) {
    if (journey.stage === 4) return <PracticeJourneySummary results={journey.results} onExit={() => setJourney(null)} onAgain={startJourney} />;
    const currentMode = JOURNEY_MODES[journey.stage];
    if (currentMode === "listen") return <ListeningRound key={journey.stage} entries={journey.entries} onExit={() => setJourney(null)} onComplete={finishJourneyStage} />;
    if (currentMode === "read-along") return <SentenceReadAlongRound key={journey.stage} entries={journey.entries} onExit={() => setJourney(null)} onComplete={finishJourneyStage} />;
    return <TypingRound key={journey.stage} mode={currentMode as "word" | "spell"} entries={journey.entries} onExit={() => setJourney(null)} onAgain={startJourney} onComplete={finishJourneyStage} />;
  }
  const start = async () => {
    // Preserve the tap's audio activation before awaiting vocabulary downloads.
    unlockAudio();
    const ids = source === "path" ? pool.slice(0, practiceWords) : practiceBatch(pool, hashSeed(String(Date.now())), practiceWords);
    const entries = (await prefetch(atlas, ids)).filter((e): e is Entry => !!e && (mode === "word" || mode === "listen" || mode === "spell" || e.ex.length > 0));
    if (!entries.length) return;
    // Preload the pronunciation assets while the practice round mounts.
    void primeAudio(entries.map((entry) => atlas.audio(entry, accent)));
    if (mode === "listen") setListenRound({ entries, key: Date.now() });
    else if (mode === "read-along") setReadRound({ entries, key: Date.now() });
    else setRound({ entries, key: Date.now() });
  };

  if (listenRound) return <ListeningRound key={listenRound.key} entries={listenRound.entries} onExit={() => setListenRound(null)} onComplete={() => setListenRound(null)} />;
  if (readRound) return <SentenceReadAlongRound key={readRound.key} entries={readRound.entries} onExit={() => setReadRound(null)} onComplete={() => setReadRound(null)} />;
  if (round && mode !== "listen" && mode !== "read-along") return <TypingRound key={round.key} mode={mode} entries={round.entries} onExit={() => setRound(null)} onAgain={start} onComplete={() => setRound(null)} />;

  const typingMode = mode === "listen" || mode === "read-along" ? null : mode;
  const best = typingMode ? progress.typing.filter((t) => t.mode === typingMode).reduce((m, t) => Math.max(m, t.wpm), 0) : 0;
  return (
    <div className="page practice">
      <header className="page-head">
        <p className="eyebrow">{source === "mistakes" ? "错词强化 · MISTAKE BOOST" : "练习 · Practice Studio"}</p>
        <h1 className="display">{source === "mistakes" ? "把不熟悉的词，逐个变熟悉。" : "让耳朵，也记住它们。"}</h1>
        <p className="lede">{source === "mistakes" ? "本模式只练尚未掌握的错词。无论在今日学习还是专项练习中答对，掌握进度都会同步更新。" : "听音辨词与听写练习，帮助孩子建立声音和单词之间的联系。"}</p>
      </header>
      <div className="practice-grid">
        <section className="panel">
          <div className="practice-mode-columns">
            <div className="practice-mode-group">
              <h3 className="eyebrow practice-group-title practice-group-required">每日必练 · DAILY REQUIRED</h3>
              <p className="muted">完成这四项，打好每天的词汇与听说基础。</p>
              <div className="mode-cards">
                {REQUIRED_MODES.map(([k, name, desc, Icon]) => (
                  <button key={k} className={`mode-card ${mode === k ? "is-on" : ""}`} onClick={() => setMode(k)} aria-pressed={mode === k}>
                    <Icon size={22} strokeWidth={1.7} />
                    <b>{name}</b>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="practice-mode-group">
              <h3 className="eyebrow practice-group-title practice-group-optional">每日选练 · DAILY OPTIONAL</h3>
              <p className="muted">有余力时再做，不影响每日必练进度。</p>
              <div className="mode-cards">
                {OPTIONAL_MODES.map(([k, name, desc, Icon]) => (
                  <button key={k} className={`mode-card ${mode === k ? "is-on" : ""}`} onClick={() => setMode(k)} aria-pressed={mode === k}>
                    <Icon size={22} strokeWidth={1.7} />
                    <b>{name}</b>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {source === "mistakes" && <div className="mistake-status-counts" aria-live="polite">
            <span>待复习 {mistakeCounts.review}</span><span>正在掌握 {mistakeCounts.learning}</span><span>本次已掌握 {mistakeCounts.mastered}</span>
          </div>}
          <h3 className="eyebrow practice-group-title practice-group-required" style={{ color: "var(--ochre)" }}>{source === "mistakes" ? "强化方式" : "词汇来自"}</h3>
          <div className="segmented segmented-wide">
            {SOURCES.map(([k, label]) => (
              <button key={k} className={source === k ? "is-on" : ""} onClick={() => setSource(k)} aria-pressed={source === k}>
                {label}
              </button>
            ))}
          </div>
          <p className="muted">
            {pool.length
              ? source === "path"
                ? `按学习路线顺序，从尚未学习的词汇中选取前 ${Math.min(practiceWords, pool.length)} 个；已学词会自动跳过。`
                : source === "random"
                  ? `从完整词库的 ${pool.length} 个单词中随机抽取，每轮练习 ${Math.min(practiceWords, pool.length)} 个。`
                  : `可练 ${pool.length} 个词，每轮随机 ${Math.min(practiceWords, pool.length)} 个。`
              : source === "mistakes" ? "太好了！当前没有待强化的错词。已掌握的词会自动退出本模式。" : "这里还没有词，先去学几个，或换个来源。"}
          </p>
          <div className="practice-actions">
            {source === "mistakes" ? (
              <button className="btn btn-primary btn-xl" onClick={start} disabled={!pool.length}>开始错词强化</button>
            ) : (
              <>
                <button
                  className="btn btn-journey btn-xl"
                  onClick={startJourney}
                  disabled={!pool.length || !JOURNEY_MODES.includes(mode)}
                  aria-disabled={!pool.length || !JOURNEY_MODES.includes(mode)}
                >
                  开始四项练习
                </button>
                <button className="btn btn-ghost btn-xl" onClick={start} disabled={!pool.length}>单项练习</button>
              </>
            )}
          </div>
        </section>
        <section className="panel practice-side">
          <img src={`https://0xlei.tech/words/brand/${mode === "dictation" || mode === "spell" ? "listen" : "typing"}.webp`} alt="" />
          <dl className="mini-stats">
            <div>
              <dt>最佳速度</dt>
              <dd>
                {best}
                <small>WPM</small>
              </dd>
            </div>
            <div>
              <dt>完成轮次</dt>
              <dd>{progress.typing.length}</dd>
            </div>
          </dl>
          <p className="muted">{mode === "listen" ? "听清发音后，从四个选项中选出正确单词。可以重复播放或慢速播放。" : mode === "spell" ? "先听单词发音，再根据中文释义拼出完整单词。不会显示英文答案。" : mode === "read-along" ? "每个词选取一条例句，先听标准朗读，再使用麦克风跟读并查看识别匹配度。" : "WPM 按标准每 5 个字符计 1 词，只统计正确输入。"}</p>
        </section>
      </div>
    </div>
  );
}




function PracticeJourneySummary({ results, onExit, onAgain }: { results: PracticeStageResult[]; onExit: () => void; onAgain: () => void }) {
  // 单词模块必须答对才能进入下一题，因此不纳入综合正确率。
  const scoredResults = results.filter((result) => result.mode !== "word");
  const totalItems = scoredResults.reduce((sum, result) => sum + result.items, 0);
  const totalCorrect = scoredResults.reduce((sum, result) => sum + result.correct, 0);
  const totalWrong = Math.max(0, totalItems - totalCorrect);
  const totalDuration = results.reduce((sum, result) => sum + result.duration, 0);
  const accuracy = totalItems ? Math.round((totalCorrect / totalItems) * 100) : 0;
  return (
    <div className="page practice">
      <section className="panel typing-done journey-summary">
        <p className="eyebrow">FOUR-STAGE PRACTICE · 综合练习报告</p>
        <h1 className="display">本轮练习完成</h1>
        <div className="journey-overview">
          <div className="journey-score"><span>综合正确率</span><strong>{accuracy}<small>%</small></strong><span>不含必须答对的「单词」模块</span></div>
          <div className="journey-overview-stats">
            <div className="is-correct"><strong>{totalCorrect}</strong><span>答对</span></div>
            <div className="is-wrong"><strong>{totalWrong}</strong><span>答错</span></div>
            <div><strong>{Math.floor(totalDuration / 60)}:{String(totalDuration % 60).padStart(2, "0")}</strong><span>总用时</span></div>
          </div>
        </div>
        <div className="journey-results">
          {results.map((result) => {
            const wrong = result.answers?.filter((answer) => !answer.correct).length ?? Math.max(0, result.items - result.correct);
            const right = result.answers?.filter((answer) => answer.correct).length ?? result.correct;
            return (
              <article className="journey-result" key={result.mode}>
                <div className="journey-result-head"><b>{result.title}</b><strong className={wrong ? "has-wrong" : "all-correct"}>{result.mode === "word" ? "全部完成" : `${result.accuracy ?? 0}%`}</strong></div>
                <div className="journey-stage-stats">
                  <span className="is-correct">✓ 答对 {result.mode === "word" ? result.items : right}</span>
                  {result.mode !== "word" && <span className={wrong ? "is-wrong" : "is-correct"}>{wrong ? "✕" : "✓"} 答错 {wrong}</span>}
                  <span>用时 {Math.floor(result.duration / 60)}分{result.duration % 60}秒</span>
                  {!!result.wpm && <span>{result.wpm} WPM</span>}
                </div>
                {result.answers && (result.mode === "word" || result.mode === "listen" || result.mode === "spell") && (
                  <div className="journey-answer-list">
                    {result.answers.map((answer, index) => (
                      <div className={"journey-answer " + (answer.correct ? "is-correct" : "is-wrong")} key={`${result.mode}-${index}`}>
                        <div className="journey-answer-top"><b>第 {index + 1} 题</b><strong>{answer.correct ? "✓ 正确" : "✕ 答错"}</strong></div>
                        <div className="journey-answer-values"><span>你的答案</span><b lang="en">{answer.answer || "（未作答）"}</b>{!answer.correct && <><span>正确答案</span><b className="expected-answer" lang="en">{answer.prompt}</b></>}</div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
        <div className="summary-actions"><button className="btn btn-ghost" onClick={onExit}>返回练习</button><button className="btn btn-primary btn-xl" onClick={onAgain}><RotateCcw size={18} /> 再来一轮</button></div>
      </section>
    </div>
  );
}

type SpeechResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResult) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

function sentenceMatchScore(expectedText: string, actualText: string) {
  const tokens = (value: string) => value.toLocaleLowerCase().match(/[a-z0-9']+/g) ?? [];
  const a = tokens(expectedText);
  const b = tokens(actualText);
  if (!b.length) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return Math.max(0, Math.round((1 - previous[b.length] / Math.max(a.length, b.length, 1)) * 100));
}

function SentenceReadAlongRound({ entries, onExit, onComplete }: { entries: Entry[]; onExit: () => void; onComplete: (result: PracticeStageResult) => void }) {
  const settings = useStore((s) => s.settings);
  const [i, setI] = useState(0);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [correct, setCorrect] = useState(0);
  const startedAt = useRef(Date.now());
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const entry = entries[i];
  const example = entry.ex[0];
  const SpeechRecognition = typeof window !== "undefined"
    ? (window as SpeechRecognitionWindow).SpeechRecognition || (window as SpeechRecognitionWindow).webkitSpeechRecognition
    : undefined;

  // Automatically play each sentence when the round starts and whenever the child advances.
  // The on-screen speaker remains available for replaying as many times as needed.
  useEffect(() => {
    setHeard("");
    setScore(null);
    setMessage("");
    void play(null, example.en, settings.accent);
    return () => stopAudio();
  }, [i, example.en, settings.accent]);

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
    if (!SpeechRecognition || listening) return;
    stopAudio();
    if (settings.sfx) primeCues();
    recognition.current?.stop();
    setHeard("");
    setScore(null);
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
        const result = sentenceMatchScore(example.en, transcript);
        setHeard(transcript);
        setScore(result);
        setCorrect((n) => n + (result >= 85 ? 1 : 0));
        setMessage(result >= 90 ? "太棒了！整条例句读得很完整。" : result >= 70 ? "不错！再听一遍，试着把整句话读得更连贯。" : "别着急，慢慢读。先听标准发音，再试一次。");
        if (settings.sfx) scoreCue(result >= 85);
      };
      instance.onerror = (event) => {
        setListening(false);
        setMessage(event.error === "not-allowed" ? "麦克风权限未开启，请在浏览器地址栏允许使用麦克风。" : "这次没有听清，请检查麦克风后再试一次。");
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
    if (i + 1 < entries.length) {
      setI((n) => n + 1);
      setHeard("");
      setScore(null);
      setMessage("");
    } else {
      const duration = Math.max(0, Math.round((Date.now() - startedAt.current) / 1000));
      store.progress((p) => ({ ...p, practiceRounds: [...p.practiceRounds, { at: Date.now(), mode: "sentence-read-along" as const, items: entries.length, correct, duration }].slice(-1000) }));
      onComplete({ mode: "read-along", title: "例句跟读", items: entries.length, correct: Math.min(correct, entries.length), accuracy: Math.round((Math.min(correct, entries.length) / entries.length) * 100), duration });
    }
  };

  return (
    <div className="page practice typing">
      <header className="typing-top">
        <button className="btn btn-ghost" onClick={() => { stop(); onExit(); }}>结束</button>
        <div className="learn-progress"><span style={{ width: `${(i / entries.length) * 100}%` }} /></div>
        <span className="typing-meter"><b>{i + 1}</b> / {entries.length}</span>
      </header>
      <section className="panel sentence-read-along">
        <p className="eyebrow">SPEAK ALOUD · 例句跟读</p>
        <h2 className="display" lang="en">{example.en}</h2>
        <p className="lede">{example.zh}</p>
        <div className="read-along-controls">
          <Speak url={null} text={example.en} accent={settings.accent} label="听标准朗读" />
          {SpeechRecognition ? (
            <button type="button" className={`btn ${listening ? "btn-terra" : "btn-ghost"}`} onClick={listening ? stop : start} aria-pressed={listening}>
              {listening ? <MicOff size={17} /> : <Mic size={17} />} {listening ? "停止" : "我来跟读"}
            </button>
          ) : <span className="muted">当前浏览器不支持自动识别，仍可播放标准朗读并自行练习。</span>}
        </div>
        {score !== null && (
          <div className={`read-along-score ${score >= 85 ? "is-high" : score >= 70 ? "is-mid" : "is-practice"}`} role="status" aria-live="polite">
            <div className="read-along-score-number"><strong>{score}</strong><span>分</span></div>
            <div className="read-along-score-copy"><b>{score >= 90 ? "太棒了！" : score >= 70 ? "继续加油！" : "再试一次！"}</b><span>本次语音识别匹配度</span></div>
          </div>
        )}
        {heard && <p className="read-along-heard">识别结果：{heard}</p>}
        {message && <p className="read-along-message" role="status">{message}</p>}
        <p className="read-along-privacy">评分根据语音识别文本与目标例句的匹配程度计算，不代表专业发音测评；识别由浏览器或系统服务提供，词光不会保存录音。</p>
        <div className="summary-actions">
          <button className="btn btn-ghost" onClick={onExit}>返回练习</button>
          <button className="btn btn-primary btn-xl" onClick={next}>{i + 1 === entries.length ? "进入下一板块" : "下一条例句"} <RotateCcw size={17} /></button>
        </div>
      </section>
    </div>
  );
}

function ListeningRound({ entries, onExit, onComplete }: { entries: Entry[]; onExit: () => void; onComplete: (result: PracticeStageResult) => void }) {
  const atlas = useAtlas();
  const settings = useStore((s) => s.settings);
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const startedAt = useRef(Date.now());
  const recorded = useRef(false);
  const answersRef = useRef<PracticeAnswerResult[]>([]);
  const entry = entries[i];
  const ref = atlas.byId.get(entry.id)!;
  const options = useMemo(() => distractors(atlas, ref, "listen", hashSeed(entry.id + String(i))).map((id) => atlas.byId.get(id)!).filter(Boolean), [atlas, entry.id, i]);

  useEffect(() => {
    void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
    return () => stopAudio();
  }, [entry, atlas, settings.accent]);

  useEffect(() => {
    if (!done || recorded.current) return;
    recorded.current = true;
    const duration = Math.max(0, Math.round((Date.now() - startedAt.current) / 1000));
    store.progress((p) => ({ ...p, practiceRounds: [...p.practiceRounds, { at: Date.now(), mode: "listen" as const, items: entries.length, correct: score, duration }].slice(-1000) }));
  }, [done, entries.length, score]);

  const choose = (id: string) => {
    const correct = id === entry.id;
    answersRef.current.push({ prompt: entry.w, answer: options.find((option) => option.id === id)?.word ?? "", correct });
    store.progress((p) => recordMistakeAnswer(p, entry.id, correct));
    if (correct) {
      setScore((s) => s + 1);
      if (settings.sfx) void cue("correct");
    } else if (settings.sfx) {
      void cue("wrong");
    }
    if (i + 1 >= entries.length) setDone(true);
    else setI((n) => n + 1);
  };

  if (done) return (
    <div className="page practice">
      <section className="panel typing-done">
        <p className="eyebrow">听力练习完成</p>
        <h1 className="display">{Math.round((score / entries.length) * 100)}%</h1>
        <p className="lede">答对 {score} / {entries.length} 个单词</p>
        <div className="summary-actions">
          <button className="btn btn-ghost" onClick={onExit}>结束练习</button>
          <button className="btn btn-primary btn-xl" onClick={() => onComplete({ mode: "listen", title: "听音辨词", items: entries.length, correct: score, accuracy: Math.round((score / entries.length) * 100), duration: Math.max(0, Math.round((Date.now() - startedAt.current) / 1000)), answers: answersRef.current })}>进入下一板块</button>
        </div>
      </section>
    </div>
  );

  return (
    <div className="page practice listen-round">
      <header className="typing-top">
        <button className="btn btn-ghost" onClick={onExit}>结束</button>
        <AmbiencePicker />
        <div className="learn-progress"><span style={{ width: `${(i / entries.length) * 100}%` }} /></div>
        <span className="typing-meter">{i + 1}/{entries.length}</span>
      </header>
      <section className="panel listen-panel">
        <p className="eyebrow">LISTEN &amp; CHOOSE · 听音辨词</p>
        <h2 className="display">你听到的是哪个单词？</h2>
        <div className="listen-audio-actions">
          <button className="listen-orb" onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent)} aria-label="播放标准发音"><Volume2 size={36} /></button>
          <button className="link" onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent, 0.7)}>慢速再听</button>
        </div>
        <div className="listen-choices">
          {options.map((option, index) => (
            <button key={option.id} className="listen-choice" onClick={() => choose(option.id)}>
              <kbd>{index + 1}</kbd><span lang="en">{option.word}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function TypingRound({ mode, entries, onExit, onComplete }: { mode: Exclude<Mode, "listen" | "read-along">; entries: Entry[]; onExit: () => void; onAgain: () => void; onComplete: (result: PracticeStageResult) => void }) {
  const atlas = useAtlas();
  const settings = useStore((s) => s.settings);
  const [i, setI] = useState(0);
  const [value, setValue] = useState("");
  // Running totals live in a ref so every keystroke is counted exactly once.
  const totalsRef = useRef({ typed: 0, correct: 0, accepted: 0, ms: 0, solved: 0 });
  const resultsRef = useRef<Array<{ prompt: string; answer: string; correct: boolean }>>([]);
  const [totals, setTotals] = useState(totalsRef.current);
  const [done, setDone] = useState(false);
  const started = useRef<number | null>(null);
  const itemFinished = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const ignoreInputUntil = useRef(0);
  const e = entries[i];
  const target = mode === "word" || mode === "spell" ? e.w : e.ex[0].en;
  // 单词模块将多词词组按连续字母输入；空格不计入答案长度与判定。
  const answerTarget = mode === "sentence" ? target.replace(/[^a-zA-Z0-9]/g, "") : mode === "dictation" ? target.replace(/\s/g, "").replace(/[.]$/, "") : mode === "word" ? target.replace(/\s/g, "") : target;

  useEffect(() => {
    setValue("");
    started.current = null;
    itemFinished.current = false;
    input.current?.focus();
    // Dictation must speak the exact sentence used as the answer key.
    // Do not use the optional recorded asset here: an asset can be stale or mismatched.
    if (mode === "dictation" || mode === "sentence") void play(null, target, settings.accent);
    if (mode === "spell") void play(atlas.audio(e, settings.accent), e.w, settings.accent);
    if ((mode === "word") && settings.autoplay) void play(atlas.audio(e, settings.accent), e.w, settings.accent);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopAudio(), []);

  const clearWordWithSwipe = (event: React.PointerEvent<HTMLElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest(".typing-text, .typing-input")) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    if ((mode !== "word" && mode !== "spell") || !value || itemFinished.current) return;
    // A horizontal swipe clears the attempt and suppresses the trailing Scribble character.
    event.preventDefault();
    ignoreInputUntil.current = performance.now() + 650;
    composing.current = false;
    setValue("");
    if (input.current) {
      input.current.value = "";
      input.current.blur();
    }
    window.setTimeout(() => {
      if (!itemFinished.current) input.current?.focus();
    }, 420);
  };

  const onChange = (next: string) => {
    if (done) return;
    if (performance.now() < ignoreInputUntil.current) {
      if (input.current) input.current.value = value;
      return;
    }
    if (started.current === null && next) started.current = performance.now();
    // iPadOS Scribble may emit composed text or invisible spacing characters.
    const normalized = next.normalize("NFKC").replace(/[\s\u200B-\u200D\uFEFF]/g, "");
    // 单词听写只接受英文字母，并限制为当前单词的字母数，避免手快输入标点或多余字符。
    const answer = mode === "spell"
      ? normalized.replace(/[^a-zA-Z]/g, "").slice(0, Array.from(answerTarget).length)
      : mode === "sentence"
        ? normalized.replace(/[^a-zA-Z0-9]/g, "").slice(0, Array.from(answerTarget).length)
        : mode === "dictation" || mode === "word"
          ? normalized
          : next;
    const d = typingDelta(value, answer, answerTarget);
    if (settings.sfx && d.total > 0) void cue("key");
    const t = totalsRef.current;
    totalsRef.current = { ...t, typed: t.typed + d.total, correct: t.correct + d.correct };
    setTotals(totalsRef.current);
    setValue(answer);
    if (composing.current) return;
    // In single-word dictation, wait for the child to press Enter after typing.
    if (mode === "spell") return;
    completeAnswer(answer);
  };

  const completeAnswer = (answer: string) => {
    // Sentence copy ignores spaces and punctuation for both the length gate
    // and the comparison, so children never need to type them to advance.
    const submitted = mode === "sentence"
      ? answer.normalize("NFKC").replace(/[^a-zA-Z0-9]/g, "")
      : answer;
    const expected = mode === "sentence"
      ? answerTarget.normalize("NFKC").replace(/[^a-zA-Z0-9]/g, "")
      : answerTarget;
    if (itemFinished.current || Array.from(submitted).length < Array.from(expected).length) return;
    const correct = same(submitted.trimEnd(), expected);
    if (mode === "word" && !correct) return;
    itemFinished.current = true;
    if (!correct) {
      store.progress((p) => recordMistakeAnswer(p, e.id, false));
    }
    if (correct) store.progress((p) => recordMistakeAnswer(p, e.id, true));
    finishItem(submitted, correct);
  };

  const finishItem = (final: string, correct: boolean) => {
    const ms = started.current ? performance.now() - started.current : 0;
    const accepted = correct ? correctCharacterCount(final, answerTarget) : 0;
    resultsRef.current.push({ prompt: target, answer: final, correct });
    if (settings.sfx && correct) void cue("correct");
    const t = totalsRef.current;
    const nt = { ...t, accepted: t.accepted + accepted, ms: t.ms + ms, solved: t.solved + (correct ? 1 : 0) };
    totalsRef.current = nt;
    setTotals(nt);
    if (i + 1 >= entries.length) {
      setDone(true);
      const m = typingMetrics(nt.correct, nt.typed, nt.accepted, nt.ms);
      const typingMode = mode as "word" | "sentence" | "dictation" | "spell";
      const completedAt = Date.now();
      store.progress((p) => ({ ...p, typing: [...p.typing, { at: completedAt, mode: typingMode, items: entries.length, wpm: m.wpm, accuracy: m.accuracy }].slice(-500), practiceRounds: [...p.practiceRounds, { at: completedAt, mode: typingMode, items: entries.length, correct: nt.solved, duration: Math.max(0, Math.round(nt.ms / 1000)), ...((mode === "dictation" || mode === "spell") ? { results: resultsRef.current } : {}) }].slice(-1000) }));
    } else window.setTimeout(() => setI(i + 1), 260);
  };

  const m = typingMetrics(totals.correct, totals.typed, totals.accepted, totals.ms);
  const chars = Array.from(target);
  const typed = Array.from(value);
  let typedIndex = 0;

  if (done)
    return (
      <div className="page practice">
        <section className="panel typing-done">
          <p className="eyebrow">{mode === "dictation" ? "句子听写 · 本轮总结" : mode === "spell" ? "单词听写 · 本轮总结" : mode === "sentence" ? "例句抄写 · 本轮总结" : "本轮完成"}</p>
          <h1 className="display">
            {mode === "dictation" || mode === "spell" ? `${Math.round((totals.solved / entries.length) * 100)}%` : <>{m.wpm} <small>WPM</small></>}
          </h1>
          <p className="lede">{mode === "word" ? `全部完成 ${entries.length} 个单词 · 用时 ${Math.round(totals.ms / 1000)} 秒` : mode === "dictation" ? `答对 ${totals.solved} / ${entries.length} 句 · 用时 ${Math.round(totals.ms / 1000)} 秒` : mode === "spell" ? `答对 ${totals.solved} / ${entries.length} 个单词 · 用时 ${Math.round(totals.ms / 1000)} 秒` : `准确率 ${m.accuracy}% · ${entries.length} 项`}</p>
          {(mode === "dictation" || mode === "spell") && <div className="dictation-review">
            <h3>{mode === "spell" ? "本次逐词回顾" : "本次逐句回顾"}</h3>
            {resultsRef.current.map((result, index) => <article className={`dictation-result ${result.correct ? "is-correct" : "is-wrong"}`} key={`${index}-${result.prompt}`}>
              <div><b>第 {index + 1} {mode === "spell" ? "个单词" : "句"}</b><span>{result.correct ? "正确" : "需要订正"}</span></div>
              <p className="dictation-answer" lang="en"><span>正确答案</span><strong>{result.prompt}</strong></p>
              <p className={`dictation-submitted ${result.correct ? "is-correct" : "is-wrong"}`} lang="en"><span>你的输入</span><strong>{(mode === "dictation" ? formatDictationAnswer(result.prompt, result.answer) : result.answer) || "（未输入）"}</strong></p>
            </article>)}
          </div>}
          <div className="summary-actions">
            <button className="btn btn-ghost" onClick={onExit}>结束练习</button>
            <button className="btn btn-primary btn-xl" onClick={() => onComplete({ mode, title: mode === "word" ? "单词拼写" : mode === "spell" ? "单词听写" : mode === "dictation" ? "句子听写" : "例句抄写", items: entries.length, correct: totals.solved, ...(mode === "word" ? {} : { accuracy: Math.round((totals.solved / entries.length) * 100) }), wpm: m.wpm, duration: Math.max(0, Math.round(totals.ms / 1000)), answers: resultsRef.current })} autoFocus>
              {mode === "spell" ? "查看综合成绩" : "进入下一板块"}
            </button>
          </div>
        </section>
      </div>
    );

  return (
    <div className="page practice typing">
      <header className="typing-top">
        <button className="btn btn-ghost" onClick={onExit}>
          结束
        </button>
        <AmbiencePicker />
        <div className="learn-progress">
          <span style={{ width: `${(i / entries.length) * 100}%` }} />
        </div>
        <span className="typing-meter">
          {mode === "word" ? <><b>{m.wpm}</b> WPM</> : <><b>{m.wpm}</b> WPM · <b>{m.accuracy}%</b></>}
        </span>
      </header>
      <section
        className="typing-stage"
        onClick={() => input.current?.focus()}
        onPointerDownCapture={(event) => {
          const target = event.target;
          if ((event.pointerType === "touch" || event.pointerType === "pen") &&
              target instanceof Element && target.closest(".typing-text, .typing-input")) {
            swipeStart.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerUpCapture={clearWordWithSwipe}
        onPointerCancelCapture={() => { swipeStart.current = null; }}
      >
        {(mode === "word") && (
          <div className="typing-cue">
            <Illustration src={atlas.img(e)} word={e.w} topic={0} eager />
            <p>
              <span className="pos">{e.senses[0].pos}</span> {e.senses[0].zh}
            </p>
          </div>
        )}
        {(mode === "dictation" || mode === "sentence" || mode === "spell") && (
          <p className="typing-zh">
            {(mode === "dictation" || mode === "spell") && (
              <button className="link" onClick={() => mode === "spell" ? play(atlas.audio(e, settings.accent), e.w, settings.accent) : play(null, target, settings.accent)}>
                再听一遍
              </button>
            )}
            {mode === "spell" ? e.senses.map((s) => s.zh).join("；") : e.ex[0].zh}
          </p>
        )}
        <p
          className={`typing-text ${mode === "word" ? "is-word" : ""} ${mode === "dictation" ? "is-dictation-slots" : mode === "spell" ? "is-spell-slots" : ""}`}
          style={mode === "spell" ? { fontSize: `${Math.min(58, Math.max(24, (window.innerWidth * 0.86) / (chars.length * 0.72)))}px`, touchAction: "pan-y" } : mode === "word" ? { touchAction: "pan-y" } : undefined}
          lang="en"
          aria-hidden="true"
        >
          {chars.map((ch, k) => {
            const isSeparator = mode === "sentence" ? !/[a-zA-Z0-9]/.test(ch) : (mode === "dictation" || mode === "word") && /\s/.test(ch);
            const answerIndex = typedIndex;
            if (!isSeparator) typedIndex += 1;
            const t = isSeparator ? undefined : typed[answerIndex];
            const cls = isSeparator ? "is-space" : mode === "dictation" ? (t !== undefined ? "is-dictation-typed" : answerIndex === typed.length ? "is-caret" : "") : mode === "spell" ? (answerIndex === typed.length ? "is-caret" : "") : t === undefined ? (answerIndex === typed.length ? "is-caret" : "") : same(t, ch) ? "is-ok" : "is-bad";
            // In single-word dictation, render only the child's own keystrokes.
            // Never reveal the target character in an empty or incorrect slot.
            const show = mode === "spell"
              ? (t ?? "")
              : mode === "dictation"
                ? (t ?? (/[A-Za-z]/.test(ch) ? "·" : ch))
                : ch;
            return (
              <span key={k} className={cls}>
                {show}
              </span>
            );
          })}
        </p>
        <input
          ref={input}
          type="text"
          inputMode="text"
          enterKeyHint={mode === "spell" ? "done" : "next"}
          placeholder="键盘输入，或用 Apple Pencil 书写"
          className="typing-input"
          maxLength={mode === "spell" ? Array.from(answerTarget).length : undefined}
          value={value}
          onChange={(ev) => onChange(ev.currentTarget.value)}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={(ev) => {
            composing.current = false;
            onChange(ev.currentTarget.value);
          }}
          onKeyDown={(ev) => {
            if ((mode === "dictation" || mode === "spell") && ev.key === " ") ev.preventDefault();
            if (mode === "spell" && ev.key === "Enter") {
              ev.preventDefault();
              if (clean(value).length >= clean(answerTarget).length) completeAnswer(value);
            }
          }}
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-label="在这里输入"
        />
        {mode === "spell" && (
          <button
            type="button"
            className="btn btn-primary btn-xl spell-next-button"
            disabled={Array.from(value).length !== Array.from(answerTarget).length}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              // Read the live input value: iPadOS Scribble can update the native
              // input just before React has committed its controlled state.
              const liveValue = input.current?.value ?? value;
              const answer = liveValue.normalize("NFKC")
                .replace(/[\s\u200B-\u200D\uFEFF]/g, "")
                .replace(/[^a-zA-Z]/g, "")
                .slice(0, Array.from(answerTarget).length);
              setValue(answer);
              if (Array.from(answer).length !== Array.from(answerTarget).length) return;
              completeAnswer(answer);
            }}
          >
            {i + 1 === entries.length ? "完成" : "下一个"}
          </button>
        )}
        <p className="muted typing-help">
          {mode === "spell" ? "写错时，在单词区域左右滑动即可清空整词；写完后点击「下一个」或「完成」。" : mode === "word" ? "写错时，在单词区域左右滑动即可清空整词；全部正确后自动进入下一项。" : mode === "dictation" ? "听不清可以点「再听一遍」。可用 Apple Pencil 修改字母，完成后按回车进入下一项。" : "可用键盘或 Apple Pencil 手写；写错可在原位置修改，全部正确后自动进入下一项。"} 第 {i + 1}/{entries.length} 项
        </p>
      </section>
    </div>
  );
}

import { useState } from "react";

const HUES = ["#C4573A", "#7F9B77", "#D9A03A", "#5F7FA3", "#A86B8C", "#4E7C76"];

// Small, semantic picture cues for PEP words without a dedicated photo/illustration.
// Existing atlas artwork always takes priority over these local fallbacks.
const WORD_ART: Record<string, string> = {
  goodbye: "👋", bye: "👋", dad: "👨", mum: "👩", grandma: "👵", grandpa: "👴",
  grandfather: "👴", grandmother: "👵", grandparents: "👵", aunt: "👩", uncle: "👨",
  brother: "👦", sister: "👧", cousin: "🧒", family: "👨‍👩‍👧‍👦", baby: "👶",
  me: "🧒", he: "👦", she: "👧", his: "👦", hers: "👧", mine: "🙋", ours: "👨‍👩‍👧",
  yours: "🫵", us: "🧑‍🤝‍🧑", them: "🧑‍🤝‍🧑", its: "🐾",
  have: "🎒", has: "🎒", go: "🚶", where: "📍", who: "❓", "how many": "🔢",
  "how much": "💰", at: "📍", "a lot of": "🧺", "a few": "🫛", "of course": "👌",
  "just a minute": "⏳", "come on": "💪", "good job": "🏅", reminder: "🔔",
  eight: "8️⃣", five: "5️⃣", seven: "7️⃣", six: "6️⃣", ten: "🔟", three: "3️⃣",
  two: "2️⃣", eleven: "1️⃣", thirteen: "🔢", fourteen: "🔢", fifteen: "🔢",
  nineteen: "🔢", twenty: "🔢", eighty: "🔢", fifth: "5️⃣", thirtieth: "🔢",
  twentieth: "🔢", "twenty-first": "🔢", "twenty-third": "🔢",
  "red panda": "🦝", zoo: "🦁", leaf: "🍃", song: "🎵", noodle: "🍜",
  noodles: "🍜", yummy: "😋", yum: "😋", dumpling: "🥟", hamburger: "🍔",
  "ice cream": "🍦", sushi: "🍣", "green beans": "🫛", hen: "🐔", piggy: "🐷",
  "piggy bank": "🐷", shoes: "👟", snowman: "⛄", "living room": "🛋️", tv: "📺",
  "watch tv": "📺", "english class": "📚", "music class": "🎼", "pe class": "⚽",
  "pe": "⚽", chore: "🧹", "make the bed": "🛏️", "clean up": "🧹",
  "clean my room": "🧹", "wash my clothes": "🧺", "get up": "⏰",
  "go home": "🏠", "go to bed": "🛌", "go to school": "🎒", "eat breakfast": "🥣",
  "eat dinner": "🍽️", "take a walk": "🚶", "go for a walk": "🚶",
  "go shopping": "🛍️", "go swimming": "🏊", "go boating": "🚣",
  boating: "🚣", "play sports": "🏃", "take a dancing class": "💃",
  "do morning exercises": "🤸", "doing morning exercises": "🤸",
  "take turns": "🔁", "hand out": "📤", "look after": "🤲", "look for": "🔎",
  "look up": "📖", "turn off": "🔌", "be careful": "⚠️", "hurry up": "🏃",
  "keep to the right": "➡️", "keep your desk clean": "🧼", "talk quietly": "🤫",
  "have a look": "👀", "having...class": "🏫", "have...class": "🏫",
  "listening to music": "🎧", "reading a book": "📖", "eating lunch": "🍱",
  drinking: "🥤", jumping: "🤸", playing: "🧸", sleeping: "😴",
  "take pictures": "📸", "went camping": "⛺", "went fishing": "🎣",
  "go cycling": "🚴", "ice-skate": "⛸️", "go on a picnic": "🧺",
  "pick apples": "🍎", "make a snowman": "⛄", "sports meet": "🏅",
  "national day": "🎉", "labour day": "🛠️", "count down": "⏱️",
  "get together": "🎊", gala: "🎭", marathon: "🏃", ran: "🏃",
  "stay up": "🌙", "runny nose": "🤧", "had a cold": "🤒",
  "pocket money": "🪙", "save up": "🐷", "schoolbag": "🎒",
  "outer space": "🌌", rover: "🚗", "space station": "🛰️", taikonaut: "👨‍🚀",
  "air conditioner": "❄️", reuse: "♻️", "run out": "📭", unplug: "🔌",
  "eiffel tower": "🗼", "gingerbread house": "🏠", "new zealand": "🇳🇿",
  paris: "🗼", sydney: "🏙️", "terracotta warriors": "🗿", turpan: "🍇",
  pipa: "🎸", taijiquan: "🥋", mule: "🐴", cheetah: "🐆",
  "dining hall": "🍽️", factory: "🏭", "factory worker": "👷",
  "office worker": "🧑‍💼", "delivery worker": "🛵", "police officer": "👮",
  "pe class": "⚽", work: "🧑‍🔧", center: "🎯", check: "☑️",
  happy: "😊", sad: "😢", bored: "😑", "hard-working": "💪",
  inspiring: "🌟", beautiful: "🌸", ate: "🍽️", took: "📸", was: "🕰️",
  went: "🚶", woke: "⏰", wore: "👕", cleaned: "🧹", drank: "🥤",
  faster: "🏃", had: "🤒", slept: "😴", stayed: "🏡", washed: "🧼",
  watched: "📺", bought: "🛍️", could: "💡", fell: "🤕", laughed: "😂",
  licked: "👅", part: "🎭", rode: "🚲", felt: "💭",
  bigger: "🐘", heavier: "🏋️", kilogram: "⚖️", longer: "📏",
  older: "👴", shorter: "📏", smaller: "🐜", smarter: "🧠",
  stronger: "💪", taller: "📏", thinner: "🪶", younger: "🧒",
  "the great wall": "🏯", "uk": "🇬🇧", "usa": "🇺🇸",
};

const TOPIC_ART: Record<string, string> = {
  education: "📚", work: "🧰", technology: "💡", science: "🔬",
  environment: "🌱", health: "❤️", society: "🧑‍🤝‍🧑", government: "🏛️",
  economy: "🪙", media: "📺", arts: "🎨", travel: "🌍", city: "🏙️",
  nature: "🌿", daily: "🏡", emotion: "😊", thinking: "💭", sport: "⚽",
  history: "🏺",
};

function pictureFor(word: string, meaning: string, topic: number) {
  const key = word.trim().toLowerCase();
  if (WORD_ART[key]) return WORD_ART[key];
  const zh = meaning.toLowerCase();
  if (/动物|熊|猫|狗|鱼|鸟|马|骡|虎|狮|兔|猴|羊|牛|猪|鸡/.test(zh)) return "🐾";
  if (/水果|苹果|香蕉|葡萄|橙|食物|面条|饺子|汉堡|冰激凌|寿司/.test(zh)) return "🍎";
  if (/学校|课|学习|书|阅读/.test(zh)) return "📚";
  if (/运动|跑|跳|游泳|骑|滑冰/.test(zh)) return "🏃";
  if (/家|房间|家具|床/.test(zh)) return "🏠";
  if (/天气|雪|太阳|雨|风/.test(zh)) return "🌦️";
  if (/衣服|鞋|穿|洗/.test(zh)) return "👕";
  if (/高|矮|长|短|大|小|重|轻/.test(zh)) return "📏";
  if (/钱|买|购物|价格/.test(zh)) return "🛍️";
  if (/国家|城市|地方|英国|美国|新西兰|巴黎|悉尼/.test(zh)) return "🌍";
  if (/唱|音乐|歌曲|乐器/.test(zh)) return "🎵";
  if (/开心|高兴|快乐/.test(zh)) return "😊";
  if (/难过|伤心/.test(zh)) return "😢";
  return Object.values(TOPIC_ART)[topic % Object.keys(TOPIC_ART).length] ?? "✨";
}

/** Square artwork: original atlas images first, then a semantic local picture cue. */
export function Illustration({
  src,
  word,
  meaning = "",
  topic = 0,
  className = "",
  eager = false,
  alt,
}: {
  src: string | null;
  word: string;
  meaning?: string;
  topic?: number;
  className?: string;
  eager?: boolean;
  alt?: string;
}) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const showImg = !!src && state !== "error";
  const hue = HUES[topic % HUES.length];
  return (
    <figure className={`illo ${showImg && state === "ok" ? "is-loaded" : ""} ${className}`}>
      {showImg ? (
        <img
          src={src}
          alt={alt ?? ""}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
        />
      ) : (
        <div className="illo-fallback" style={{ "--illo-hue": hue } as React.CSSProperties} role="img" aria-label={alt ?? `${word}: ${meaning}`}>
          <span className="illo-fallback-art">{pictureFor(word, meaning, topic)}</span>
          <span className="illo-fallback-word">{word}</span>
          {meaning && <span className="illo-fallback-meaning">{meaning}</span>}
        </div>
      )}
    </figure>
  );
}

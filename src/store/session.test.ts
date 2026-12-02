import assert from "node:assert/strict";
import { test } from "node:test";
import type { Atlas, WordRef } from "../atlas/types";
import { buildSession, distractors } from "./session";

let n = 0;
const w = (word: string, zh: string): WordRef => ({ id: `w${n}`, word, zh, ipa: "", cefr: 2, topic: 0, media: 0, order: ++n });

// distractors() only reads atlas.words, so a minimal atlas is enough.
const atlasOf = (words: WordRef[]) => ({ words } as unknown as Atlas);

test("never offers a distractor that shares any meaning with the answer", () => {
  const spring = w("spring", "n. 春天；弹簧 | n. 泉水");
  const fountain = w("fountain", "n. 泉水"); // 泉水 is a *secondary* sense of spring
  const clean1 = w("summer", "n. 夏天");
  const clean2 = w("winter", "n. 冬天");
  const atlas = atlasOf([spring, fountain, clean1, clean2]);
  const options = distractors(atlas, spring, "meaning", 1);
  assert.ok(options.includes(spring.id), "the correct answer is always present");
  assert.ok(!options.includes(fountain.id), "a word meaning 泉水 must not be a distractor for spring");
});

test("never offers two distractors that share a meaning", () => {
  const spring = w("spring", "n. 春天");
  const car = w("car", "n. 小汽车；轿车");
  const automobile = w("automobile", "n. 轿车"); // shares 轿车 with car, different full gloss
  const book = w("book", "n. 书本");
  const atlas = atlasOf([spring, car, automobile, book]);
  const options = distractors(atlas, spring, "meaning", 1);
  assert.ok(!(options.includes(car.id) && options.includes(automobile.id)), "car and automobile share 轿车; only one may appear");
});


test("due reviews put the least retrievable review card first", async () => {
  const { dueIds } = await import("./session");
  const { emptyProgress } = await import("./store");
  const now = Date.UTC(2026, 10, 1);
  const p = emptyProgress("test");
  const makeCard = (stability: number, due: number) => ({
    due, s: stability, d: 5, el: 10, sd: 10, ls: 0, reps: 4, lapses: 0,
    st: 2 as const, last: now - 10 * 86400000, seen: now - 30 * 86400000,
  });
  p.cards = {
    stable: makeCard(30, now - 86400000),
    fragile: makeCard(2, now - 86400000),
  };
  assert.deepEqual(dueIds(p, now), ["fragile", "stable"]);
});

test("short-term relearning steps are kept ahead of long-term reviews", async () => {
  const { dueIds } = await import("./session");
  const { emptyProgress } = await import("./store");
  const now = Date.UTC(2026, 10, 1);
  const p = emptyProgress("test");
  p.cards = {
    review: { due: now - 86400000, s: 20, d: 5, el: 10, sd: 10, ls: 0, reps: 4, lapses: 0, st: 2, last: now - 10 * 86400000, seen: now - 30 * 86400000 },
    relearning: { due: now - 60000, s: 1, d: 7, el: 0, sd: 0, ls: 1, reps: 3, lapses: 1, st: 3, last: now - 60000, seen: now - 30 * 86400000 },
  };
  assert.deepEqual(dueIds(p, now), ["relearning", "review"]);
});


test("each new word gets its own sentence read-along immediately after introduction", async () => {
  const { emptyProgress, defaultSettings } = await import("./store");
  const words = [
    w("apple", "n. 苹果"),
    w("book", "n. 书"),
    w("cat", "n. 猫"),
    w("dog", "n. 狗"),
  ];
  const atlas = {
    words,
    byId: new Map(words.map((word) => [word.id, word])),
    count: words.length,
  } as unknown as Atlas;
  const progress = emptyProgress("test");
  const session = buildSession(atlas, progress, { ...defaultSettings, dailyNew: 2, startLevel: 0 });
  const sentenceSteps = session.steps.filter((step) => step.kind === "sentence-read-along");
  assert.equal(sentenceSteps.length, session.newIds.length);
  for (const id of session.newIds) {
    const introIndex = session.steps.findIndex((step) => step.id === id && step.kind === "intro");
    assert.ok(introIndex >= 0, `intro step exists for ${id}`);
    assert.deepEqual(session.steps[introIndex + 1], { id, kind: "sentence-read-along" });
  }
});

test("review-only sessions do not add new-word sentence read-alongs", async () => {
  const { emptyProgress, defaultSettings } = await import("./store");
  const words = [w("apple", "n. 苹果"), w("book", "n. 书"), w("cat", "n. 猫"), w("dog", "n. 狗")];
  const atlas = { words, byId: new Map(words.map((word) => [word.id, word])), count: words.length } as unknown as Atlas;
  const progress = emptyProgress("test");
  const session = buildSession(atlas, progress, { ...defaultSettings, dailyNew: 2 }, { reviewOnly: true });
  assert.equal(session.steps.some((step) => step.kind === "sentence-read-along"), false);
});

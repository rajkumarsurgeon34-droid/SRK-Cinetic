import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFilm, timeline, filmDuration, fitToLength, parseMarks, TAIL } from "../www/js/engine.js";
import { quickDraft, parseJson, TEMPLATES, systemPrompt } from "../www/js/script.js";

test("stars mark highlighted words, even next to punctuation", () => {
  const w = parseMarks("Care that is *close*, clean and on time");
  assert.deepEqual(w.map((x) => x.w), ["Care", "that", "is", "close,", "clean", "and", "on", "time"]);
  assert.deepEqual(w.map((x) => x.hi), [false, false, false, true, false, false, false, false]);
  assert.deepEqual(parseMarks("*two words* after").map((x) => x.hi), [true, true, false]);
});

test("normalizeFilm cleans anything", () => {
  const f = normalizeFilm({ format: "bad", palette: "nope", bpm: 999, scenes: [{ type: "weird", text: "Hi" }, null, { type: "list", text: "a, b, c" }, { type: "title" }] });
  assert.equal(f.format, "16:9");
  assert.equal(f.palette, "cobalt");
  assert.equal(f.bpm, 150);
  assert.equal(f.scenes.length, 2);
  assert.equal(f.scenes[0].type, "statement");
  assert.deepEqual(f.scenes[1].items, ["a", "b", "c"]);
  assert.equal(normalizeFilm({}).scenes.length, 1);
});

test("timeline and length", () => {
  const f = normalizeFilm({ bpm: 120, scenes: [{ type: "title", text: "A", beats: 4 }, { type: "punch", text: "B c", beats: 8 }] });
  const tl = timeline(f);
  assert.equal(tl[0].end, 2);
  assert.equal(tl[1].start, 2);
  assert.equal(filmDuration(f), 6 + TAIL);
  fitToLength(f, 12);
  assert.ok(Math.abs(filmDuration(f) - TAIL - 12) < 1.1);
});

test("quick draft makes a usable film from plain text", () => {
  const f = quickDraft({ brief: "SRK PDF is a free app. Merge, scan, sign and share. Used by 5000 doctors. Works offline.", kind: "launch", seconds: 20, format: "9:16", palette: "coral", music: "calm", name: "SRK PDF" });
  assert.equal(f.format, "9:16");
  assert.equal(f.scenes[0].type, "title");
  assert.equal(f.scenes.at(-1).type, "logo");
  assert.ok(f.scenes.some((s) => s.type === "counter"));
  assert.ok(f.scenes.some((s) => s.type === "list"));
  assert.ok(Math.abs(filmDuration(f) - TAIL - 20) < 2);
});

test("AI replies are parsed even with fences", () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Here: {"a":2} ok'), { a: 2 });
  assert.equal(parseJson("nothing"), null);
  assert.match(systemPrompt(), /logo/);
});

test("templates are valid", () => {
  for (const t of TEMPLATES) {
    const f = normalizeFilm(t.film);
    assert.equal(f.scenes.length, t.film.scenes.length, t.id);
  }
});

test("long films up to 3 minutes", () => {
  const scenes = Array.from({ length: 30 }, (_, i) => ({ type: i % 2 ? "punch" : "statement", text: "Scene " + i, beats: 8 }));
  const f = normalizeFilm({ bpm: 110, scenes });
  assert.equal(f.scenes.length, 30);
  fitToLength(f, 180);
  assert.ok(Math.abs(filmDuration(f) - TAIL - 180) < 6, String(filmDuration(f)));
  assert.equal(normalizeFilm({ scenes: Array.from({ length: 60 }, () => ({ type: "title", text: "x" })) }).scenes.length, 40);
});

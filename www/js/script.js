// SRK Cinetic — turning a brief into a film script (Google Gemini, or a quick local draft).
import { fitToLength, normalizeFilm, SCENE_TYPES } from "./engine.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_MODEL = "gemini-2.5-flash";

export const KINDS = {
  launch: "Launch / ad",
  feature: "Feature update",
  explainer: "Explainer",
  announce: "Announcement",
};

export function systemPrompt() {
  const types = Object.entries(SCENE_TYPES).map(([k, v]) => `- "${k}": ${v.hint}`).join("\n");
  return `You are SRK Cinetic, a motion designer who writes short kinetic-typography films.
Write a film script as JSON only. The film is words in motion: no voice-over, no photos. It must make sense on mute.

Scene types:
${types}

Rules:
- Start in action: the first scene grabs attention (a "title" or "punch").
- One idea per scene. Use few words: title 1-3 words, punch 2-6 words, statement up to 12 words, list items up to 4 words each.
- Mark at most one key word per scene with *stars* (punch and statement scenes).
- Mix scene types; never two of the same type in a row.
- End with a "logo" scene: text = the name, sub = a short tagline or call to action.
- "beats" is how long a scene lasts in musical beats (2-24). Give heavier scenes more beats.
- "compare": text = the old way, sub = the new way.
- "counter": text = the number with its unit (e.g. "98%", "10x", "₹499"), sub = what it means.
- "list": text = an optional short heading, items = 2-4 short points.
- Only state facts that are in the brief. Do not invent numbers; skip "counter" if the brief gives none.
- Write in the language of the brief.

Return: {"title": string, "bpm": number 90-130, "scenes": [{"type": string, "text": string, "sub": string, "items": [string], "beats": number}]}`;
}

export function userPrompt({ brief, kind, seconds }) {
  return `Kind of film: ${KINDS[kind] || kind}
Target length: about ${seconds} seconds (${Math.min(40, Math.max(4, Math.round(seconds / 4.5)))}-${Math.min(40, Math.max(5, Math.round(seconds / 3)))} scenes).${seconds > 50 ? " This is a longer film: build it in parts (hook, problem, what it is, how it works, proof, details, call to action) and keep every scene new." : ""}
Brief:
${brief}`;
}

/** Ask Gemini for a script. Returns a normalized film (format/palette/music filled from opts). */
export async function writeWithAI({ apiKey, model = DEFAULT_MODEL, brief, kind, seconds, format, palette, music, signal }) {
  if (!apiKey) throw new Error("Add your Google Gemini API key in Settings first.");
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt() }] },
    contents: [{ role: "user", parts: [{ text: userPrompt({ brief, kind, seconds }) }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.9 },
  };
  const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `Gemini error ${r.status}`);
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  const data = parseJson(text);
  if (!data) throw new Error("The AI reply was not a script. Try again.");
  const film = normalizeFilm({ ...data, format, palette, music });
  fitToLength(film, seconds);
  return film;
}

export function parseJson(text) {
  if (!text) return null;
  const s = String(text).replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").trim();
  try { return JSON.parse(s); } catch (e) { /* try to find the object */ }
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; } }
  return null;
}

export async function listModels(apiKey) {
  const r = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(apiKey)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `Gemini error ${r.status}`);
  return (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name))
    .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name }));
}

/** A quick script without AI: the brief's own sentences become scenes. */
export function quickDraft({ brief, kind, seconds, format, palette, music, name }) {
  const clean = String(brief || "").replace(/\s+/g, " ").trim();
  const sentences = clean.split(/(?<=[.!?।])\s+/).map((x) => x.trim().replace(/[.!?।]+$/, "")).filter(Boolean);
  const brand = (name || guessName(clean) || "Your Brand").slice(0, 28);
  const scenes = [{ type: "title", text: brand, sub: sentences[0] && sentences[0].length <= 60 ? sentences[0] : "", beats: 6 }];
  const rest = sentences.slice(scenes[0].sub ? 1 : 0);
  const numbers = [];
  rest.forEach((s, i) => {
    const num = s.match(/(₹|\$|Rs\.?\s?)?\d[\d,]*(\.\d+)?\s?(%|x|\+|k|K|L|lakh|cr)?/);
    const parts = s.split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
    if (num && !numbers.length) {
      numbers.push(num[0]);
      scenes.push({ type: "counter", text: num[0].replace(/\s/g, ""), sub: s.replace(num[0], "").trim().slice(0, 60), beats: 8 });
    } else if (parts.length >= 3 && parts.every((p) => p.split(" ").length <= 5)) {
      scenes.push({ type: "list", text: "", items: parts.slice(0, 4), beats: 10 });
    } else if (s.split(" ").length <= 6) {
      scenes.push({ type: "punch", text: markLongest(s), beats: 8 });
    } else {
      scenes.push({ type: "statement", text: markLongest(s.split(" ").slice(0, 14).join(" ")), beats: 8 });
    }
  });
  scenes.push({ type: "logo", text: brand, sub: kind === "launch" ? "Available now" : kind === "announce" ? "See you there" : "", beats: 8 });
  const film = normalizeFilm({ title: brand, format, palette, music, bpm: kind === "explainer" ? 100 : 116, scenes: avoidRepeats(scenes) });
  fitToLength(film, seconds);
  return film;
}

function guessName(text) {
  const m = text.match(/\b([A-Z][\w]*(?:\s+[A-Z][\w]*){0,2})\b/);
  return m ? m[1] : "";
}
function markLongest(s) {
  const words = s.split(" ");
  let best = 0;
  words.forEach((w, i) => { if (w.replace(/\W/g, "").length > words[best].replace(/\W/g, "").length) best = i; });
  words[best] = `*${words[best]}*`;
  return words.join(" ");
}
function avoidRepeats(scenes) {
  for (let i = 1; i < scenes.length; i++) {
    if (scenes[i].type === scenes[i - 1].type && scenes[i].type === "statement") scenes[i].type = "punch";
    else if (scenes[i].type === scenes[i - 1].type && scenes[i].type === "punch") scenes[i].type = "statement";
  }
  return scenes;
}

/** Ready-made films to start from. */
export const TEMPLATES = [
  {
    id: "launch", name: "App launch",
    film: { title: "SRK PDF launch", palette: "cobalt", music: "pulse", bpm: 118, format: "16:9", scenes: [
      { type: "punch", text: "Too many *PDF* apps?", beats: 6 },
      { type: "title", text: "SRK PDF", sub: "Read. Edit. Sign. One app.", beats: 7 },
      { type: "list", text: "Everything in one place", items: ["Merge and split", "Scan documents", "Sign in seconds", "Works offline"], beats: 11 },
      { type: "compare", text: "Five apps and ads", sub: "One clean app", beats: 9 },
      { type: "statement", text: "Built for doctors, students and *busy* people", beats: 8 },
      { type: "logo", text: "SRK PDF", sub: "Free on Android", beats: 8 },
    ] },
  },
  {
    id: "clinic", name: "Clinic opening",
    film: { title: "Clinic opening", palette: "clinic", music: "calm", bpm: 100, format: "9:16", scenes: [
      { type: "title", text: "Now Open", sub: "Your neighbourhood clinic", beats: 6 },
      { type: "list", text: "We offer", items: ["General surgery", "Minor procedures", "Wound care", "Health checks"], beats: 10 },
      { type: "statement", text: "Care that is *close*, clean and on time", beats: 8 },
      { type: "logo", text: "City Clinic", sub: "Open Monday to Saturday", beats: 9 },
    ] },
  },
  {
    id: "explainer", name: "Quick explainer",
    film: { title: "Why hand washing", palette: "forest", music: "calm", bpm: 96, format: "1:1", scenes: [
      { type: "punch", text: "Why *20* seconds?", beats: 6 },
      { type: "statement", text: "Soap needs time to break the *oily* layer that holds germs", beats: 9 },
      { type: "list", text: "Don't miss", items: ["Thumbs", "Fingertips", "Between fingers", "Wrists"], beats: 10 },
      { type: "compare", text: "A quick rinse", sub: "20 seconds with soap", beats: 9 },
      { type: "logo", text: "Wash well", sub: "Stay well", beats: 7 },
    ] },
  },
  {
    id: "announce", name: "Course announcement",
    film: { title: "NEET coaching", palette: "sunset", music: "pulse", bpm: 122, format: "9:16", scenes: [
      { type: "title", text: "NEET 2027", sub: "New batch starts soon", beats: 6 },
      { type: "punch", text: "Learn *smarter*, not longer", beats: 7 },
      { type: "list", text: "What you get", items: ["Daily MCQs", "Doctor mentors", "Weekly tests"], beats: 10 },
      { type: "logo", text: "Join now", sub: "Limited seats", beats: 8 },
    ] },
  },
];

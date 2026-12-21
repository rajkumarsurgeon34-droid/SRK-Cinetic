// SRK Cinetic — the app screens.
import { drawFrame, filmDuration, FORMATS, normalizeFilm, PALETTES, SCENE_TYPES, timeline, defaultBeats } from "./engine.js";
import { playScore } from "./music.js";
import { DEFAULT_MODEL, KINDS, listModels, quickDraft, TEMPLATES, writeWithAI } from "./script.js";
import { recordFilm, extFor, bestType } from "./recorder.js";
import * as native from "./native.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem("srkc." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("srkc." + k, JSON.stringify(v)); } catch (e) { toast("Phone storage is full"); } },
};

const opts = Object.assign({ kind: "launch", format: "16:9", palette: "cobalt", music: "pulse", len: 20 }, store.get("opts", {}));
let film = null;      // the film in the studio
let filmId = null;    // its id in My films
let playing = null;   // {actx, score, at, from}
let previewT = 0;
let poster = true;   // before the first play/scrub, show a frame from scene 1 instead of the opening wipe

// ——— helpers ———
let toastTimer = 0;
function toast(msg, ms = 2600) {
  const el = $("toast"); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
function chips(el, options, value, onPick) {
  el.innerHTML = "";
  for (const [v, label] of Object.entries(options)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip" + (v === value ? " on" : ""); b.textContent = label;
    b.onclick = () => { [...el.children].forEach((c) => c.classList.remove("on")); b.classList.add("on"); onPick(v); };
    el.appendChild(b);
  }
}
function swatches(el, value, onPick) {
  el.innerHTML = "";
  for (const [k, p] of Object.entries(PALETTES)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "swatch" + (k === value ? " on" : "");
    b.innerHTML = `<div class="dots"><i style="background:${p.bg}"></i><i style="background:${p.accent}"></i><i style="background:${p.accent2}"></i><i style="background:${p.ink}"></i></div>${p.name}`;
    b.onclick = () => { [...el.children].forEach((c) => c.classList.remove("on")); b.classList.add("on"); onPick(k); };
    el.appendChild(b);
  }
}
const FORMAT_LABELS = { "16:9": "Landscape", "9:16": "Portrait (Reels)", "1:1": "Square" };
const MUSIC_LABELS = { pulse: "Pulse (energetic)", calm: "Calm", none: "No music" };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function thumb(f, width = 240, t) {
  const fm = FORMATS[f.format];
  const c = document.createElement("canvas");
  c.width = width; c.height = Math.round(width * fm.h / fm.w);
  const tl = timeline(f);
  const seg = tl[Math.min(1, tl.length - 1)];
  drawFrame(c.getContext("2d"), f, t ?? Math.min(seg.end - 0.05, seg.start + seg.dur * 0.75), c.width, c.height);
  return c;
}

// ——— tabs ———
function show(view) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  if (view !== "studio") stop();
  if (view === "films") renderFilms();
  if (view === "studio" && !film) { toast("Create a film first"); show("create"); return; }
  if (view === "studio") { sizePreview(); drawPreview(); }
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => show(b.dataset.view)));
window.srkBack = () => {
  if (!$("overlay").hidden) return true;
  const active = document.querySelector(".view.active").id;
  if (active !== "view-create") { show("create"); return true; }
  return false;
};

// ——— create ———
function initCreate() {
  $("brief").value = store.get("brief", "");
  $("brand").value = store.get("brand", "");
  $("brief").oninput = () => store.set("brief", $("brief").value);
  $("brand").oninput = () => store.set("brand", $("brand").value);
  const save = () => store.set("opts", opts);
  chips($("kind"), KINDS, opts.kind, (v) => { opts.kind = v; save(); });
  chips($("format"), FORMAT_LABELS, opts.format, (v) => { opts.format = v; save(); });
  swatches($("palette"), opts.palette, (v) => { opts.palette = v; save(); });
  chips($("music"), MUSIC_LABELS, opts.music, (v) => { opts.music = v; save(); });
  const lenText = (s) => (s < 60 ? s + " s" : Math.floor(s / 60) + " min" + (s % 60 ? " " + (s % 60) + " s" : ""));
  const setLen = (v) => { opts.len = v; $("len").value = v; $("lenLabel").textContent = lenText(v); save(); };
  setLen(Math.min(180, Math.max(10, opts.len)));
  $("len").oninput = () => setLen(+$("len").value);
  chips($("lenPresets"), { 15: "15 s", 30: "30 s", 60: "1 min", 90: "1½ min", 120: "2 min", 180: "3 min" }, String(opts.len), (v) => setLen(+v));

  $("btnAI").onclick = async () => {
    const brief = $("brief").value.trim();
    if (brief.length < 8) { toast("Write a short brief first"); $("brief").focus(); return; }
    const apiKey = store.get("apiKey", "");
    if (!apiKey) { toast("Add your Gemini key in Settings (or use Quick draft)", 3500); show("settings"); return; }
    const b = $("btnAI"); b.disabled = true; b.innerHTML = '<span class="spin"></span>Writing…';
    $("aiNote").textContent = "";
    try {
      const brand = $("brand").value.trim();
      const f = await writeWithAI({ apiKey, model: store.get("model", DEFAULT_MODEL), brief: brand ? `Name: ${brand}\n${brief}` : brief, kind: opts.kind, seconds: opts.len, format: opts.format, palette: opts.palette, music: opts.music });
      openFilm(f, null);
    } catch (e) {
      $("aiNote").textContent = "AI could not write it: " + (e.message || e) + " — try again or use Quick draft.";
    } finally { b.disabled = false; b.textContent = "✨ Write with AI"; }
  };
  $("btnQuick").onclick = () => {
    const brief = $("brief").value.trim();
    if (brief.length < 4) { toast("Write a short brief first"); $("brief").focus(); return; }
    openFilm(quickDraft({ brief, kind: opts.kind, seconds: opts.len, format: opts.format, palette: opts.palette, music: opts.music, name: $("brand").value.trim() }), null);
    toast("Draft ready — edit the scenes, then Make video");
  };

  const tg = $("templates");
  for (const t of TEMPLATES) {
    const f = normalizeFilm(t.film);
    const b = document.createElement("button");
    b.type = "button"; b.className = "tpl";
    b.appendChild(thumb(f, 320));
    const label = document.createElement("b"); label.textContent = t.name; b.appendChild(label);
    b.onclick = () => openFilm(normalizeFilm(JSON.parse(JSON.stringify(t.film))), null);
    tg.appendChild(b);
  }
}

// ——— studio ———
function openFilm(f, id) {
  stop();
  film = normalizeFilm(f);
  filmId = id || "f" + Date.now().toString(36);
  previewT = 0; poster = true;
  saveFilm();
  renderStudio();
  show("studio");
}

let saveTimer = 0;
function saveFilm() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const films = store.get("films", []);
    const i = films.findIndex((x) => x.id === filmId);
    const rec = { id: filmId, updated: Date.now(), film };
    if (i >= 0) films[i] = rec; else films.unshift(rec);
    store.set("films", films.slice(0, 60));
  }, 300);
}
function changed(redrawList = false) {
  film = normalizeFilm(film);
  saveFilm();
  if (playing) { const t = currentT(); stop(); previewT = t; }
  if (redrawList) renderScenes();
  sizePreview();
  drawPreview();
}

function renderStudio() {
  $("fTitle").value = film.title;
  $("fTitle").oninput = () => { film.title = $("fTitle").value; saveFilm(); };
  chips($("fFormat"), FORMAT_LABELS, film.format, (v) => { film.format = v; changed(); });
  swatches($("fPalette"), film.palette, (v) => { film.palette = v; changed(); });
  chips($("fMusic"), MUSIC_LABELS, film.music, (v) => { film.music = v; changed(); });
  $("fBpm").value = film.bpm; $("bpmLabel").textContent = film.bpm;
  $("fBpm").oninput = () => { film.bpm = +$("fBpm").value; $("bpmLabel").textContent = film.bpm; changed(); };
  renderScenes();
  sizePreview();
  drawPreview();
}

function renderScenes() {
  const box = $("scenes");
  box.innerHTML = "";
  const tl = timeline(film);
  film.scenes.forEach((s, i) => {
    const el = document.createElement("div");
    el.className = "scene"; el.dataset.i = i;
    const typeOpts = Object.entries(SCENE_TYPES).map(([k, v]) => `<option value="${k}" ${k === s.type ? "selected" : ""}>${v.label}</option>`).join("");
    const subLabel = { title: "Small line under it", counter: "What the number means", compare: "Now (the new way)", logo: "Tagline", statement: "Small line under it" }[s.type];
    const textLabel = { compare: "Before (the old way)", counter: "Number (e.g. 98%, 10x, ₹499)", list: "Heading (optional)", logo: "Name", title: "Title" }[s.type] || "Text";
    el.innerHTML = `
      <div class="head"><span class="num">${i + 1}</span><select aria-label="Scene type">${typeOpts}</select></div>
      <p class="hint">${esc(SCENE_TYPES[s.type].hint)}</p>
      <label><span>${textLabel}</span><input type="text" data-k="text" value="${esc(s.text)}"></label>
      ${s.type === "list" ? `<label><span>Points (one per line, up to 4)</span><textarea rows="4" data-k="items">${esc(s.items.join("\n"))}</textarea></label>` : ""}
      ${subLabel ? `<label><span>${subLabel}</span><input type="text" data-k="sub" value="${esc(s.sub)}"></label>` : ""}
      <div class="tools">
        <div class="beats"><button class="btn small" data-a="minus">−</button><b>${(tl[i].dur).toFixed(1)} s</b><button class="btn small" data-a="plus">＋</button></div>
        <span class="grow"></span>
        <button class="btn small" data-a="up" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="btn small" data-a="down" ${i === film.scenes.length - 1 ? "disabled" : ""}>↓</button>
        <button class="btn small danger" data-a="del">Delete</button>
      </div>`;
    el.querySelector("select").onchange = (e) => { s.type = e.target.value; s.beats = defaultBeats(s.type); changed(true); jumpTo(i); };
    el.querySelectorAll("[data-k]").forEach((inp) => {
      inp.oninput = () => {
        const k = inp.dataset.k;
        if (k === "items") s.items = inp.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 4);
        else s[k] = inp.value;
        film = normalizeFilm(film); saveFilm(); drawPreview();
      };
      inp.onfocus = () => jumpTo(i);
    });
    el.querySelectorAll("[data-a]").forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const a = b.dataset.a;
      if (a === "minus") s.beats = Math.max(2, s.beats - 1);
      if (a === "plus") s.beats = Math.min(32, s.beats + 1);
      if (a === "up" && i > 0) [film.scenes[i - 1], film.scenes[i]] = [film.scenes[i], film.scenes[i - 1]];
      if (a === "down" && i < film.scenes.length - 1) [film.scenes[i + 1], film.scenes[i]] = [film.scenes[i], film.scenes[i + 1]];
      if (a === "del") { if (film.scenes.length <= 1) { toast("A film needs at least one scene"); return; } film.scenes.splice(i, 1); }
      changed(true);
    }));
    el.onclick = (e) => { if (!e.target.closest("input,textarea,select,button")) jumpTo(i); };
    box.appendChild(el);
  });
  markScene();
}
function jumpTo(i) {
  const seg = timeline(film)[i];
  if (!seg) return;
  stop(); poster = false;
  previewT = Math.min(seg.end - 0.05, seg.start + Math.min(seg.dur * 0.8, 2.2));
  drawPreview();
}
$("btnAddScene").onclick = () => {
  if (film.scenes.length >= 40) { toast("40 scenes is the most a film can have"); return; }
  film.scenes.push({ type: "statement", text: "Your *new* line here", sub: "", items: [], beats: 8 });
  changed(true);
  jumpTo(film.scenes.length - 1);
  $("scenes").lastElementChild.scrollIntoView({ behavior: "smooth", block: "center" });
};

// ——— preview ———
const pv = $("preview");
function sizePreview() {
  if (!film) return;
  const fm = FORMATS[film.format];
  const scale = Math.min(1, 960 / Math.max(fm.w, fm.h)) * (window.devicePixelRatio > 1.5 ? 1 : 0.75);
  pv.width = Math.round(fm.w * scale); pv.height = Math.round(fm.h * scale);
}
function currentT() { return playing ? playing.from + (playing.actx.currentTime - playing.at) : poster ? posterT() : previewT; }
function posterT() { const s = timeline(film)[0]; return Math.min(s.end - 0.1, 1.4); }
function drawPreview() {
  if (!film) return;
  const d = filmDuration(film);
  const t = Math.min(d, currentT());
  drawFrame(pv.getContext("2d"), film, t, pv.width, pv.height);
  $("scrub").value = Math.round((t / d) * 1000);
  $("time").textContent = `${t.toFixed(1)} / ${d.toFixed(1)} s`;
  markScene(t);
}
let lastMarked = -1;
function markScene(t = currentT()) {
  const tl = timeline(film);
  let idx = tl.findIndex((s) => t < s.end); if (idx < 0) idx = tl.length - 1;
  if (idx === lastMarked && $("scenes").querySelector(".now")) return;
  lastMarked = idx;
  $("scenes").querySelectorAll(".scene").forEach((el) => el.classList.toggle("now", +el.dataset.i === idx));
}
function play() {
  if (poster) { poster = false; previewT = 0; }
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC();
  const d = filmDuration(film);
  if (previewT >= d - 0.05) previewT = 0;
  const at = actx.currentTime + 0.08;
  const score = playScore(actx, film, actx.destination, at, previewT);
  playing = { actx, score, at, from: previewT };
  $("btnPlay").textContent = "❚❚";
  const loop = () => {
    if (!playing) return;
    const t = currentT();
    if (t >= d) { stop(); previewT = d; drawPreview(); return; }
    drawPreview();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
function stop() {
  if (!playing) return;
  previewT = currentT();
  const p = playing; playing = null;
  try { p.score.stop(); } catch (e) { /* closed */ }
  setTimeout(() => p.actx.close().catch(() => {}), 150);
  $("btnPlay").textContent = "▶";
}
$("btnPlay").onclick = () => (playing ? stop() : play());
$("scrub").oninput = () => { stop(); poster = false; previewT = (+$("scrub").value / 1000) * filmDuration(film); drawPreview(); };
document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
window.addEventListener("resize", () => { if (film) { sizePreview(); drawPreview(); } });

// ——— export ———
let lastExport = null;
$("btnExport").onclick = async () => {
  stop();
  if (!bestType()) { toast("This phone can't record video. Update Android System WebView from the Play Store.", 5000); return; }
  const q = +$("quality").value;
  const fm = FORMATS[film.format];
  const k = q / Math.min(fm.w, fm.h);
  const width = Math.round(fm.w * k / 2) * 2, height = Math.round(fm.h * k / 2) * 2;
  const ov = $("overlay"), oc = $("ovCanvas");
  oc.width = Math.round(width / 3); oc.height = Math.round(height / 3);
  const octx = oc.getContext("2d");
  $("ovTitle").textContent = "Making your video…";
  $("ovNote").textContent = "Keep this screen open. The film plays once while it records (" + filmDuration(film).toFixed(0) + " s).";
  $("ovBar").style.width = "0%";
  const btns = $("ovButtons"); btns.innerHTML = "";
  const cancel = document.createElement("button"); cancel.className = "btn"; cancel.textContent = "Cancel"; btns.appendChild(cancel);
  ov.hidden = false;
  native.keepAwake(true);
  const job = recordFilm(film, {
    width, height, fps: 30,
    onProgress: (p) => { $("ovBar").style.width = (p * 100).toFixed(1) + "%"; },
    onFrame: (c) => octx.drawImage(c, 0, 0, oc.width, oc.height),
  });
  cancel.onclick = () => job.cancel();
  try {
    const blob = await job.promise;
    const safe = (film.title || "film").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, " ").slice(0, 40) || "film";
    const name = `SRK Cinetic - ${safe} - ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.${extFor(blob.type)}`;
    $("ovTitle").textContent = "Saving…";
    const saved = await native.saveVideo(name, blob, (p) => { $("ovNote").textContent = `Saving ${(p * 100).toFixed(0)}%`; });
    lastExport = { saved, blob, name };
    $("ovTitle").textContent = saved.ok ? "Your video is ready 🎉" : "Could not save";
    $("ovNote").textContent = saved.message + ` (${(blob.size / 1048576).toFixed(1)} MB)`;
    btns.innerHTML = "";
    if (saved.ok) {
      if (native.platform() === "android") addBtn(btns, "▶ Open", () => native.openVideo(saved), true);
      addBtn(btns, "Share", async () => { const m = await native.shareVideo(saved, blob, name); if (m) toast(m); });
    }
    addBtn(btns, "Close", () => { ov.hidden = true; });
  } catch (e) {
    if (e.message === "cancelled") { ov.hidden = true; toast("Cancelled"); }
    else {
      $("ovTitle").textContent = "Something went wrong";
      $("ovNote").textContent = e.message || String(e);
      btns.innerHTML = ""; addBtn(btns, "Close", () => { ov.hidden = true; });
    }
  } finally { native.keepAwake(false); }
};
function addBtn(box, label, fn, primary) {
  const b = document.createElement("button"); b.className = "btn" + (primary ? " primary" : ""); b.textContent = label; b.onclick = fn; box.appendChild(b);
}

// ——— my films ———
function renderFilms() {
  const box = $("films");
  const films = store.get("films", []);
  box.innerHTML = films.length ? "" : '<p class="note">Films you make are kept here on this phone.</p>';
  for (const rec of films) {
    const f = normalizeFilm(rec.film);
    const el = document.createElement("div"); el.className = "film";
    el.appendChild(thumb(f, 240));
    const info = document.createElement("div"); info.className = "info";
    info.innerHTML = `<b>${esc(f.title)}</b><span>${f.scenes.length} scenes · ${filmDuration(f).toFixed(0)} s · ${FORMAT_LABELS[f.format]}</span><br><span>${new Date(rec.updated).toLocaleString()}</span>`;
    el.appendChild(info);
    const acts = document.createElement("div"); acts.className = "acts";
    addBtn(acts, "Open", () => openFilm(f, rec.id), true);
    addBtn(acts, "Copy", () => openFilm(JSON.parse(JSON.stringify(f)), null));
    addBtn(acts, "Delete", () => {
      if (!confirm(`Delete “${f.title}”?`)) return;
      store.set("films", store.get("films", []).filter((x) => x.id !== rec.id));
      if (filmId === rec.id) { film = null; filmId = null; }
      renderFilms();
    });
    el.appendChild(acts);
    box.appendChild(el);
  }
}

// ——— settings ———
function initSettings() {
  $("apiKey").value = store.get("apiKey", "");
  const fillModels = (list) => {
    const cur = store.get("model", DEFAULT_MODEL);
    const ids = list && list.length ? list : [{ id: DEFAULT_MODEL, label: "Gemini 2.5 Flash" }, { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" }, { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite" }];
    if (!ids.some((m) => m.id === cur)) ids.unshift({ id: cur, label: cur });
    $("model").innerHTML = ids.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? "selected" : ""}>${esc(m.label)}</option>`).join("");
  };
  fillModels(store.get("models", null));
  $("model").onchange = () => store.set("model", $("model").value);
  $("btnSaveKey").onclick = () => { store.set("apiKey", $("apiKey").value.trim()); toast("Saved"); };
  $("btnModels").onclick = async () => {
    const key = $("apiKey").value.trim();
    if (!key) { toast("Paste your key first"); return; }
    store.set("apiKey", key);
    $("keyNote").textContent = "Checking…";
    try {
      const list = await listModels(key);
      store.set("models", list); fillModels(list);
      $("keyNote").textContent = `Key works ✓ — ${list.length} models available.`;
    } catch (e) { $("keyNote").textContent = "Key problem: " + (e.message || e); }
  };
  $("keyLink").onclick = (e) => { e.preventDefault(); native.openUrl("https://aistudio.google.com/apikey"); };
  $("ver").textContent = native.appVersion() === "web" ? "" : "v" + native.appVersion();
}

// ——— start ———
(async () => {
  try { await Promise.all([document.fonts.load('80px "SRK Anton"'), document.fonts.load('700 40px "SRK Poppins"'), document.fonts.load('500 40px "SRK Poppins"')]); } catch (e) { /* system fonts */ }
  initCreate();
  initSettings();
  const films = store.get("films", []);
  if (films.length) { film = normalizeFilm(films[0].film); filmId = films[0].id; renderStudio(); }
})();

// Text shared from another app (WhatsApp, Notes, Chrome…) becomes the brief.
window.srkSharedText = (text) => {
  $("brief").value = String(text).slice(0, 2000);
  store.set("brief", $("brief").value);
  show("create");
  toast("Brief added — choose the options, then Write with AI");
};

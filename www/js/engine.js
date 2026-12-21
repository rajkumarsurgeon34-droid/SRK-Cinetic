// SRK Cinetic — the film engine.
// A film is plain data (see normalizeFilm). drawFrame(ctx, film, t, W, H) paints the exact
// frame at time t (seconds), so the preview, the scrubber and the exported video always match.

export const PALETTES = {
  cobalt:   { name: "Cobalt",   bg: "#F4F1EA", ink: "#10131A", accent: "#0B5FD9", accent2: "#FFB020", soft: "#DDE6F5" },
  coral:    { name: "Coral",    bg: "#FFF6EF", ink: "#1E1414", accent: "#F2545B", accent2: "#2E86AB", soft: "#FBE1DA" },
  midnight: { name: "Midnight", bg: "#0B1020", ink: "#F4F6FB", accent: "#4F8CFF", accent2: "#FFD166", soft: "#18213A" },
  forest:   { name: "Forest",   bg: "#F1F5EE", ink: "#0F1F17", accent: "#1F8A5B", accent2: "#F4A259", soft: "#D6E6DA" },
  sunset:   { name: "Sunset",   bg: "#1B0F24", ink: "#FFF4EC", accent: "#FF6B35", accent2: "#F7C548", soft: "#2E1A3A" },
  mono:     { name: "Mono",     bg: "#FFFFFF", ink: "#0A0A0A", accent: "#0A0A0A", accent2: "#E63946", soft: "#EDEDED" },
  clinic:   { name: "Clinic",   bg: "#F3FAFB", ink: "#0E2A33", accent: "#0E9AA7", accent2: "#F6511D", soft: "#D3EEF0" },
};

export const FORMATS = {
  "16:9": { label: "Landscape 16:9", w: 1280, h: 720 },
  "9:16": { label: "Portrait 9:16 (Reels, Status)", w: 720, h: 1280 },
  "1:1":  { label: "Square 1:1", w: 1080, h: 1080 },
};

export const SCENE_TYPES = {
  title:     { label: "Big title",        hint: "One to three words. Letters rise one by one." },
  punch:     { label: "Word punch",       hint: "A short line. Each word hits on the beat. Put *stars* around a word to colour it." },
  statement: { label: "Statement",        hint: "One sentence. Words slide in; *starred* words get a highlight." },
  counter:   { label: "Number",           hint: "A number like 98%, 10x or ₹499 that counts up, with a label." },
  list:      { label: "List",             hint: "Two to four short points that tick in one after another." },
  compare:   { label: "Before → After",   hint: "The old way (struck out), then the new way." },
  logo:      { label: "End card",         hint: "Your name or brand, with a tagline." },
};

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
export const ease = {
  out: (k) => 1 - Math.pow(1 - clamp(k), 3),
  inOut: (k) => { k = clamp(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; },
  expo: (k) => { k = clamp(k); return k === 1 ? 1 : 1 - Math.pow(2, -10 * k); },
  back: (k) => { k = clamp(k); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
};

const DISPLAY = '"SRK Anton", "Anton", Impact, sans-serif';
const BODY_B = '"SRK Poppins", "Poppins", Roboto, sans-serif';

/** Make any loosely-shaped object (from the AI, storage or the editor) into a safe film. */
export function normalizeFilm(f = {}) {
  const film = {
    title: String(f.title || "Untitled film").slice(0, 80),
    format: FORMATS[f.format] ? f.format : "16:9",
    palette: PALETTES[f.palette] ? f.palette : "cobalt",
    music: ["pulse", "calm", "none"].includes(f.music) ? f.music : "pulse",
    bpm: clamp(Math.round(Number(f.bpm) || 112), 70, 150),
    scenes: [],
  };
  const list = Array.isArray(f.scenes) ? f.scenes : [];
  for (const s of list.slice(0, 40)) {
    if (!s || typeof s !== "object") continue;
    const type = SCENE_TYPES[s.type] ? s.type : "statement";
    const items = Array.isArray(s.items) ? s.items.map((x) => String(x).trim()).filter(Boolean).slice(0, 4) : [];
    const scene = {
      type,
      text: String(s.text ?? "").trim().slice(0, 140),
      sub: String(s.sub ?? "").trim().slice(0, 120),
      items,
      beats: clamp(Math.round(Number(s.beats) || defaultBeats(type)), 2, 32),
    };
    if (type === "list" && !scene.items.length && scene.text) scene.items = scene.text.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    if (!scene.text && !scene.items.length) continue;
    film.scenes.push(scene);
  }
  if (!film.scenes.length) film.scenes.push({ type: "title", text: film.title, sub: "", items: [], beats: 8 });
  return film;
}

export function defaultBeats(type) {
  return { title: 6, punch: 8, statement: 8, counter: 8, list: 10, compare: 10, logo: 8 }[type] || 8;
}

export const beatSec = (film) => 60 / film.bpm;

/** Scenes with start/end seconds. A short tail after the last scene lets the music ring out. */
export function timeline(film) {
  const b = beatSec(film);
  let t = 0;
  const out = film.scenes.map((s, i) => {
    const start = t; t += s.beats * b;
    return { i, scene: s, start, end: t, dur: t - start };
  });
  return out;
}
export const TAIL = 0.8;
export function filmDuration(film) {
  const tl = timeline(film);
  return (tl.length ? tl[tl.length - 1].end : 0) + TAIL;
}

/** Fit beats so the film lands close to a target length (seconds), keeping each scene's proportion. */
export function fitToLength(film, seconds) {
  const b = beatSec(film);
  const total = film.scenes.reduce((a, s) => a + s.beats, 0) || 1;
  const want = Math.max(film.scenes.length * 2, Math.round(seconds / b));
  for (const s of film.scenes) s.beats = clamp(Math.round((s.beats / total) * want), 2, 32);
  return film;
}

// ——— text helpers ———
export function parseMarks(text) {
  // "Make *every* word count" -> [{w:"Make",hi:false},{w:"every",hi:true},...]
  // A star toggles the highlight anywhere, so "*close*," works too.
  const words = [];
  let hi = false, cur = "", curHi = false;
  const flush = () => { if (cur) words.push({ w: cur, hi: curHi }); cur = ""; };
  for (const ch of String(text)) {
    if (ch === "*") { hi = !hi; if (!cur) curHi = hi; continue; }
    if (/\s/.test(ch)) { flush(); curHi = hi; continue; }
    if (!cur) curHi = hi;
    else if (hi) curHi = true;
    cur += ch;
  }
  flush();
  return words;
}
const plain = (text) => String(text).replace(/\*/g, "");

function font(ctx, px, family = DISPLAY, weight = "") { ctx.font = `${weight} ${Math.round(px)}px ${family}`.trim(); }

function fitSize(ctx, text, maxW, size, family, weight) {
  font(ctx, size, family, weight);
  const w = ctx.measureText(text).width;
  return w > maxW ? Math.max(8, size * (maxW / w)) : size;
}

function wrap(ctx, words, maxW) {
  const lines = [];
  let line = [], width = 0;
  const space = ctx.measureText(" ").width;
  for (const word of words) {
    const ww = ctx.measureText(word.w).width;
    if (line.length && width + space + ww > maxW) { lines.push({ words: line, width }); line = []; width = 0; }
    width += (line.length ? space : 0) + ww;
    line.push({ ...word, width: ww });
  }
  if (line.length) lines.push({ words: line, width });
  return lines;
}

// ——— the frame ———
export function drawFrame(ctx, film, t, W, H) {
  const pal = PALETTES[film.palette] || PALETTES.cobalt;
  const tl = timeline(film);
  const total = filmDuration(film);
  const U = Math.min(W, H); // unit for sizes, so portrait and landscape both look right

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);
  drawBackground(ctx, pal, t, W, H, U, film);

  let cur = tl[tl.length - 1];
  for (const seg of tl) if (t < seg.end) { cur = seg; break; }
  const u = t - cur.start;
  // Fade the very end to the background so the video doesn't end on a hard cut.
  const fadeOut = clamp((total - t) / 0.6);

  ctx.save();
  ctx.globalAlpha = fadeOut;
  const push = 1 + 0.035 * ease.inOut(u / cur.dur); // slow camera push inside every scene
  ctx.translate(W / 2, H / 2); ctx.scale(push, push); ctx.translate(-W / 2, -H / 2);
  SCENES[cur.scene.type](ctx, cur.scene, u, cur.dur, W, H, U, pal, film);
  ctx.restore();

  // Wipe transition at every cut (two coloured panels sweep across; the cut happens under them).
  for (const seg of tl) {
    if (seg.i === 0) continue;
    const k = (t - (seg.start - 0.28)) / 0.56;
    if (k <= 0 || k >= 1) continue;
    drawWipe(ctx, pal, k, W, H, seg.i);
  }
  // Opening reveal.
  if (t < 0.5) drawWipe(ctx, pal, 0.5 + t, W, H, 0);

  // Progress line.
  ctx.globalAlpha = 0.9 * fadeOut;
  ctx.fillStyle = pal.accent;
  ctx.fillRect(0, H - Math.max(3, U * 0.006), W * clamp(t / total), Math.max(3, U * 0.006));
  ctx.restore();
}

function drawWipe(ctx, pal, k, W, H, n) {
  const dir = n % 2 === 0 ? 1 : -1;
  const slant = W * 0.18;
  const panels = [[pal.accent, 0], [pal.accent2, 0.12], [pal.ink, 0.2]];
  for (const [color, delay] of panels) {
    const kk = clamp((k - delay) / (1 - delay));
    if (kk <= 0 || kk >= 1) continue;
    const e = ease.inOut(kk);
    const span = W + slant * 2;
    const x = lerp(-span, span, e); // panel left edge travels across
    ctx.save();
    if (dir < 0) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + slant, 0); ctx.lineTo(x + span, 0); ctx.lineTo(x + span - slant, H); ctx.lineTo(x, H);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawBackground(ctx, pal, t, W, H, U, film) {
  // Drifting dot grid.
  const gap = U * 0.06;
  const off = (t * U * 0.02) % gap;
  ctx.fillStyle = pal.ink;
  ctx.globalAlpha = 0.07;
  const r = Math.max(1.2, U * 0.0025);
  for (let y = -gap + off; y < H + gap; y += gap)
    for (let x = -gap + off * 0.5; x < W + gap; x += gap) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalAlpha = 1;
  // Two soft shapes orbit slowly; they pulse a little on each beat.
  const b = beatSec(film);
  const beatK = 1 - ((t % b) / b);
  const pulse = 1 + 0.03 * Math.pow(beatK, 3);
  ctx.fillStyle = pal.soft;
  ctx.beginPath();
  ctx.arc(W * (0.82 + 0.03 * Math.sin(t * 0.4)), H * (0.2 + 0.04 * Math.cos(t * 0.33)), U * 0.28 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.accent; ctx.globalAlpha = 0.25; ctx.lineWidth = Math.max(2, U * 0.006);
  ctx.beginPath();
  ctx.arc(W * (0.12 + 0.02 * Math.cos(t * 0.5)), H * (0.85 + 0.03 * Math.sin(t * 0.45)), U * 0.16 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// ——— scenes: (ctx, scene, u = seconds into scene, dur, W, H, U, palette, film) ———
const SCENES = {
  title(ctx, s, u, dur, W, H, U, pal) {
    const text = plain(s.text).toUpperCase();
    const size = fitSize(ctx, text, W * 0.86, U * 0.3, DISPLAY);
    font(ctx, size, DISPLAY);
    const total = ctx.measureText(text).width;
    let x = W / 2 - total / 2;
    const yBase = H / 2 + size * 0.32 - (s.sub ? U * 0.05 : 0);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const cw = ctx.measureText(ch).width;
      const k = (u - 0.25 - i * 0.055) / 0.5;
      if (k > 0) {
        ctx.save();
        ctx.beginPath(); ctx.rect(x - 4, yBase - size * 1.05, cw + 8, size * 1.25); ctx.clip(); // letters rise from a slot
        ctx.fillStyle = pal.ink;
        ctx.fillText(ch, x, yBase + size * (1 - ease.back(k)) * 0.95);
        ctx.restore();
      }
      x += cw;
    }
    // Underline sweeps in, then out to the right near the end.
    const a = ease.expo((u - 0.55) / 0.6), z = ease.inOut((u - (dur - 0.45)) / 0.4);
    const x0 = W / 2 - total / 2, lineY = yBase + U * 0.035, lineH = Math.max(4, U * 0.018);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(x0 + total * z, lineY, total * (a - z), lineH);
    if (s.sub) {
      const sk = ease.out((u - 0.85) / 0.6);
      const ss = fitSize(ctx, s.sub, W * 0.8, U * 0.055, BODY_B, "500");
      font(ctx, ss, BODY_B, "500");
      ctx.textAlign = "center";
      ctx.globalAlpha = sk;
      ctx.fillStyle = pal.ink;
      ctx.fillText(s.sub, W / 2, lineY + lineH + ss * 1.6 + (1 - sk) * U * 0.03);
      ctx.globalAlpha = 1;
    }
  },

  punch(ctx, s, u, dur, W, H, U, pal) {
    const words = parseMarks(s.text);
    if (!words.length) return;
    const lead = 0.2;
    const step = (dur - lead - 0.25) / words.length;
    const idx = clamp(Math.floor((u - lead) / step), 0, words.length - 1);
    const k = ((u - lead) - idx * step) / step;
    const w = words[idx];
    const word = w.w.toUpperCase();
    const size = fitSize(ctx, word, W * 0.84, U * (word.length <= 4 ? 0.42 : 0.32), DISPLAY);
    font(ctx, size, DISPLAY);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const pop = 1 + 0.35 * (1 - ease.expo(k * 2.2));
    ctx.save();
    ctx.translate(W / 2, H / 2 - U * 0.04);
    ctx.scale(pop, pop);
    if (w.hi) {
      const tw = ctx.measureText(word).width;
      ctx.fillStyle = pal.accent;
      ctx.fillRect(-tw / 2 - U * 0.03, -size * 0.52, (tw + U * 0.06) * ease.expo(k * 3), size * 1.04);
      ctx.fillStyle = pal.bg;
    } else ctx.fillStyle = pal.ink;
    ctx.globalAlpha = u < lead ? 0 : 1;
    ctx.fillText(word, 0, size * 0.04);
    ctx.restore();
    // The words so far, small, as a running caption.
    const sofar = words.slice(0, idx + 1).map((x) => x.w).join(" ");
    const cs = fitSize(ctx, sofar, W * 0.86, U * 0.05, BODY_B, "600");
    font(ctx, cs, BODY_B, "600");
    ctx.globalAlpha = u < lead ? 0 : 0.55;
    ctx.fillStyle = pal.ink;
    ctx.fillText(sofar, W / 2, H / 2 + U * 0.3);
    ctx.globalAlpha = 1;
  },

  statement(ctx, s, u, dur, W, H, U, pal) {
    const words = parseMarks(s.text);
    let size = U * 0.11;
    let lines;
    for (let tries = 0; tries < 12; tries++) {
      font(ctx, size, BODY_B, "700");
      lines = wrap(ctx, words, W * 0.82);
      if (lines.length * size * 1.25 < H * 0.62) break;
      size *= 0.88;
    }
    font(ctx, size, BODY_B, "700");
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    const lh = size * 1.25;
    const blockH = lines.length * lh;
    let y0 = H / 2 - blockH / 2 + size * 0.85 - (s.sub ? U * 0.04 : 0);
    const n = words.length;
    const per = Math.min(0.22, (dur * 0.55) / Math.max(1, n));
    let wi = 0;
    const space = ctx.measureText(" ").width;
    lines.forEach((line, li) => {
      let x = W / 2 - line.width / 2;
      const y = y0 + li * lh;
      for (const w of line.words) {
        const k = ease.out((u - 0.25 - wi * per) / 0.45);
        if (w.hi) {
          const hk = ease.expo((u - 0.35 - n * per - 0.1) / 0.5);
          ctx.fillStyle = pal.accent2;
          ctx.globalAlpha = 0.9;
          ctx.fillRect(x - size * 0.08, y - size * 0.78, (w.width + size * 0.16) * hk, size * 0.98);
          ctx.globalAlpha = 1;
        }
        ctx.save();
        ctx.beginPath(); ctx.rect(x - 4, y - size * 1.05, w.width + 8, size * 1.35); ctx.clip();
        ctx.fillStyle = pal.ink;
        ctx.fillText(w.w, x, y + (1 - k) * size * 1.1);
        ctx.restore();
        x += w.width + space;
        wi++;
      }
    });
    if (s.sub) {
      const sk = ease.out((u - 0.4 - n * per) / 0.6);
      const ss = fitSize(ctx, s.sub, W * 0.8, U * 0.048, BODY_B, "500");
      font(ctx, ss, BODY_B, "500");
      ctx.textAlign = "center"; ctx.globalAlpha = sk * 0.75; ctx.fillStyle = pal.ink;
      ctx.fillText(s.sub, W / 2, y0 + lines.length * lh + ss * 0.9);
      ctx.globalAlpha = 1;
    }
  },

  counter(ctx, s, u, dur, W, H, U, pal) {
    const m = String(s.text).match(/^(.*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/);
    const pre = m ? m[1] : "", num = m ? parseFloat(m[2].replace(/,/g, "")) : 0, post = m ? m[3] : String(s.text);
    const decimals = m && m[2].includes(".") ? m[2].split(".")[1].length : 0;
    const k = ease.expo((u - 0.25) / Math.max(0.6, dur * 0.6));
    const val = num * k;
    let shown = decimals ? val.toFixed(decimals) : Math.round(val).toLocaleString("en-IN");
    const text = m ? pre + shown + post : String(s.text);
    const cx = W / 2, cy = H / 2 - (s.sub ? U * 0.05 : 0);
    // Ring fills with the count.
    const R = U * 0.3;
    ctx.lineWidth = U * 0.022; ctx.lineCap = "round";
    ctx.strokeStyle = pal.soft;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = pal.accent;
    ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, k)); ctx.stroke();
    const size = fitSize(ctx, text, R * 1.6, U * 0.2, DISPLAY);
    font(ctx, size, DISPLAY);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = pal.ink;
    ctx.globalAlpha = clamp((u - 0.15) / 0.2);
    ctx.fillText(text, cx, cy + size * 0.04);
    if (s.sub) {
      const sk = ease.out((u - 0.6) / 0.5);
      const ss = fitSize(ctx, s.sub, W * 0.84, U * 0.055, BODY_B, "600");
      font(ctx, ss, BODY_B, "600");
      ctx.globalAlpha = sk;
      ctx.fillText(s.sub, cx, cy + R + ss * 1.5 + (1 - sk) * U * 0.02);
    }
    ctx.globalAlpha = 1;
  },

  list(ctx, s, u, dur, W, H, U, pal) {
    const items = s.items.length ? s.items : [s.text];
    const head = s.items.length && s.text ? s.text : "";
    const rowH = Math.min(U * 0.18, (H * 0.7) / (items.length + (head ? 1 : 0)));
    let size = rowH * 0.5;
    font(ctx, size, BODY_B, "700");
    const longest = Math.max(...items.map((x) => ctx.measureText(x).width));
    const maxText = W * 0.76;
    if (longest > maxText) size *= maxText / longest;
    const blockH = rowH * (items.length + (head ? 1 : 0));
    let y = H / 2 - blockH / 2 + rowH / 2;
    const left = W / 2 - Math.min(maxText, longest * (size / (rowH * 0.5))) / 2 - rowH * 0.4;
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    if (head) {
      const hs = fitSize(ctx, head.toUpperCase(), W * 0.8, rowH * 0.5, DISPLAY);
      font(ctx, hs, DISPLAY);
      ctx.fillStyle = pal.accent; ctx.globalAlpha = ease.out((u - 0.1) / 0.4);
      ctx.fillText(head.toUpperCase(), left, y);
      ctx.globalAlpha = 1;
      y += rowH;
    }
    const per = Math.min(0.55, (dur * 0.6) / items.length);
    items.forEach((item, i) => {
      const k = ease.out((u - 0.3 - i * per) / 0.5);
      if (k <= 0) { y += rowH; return; }
      const x = left + (1 - k) * W * 0.25;
      ctx.globalAlpha = k;
      // Check badge.
      const r = rowH * 0.26;
      ctx.fillStyle = pal.accent;
      ctx.beginPath(); ctx.arc(x + r, y, r, 0, Math.PI * 2); ctx.fill();
      const ck = ease.out((u - 0.5 - i * per) / 0.3);
      ctx.strokeStyle = pal.bg; ctx.lineWidth = Math.max(2, r * 0.28); ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      const p1 = [x + r * 0.55, y + r * 0.02], p2 = [x + r * 0.9, y + r * 0.38], p3 = [x + r * 1.5, y - r * 0.4];
      ctx.moveTo(...p1);
      if (ck < 0.4) ctx.lineTo(lerp(p1[0], p2[0], ck / 0.4), lerp(p1[1], p2[1], ck / 0.4));
      else { ctx.lineTo(...p2); ctx.lineTo(lerp(p2[0], p3[0], (ck - 0.4) / 0.6), lerp(p2[1], p3[1], (ck - 0.4) / 0.6)); }
      if (ck > 0) ctx.stroke();
      font(ctx, size, BODY_B, "700");
      ctx.fillStyle = pal.ink;
      ctx.fillText(item, x + r * 2 + rowH * 0.2, y + size * 0.05);
      ctx.globalAlpha = 1;
      y += rowH;
    });
  },

  compare(ctx, s, u, dur, W, H, U, pal) {
    const before = plain(s.text), after = plain(s.sub || "");
    const cx = W / 2, cy = H / 2;
    const swap = dur * 0.5;
    // Before: appears, gets struck out, lifts away.
    const bs = fitSize(ctx, before, W * 0.84, U * 0.12, BODY_B, "700");
    font(ctx, bs, BODY_B, "700");
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const bw = ctx.measureText(before).width;
    const inK = ease.out((u - 0.2) / 0.4);
    const outK = ease.inOut((u - swap) / 0.45);
    const by = cy - (after ? U * 0.0 : 0) - outK * U * 0.22;
    ctx.globalAlpha = inK * (1 - outK * 0.65);
    ctx.fillStyle = pal.ink;
    ctx.fillText(before, cx, by);
    const sk = ease.expo((u - swap * 0.55) / 0.45);
    ctx.fillStyle = pal.accent2 === pal.ink ? pal.accent : "#E63946";
    ctx.fillRect(cx - bw / 2 - U * 0.01, by - bs * 0.06, (bw + U * 0.02) * sk, Math.max(4, bs * 0.12));
    ctx.globalAlpha = 1;
    // Label chips.
    chip(ctx, "BEFORE", cx, by - bs * 1.05, U, pal, inK * (1 - outK));
    if (!after) return;
    const ak = ease.back((u - swap - 0.15) / 0.55);
    const as = fitSize(ctx, after, W * 0.86, U * 0.15, BODY_B, "700");
    font(ctx, as, BODY_B, "700");
    ctx.globalAlpha = clamp(ak);
    ctx.fillStyle = pal.accent;
    ctx.save(); ctx.translate(cx, cy + U * 0.1); ctx.scale(0.7 + 0.3 * ak, 0.7 + 0.3 * ak);
    ctx.fillText(after, 0, 0);
    ctx.restore();
    chip(ctx, "NOW", cx, cy + U * 0.1 - as * 1.0, U, pal, clamp(ak));
    ctx.globalAlpha = 1;
  },

  logo(ctx, s, u, dur, W, H, U, pal) {
    const cx = W / 2, cy = H / 2 - (s.sub ? U * 0.05 : 0);
    // A disc grows from the centre and the name is revealed on it.
    const k = ease.expo((u - 0.1) / 0.8);
    const R = Math.hypot(W, H) * 0.6 * k;
    ctx.fillStyle = pal.accent;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    const name = plain(s.text);
    const size = fitSize(ctx, name.toUpperCase(), W * 0.8, U * 0.22, DISPLAY);
    font(ctx, size, DISPLAY);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const nk = ease.back((u - 0.45) / 0.6);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(0.6 + 0.4 * nk, 0.6 + 0.4 * nk);
    ctx.globalAlpha = clamp(nk);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(name.toUpperCase(), 0, size * 0.04);
    ctx.restore();
    if (s.sub) {
      const sk = ease.out((u - 0.9) / 0.6);
      const ss = fitSize(ctx, s.sub, W * 0.8, U * 0.055, BODY_B, "500");
      font(ctx, ss, BODY_B, "500");
      ctx.globalAlpha = sk; ctx.fillStyle = "#FFFFFF";
      ctx.fillText(s.sub, cx, cy + size * 0.75 + (1 - sk) * U * 0.03);
    }
    ctx.globalAlpha = 1;
  },
};

function chip(ctx, label, x, y, U, pal, alpha) {
  if (alpha <= 0) return;
  const fs = U * 0.032;
  font(ctx, fs, BODY_B, "700");
  const w = ctx.measureText(label).width + fs * 1.4;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pal.ink;
  roundRect(ctx, x - w / 2, y - fs, w, fs * 2, fs);
  ctx.fill();
  ctx.fillStyle = pal.bg;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + fs * 0.06);
  ctx.globalAlpha = 1;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Times (seconds) of every cut — the music puts a whoosh before and a hit on each one. */
export function cuts(film) { return timeline(film).slice(1).map((s) => s.start); }

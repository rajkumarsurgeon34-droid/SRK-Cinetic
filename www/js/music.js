// SRK Cinetic — original music and sound effects, made live with Web Audio.
// The score is written from the film: tempo = film.bpm, a whoosh before every cut, a hit on it,
// and the last chord rings out. Nothing is downloaded, so there are no licence worries.

import { beatSec, cuts, filmDuration, timeline } from "./engine.js";

// Chord roots (MIDI) and qualities for each style.
const PROGRESSIONS = {
  pulse: [[45, "m"], [41, "M"], [48, "M"], [43, "M"]], // Am F C G
  calm: [[50, "M"], [47, "m"], [43, "M"], [45, "M"]], // D Bm G A
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const triad = (root, q) => [root, root + (q === "m" ? 3 : 4), root + 7];

let noiseBuf = null;
function noise(ctx) {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = ctx.sampleRate * 1;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
  return noiseBuf;
}

/**
 * Schedule the whole score.
 * ctx: AudioContext, out: node to connect to, at: ctx time when film time 0 plays,
 * from: film time to start from (for preview from the middle). Returns {stop()}.
 */
export function playScore(ctx, film, out, at, from = 0) {
  const master = ctx.createGain();
  master.gain.value = 0.9;
  // Gentle bus compression keeps the level even on phone speakers.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
  master.connect(comp); comp.connect(out);
  const nodes = [];
  const T = (ft) => at + (ft - from); // film time -> audio time
  const live = (ft) => ft >= from - 0.01;

  const b = beatSec(film);
  const end = filmDuration(film);
  const lastCut = timeline(film).slice(-1)[0];
  const style = film.music;

  if (style !== "none") {
    const prog = PROGRESSIONS[style] || PROGRESSIONS.pulse;
    const bars = Math.ceil(end / (b * 4));
    for (let bar = 0; bar < bars; bar++) {
      const [root, q] = prog[bar % prog.length];
      const t0 = bar * 4 * b;
      if (t0 > end) break;
      const outro = t0 >= lastCut.start;
      // Pad chord for the bar.
      if (t0 + 4 * b > from) pad(ctx, master, triad(root + 12, q), T(Math.max(t0, from)), Math.min(4 * b, end - t0) - Math.max(0, from - t0), style === "calm" ? 0.07 : 0.05, nodes);
      for (let beat = 0; beat < 4; beat++) {
        const tb = t0 + beat * b;
        if (tb > end - 0.3) break;
        if (style === "pulse") {
          if (live(tb)) kick(ctx, master, T(tb), outro ? 0.5 : 0.9, nodes);
          if (live(tb + b / 2)) hat(ctx, master, T(tb + b / 2), 0.16, nodes);
          if ((beat === 1 || beat === 3) && live(tb)) clap(ctx, master, T(tb), 0.35, nodes);
          if (live(tb)) bass(ctx, master, mtof(root - 12), T(tb), b * 0.9, 0.22, nodes);
          if (live(tb + b * 0.75) && beat % 2 === 1) bass(ctx, master, mtof(root - 12 + 7), T(tb + b * 0.75), b * 0.22, 0.15, nodes);
        } else {
          // Calm: soft pluck arpeggio and a light kick on 1.
          const notes = triad(root + 24, q);
          for (let h = 0; h < 2; h++) {
            const tn = tb + h * b / 2;
            if (live(tn)) pluck(ctx, master, mtof(notes[(beat * 2 + h) % 3] + (h ? 12 : 0)), T(tn), 0.09, nodes);
          }
          if (beat === 0 && live(tb)) kick(ctx, master, T(tb), 0.45, nodes);
          if (beat === 0 && live(tb)) bass(ctx, master, mtof(root - 12), T(tb), b * 3.6, 0.16, nodes);
        }
      }
    }
    // Final ringing chord.
    const [r, q] = prog[0];
    if (live(lastCut.start)) pad(ctx, master, triad(r + 12, q).concat([r + 24]), T(lastCut.start), end - lastCut.start + 0.4, 0.06, nodes);
  }

  // Sound design on every cut (also when music is off).
  for (const c of cuts(film)) {
    if (live(c - 0.45)) whoosh(ctx, master, T(c - 0.45), 0.45, 0.35, nodes);
    if (live(c)) hit(ctx, master, T(c), 0.6, nodes);
  }
  if (from < 0.05) whoosh(ctx, master, T(0), 0.35, 0.25, nodes);

  return {
    stop() {
      const now = ctx.currentTime;
      try { master.gain.cancelScheduledValues(now); master.gain.setValueAtTime(master.gain.value, now); master.gain.linearRampToValueAtTime(0, now + 0.05); } catch (e) { /* closed */ }
      setTimeout(() => { for (const n of nodes) { try { n.stop(); } catch (e) { /* done */ } } try { comp.disconnect(); } catch (e) { /* done */ } }, 80);
    },
  };
}

function env(g, t, a, peak, d, sustain = 0) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t + a + d);
}

function kick(ctx, out, t, v, nodes) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  env(g, t, 0.003, v, 0.3);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.35); nodes.push(o);
}
function hat(ctx, out, t, v, nodes) {
  const s = ctx.createBufferSource(); s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 8000;
  const g = ctx.createGain(); env(g, t, 0.002, v, 0.05);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + 0.08); nodes.push(s);
}
function clap(ctx, out, t, v, nodes) {
  const s = ctx.createBufferSource(); s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1600; f.Q.value = 0.8;
  const g = ctx.createGain(); env(g, t, 0.003, v, 0.16);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, 0.2); s.stop(t + 0.2); nodes.push(s);
}
function bass(ctx, out, freq, t, len, v, nodes) {
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = "sawtooth"; o.frequency.value = freq;
  f.type = "lowpass"; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01);
  g.gain.setValueAtTime(v, t + Math.max(0.02, len - 0.05)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02); nodes.push(o);
}
function pad(ctx, out, notes, t, len, v, nodes) {
  if (len <= 0.05) return;
  const g = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = "lowpass"; f.frequency.value = 2200;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v, t + Math.min(0.6, len / 3));
  g.gain.setValueAtTime(v, t + Math.max(0.1, len - 0.35));
  g.gain.linearRampToValueAtTime(0.0001, t + len);
  f.connect(g); g.connect(out);
  for (const n of notes) for (const det of [-7, 7]) {
    const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = mtof(n); o.detune.value = det;
    o.connect(f); o.start(t); o.stop(t + len + 0.05); nodes.push(o);
  }
}
function pluck(ctx, out, freq, t, v, nodes) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = "triangle"; o.frequency.value = freq;
  f.type = "lowpass"; f.frequency.setValueAtTime(4000, t); f.frequency.exponentialRampToValueAtTime(600, t + 0.4);
  env(g, t, 0.004, v, 0.5);
  o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.6); nodes.push(o);
}
function whoosh(ctx, out, t, len, v, nodes) {
  const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.2;
  f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(5000, t + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + len * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.05);
  s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + len + 0.1); nodes.push(s);
}
function hit(ctx, out, t, v, nodes) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
  env(g, t, 0.004, v, 0.6);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.7); nodes.push(o);
  const s = ctx.createBufferSource(); s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 3000;
  const g2 = ctx.createGain(); env(g2, t, 0.002, v * 0.35, 0.12);
  s.connect(f); f.connect(g2); g2.connect(out); s.start(t, 0.4); s.stop(t + 0.15); nodes.push(s);
}

// SRK Cinetic — record the film to a video file (picture + music) with MediaRecorder.
// The film plays once in real time on an off-screen canvas; the audio clock drives every frame.
import { drawFrame, filmDuration } from "./engine.js";
import { playScore } from "./music.js";

const TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
export function bestType() {
  if (typeof MediaRecorder === "undefined") return "";
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}
export const extFor = (type) => (type.startsWith("video/mp4") ? "mp4" : "webm");

/**
 * film, {width, height, fps, onProgress(k), onFrame(canvas)} -> Promise<Blob>
 * Returns a handle {promise, cancel()}.
 */
export function recordFilm(film, { width, height, fps = 30, bitrate, onProgress, onFrame } = {}) {
  const type = bestType();
  if (!type) return { promise: Promise.reject(new Error("This phone's browser engine can't record video. Update “Android System WebView” from the Play Store.")), cancel() {} };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC({ latencyHint: "playback" });
  const dest = actx.createMediaStreamDestination();
  const stream = canvas.captureStream(fps);
  for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate || Math.min(6000000, Math.round(width * height * fps * 0.14)), audioBitsPerSecond: 160000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const dur = filmDuration(film);
  let cancelled = false, raf = 0, score = null, timer = 0;

  const promise = new Promise((resolve, reject) => {
    rec.onstop = () => {
      cancelAnimationFrame(raf); clearInterval(timer);
      try { score && score.stop(); } catch (e) { /* done */ }
      setTimeout(() => actx.close().catch(() => {}), 200);
      if (cancelled) return reject(new Error("cancelled"));
      resolve(new Blob(chunks, { type: type.split(";")[0] }));
    };
    rec.onerror = (e) => reject(e.error || new Error("Recording failed"));
    (async () => {
      try { await actx.resume(); } catch (e) { /* ignore */ }
      drawFrame(ctx, film, 0, width, height);
      const at = actx.currentTime + 0.25;
      score = playScore(actx, film, dest, at, 0);
      rec.start(1000);
      const step = () => {
        const t = actx.currentTime - at;
        drawFrame(ctx, film, Math.max(0, Math.min(dur, t)), width, height);
        onFrame && onFrame(canvas);
        onProgress && onProgress(Math.max(0, Math.min(1, t / dur)));
        if (t >= dur + 0.15) { if (rec.state !== "inactive") rec.stop(); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      // If the screen turns off rAF stops; keep the picture moving with a timer as well.
      timer = setInterval(() => {
        const t = actx.currentTime - at;
        if (t >= dur + 0.3 && rec.state !== "inactive") rec.stop();
      }, 250);
    })().catch(reject);
  });
  return {
    promise,
    type,
    cancel() { cancelled = true; if (rec.state !== "inactive") rec.stop(); },
  };
}

// Bridge to the Android app (window.SRKNative). In a normal browser it falls back to downloads.
const A = () => (typeof window !== "undefined" && window.SRKNative) || null;
export const platform = () => (A() ? "android" : "web");
export const appVersion = () => { try { return A() ? A().version() : "web"; } catch (e) { return "?"; } };

function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Save a finished video. On Android it goes to Movies/SRK Cinetic (shows in the Gallery). */
export async function saveVideo(name, blob, onProgress) {
  const a = A();
  if (a) {
    const id = a.beginFile(name, blob.type || "video/mp4");
    if (id.startsWith("ERR")) return { ok: false, message: id.slice(4) };
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const CH = 1024 * 1024 * 3; // 3 MB pieces (a multiple of 3, so base64 pieces join cleanly)
    for (let i = 0; i < bytes.length; i += CH) {
      const r = a.writeChunk(id, b64(bytes.subarray(i, i + CH)));
      if (r !== "OK") return { ok: false, message: r };
      onProgress && onProgress(Math.min(1, (i + CH) / bytes.length));
      await new Promise((res) => setTimeout(res, 0));
    }
    const msg = a.endFile(id);
    return { ok: !msg.startsWith("ERR"), message: msg.replace(/^ERR /, ""), id };
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return { ok: true, message: "Downloaded " + name };
}

/** Share the last saved video (Android) or the blob (browser share sheet). */
export async function shareVideo(saved, blob, name) {
  const a = A();
  if (a && saved && saved.id) { a.shareFile(saved.id); return ""; }
  if (navigator.canShare && blob) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); } catch (e) { /* cancelled */ } return ""; }
  }
  return "Sharing is not available here — the video is in your downloads.";
}

export function openVideo(saved) { const a = A(); if (a && saved && saved.id) a.openFile(saved.id); }
export function openUrl(url) { const a = A(); if (a) a.openUrl(url); else window.open(url, "_blank", "noopener"); }
export function keepAwake(on) { const a = A(); if (a) { try { a.keepAwake(!!on); } catch (e) { /* older shell */ } } }

/** Voice notes on a stock-out. Safari on iPhone records audio/mp4; Chrome and Firefox prefer webm or ogg. */

export const AUDIO_MIMES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg"];

export const pickAudioMime = (supports) => AUDIO_MIMES.find((type) => supports(type)) || "";

export const baseMime = (mime) => String(mime || "").split(";")[0] || "audio/webm";

export function audioExtension(mime) {
  const base = baseMime(mime);
  if (base === "audio/mp4" || base === "audio/x-m4a" || base === "video/mp4") return "m4a";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mpeg") return "mp3";
  return "webm";
}

/** "0:09". */
export function formatSeconds(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A short sine tone as a WAV data URL. The demo plays this instead of a real recording. */
export function toneDataUrl(seconds = 1, frequency = 440, rate = 8000) {
  const samples = Math.floor(seconds * rate);
  const buffer = new Uint8Array(44 + samples * 2);
  const view = new DataView(buffer.buffer);
  const text = (offset, value) => [...value].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const fade = Math.min(1, i / 400, (samples - i) / 400);
    view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * frequency * i) / rate) * 9000 * fade), true);
  }
  let binary = "";
  for (const byte of buffer) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

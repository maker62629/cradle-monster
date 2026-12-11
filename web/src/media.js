/**
 * Browser-side video processing. Doing this in the browser keeps the server free of ffmpeg, so the backend
 * can run on Cloudflare Workers.
 */
function loadVideo(src) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.playsInline = true;
    v.crossOrigin = 'anonymous';
    v.src = src;
    v.onloadedmetadata = () => resolve(v);
    v.onerror = () => reject(new Error('This browser could not read the video. MP4 (H.264) works everywhere.'));
  });
}

/** Rejects if a step takes too long (some files never finish decoding in some browsers). */
const within = (ms, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out reading the video.')), ms))]);

function seek(v, t) {
  return new Promise((resolve) => {
    const done = () => { v.removeEventListener('seeked', done); resolve(); };
    v.addEventListener('seeked', done);
    v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05));
  });
}

function grab(v, width, quality) {
  const scale = Math.min(1, width / v.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return { canvas: c, dataUrl: c.toDataURL('image/jpeg', quality) };
}

/** Duration + a JPEG thumbnail Blob for a local file. Never throws: returns nulls if the browser can't decode it. */
export async function probeFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const v = await within(10000, loadVideo(url));
    const duration = Number.isFinite(v.duration) ? v.duration : null;
    await within(10000, seek(v, Math.min(3, (duration || 2) / 2)));
    const { canvas } = grab(v, 480, 0.8);
    const thumbnail = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
    return { duration, thumbnail };
  } catch {
    return { duration: null, thumbnail: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Evenly spaced frames from a video URL, as base64 JPEG (no data: prefix), for AI analysis. */
export async function captureFrames(src, count, onProgress) {
  const v = await within(30000, loadVideo(src));
  const step = v.duration / (count + 1);
  const frames = [];
  for (let i = 1; i <= count; i++) {
    const t = Math.round(step * i * 10) / 10;
    await within(30000, seek(v, t));
    frames.push({ t, data: grab(v, 768, 0.72).dataUrl.split(',')[1] });
    onProgress?.(i / count);
  }
  return { duration: v.duration, frames };
}

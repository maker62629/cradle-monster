/** ffmpeg helpers. ffmpeg/ffprobe are optional: without them uploads still work, just without thumbnails/duration/AI frames. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd, args) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { maxBuffer: 1024 * 1024 * 20 }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))),
  );

let available = null;
export async function ffmpegAvailable() {
  if (available === null) {
    try { await run('ffmpeg', ['-version']); available = true; } catch { available = false; }
  }
  return available;
}

export async function probeDuration(file) {
  try {
    const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
    const d = parseFloat(out);
    return Number.isFinite(d) ? d : null;
  } catch {
    return null;
  }
}

export async function makeThumbnail(file, outFile, atSeconds = 1) {
  await run('ffmpeg', ['-y', '-ss', String(atSeconds), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', outFile]);
  return outFile;
}

/**
 * Extract `count` evenly spaced JPEG frames. Returns [{ t, file }].
 * Frames are scaled to 768px wide to keep AI token use (and cost) predictable.
 */
export async function extractFrames(file, duration, count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-frames-'));
  const frames = [];
  const step = duration / (count + 1);
  for (let i = 1; i <= count; i++) {
    const t = Math.round(step * i * 10) / 10;
    const out = path.join(dir, `f${String(i).padStart(3, '0')}.jpg`);
    await run('ffmpeg', ['-y', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=768:-2', '-q:v', '5', out]);
    frames.push({ t, file: out });
  }
  return { dir, frames };
}

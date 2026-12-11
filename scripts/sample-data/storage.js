/**
 * Video storage adapters.
 *
 *  - local: files live on the server disk under DATA_DIR/uploads. Zero cost, fine for a pilot,
 *           but disk size and bandwidth are limited by the host.
 *  - r2:    Cloudflare R2 (S3-compatible). Cheap storage and free egress, which matters for video.
 *           Playback uses short-lived presigned URLs so the browser streams directly from R2.
 *
 * Both expose the same interface: put(key, filePath, mime), stream(req, res, key, mime), url(key), remove(key), local(key)
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function safeKey(key) {
  const p = path.resolve(UPLOAD_DIR, key);
  if (!p.startsWith(UPLOAD_DIR + path.sep)) throw new Error('Invalid storage key');
  return p;
}

const localDriver = {
  name: 'local',
  async put(key, srcPath) {
    const dest = safeKey(key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await fs.promises.rename(srcPath, dest).catch(async () => {
      await fs.promises.copyFile(srcPath, dest);
      await fs.promises.unlink(srcPath);
    });
  },
  /** Streams with HTTP Range support so the player can seek. */
  async stream(req, res, key, mime) {
    const file = safeKey(key);
    if (!fs.existsSync(file)) return res.status(404).end();
    res.sendFile(file, { headers: { 'Content-Type': mime || 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' } });
  },
  async remove(key) {
    try { await fs.promises.unlink(safeKey(key)); } catch { /* already gone */ }
  },
  /** Path on disk for processing (thumbnails, AI frame extraction). */
  async local(key) {
    return safeKey(key);
  },
};

let r2Driver = null;
async function makeR2() {
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner').catch(() => ({ getSignedUrl: null }));
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
    throw new Error('STORAGE_DRIVER=r2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET');
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  });
  const cacheDir = path.join(DATA_DIR, 'r2-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  return {
    name: 'r2',
    async put(key, srcPath, mime) {
      await client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: fs.createReadStream(srcPath), ContentType: mime }));
      await fs.promises.unlink(srcPath).catch(() => {});
    },
    async stream(req, res, key) {
      if (!getSignedUrl) return res.status(500).json({ error: 'Install @aws-sdk/s3-request-presigner to stream from R2.' });
      const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }), { expiresIn: 3600 });
      res.redirect(302, url);
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    },
    async local(key) {
      const dest = path.join(cacheDir, key.replace(/[\\/]/g, '_'));
      if (!fs.existsSync(dest)) {
        const obj = await client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
        await new Promise((resolve, reject) => {
          const w = fs.createWriteStream(dest);
          obj.Body.pipe(w).on('finish', resolve).on('error', reject);
        });
      }
      return dest;
    },
  };
}

export async function storage() {
  if ((process.env.STORAGE_DRIVER || 'local') === 'r2') {
    r2Driver ||= await makeR2();
    return r2Driver;
  }
  return localDriver;
}

export const storageStatus = () => ({
  driver: process.env.STORAGE_DRIVER || 'local',
  configured: (process.env.STORAGE_DRIVER || 'local') === 'local' || Boolean(process.env.R2_BUCKET && process.env.R2_ACCESS_KEY_ID),
});

export { UPLOAD_DIR };

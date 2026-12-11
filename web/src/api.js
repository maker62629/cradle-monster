/** Tiny fetch wrapper: JSON in/out, cookie auth, CSRF header, readable errors. */
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

async function request(method, url, body, { form = false } = {}) {
  const headers = { 'X-Requested-With': 'cradle-monster' };
  let payload;
  if (form) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`/api${url}`, { method, headers, body: payload, credentials: 'same-origin' });
  const isJson = res.headers.get('content-type')?.includes('json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('cm:signed-out'));
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data);
  }
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b = {}) => request('POST', u, b),
  patch: (u, b = {}) => request('PATCH', u, b),
  put: (u, b = {}) => request('PUT', u, b),
  del: (u) => request('DELETE', u),
  /**
   * Uploads a video to storage in ~50 MB pieces (R2 multipart via the Worker), with progress.
   * Returns { key, uploadId, parts } to attach to the new video record.
   */
  async uploadVideo(file, onProgress) {
    const { key, uploadId, partSize } = await request('POST', '/videos/uploads', { filename: file.name, mime: file.type || 'video/mp4', size: file.size });
    const parts = [];
    const total = Math.max(1, Math.ceil(file.size / partSize));
    try {
      for (let i = 0; i < total; i++) {
        const chunk = file.slice(i * partSize, Math.min(file.size, (i + 1) * partSize));
        let part, tries = 0;
        for (;;) {
          try {
            part = await sendRaw('PUT', `/videos/uploads/${encodeURIComponent(uploadId)}/${i + 1}?key=${encodeURIComponent(key)}`, chunk,
              (p) => onProgress?.((i * partSize + p * chunk.size) / file.size));
            break;
          } catch (e) {
            if (++tries >= 3) throw e; // retry a flaky piece a couple of times (gym Wi-Fi)
          }
        }
        parts.push(part);
      }
    } catch (e) {
      request('DELETE', `/videos/uploads/${encodeURIComponent(uploadId)}?key=${encodeURIComponent(key)}`).catch(() => {});
      throw e;
    }
    return { key, uploadId, parts };
  },
};

/** Sends a raw body with upload progress (fetch has no upload progress, so use XHR). */
function sendRaw(method, url, body, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, `/api${url}`);
      xhr.setRequestHeader('X-Requested-With', 'cradle-monster');
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* not json */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new ApiError(data?.error || `Upload failed (${xhr.status})`, xhr.status, data));
      };
      xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
      xhr.send(body);
    });
}

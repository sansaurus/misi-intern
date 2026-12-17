// Timetable photo: kept on THIS device only, never uploaded.
// One photo per account (or one for "no account" mode), resized to keep it small.
//
// Stored in IndexedDB as raw bytes ({ type, data: ArrayBuffer }), not as a Blob/File:
// Safari on iPhone/iPad can fail to store Blob or File objects in IndexedDB
// ("Error preparing Blob/File data…"), especially photos picked from the gallery
// and in Private Browsing. If IndexedDB is not usable at all, a smaller copy is kept
// in localStorage instead.
const DB = 'misi-intern';
const STORE = 'files';
const LS_PREFIX = 'internTracker.photo:';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('aborted'));
    });
  } finally {
    db.close();
  }
}

/** Blob -> ArrayBuffer (FileReader fallback for older Safari). */
function toBuffer(blob) {
  if (blob.arrayBuffer) return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function fromDataUrl(url) {
  const [head, b64] = url.split(',');
  const type = (/data:([^;]+)/.exec(head) || [])[1] || 'image/jpeg';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export const photoKey = (userId) => `timetable-photo:${userId || 'local'}`;

export async function loadPhoto(key) {
  try {
    const v = await tx('readonly', (s) => s.get(key));
    if (v instanceof Blob) return v; // saved by an earlier version
    if (v && v.data) return new Blob([v.data], { type: v.type || 'image/jpeg' });
  } catch { /* fall through to the localStorage copy */ }
  try {
    const url = localStorage.getItem(LS_PREFIX + key);
    return url ? fromDataUrl(url) : null;
  } catch {
    return null;
  }
}

/** Save the photo. Returns 'idb' or 'local' (where it ended up); throws if neither works. */
export async function savePhoto(key, blob) {
  try {
    const data = await toBuffer(blob);
    await tx('readwrite', (s) => s.put({ type: blob.type || 'image/jpeg', data }, key));
    try { localStorage.removeItem(LS_PREFIX + key); } catch { /* ignore */ }
    return 'idb';
  } catch (err) {
    console.warn('Timetable photo: IndexedDB save failed, using a smaller copy in localStorage.', err);
  }
  const small = await shrinkImage(blob, 1200, 0.72, true);
  if (small.size > 1.8e6) throw new Error('photo too large for localStorage');
  localStorage.setItem(LS_PREFIX + key, await toDataUrl(small));
  return 'local';
}

export async function deletePhoto(key) {
  try { localStorage.removeItem(LS_PREFIX + key); } catch { /* ignore */ }
  await tx('readwrite', (s) => s.delete(key));
}

/** Decode any picture the browser can show (incl. iPhone HEIC in Safari). */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { src: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close?.() };
    } catch { /* fall back to <img>, which decodes more formats on iOS */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('cannot decode image')); img.src = url; });
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/**
 * Shrink a picture to at most `max` pixels on its longest side (JPEG).
 * Formats other browsers can't show (e.g. HEIC) are always converted.
 * Falls back to the original file unless `force` is set.
 */
export async function shrinkImage(file, max = 1800, quality = 0.85, force = false) {
  try {
    const pic = await decode(file);
    const scale = Math.min(1, max / Math.max(pic.width, pic.height));
    const common = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
    if (!force && common && scale === 1 && file.size < 1.5e6) { pic.done(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(pic.width * scale));
    canvas.height = Math.max(1, Math.round(pic.height * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; // transparent screenshots stay readable as JPEG
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(pic.src, 0, 0, canvas.width, canvas.height);
    pic.done();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    return blob && (force || !common || blob.size < file.size) ? blob : file;
  } catch {
    if (force) throw new Error('cannot shrink image');
    return file;
  }
}

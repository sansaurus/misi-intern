// Timetable photo: kept on THIS device only (IndexedDB), never uploaded.
// One photo per account (or one for "no account" mode), resized to keep it small.
const DB = 'misi-intern';
const STORE = 'files';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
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

export const photoKey = (userId) => `timetable-photo:${userId || 'local'}`;
export const loadPhoto = (key) => tx('readonly', (s) => s.get(key)).then((v) => (v instanceof Blob ? v : null));
export const savePhoto = (key, blob) => tx('readwrite', (s) => s.put(blob, key));
export const deletePhoto = (key) => tx('readwrite', (s) => s.delete(key));

/** Shrink a picture to at most `max` pixels on its longest side (JPEG). Falls back to the original file. */
export async function shrinkImage(file, max = 1800) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5e6) { bmp.close?.(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; // transparent screenshots stay readable as JPEG
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

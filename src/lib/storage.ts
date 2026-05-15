import { Track } from './types';

const DB_NAME = 'KOMUSIC_DB';
const VERSION = 1;
const STORE = 'liked_songs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'videoId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getLikedSongs(): Promise<Track[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as Track[]);
    req.onerror = () => reject(req.error);
  });
}

export async function isLiked(videoId: string): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(videoId);
    req.onsuccess = () => resolve(Boolean(req.result));
    req.onerror = () => reject(req.error);
  });
}

export async function toggleLiked(track: Track): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.get(track.videoId);
    req.onsuccess = () => {
      if (req.result) {
        store.delete(track.videoId);
        resolve(false);
      } else {
        store.put(track);
        resolve(true);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

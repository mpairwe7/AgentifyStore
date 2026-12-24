export interface PersistedKeyValueStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'agentifystore_v1';
const STORE_NAME = 'kv';
const LS_PREFIX = 'agentifystore_v1:';

const memoryFallback = new Map<string, unknown>();

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function isStorageAccessError(error: unknown): boolean {
  return typeof DOMException !== 'undefined' && error instanceof DOMException;
}

function readLocalStorage<T>(key: string): T | null {
  if (typeof localStorage === 'undefined') {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LS_PREFIX + key);
  } catch (error) {
    if (isStorageAccessError(error)) {
      return (memoryFallback.get(key) as T | undefined) ?? null;
    }
    throw error;
  }
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalStorage<T>(key: string, value: T): void {
  const serialized = JSON.stringify(value);
  memoryFallback.set(key, value);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_PREFIX + key, serialized);
  } catch (error) {
    if (!isStorageAccessError(error)) {
      throw error;
    }
  }
}

function deleteLocalStorage(key: string): void {
  memoryFallback.delete(key);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LS_PREFIX + key);
  } catch (error) {
    if (!isStorageAccessError(error)) {
      throw error;
    }
  }
}

export function createPersistenceStore(): PersistedKeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const getDb = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = openIndexedDb().catch((error) => {
        dbPromise = null;
        throw error;
      });
    }
    return dbPromise;
  };

  return {
    async get<T>(key: string): Promise<T | null> {
      try {
        const db = await getDb();
        return await new Promise<T | null>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
          req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'));
        });
      } catch {
        return readLocalStorage<T>(key);
      }
    },

    async set<T>(key: string, value: T): Promise<void> {
      try {
        const db = await getDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const req = tx.objectStore(STORE_NAME).put(value, key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error ?? new Error('IndexedDB put failed'));
        });
      } catch {
        writeLocalStorage(key, value);
      }
    },

    async delete(key: string): Promise<void> {
      try {
        const db = await getDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const req = tx.objectStore(STORE_NAME).delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error ?? new Error('IndexedDB delete failed'));
        });
      } catch {
        deleteLocalStorage(key);
      }
    },

    async clear(): Promise<void> {
      memoryFallback.clear();
      try {
        const db = await getDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const req = tx.objectStore(STORE_NAME).clear();
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error ?? new Error('IndexedDB clear failed'));
        });
      } catch {
        if (typeof localStorage !== 'undefined') {
          for (const key of Object.keys(localStorage)) {
            if (key.startsWith(LS_PREFIX)) {
              localStorage.removeItem(key);
            }
          }
        }
      }
    },
  };
}

export const PERSISTENCE_KEYS = {
  cart: 'cart',
  orders: 'orders',
  usedNonces: 'used_nonces',
  peerConsents: 'peer_consents',
  traces: 'traces',
  otariPublicConfig: 'otari_public_config',
  otariVirtualKeyLocalOnly: 'otari_virtual_key_sly_data',
} as const;

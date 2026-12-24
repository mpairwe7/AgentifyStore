export interface PersistedKeyValueStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'agentifystore_v1';
const STORE_NAME = 'kv';
const LS_PREFIX = 'agentifystore_v1:';

type OverlayEntry = { readonly kind: 'set'; readonly value: unknown } | { readonly kind: 'deleted' };

const memoryFallback = new Map<string, OverlayEntry>();

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function isStorageAccessError(error: unknown): boolean {
  return typeof DOMException !== 'undefined' && error instanceof DOMException;
}

function readLocalStorage<T>(key: string): { found: true; value: T } | { found: false } {
  const ls = getLocalStorageSafe();
  if (!ls) return { found: false };
  let raw: string | null = null;
  try {
    raw = ls.getItem(LS_PREFIX + key);
  } catch (error) {
    if (isStorageAccessError(error)) return { found: false };
    throw error;
  }
  if (raw === null) return { found: false };
  try {
    return { found: true, value: JSON.parse(raw) as T };
  } catch {
    return { found: false };
  }
}

function writeLocalStorage<T>(key: string, value: T): void {
  const serialized = JSON.stringify(value);
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    ls.setItem(LS_PREFIX + key, serialized);
  } catch (error) {
    if (!isStorageAccessError(error)) {
      throw error;
    }
  }
}

function deleteLocalStorage(key: string): void {
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    ls.removeItem(LS_PREFIX + key);
  } catch (error) {
    if (!isStorageAccessError(error)) {
      throw error;
    }
  }
}

function clearLocalStorage(): void {
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i += 1) {
      const key = ls.key(i);
      if (key && key.startsWith(LS_PREFIX)) keys.push(key);
    }
    for (const key of keys) ls.removeItem(key);
  } catch (error) {
    if (!isStorageAccessError(error)) {
      throw error;
    }
  }
}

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

function awaitTxComplete(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createPersistenceStore(): PersistedKeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const fallbackKeys = new Set<string>();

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
      const mem = memoryFallback.get(key);
      if (mem?.kind === 'deleted') return null;
      if (mem?.kind === 'set' && fallbackKeys.has(key)) {
        return mem.value as T;
      }

      if (fallbackKeys.has(key)) {
        const lsFallback = readLocalStorage<T>(key);
        if (lsFallback.found) return lsFallback.value;
      }

      try {
        const db = await getDb();
        const idbResult = await new Promise<T | null>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
          req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'));
        });
        if (idbResult !== null) return idbResult;
      } catch {
        const ls = readLocalStorage<T>(key);
        if (ls.found) return ls.value;
        return mem?.kind === 'set' ? (mem.value as T) : null;
      }

      const ls = readLocalStorage<T>(key);
      if (ls.found) return ls.value;
      return mem?.kind === 'set' ? (mem.value as T) : null;
    },

    async set<T>(key: string, value: T): Promise<void> {
      memoryFallback.set(key, { kind: 'set', value });
      try {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        await awaitTxComplete(tx);
        fallbackKeys.delete(key);
        deleteLocalStorage(key);
      } catch {
        fallbackKeys.add(key);
        writeLocalStorage(key, value);
      }
    },

    async delete(key: string): Promise<void> {
      memoryFallback.set(key, { kind: 'deleted' });
      fallbackKeys.delete(key);
      deleteLocalStorage(key);
      try {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        await awaitTxComplete(tx);
      } catch {
        fallbackKeys.add(key);
      }
    },

    async clear(): Promise<void> {
      for (const key of Object.values(PERSISTENCE_KEYS)) {
        memoryFallback.set(key, { kind: 'deleted' });
        fallbackKeys.delete(key);
      }
      clearLocalStorage();
      try {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        await awaitTxComplete(tx);
      } catch {
        for (const key of Object.values(PERSISTENCE_KEYS)) {
          fallbackKeys.add(key);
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

export const V2_DB_NAME = "mathboard-v2";
export const V2_DB_VERSION = 1;

export type V2StoreName =
  | "notebooks"
  | "pages"
  | "assets"
  | "formulas"
  | "operations"
  | "revisions"
  | "outbox"
  | "syncState"
  | "conflicts"
  | "devices"
  | "agentTasks"
  | "settings"
  | "migrations"
  | "trash";

export interface StoreSchemaSpec {
  keyPath: string;
  indexes?: Array<{ name: string; keyPath: string; unique?: boolean }>;
}

export const STORE_SCHEMAS: Record<V2StoreName, StoreSchemaSpec> = {
  notebooks: {
    keyPath: "id",
    indexes: [{ name: "updatedAt", keyPath: "updatedAt" }],
  },
  pages: {
    keyPath: "id",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "updatedAt", keyPath: "updatedAt" },
    ],
  },
  assets: {
    keyPath: "assetId",
    indexes: [{ name: "uploadState", keyPath: "uploadState" }],
  },
  formulas: {
    keyPath: "id",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "pageId", keyPath: "pageId" },
    ],
  },
  operations: {
    keyPath: "operationId",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "createdAt", keyPath: "createdAt" },
    ],
  },
  revisions: {
    keyPath: "id",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "createdAt", keyPath: "createdAt" },
    ],
  },
  outbox: {
    keyPath: "id",
    indexes: [
      { name: "operationId", keyPath: "operationId", unique: true },
      { name: "status", keyPath: "status" },
      { name: "documentId", keyPath: "documentId" },
    ],
  },
  syncState: {
    keyPath: "key",
  },
  conflicts: {
    keyPath: "id",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "status", keyPath: "status" },
    ],
  },
  devices: {
    keyPath: "deviceId",
  },
  agentTasks: {
    keyPath: "taskId",
    indexes: [
      { name: "status", keyPath: "status" },
      { name: "updatedAt", keyPath: "updatedAt" },
    ],
  },
  settings: {
    keyPath: "key",
  },
  migrations: {
    keyPath: "id",
  },
  trash: {
    keyPath: "id",
    indexes: [
      { name: "documentId", keyPath: "documentId" },
      { name: "deletedAt", keyPath: "deletedAt" },
    ],
  },
};

export interface V2Database {
  backend: "idb" | "memory";
  get<T = any>(store: V2StoreName, key: string): Promise<T | undefined>;
  put<T = any>(store: V2StoreName, value: T): Promise<void>;
  putMany<T = any>(store: V2StoreName, values: T[]): Promise<void>;
  delete(store: V2StoreName, key: string): Promise<void>;
  getAll<T = any>(store: V2StoreName): Promise<T[]>;
  getByIndex<T = any>(
    store: V2StoreName,
    indexName: string,
    query: string | number,
  ): Promise<T[]>;
  count(store: V2StoreName): Promise<number>;
  clearStore(store: V2StoreName): Promise<void>;
}

function cloneSafe<T>(val: T): T {
  if (val === undefined || val === null || typeof val !== "object") return val;
  if (typeof Blob !== "undefined" && val instanceof Blob) return val;
  if (val instanceof Uint8Array) return new Uint8Array(val) as unknown as T;
  if (val instanceof ArrayBuffer) return val.slice(0) as unknown as T;
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(val);
    } catch {
      // Fallback below
    }
  }
  return JSON.parse(JSON.stringify(val));
}

export function createMemoryDbAdapter(): V2Database {
  const stores = new Map<V2StoreName, Map<string, any>>();
  for (const name of Object.keys(STORE_SCHEMAS) as V2StoreName[]) {
    stores.set(name, new Map());
  }
  const keyOf = (store: V2StoreName, val: any) =>
    String(val?.[STORE_SCHEMAS[store].keyPath]);

  return {
    backend: "memory",
    async get(store, key) {
      const hit = stores.get(store)?.get(String(key));
      return hit === undefined ? undefined : cloneSafe(hit);
    },
    async put(store, value) {
      stores.get(store)?.set(keyOf(store, value), cloneSafe(value));
    },
    async putMany(store, values) {
      const m = stores.get(store);
      if (!m) return;
      for (const v of values) m.set(keyOf(store, v), cloneSafe(v));
    },
    async delete(store, key) {
      stores.get(store)?.delete(String(key));
    },
    async getAll(store) {
      return [...(stores.get(store)?.values() || [])].map(cloneSafe);
    },
    async getByIndex(store, indexName, query) {
      const spec = STORE_SCHEMAS[store].indexes?.find((i) => i.name === indexName);
      if (!spec) return [];
      const rows = [...(stores.get(store)?.values() || [])];
      return rows
        .filter((r) => r?.[spec.keyPath] === query)
        .map(cloneSafe);
    },
    async count(store) {
      return stores.get(store)?.size || 0;
    },
    async clearStore(store) {
      stores.get(store)?.clear();
    },
  };
}

let cachedIdbPromise: Promise<IDBDatabase> | null = null;
let cachedWrapper: V2Database | null = null;

function openIndexedDb(dbName = V2_DB_NAME): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB 不可用"));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, V2_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, spec] of Object.entries(STORE_SCHEMAS)) {
        let store: IDBObjectStore;
        if (!db.objectStoreNames.contains(name)) {
          store = db.createObjectStore(name, { keyPath: spec.keyPath });
        } else {
          store = req.transaction!.objectStore(name);
        }
        for (const idx of spec.indexes || []) {
          if (!store.indexNames.contains(idx.name)) {
            store.createIndex(idx.name, idx.keyPath, { unique: !!idx.unique });
          }
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("打开 IndexedDB 失败"));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB 操作失败"));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB 事务失败"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB 事务中止"));
  });
}

export function createIndexedDbAdapter(dbName = V2_DB_NAME): V2Database {
  const getDb = () => {
    if (dbName === V2_DB_NAME && cachedIdbPromise) return cachedIdbPromise;
    const p = openIndexedDb(dbName).catch((err) => {
      if (dbName === V2_DB_NAME) cachedIdbPromise = null;
      throw err;
    });
    if (dbName === V2_DB_NAME) cachedIdbPromise = p;
    return p;
  };

  return {
    backend: "idb",
    async get(store, key) {
      const db = await getDb();
      const tx = db.transaction(store, "readonly");
      return idbReq(tx.objectStore(store).get(key));
    },
    async put(store, value) {
      const db = await getDb();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value);
      await idbTxDone(tx);
    },
    async putMany(store, values) {
      if (!values.length) return;
      const db = await getDb();
      const tx = db.transaction(store, "readwrite");
      const os = tx.objectStore(store);
      for (const v of values) os.put(v);
      await idbTxDone(tx);
    },
    async delete(store, key) {
      const db = await getDb();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      await idbTxDone(tx);
    },
    async getAll(store) {
      const db = await getDb();
      const tx = db.transaction(store, "readonly");
      return idbReq(tx.objectStore(store).getAll());
    },
    async getByIndex(store, indexName, query) {
      const db = await getDb();
      const tx = db.transaction(store, "readonly");
      const index = tx.objectStore(store).index(indexName);
      return idbReq(index.getAll(query));
    },
    async count(store) {
      const db = await getDb();
      const tx = db.transaction(store, "readonly");
      return idbReq(tx.objectStore(store).count());
    },
    async clearStore(store) {
      const db = await getDb();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).clear();
      await idbTxDone(tx);
    },
  };
}

export function getV2Db(): V2Database {
  if (cachedWrapper) return cachedWrapper;
  if (typeof indexedDB !== "undefined") {
    cachedWrapper = createIndexedDbAdapter();
  } else {
    cachedWrapper = createMemoryDbAdapter();
  }
  return cachedWrapper;
}

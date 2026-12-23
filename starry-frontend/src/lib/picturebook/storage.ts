/**
 * 第二课原创绘本：本地存储层（IndexedDB 全文 + localStorage 目录）。
 *
 * 与第一课存储严格隔离：
 *  - IndexedDB 数据库：starry_picturebook_db，对象仓库 drafts（keyPath: id）
 *  - localStorage 目录键：starry_picturebook_catalog_v1
 * 所有失败都返回儿童可读的中文提示；读取类接口（目录 / 单本）在缺失或损坏时安全降级。
 */
import type {
  PicturebookCatalogEntry,
  PicturebookDraft,
  PicturebookStyleKey,
} from './types.ts';

export const PICTUREBOOK_CATALOG_KEY = 'starry_picturebook_catalog_v1';
export const PICTUREBOOK_DB_NAME = 'starry_picturebook_db';
export const PICTUREBOOK_STORE_NAME = 'drafts';
export const PICTUREBOOK_DB_VERSION = 1;

type PicturebookDraftStatus = PicturebookCatalogEntry['status'];

function friendlyError(message: string): Error {
  return new Error(message);
}

function getStorage(): Storage | null {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

function hasIndexedDb(): boolean {
  try {
    const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!idb) return false;
    return typeof idb.open === 'function';
  } catch {
    return false;
  }
}

/** 生成绘画源产物标识（浏览器与 Node 均可用，不依赖 window）。 */
export function createSourceArtifactId(): string {
  let unique = '';
  try {
    const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
      unique = cryptoObj.randomUUID();
    }
  } catch {
    unique = '';
  }
  if (!unique) {
    unique = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
  return `pb_art_${unique}`;
}

function readCatalogRaw(): unknown[] {
  const storage = getStorage();
  if (!storage) return [];
  let raw: string | null = null;
  try {
    raw = storage.getItem(PICTUREBOOK_CATALOG_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isCatalogEntry(value: unknown): value is PicturebookCatalogEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    entry.id.trim() !== '' &&
    entry.lesson === 2 &&
    typeof entry.title === 'string' &&
    typeof entry.updatedAt === 'string'
  );
}

function isCatalogDraftId(value: string): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function writeCatalog(entries: PicturebookCatalogEntry[]): void {
  const storage = getStorage();
  if (!storage) {
    throw friendlyError('当前浏览器无法保存绘本目录，请检查浏览器设置后再试。');
  }
  try {
    storage.setItem(PICTUREBOOK_CATALOG_KEY, JSON.stringify(entries));
  } catch {
    throw friendlyError('绘本目录保存失败，请检查浏览器存储空间后再试。');
  }
}

function removeCatalogEntry(id: string): void {
  const storage = getStorage();
  const remaining = listPicturebookCatalog().filter((entry) => entry.id !== id);
  if (!storage) return;
  try {
    storage.setItem(PICTUREBOOK_CATALOG_KEY, JSON.stringify(remaining));
  } catch {
    throw friendlyError('绘本目录更新失败，请检查浏览器存储空间后再试。');
  }
}

/**
 * 列出本地绘本目录（按最近保存排序，最新在前）。
 * 无存储、无目录、JSON 损坏或条目无效时返回空数组，不抛错。
 */
export function listPicturebookCatalog(): PicturebookCatalogEntry[] {
  const raw = readCatalogRaw();
  const entries: PicturebookCatalogEntry[] = [];
  for (const item of raw) {
    if (isCatalogEntry(item)) entries.push(item);
  }
  return entries;
}

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(friendlyError('当前浏览器不支持本地绘本存储，暂时无法保存绘本。'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.open(PICTUREBOOK_DB_NAME, PICTUREBOOK_DB_VERSION);
    } catch {
      reject(friendlyError('本地绘本存储暂时打不开，请稍后再试。'));
      return;
    }
    request.onupgradeneeded = () => {
      try {
        const db = request.result;
        if (!db.objectStoreNames.contains(PICTUREBOOK_STORE_NAME)) {
          db.createObjectStore(PICTUREBOOK_STORE_NAME, { keyPath: 'id' });
        }
      } catch {
        /* 打开失败会通过 request.onerror 上报 */
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      try {
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            /* ignore */
          }
        };
      } catch {
        /* ignore */
      }
      resolve(db);
    };
    request.onerror = () => {
      reject(friendlyError('本地绘本存储暂时打不开，请稍后再试。'));
    };
    request.onblocked = () => {
      reject(friendlyError('本地绘本存储被占用了，请关闭其他绘本页面后再试。'));
    };
  });
}

function closeDbQuietly(db: IDBDatabase | null): void {
  if (!db) return;
  try {
    db.close();
  } catch {
    /* ignore */
  }
}

function runWriteTransaction(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  perform: (store: IDBObjectStore) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(PICTUREBOOK_STORE_NAME, mode);
    } catch {
      reject(friendlyError('本地绘本存储暂时不可用，请稍后再试。'));
      return;
    }
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      reject(friendlyError('本地绘本存储操作没有成功，请稍后再试。'));
    };
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
    try {
      const store = transaction.objectStore(PICTUREBOOK_STORE_NAME);
      perform(store);
    } catch {
      fail();
    }
  });
}

function runReadRequest<T>(db: IDBDatabase, perform: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(PICTUREBOOK_STORE_NAME, 'readonly');
    } catch {
      reject(friendlyError('本地绘本存储暂时不可用，请稍后再试。'));
      return;
    }
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      reject(friendlyError('本地绘本读取没有成功，请稍后再试。'));
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
    try {
      const store = transaction.objectStore(PICTUREBOOK_STORE_NAME);
      const request = perform(store);
      request.onsuccess = () => {
        if (settled) return;
        settled = true;
        resolve(request.result);
      };
      request.onerror = fail;
    } catch {
      fail();
    }
  });
}

function isStoredDraft(value: unknown): value is PicturebookDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.id === 'string' &&
    draft.id.trim() !== '' &&
    Array.isArray(draft.pages) &&
    draft.pages.length > 0
  );
}

function cloneDraft(draft: PicturebookDraft): PicturebookDraft {
  try {
    return JSON.parse(JSON.stringify(draft)) as PicturebookDraft;
  } catch {
    throw friendlyError('绘本内容暂时无法整理保存，请稍后再试。');
  }
}

/**
 * 保存绘本草稿：全文写入 IndexedDB，同时更新 localStorage 目录条目。
 * 同一绘本再次保存时保持原 sourceArtifactId 不变。
 *
 * @param draft 绘本草稿
 * @param status 目录状态：'draft'（草稿）或 'saved'（已保存）
 * @returns 更新后的目录条目
 */
export async function savePicturebookDraft(
  draft: PicturebookDraft,
  status: PicturebookDraftStatus = 'draft',
): Promise<PicturebookCatalogEntry> {
  if (status !== 'draft' && status !== 'saved') {
    throw friendlyError('保存状态不正确，请稍后再试。');
  }
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    throw friendlyError('绘本内容还不完整，暂时无法保存。');
  }
  const id = typeof draft.id === 'string' ? draft.id.trim() : '';
  if (!id) {
    throw friendlyError('绘本编号缺失，暂时无法保存。');
  }
  if (!Array.isArray(draft.pages) || draft.pages.length === 0) {
    throw friendlyError('绘本还没有正文页面，暂时无法保存。');
  }
  const snapshot = cloneDraft({ ...draft, id });

  const db = await openDraftDb();
  try {
    await runWriteTransaction(db, 'readwrite', (store) => {
      store.put(snapshot);
    });
  } finally {
    closeDbQuietly(db);
  }

  const catalog = listPicturebookCatalog();
  const existing = catalog.find((entry) => entry.id === id);
  const sourceArtifactId =
    existing && typeof existing.sourceArtifactId === 'string' && existing.sourceArtifactId.trim()
      ? existing.sourceArtifactId
      : typeof snapshot.sourceArtifactId === 'string' && snapshot.sourceArtifactId.trim()
        ? snapshot.sourceArtifactId.trim()
        : createSourceArtifactId();
  const now = new Date().toISOString();
  const createdAt =
    existing && typeof existing.createdAt === 'string' && existing.createdAt.trim()
      ? existing.createdAt
      : typeof snapshot.createdAt === 'string' && snapshot.createdAt.trim()
        ? snapshot.createdAt
        : now;
  const updatedAt =
    typeof snapshot.updatedAt === 'string' && snapshot.updatedAt.trim() ? snapshot.updatedAt : now;
  const style = typeof snapshot.style === 'string' ? (snapshot.style as PicturebookStyleKey) : 'warm-handpainted';
  const entry: PicturebookCatalogEntry = {
    id,
    sourceArtifactId,
    title:
      typeof snapshot.title === 'string' && snapshot.title.trim()
        ? snapshot.title.trim()
        : existing && typeof existing.title === 'string' && existing.title.trim()
          ? existing.title.trim()
          : '未命名绘本',
    authorNickname: typeof snapshot.authorNickname === 'string' ? snapshot.authorNickname : '',
    style,
    styleLabel: typeof snapshot.styleLabel === 'string' ? snapshot.styleLabel : '',
    pageCount: snapshot.pages.length,
    version: Number.isInteger(snapshot.version) && snapshot.version >= 1 ? snapshot.version : 1,
    status,
    synopsis: typeof snapshot.synopsis === 'string' ? snapshot.synopsis : '',
    createdAt,
    updatedAt,
    lesson: 2,
  };
  const nextCatalog = [entry, ...catalog.filter((item) => item.id !== id)];
  writeCatalog(nextCatalog);
  return entry;
}

/**
 * 按 id 读取完整绘本草稿；不存在、存储不支持或读取失败时返回 null（不抛错）。
 */
export async function loadPicturebookDraft(id: string): Promise<PicturebookDraft | null> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!isCatalogDraftId(key) || !hasIndexedDb()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDraftDb();
    const result = await runReadRequest<unknown>(db, (store) => store.get(key));
    return isStoredDraft(result) ? result : null;
  } catch {
    return null;
  } finally {
    closeDbQuietly(db);
  }
}

/**
 * 删除单本绘本草稿（IndexedDB 与目录条目一并移除）。
 */
export async function deletePicturebookDraft(id: string): Promise<void> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return;
  if (hasIndexedDb()) {
    let db: IDBDatabase | null = null;
    try {
      db = await openDraftDb();
      await runWriteTransaction(db, 'readwrite', (store) => {
        store.delete(key);
      });
    } finally {
      closeDbQuietly(db);
    }
  }
  removeCatalogEntry(key);
}

/**
 * 清空第二课绘本全部本地数据（目录 + IndexedDB 数据库）。
 * 对缺失 API / 无数据场景保持幂等，不抛错。
 */
export async function clearPicturebookStorage(): Promise<void> {
  try {
    const storage = getStorage();
    if (storage) storage.removeItem(PICTUREBOOK_CATALOG_KEY);
  } catch {
    /* 忽略目录清理失败 */
  }
  if (!hasIndexedDb()) return;
  await new Promise<void>((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.deleteDatabase(PICTUREBOOK_DB_NAME);
    } catch {
      resolve();
      return;
    }
    const finish = () => resolve();
    request.onsuccess = finish;
    request.onerror = finish;
    request.onblocked = finish;
  });
}

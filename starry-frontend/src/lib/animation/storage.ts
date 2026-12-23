/**
 * 第 3 课动画的本地存储：IndexedDB 存全文，localStorage 存目录。
 * 和第 2 课的绘本各存各的；这里只读绘本，从不改它。
 */
import type { FilmCatalogEntry, FilmProject } from './types.ts';

export const FILM_CATALOG_KEY = 'starry_animation_catalog_v1';
export const FILM_DB_NAME = 'starry_animation_db';
const STORE = 'films';
/** 正在拍、还没保存的那一部：不进目录，回到创作台时可以接着拍 */
export const UNSAVED_FILM_ID = 'film_unsaved';

const SAVE_ERROR = '这部动画没有存上，请检查浏览器的存储空间后再试一次。';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(FILM_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error(SAVE_ERROR));
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function isEntry(value: unknown): value is FilmCatalogEntry {
  const entry = value as Partial<FilmCatalogEntry> | null;
  return Boolean(entry && typeof entry === 'object' && entry.lesson === 3 && typeof entry.id === 'string' && entry.id && typeof entry.title === 'string' && typeof entry.updatedAt === 'string');
}

/** 已保存的动画目录，最近保存的在前；读不到或坏了就当作没有。 */
export function listFilmCatalog(): FilmCatalogEntry[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage.getItem(FILM_CATALOG_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function isProject(value: unknown): value is FilmProject {
  const film = value as Partial<FilmProject> | undefined;
  return Boolean(film && typeof film === 'object' && film.book && Array.isArray(film.book.segments) && film.book.segments.length > 0 && Array.isArray(film.versions));
}

/** 正式保存：全文和目录一起写。 */
export async function saveFilm(project: FilmProject, cover?: string): Promise<FilmCatalogEntry> {
  const script = project.versions[project.current]?.script;
  if (!script) throw new Error('先生成动画，才能保存哦');
  const entry: FilmCatalogEntry = {
    id: project.id,
    lesson: 3,
    title: project.title,
    director: project.director,
    bookId: project.book.id,
    art: project.book.art,
    seconds: script.totalSeconds,
    segmentCount: script.segments.length,
    version: script.version,
    status: 'saved',
    cover,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
  try {
    await withStore('readwrite', (store) => store.put(project));
    globalThis.localStorage.setItem(FILM_CATALOG_KEY, JSON.stringify([entry, ...listFilmCatalog().filter((item) => item.id !== entry.id)]));
  } catch {
    throw new Error(SAVE_ERROR);
  }
  return entry;
}

export async function loadFilm(id: string): Promise<FilmProject | null> {
  try {
    const found = await withStore<unknown>('readonly', (store) => store.get(id));
    return isProject(found) ? found : null;
  } catch {
    return null;
  }
}

/** 随手记下正在拍的这一部；存不上也不打扰学生。 */
export async function keepUnsaved(project: FilmProject | null): Promise<void> {
  try {
    await withStore('readwrite', (store) => (project ? store.put({ ...project, id: UNSAVED_FILM_ID, filmId: project.id }) : store.delete(UNSAVED_FILM_ID)) as IDBRequest<unknown>);
  } catch {
    /* 只是顺手记一下 */
  }
}

export async function loadUnsaved(): Promise<FilmProject | null> {
  const found = (await loadFilm(UNSAVED_FILM_ID)) as (FilmProject & { filmId?: string }) | null;
  if (!found?.filmId) return null;
  const { filmId, ...project } = found;
  return { ...project, id: filmId };
}

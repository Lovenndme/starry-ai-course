import type { ExtensionCatalog } from './xiaolan';

export interface Switches {
  catalog?: ExtensionCatalog;
  /** Moved by the student, and not confirmed yet. */
  moved: ReadonlyMap<string, boolean>;
  error?: string;
}
export const isOn = ({ catalog, moved }: Switches, id: string) => moved.get(id) ?? !!catalog?.selected.deepseek.includes(id);

/** Which extensions DeepSeek may use. A switch answers at once and the gateway follows. */
export function extensionSwitches({ read, save, tell }: {
  read: (sessionId: string) => Promise<ExtensionCatalog>;
  save: (sessionId: string, moved: ReadonlyMap<string, boolean>) => Promise<ExtensionCatalog>;
  tell: (problem: string) => void;
}) {
  let state: Switches = { moved: new Map() };
  let sending = false;
  const listeners = new Set<() => void>();
  function change(next: Partial<Switches>) { state = { ...state, ...next }; listeners.forEach(run => run()); }

  /** One request at a time. What moves meanwhile goes out together with the next. */
  async function send(sessionId: string) {
    if (sending) return;
    sending = true;
    try {
      while (state.moved.size) {
        const { moved } = state;
        const catalog = await save(sessionId, moved);
        change({ catalog, moved: new Map([...state.moved].filter(([id, on]) => moved.get(id) !== on)) });
        const { failed, items } = catalog;
        if (failed?.length) tell(failed.map(({ id }) => '「' + (items.find(item => item.id === id)?.label ?? id) + '」').join('') + '没能打开。' + failed[0].reason);
      }
    } catch (e) {
      change({ moved: new Map() });
      tell((e as Error).message);
    } finally { sending = false; }
  }

  return {
    get: () => state,
    subscribe(run: () => void) { listeners.add(run); return () => { listeners.delete(run); }; },
    async load(sessionId: string) {
      change({ error: undefined });
      try {
        const catalog = await read(sessionId);
        // An answer from before the last move is out of date.
        if (!sending) change({ catalog });
      } catch (e) { change({ error: (e as Error).message }); }
    },
    turn(sessionId: string, ids: string[], on: boolean) {
      change({ moved: new Map([...state.moved, ...ids.map(id => [id, on] as const)]) });
      return send(sessionId);
    },
  };
}

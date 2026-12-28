import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FloatingXiaolan } from './components/FloatingXiaolan';
import { AchievementsPage } from './pages/AchievementsPage';
import { AnimationDetailPage } from './pages/AnimationDetailPage';
import { AnimationStudioPage } from './pages/AnimationStudioPage';
import { CourseRoutePage } from './pages/CourseRoutePage';
import { FreeCreatePage } from './pages/FreeCreatePage';
import { IdentityPage } from './pages/IdentityPage';
import { LessonDetailPage } from './pages/LessonDetailPage';
import { PicturebookDetailPage } from './pages/PicturebookDetailPage';
import { PicturebookStudioPage } from './pages/PicturebookStudioPage';
import { ProfilePage } from './pages/ProfilePage';
import { readSelectedTheme } from './domain/courseThemes';
import {
  isolatePicturebookHtml,
  loadPicturebookSample,
  picturebookSamples,
} from './lib/picturebook/samples';
import type { PicturebookSample } from './lib/picturebook/types';
import {
  DEFAULT_AGENT_ADAPTER_ID,
  getAgentAdapter,
  registerAgentAdapter,
  type AgentGenerationAdapter,
  type AgentGenerationResult,
} from './lib/inspiration/agent-adapter';
import { getInlineCoverDataUri, getInlineTemplateHtml } from './lib/inspiration/inlineAssets';
import {
  appendRefinementToTrace,
  createPromptTraceRecord,
  createTraceStore,
  type PromptTraceInput,
  type PromptTraceRecord,
  type PromptTraceReferenceInput,
  type TraceStore,
} from './lib/inspiration/prompt-trace.mjs';
import {
  clearRememberedGeneratedHtml,
  createRemoteAgentAdapter,
  LOCAL_DEEPSEEK_ADAPTER_ID,
  probeLocalAgentHealth,
} from './lib/inspiration/remote-agent-adapter';
import { PROFILE_KEYS, SEED_LESSON_ARCHIVE, parseLessonArchive, readAppliedPartner, type AppliedPartner } from './store/profileStore';
import './styles/shell.css';

type ActiveKind =
  | 'identity'
  | 'route'
  | 'lesson-detail'
  | 'classroom'
  | 'lesson2-detail'
  | 'lesson2-studio'
  | 'lesson3-detail'
  | 'lesson3-studio'
  | 'create'
  | 'achievements'
  | 'profile';

const CLASSROOM_HASHES = new Set(['#4', '#5', '#6']);
const CREATE_HASHES = new Set(['#create', '#7']);
const ACHIEVEMENT_HASHES = new Set(['#achievements', '#8']);
const PROFILE_HASHES = new Set(['#profile', '#9']);
const SETTINGS_HASHES = new Set(['#settings', '#10']);
const LESSON3_HASHES = new Set(['#lesson3', '#11']);
const LESSON3_STUDIO_HASHES = new Set(['#lesson3-studio', '#12']);

const TITLES: Record<string, string> = {
  '#1': '选择你的身份 | Starry 星启',
  '#2': 'AI 创想航线 | Starry 星启',
  '#3': '灵感启航 | Starry 星启',
  '#4': '第 1 课 · 灵感启航 | Starry 星启',
  '#5': '认识个人空间 | Starry 星启',
  '#6': '设置伙伴性格 | Starry 星启',
  '#lesson2': '创想画室 | Starry 星启',
  '#lesson2-studio': '第 2 课 · 创想画室 | Starry 星启',
  '#lesson3': '造梦片场 | Starry 星启',
  '#lesson3-studio': '第 3 课 · 造梦片场 | Starry 星启',
  '#create': '自由创作 | Starry 星启',
  '#achievements': '学习成就 | Starry 星启',
  '#profile': '个人中心 | Starry 星启',
};

/** draftId 是第 2 课的绘本，filmId 是第 3 课的动画 */
interface ActiveRoute {
  kind: ActiveKind;
  hash: string;
  draftId?: string;
  filmId?: string;
}

function normalizeHash(raw: string): ActiveRoute & { notice?: string } {
  const full = (raw || '').trim();
  const [clean, query = ''] = full.split('?');
  const params = new URLSearchParams(query);
  const draftId = params.get('draft')?.trim() || undefined;
  if (!clean || clean === '#' || clean === '#1') return { kind: 'identity', hash: '#1' };
  if (clean === '#2') return { kind: 'route', hash: '#2' };
  if (clean === '#3') return { kind: 'lesson-detail', hash: '#3' };
  if (clean === '#lesson2') return { kind: 'lesson2-detail', hash: '#lesson2' };
  if (clean === '#lesson2-studio') {
    return { kind: 'lesson2-studio', hash: '#lesson2-studio', draftId };
  }
  if (CLASSROOM_HASHES.has(clean)) return { kind: 'classroom', hash: clean };
  if (CREATE_HASHES.has(clean)) return { kind: 'create', hash: '#create' };
  if (ACHIEVEMENT_HASHES.has(clean)) return { kind: 'achievements', hash: '#achievements' };
  if (PROFILE_HASHES.has(clean)) return { kind: 'profile', hash: '#profile' };
  if (SETTINGS_HASHES.has(clean)) {
    return {
      kind: 'profile',
      hash: '#profile',
      notice: '切换身份与重置体验已并入「个人中心」左上档案卡',
    };
  }
  if (LESSON3_HASHES.has(clean)) return { kind: 'lesson3-detail', hash: '#lesson3' };
  if (LESSON3_STUDIO_HASHES.has(clean)) {
    return { kind: 'lesson3-studio', hash: '#lesson3-studio', draftId, filmId: params.get('film')?.trim() || undefined };
  }
  return { kind: 'identity', hash: '#1' };
}

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function persistPartner(partner: AppliedPartner): void {
  try {
    window.localStorage.setItem(PROFILE_KEYS.partnerApplied, JSON.stringify(partner));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('starry:sync'));
}

function persistLesson1Saved(title: string, version: number, form?: string): void {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEYS.lessonArchive);
    const list = raw ? parseLessonArchive(raw) : SEED_LESSON_ARCHIVE.map((e) => ({ ...e }));
    const idx = list.findIndex((e) => e.lesson === 1 && e.status === 'saved');
    const now = Date.now();
    const resolvedForm = typeof form === 'string' && form.trim() ? form.trim() : '个人 AI 空间';
    if (idx >= 0) {
      list[idx] = { ...list[idx], title, version, form: resolvedForm, prompt: title, savedAt: now };
    } else {
      list.push({
        lesson: 1,
        status: 'saved',
        title,
        version,
        form: resolvedForm,
        kind: 'generic',
        options: { theme: 'default', stars: false, extra: false },
        prompt: title,
        savedAt: now,
      });
    }
    window.localStorage.setItem(PROFILE_KEYS.lessonArchive, JSON.stringify(list));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('starry:sync'));
}

declare global {
  interface Window {
    __STARRY_LEGACY_B64__?: string;
    __STARRY_LOGO_DATA_URI__?: string;
    __STARRY_ISLAND_DATA_URI__?: string;
    __STARRY_PROMPT_TRACE__?: {
      latest: PromptTraceRecord | null;
      qaTurns?: unknown[];
      history: PromptTraceRecord[];
      lastAgentResult?: AgentGenerationResult | null;
    };
    __STARRY_AGENT_API__?: {
      registerAgentAdapter: typeof registerAgentAdapter;
      getAgentAdapter: typeof getAgentAdapter;
      probeLocalAgentHealth: typeof probeLocalAgentHealth;
      traceStore: TraceStore;
      setActiveAdapterId: (id: string) => void;
      getActiveAdapterId: () => string;
    };
  }
}

function resolveBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const promptTraceStore = createTraceStore(resolveBrowserStorage());
let activeAgentAdapterId = DEFAULT_AGENT_ADAPTER_ID;
const traceRefineQueues = new Map<string, Promise<void>>();

try {
  registerAgentAdapter(createRemoteAgentAdapter(), { replace: true });
} catch {
  /* ignore */
}

async function resolveExecutionAdapter(): Promise<{ adapter: AgentGenerationAdapter; isLive: boolean }> {
  if (activeAgentAdapterId !== DEFAULT_AGENT_ADAPTER_ID) {
    const chosen = getAgentAdapter(activeAgentAdapterId);
    return { adapter: chosen, isLive: chosen.kind !== 'mock' };
  }
  const health = await probeLocalAgentHealth();
  if (health && health.ok && health.configured) {
    try {
      const liveAdapter = getAgentAdapter(health.adapterId || LOCAL_DEEPSEEK_ADAPTER_ID);
      return { adapter: liveAdapter, isLive: true };
    } catch {
      /* fallback to mock */
    }
  }
  return { adapter: getAgentAdapter(DEFAULT_AGENT_ADAPTER_ID), isLive: false };
}

function enqueueTraceMutation(traceId: string, task: () => Promise<void>): void {
  const prev = traceRefineQueues.get(traceId) ?? Promise.resolve();
  const next = prev
    .catch(() => {
      /* isolate prior failure */
    })
    .then(task)
    .finally(() => {
      if (traceRefineQueues.get(traceId) === next) {
        traceRefineQueues.delete(traceId);
      }
    });
  traceRefineQueues.set(traceId, next);
}

if (typeof window !== 'undefined') {
  window.__STARRY_AGENT_API__ = {
    registerAgentAdapter: (adapter: AgentGenerationAdapter, options?: { replace?: boolean }) =>
      registerAgentAdapter(adapter, options),
    getAgentAdapter,
    probeLocalAgentHealth,
    traceStore: promptTraceStore,
    setActiveAdapterId: (id: string) => {
      if (typeof id === 'string' && id.trim()) {
        getAgentAdapter(id.trim());
        activeAgentAdapterId = id.trim();
      }
    },
    getActiveAdapterId: () => activeAgentAdapterId,
  };
  const existing = promptTraceStore.list();
  window.__STARRY_PROMPT_TRACE__ = {
    latest: existing.length > 0 ? existing[existing.length - 1] : null,
    history: existing,
    lastAgentResult: null,
  };
}

/**
 * Starry 星启 01–09 完整封装总路由：
 * - #1：01 身份选择（纯代码 1:1 还原 + 动效）
 * - #2：02 AI 创想航线（纯代码 1:1 还原 + 4 项左栏 + 第 3/4 课对调）
 * - #3：03 灵感启航（纯代码 1:1 还原 + 4 项左栏 + 课序对调 + 手风琴/放大预览）
 * - #4/#5/#6：04–06 增强原稿课堂（保活 iframe + 动效补充 + 状态联动）
 * - #lesson2 / #lesson2-studio：第 2 课选样书、创想画室
 * - #lesson3 / #lesson3-studio：第 3 课看案例、造梦片场（?film=<id> 打开存过的动画，?draft=<id> 拿第 2 课的绘本开拍）
 * - #create/#7：07 自由创作（4 项左栏 + 第 3/4 课对调）
 * - #achievements/#8：08 学习成就（4 项左栏 + 进度联动 + 全元素点击反馈）
 * - #profile/#9：09 个人中心（4 项左栏 + 切换身份/重置体验 + 造梦片场草稿）
 */
export function App() {
  const initial = useMemo(() => {
    const parsed = normalizeHash(window.location.hash);
    return { kind: parsed.kind, hash: parsed.hash, draftId: parsed.draftId, filmId: parsed.filmId };
  }, []);

  const [active, setActive] = useState<ActiveRoute>(initial);
  const [pbSelection, setPbSelection] = useState<{ styleKey?: string; sample?: PicturebookSample | null }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const legacyReady = useRef(false);
  const pendingLegacyHash = useRef<string | null>(initial.kind === 'classroom' ? initial.hash : null);

  const inlineLegacyDoc = useMemo(() => {
    if (typeof window.__STARRY_LEGACY_B64__ === 'string' && window.__STARRY_LEGACY_B64__.length > 0) {
      return decodeBase64Utf8(window.__STARRY_LEGACY_B64__);
    }
    return null;
  }, []);

  const legacySrc = `${import.meta.env.BASE_URL}legacy-01-06.html`;

  const showNotice = useCallback((msg: string) => {
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
    }
    if (!msg) {
      setNotice(null);
      return;
    }
    setNotice(msg);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2800);
  }, []);

  const syncLegacyTheme = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (win && legacyReady.current) {
      const theme = readSelectedTheme();
      win.postMessage({ type: 'starry:hydrate-theme', themeId: theme.id, theme }, '*');
    }
  }, []);

  const syncLegacyTo = useCallback(
    (hash: string) => {
      pendingLegacyHash.current = hash;
      const win = iframeRef.current?.contentWindow;
      if (win && legacyReady.current) {
        syncLegacyTheme();
        win.postMessage({ type: 'starry:set-hash', hash }, '*');
      }
    },
    [syncLegacyTheme],
  );

  const handleGlobalReset = useCallback(() => {
    promptTraceStore.clear();
    clearRememberedGeneratedHtml();
    window.__STARRY_PROMPT_TRACE__ = {
      latest: null,
      qaTurns: [],
      history: [],
      lastAgentResult: null,
    };
    const win = iframeRef.current?.contentWindow;
    if (win && legacyReady.current) {
      win.postMessage({ type: 'starry:reset-legacy' }, '*');
    }
  }, []);

  const applyRoute = useCallback(
    (rawHash: string) => {
      const parsed = normalizeHash(rawHash);
      if (parsed.notice) {
        showNotice(parsed.notice);
      } else {
        setNotice(null);
      }
      setActive({ kind: parsed.kind, hash: parsed.hash, draftId: parsed.draftId, filmId: parsed.filmId });
      if (parsed.kind === 'classroom') {
        syncLegacyTo(parsed.hash);
      }
      const title = TITLES[parsed.hash];
      if (title) document.title = title;
    },
    [showNotice, syncLegacyTo],
  );

  useEffect(() => {
    const title = TITLES[active.hash];
    if (title) document.title = title;
  }, [active.hash]);

  // 带着绘本进片场后把地址收短：这时刷新页面，是接着拍上次那一部，不是从头再来
  useEffect(() => {
    if (active.kind !== 'lesson3-studio' || !active.draftId) return;
    try {
      window.history.replaceState(null, '', active.hash);
    } catch {
      /* 地址收不短也不影响拍片 */
    }
  }, [active]);

  useEffect(() => {
    const onHashChange = () => applyRoute(window.location.hash);
    const onModeChange = (e: Event) => {
      const mode = (e as CustomEvent<{ mode?: string }>).detail?.mode;
      if (mode === 'locked') {
        showNotice('已切换至「未解锁版」：完成 2/4 门基础课，自由创作蓄能中');
      } else if (mode === 'unlocked') {
        showNotice('已切换至「已解锁版」：集齐 4/4 门基础课，自由创作已解锁');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('starry:mode-change', onModeChange);
    window.addEventListener('starry:theme-change', syncLegacyTheme);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('starry:mode-change', onModeChange);
      window.removeEventListener('starry:theme-change', syncLegacyTheme);
    };
  }, [applyRoute, showNotice, syncLegacyTheme]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;

      if (d.type === 'starry:legacy-ready') {
        legacyReady.current = true;
        const win = iframeRef.current?.contentWindow;
        if (win) {
          if (pendingLegacyHash.current) {
            win.postMessage({ type: 'starry:set-hash', hash: pendingLegacyHash.current }, '*');
          }
          win.postMessage({ type: 'starry:hydrate-partner', partner: readAppliedPartner() }, '*');
          const theme = readSelectedTheme();
          win.postMessage({ type: 'starry:hydrate-theme', themeId: theme.id, theme }, '*');
        }
        return;
      }

      if (d.type === 'starry:navigate' && typeof d.hash === 'string') {
        const parsed = normalizeHash(d.hash);
        if (parsed.notice) showNotice(parsed.notice);
        if (window.location.hash !== parsed.hash) {
          window.location.hash = parsed.hash;
        } else {
          applyRoute(parsed.hash);
        }
        return;
      }

      if (d.type === 'starry:hash-sync' && typeof d.hash === 'string') {
        if (CLASSROOM_HASHES.has(d.hash)) {
          setActive((prev) => (prev.kind === 'classroom' ? { kind: 'classroom', hash: d.hash } : prev));
          try {
            if (window.location.hash !== d.hash && active.kind === 'classroom') {
              // 课堂刚载入时会先报一次 #4，历史里开着小蓝的那一步要留着
              window.history.replaceState(window.history.state, '', d.hash);
            }
          } catch {
            /* ignore */
          }
          if (typeof d.title === 'string' && d.title && active.kind === 'classroom') {
            document.title = d.title;
          }
        }
        return;
      }

      if (d.type === 'starry:partner-saved' && d.partner) {
        persistPartner(d.partner as AppliedPartner);
        return;
      }

      if (d.type === 'starry:lesson1-saved' && typeof d.title === 'string') {
        persistLesson1Saved(d.title, Number(d.version) || 1, typeof d.form === 'string' ? d.form : undefined);
        return;
      }

      if (d.type === 'starry:request-template' && typeof d.templateId === 'string') {
        const win = iframeRef.current?.contentWindow;
        if (win) {
          const html = getInlineTemplateHtml(d.templateId);
          const coverDataUri = getInlineCoverDataUri(d.templateId);
          win.postMessage(
            {
              type: 'starry:template-payload',
              requestId: d.requestId,
              templateId: d.templateId,
              html,
              coverDataUri,
            },
            '*',
          );
        }
        return;
      }

      if (d.type === 'starry:agent-request' && d.trace && typeof d.trace === 'object') {
        const win = iframeRef.current?.contentWindow;
        const requestId = typeof d.requestId === 'string' ? d.requestId : '';
        const action = d.action === 'refine' ? 'refine' : 'initial';
        const rawTrace = d.trace as {
          traceId?: string;
          qaTurns?: unknown[];
          structuredInput?: PromptTraceInput;
          reference?: PromptTraceReferenceInput | null;
          refinements?: Array<{ instruction?: string; id?: string; createdAt?: string }>;
        };
        const qaTurns = Array.isArray(rawTrace.qaTurns) ? rawTrace.qaTurns : [];

        const replyToIframe = (payload: Record<string, unknown>) => {
          if (win) {
            win.postMessage({ type: 'starry:agent-response', requestId, ...payload }, '*');
          }
        };

        void (async () => {
          try {
            const { adapter, isLive } = await resolveExecutionAdapter();
            if (action === 'initial' || !rawTrace.traceId || !promptTraceStore.get(rawTrace.traceId)) {
              const record = createPromptTraceRecord(rawTrace.structuredInput ?? { nickname: '小小创作者' }, {
                id: rawTrace.traceId,
                templateId: rawTrace.reference?.id ?? null,
                reference: rawTrace.reference ?? null,
                adapterId: adapter.id,
              });
              promptTraceStore.save(record);
              window.__STARRY_PROMPT_TRACE__ = {
                latest: record,
                qaTurns,
                history: promptTraceStore.list(),
                lastAgentResult: window.__STARRY_PROMPT_TRACE__?.lastAgentResult ?? null,
              };
              const agentResult = await adapter.generateInitial(record);
              window.__STARRY_PROMPT_TRACE__ = {
                latest: promptTraceStore.get(record.id) ?? record,
                qaTurns,
                history: promptTraceStore.list(),
                lastAgentResult: agentResult,
              };
              window.dispatchEvent(
                new CustomEvent('starry:prompt-trace-updated', { detail: { trace: record, agentResult } }),
              );
              replyToIframe({ ok: true, mode: isLive ? 'live' : 'mock', result: agentResult });
              return;
            }

            const traceId = rawTrace.traceId;
            const lastRef = Array.isArray(rawTrace.refinements)
              ? rawTrace.refinements[rawTrace.refinements.length - 1]
              : undefined;
            const instruction =
              typeof d.instruction === 'string' && d.instruction.trim()
                ? d.instruction.trim()
                : typeof lastRef?.instruction === 'string'
                  ? lastRef.instruction.trim()
                  : '';
            const currentLatest = promptTraceStore.get(traceId);
            if (!currentLatest || !instruction) {
              replyToIframe({ ok: false, mode: isLive ? 'live' : 'mock', error: '还没有收到有效的修改要求哦，再说一次试试吧！' });
              return;
            }

            const refId =
              typeof lastRef?.id === 'string' && lastRef.id.trim()
                ? lastRef.id.trim()
                : `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const immediate = appendRefinementToTrace(currentLatest, {
              id: refId,
              instruction,
              adapterId: adapter.id,
              createdAt: lastRef?.createdAt,
            });
            promptTraceStore.save(immediate);
            window.__STARRY_PROMPT_TRACE__ = {
              latest: immediate,
              qaTurns,
              history: promptTraceStore.list(),
              lastAgentResult: window.__STARRY_PROMPT_TRACE__?.lastAgentResult ?? null,
            };

            enqueueTraceMutation(traceId, async () => {
              try {
                const snapshotBefore = promptTraceStore.get(traceId) ?? immediate;
                const agentResult = await adapter.refineWithAgent(snapshotBefore, instruction);
                const latestNow = promptTraceStore.get(traceId);
                const updated: PromptTraceRecord = latestNow
                  ? latestNow.refinements.some((item) => item.id === refId)
                    ? {
                        ...latestNow,
                        updatedAt: new Date().toISOString(),
                        refinements: latestNow.refinements.map((item) =>
                          item.id === refId
                            ? {
                                ...item,
                                adapterId: adapter.id,
                                result: { version: agentResult.version, summary: agentResult.summary },
                              }
                            : item,
                        ),
                      }
                    : appendRefinementToTrace(latestNow, {
                        id: refId,
                        instruction,
                        adapterId: adapter.id,
                        result: { version: agentResult.version, summary: agentResult.summary },
                        createdAt: lastRef?.createdAt,
                      })
                  : immediate;
                promptTraceStore.save(updated);
                window.__STARRY_PROMPT_TRACE__ = {
                  latest: updated,
                  qaTurns,
                  history: promptTraceStore.list(),
                  lastAgentResult: agentResult,
                };
                window.dispatchEvent(
                  new CustomEvent('starry:prompt-trace-updated', { detail: { trace: updated, agentResult } }),
                );
                replyToIframe({ ok: true, mode: isLive ? 'live' : 'mock', result: agentResult });
              } catch (err: unknown) {
                const msg =
                  err instanceof Error && err.message
                    ? err.message
                    : '智能创作助手刚刚有点忙，原来的作品还好好留着，再试一次吧！';
                replyToIframe({ ok: false, mode: 'live', error: msg });
              }
            });
          } catch (err: unknown) {
            const msg =
              err instanceof Error && err.message
                ? err.message
                : '智能创作助手刚刚有点忙，原来的想法都留着，再点一次重试吧！';
            replyToIframe({ ok: false, mode: 'live', error: msg });
          }
        })();
        return;
      }

      if (d.type === 'starry:prompt-trace' && d.trace && typeof d.trace === 'object') {
        const rawTrace = d.trace as {
          traceId?: string;
          qaTurns?: unknown[];
          structuredInput?: PromptTraceInput;
          reference?: PromptTraceReferenceInput | null;
          refinements?: Array<{ instruction?: string; id?: string; createdAt?: string }>;
        };
        const action = d.action === 'refine' ? 'refine' : 'initial';
        try {
          const adapter = getAgentAdapter(activeAgentAdapterId);
          if (action === 'initial' || !rawTrace.traceId || !promptTraceStore.get(rawTrace.traceId)) {
            const record = createPromptTraceRecord(rawTrace.structuredInput ?? { nickname: '小小创作者' }, {
              id: rawTrace.traceId,
              templateId: rawTrace.reference?.id ?? null,
              reference: rawTrace.reference ?? null,
              adapterId: adapter.id,
            });
            promptTraceStore.save(record);
            window.__STARRY_PROMPT_TRACE__ = {
              latest: record,
              qaTurns: Array.isArray(rawTrace.qaTurns) ? rawTrace.qaTurns : [],
              history: promptTraceStore.list(),
              lastAgentResult: window.__STARRY_PROMPT_TRACE__?.lastAgentResult ?? null,
            };
            void adapter.generateInitial(record).then((agentResult) => {
              window.__STARRY_PROMPT_TRACE__ = {
                latest: promptTraceStore.get(record.id) ?? record,
                qaTurns: Array.isArray(rawTrace.qaTurns) ? rawTrace.qaTurns : [],
                history: promptTraceStore.list(),
                lastAgentResult: agentResult,
              };
              window.dispatchEvent(
                new CustomEvent('starry:prompt-trace-updated', { detail: { trace: record, agentResult } }),
              );
            });
          } else {
            const traceId = rawTrace.traceId;
            const lastRef = Array.isArray(rawTrace.refinements)
              ? rawTrace.refinements[rawTrace.refinements.length - 1]
              : undefined;
            const instruction = typeof lastRef?.instruction === 'string' ? lastRef.instruction.trim() : '';
            const currentLatest = promptTraceStore.get(traceId);
            if (currentLatest && instruction) {
              const refId =
                typeof lastRef?.id === 'string' && lastRef.id.trim()
                  ? lastRef.id.trim()
                  : `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              const immediate = appendRefinementToTrace(currentLatest, {
                id: refId,
                instruction,
                adapterId: adapter.id,
                createdAt: lastRef?.createdAt,
              });
              promptTraceStore.save(immediate);
              const qaTurns = Array.isArray(rawTrace.qaTurns) ? rawTrace.qaTurns : [];
              window.__STARRY_PROMPT_TRACE__ = {
                latest: immediate,
                qaTurns,
                history: promptTraceStore.list(),
                lastAgentResult: window.__STARRY_PROMPT_TRACE__?.lastAgentResult ?? null,
              };
              enqueueTraceMutation(traceId, async () => {
                const snapshotBefore = promptTraceStore.get(traceId) ?? immediate;
                const agentResult = await adapter.refineWithAgent(snapshotBefore, instruction);
                const latestNow = promptTraceStore.get(traceId);
                if (!latestNow) return;
                const hasTarget = latestNow.refinements.some((item) => item.id === refId);
                const updated: PromptTraceRecord = hasTarget
                  ? {
                      ...latestNow,
                      updatedAt: new Date().toISOString(),
                      refinements: latestNow.refinements.map((item) =>
                        item.id === refId
                          ? {
                              ...item,
                              adapterId: adapter.id,
                              result: { version: agentResult.version, summary: agentResult.summary },
                            }
                          : item,
                      ),
                    }
                  : appendRefinementToTrace(latestNow, {
                      id: refId,
                      instruction,
                      adapterId: adapter.id,
                      result: { version: agentResult.version, summary: agentResult.summary },
                      createdAt: lastRef?.createdAt,
                    });
                promptTraceStore.save(updated);
                window.__STARRY_PROMPT_TRACE__ = {
                  latest: updated,
                  qaTurns,
                  history: promptTraceStore.list(),
                  lastAgentResult: agentResult,
                };
                window.dispatchEvent(
                  new CustomEvent('starry:prompt-trace-updated', { detail: { trace: updated, agentResult } }),
                );
              });
            }
          }
        } catch {
          /* ignore */
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [active.kind, applyRoute, showNotice]);

  return (
    <div className="app-stage" data-route={active.hash}>
      <iframe
        ref={iframeRef}
        title="Starry 星启 · 第 1 课互动课堂"
        className="legacy-frame"
        hidden={active.kind !== 'classroom'}
        src={inlineLegacyDoc ? undefined : legacySrc}
        srcDoc={inlineLegacyDoc ?? undefined}
      />
      {active.kind === 'identity' && (
        <div className="app-view-fade" key="identity">
          <IdentityPage />
        </div>
      )}
      {active.kind === 'route' && (
        <div className="app-view-fade" key="route">
          <CourseRoutePage onNotice={showNotice} />
        </div>
      )}
      {active.kind === 'lesson-detail' && (
        <div className="app-view-fade" key="lesson-detail">
          <LessonDetailPage onNotice={showNotice} />
        </div>
      )}
      {active.kind === 'lesson2-detail' && (
        <div className="app-view-fade" key="lesson2-detail">
          <PicturebookDetailPage
            samples={picturebookSamples}
            loadHtml={loadPicturebookSample}
            isolateHtml={isolatePicturebookHtml}
            onNotice={showNotice}
            onStartStudio={(styleKey, sample) => {
              setPbSelection({ styleKey, sample: sample ?? null });
              try {
                const payload = sample
                  ? {
                      id: sample.id,
                      title: sample.title,
                      styleKey,
                      styleName: sample.styleName,
                      coverUrl: sample.coverUrl,
                    }
                  : {
                      id: 'dino',
                      title: '恐龙的冰淇淋店',
                      styleKey,
                      styleName: '温暖手绘童话风',
                      coverUrl: './picturebook/dino/cover.webp',
                    };
                window.sessionStorage.setItem('starry_lesson2_selected_sample', JSON.stringify(payload));
              } catch {
                /* ignore */
              }
              window.location.hash = '#lesson2-studio';
            }}
          />
        </div>
      )}
      {active.kind === 'lesson2-studio' && (
        <div className="app-view-fade" key={`lesson2-studio-${active.draftId ?? 'new'}`}>
          <PicturebookStudioPage
            initialStyleKey={pbSelection.styleKey}
            initialSample={pbSelection.sample ?? null}
            initialDraftId={active.draftId}
            onNotice={showNotice}
            onSaved={() => {
              window.dispatchEvent(new CustomEvent('starry:sync'));
            }}
          />
        </div>
      )}
      {active.kind === 'lesson3-detail' && (
        <div className="app-view-fade" key="lesson3-detail">
          <AnimationDetailPage onNotice={showNotice} />
        </div>
      )}
      {active.kind === 'lesson3-studio' && (
        <div className="app-view-fade" key={`lesson3-studio-${active.filmId ?? active.draftId ?? 'new'}`}>
          <AnimationStudioPage
            initialFilmId={active.filmId}
            initialDraftId={active.draftId}
            onNotice={showNotice}
            onSaved={() => {
              window.dispatchEvent(new CustomEvent('starry:sync'));
            }}
          />
        </div>
      )}
      {active.kind === 'create' && (
        <div className="app-view-fade" key="create">
          <FreeCreatePage />
        </div>
      )}
      {active.kind === 'achievements' && (
        <div className="app-view-fade" key="achievements">
          <AchievementsPage onNotice={showNotice} />
        </div>
      )}
      {active.kind === 'profile' && (
        <div className="app-view-fade" key="profile">
          <ProfilePage onNotice={showNotice} onReset={handleGlobalReset} />
        </div>
      )}
      <FloatingXiaolan onNotice={showNotice} />
      {notice && (
        <div className="app-notice" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}

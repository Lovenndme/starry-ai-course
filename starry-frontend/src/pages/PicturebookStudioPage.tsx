import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, NavIcon, foxFaceUrl, foxUrl, studentUrl } from '../assets/icons';
import { ModalDialog } from '../components/ModalDialog';
import { downloadHtmlFile } from '../lib/inspiration/inlineAssets';
import { openPicturebookHtmlInNewTab } from '../lib/picturebook/openHtml';
import {
  fetchPicturebookImageProgress,
  generatePicturebookDraft,
  generatePicturebookImages,
  mergePicturebookImageProgress,
  parseReviseIntent,
  probePicturebookHealth,
  probePicturebookImageStatus,
  redrawPicturebookImagePage,
  revisePicturebookDraft,
} from '../lib/picturebook/agent';
import { renderPicturebookHtml } from '../lib/picturebook/renderer';
import { loadPicturebookDraft, savePicturebookDraft } from '../lib/picturebook/storage';
import {
  classifyStudioInput,
  createSingleFlightGuard,
  deriveStudioStage,
  getPrimaryActionDescriptor,
  type StudioInputIntent,
  type StudioStage,
} from '../lib/picturebook/studioFlow';
import type {
  PicturebookDraft,
  PicturebookFormInput,
  PicturebookImageStatus,
  PicturebookMode,
  PicturebookReviseScope,
  PicturebookSample,
  PicturebookStyleKey,
} from '../lib/picturebook/types';
import '../styles/onboarding.css';
import '../styles/profile.css';
import '../styles/picturebook.css';

export interface PicturebookStudioPageProps {
  initialStyleKey?: string;
  initialDraftId?: string;
  initialSample?: PicturebookSample | null;
  onNotice: (msg: string) => void;
  onSaved?: (draft: PicturebookDraft) => void;
}

type StudioStep = 'nickname' | 'age' | 'storyIdea' | 'style' | 'mode' | 'confirm' | 'chat';
type StudioStageTab = 'explore' | 'build';
type MobilePane = 'chat' | 'board';
type ImageTarget = 'cover' | 'backcover' | number;

const LESSON2_SAMPLE_STORAGE_KEY = 'starry_lesson2_selected_sample';

/** 整句话就是要拍动画，比如「把这本书拍成动画吧」「能拍成动画吗？」；改书的话里提到动画不算 */
const FILM_REQUEST_RE =
  /^(?:好的?|那|我们?|咱们|现在|可以|可不可以|能不能|能|想要?|要|去|来|帮我|请|把|将|(?:这|我的?)?[本个]?(?:书|绘本|故事)|它|[，,\s])*(?:拍|做|变|制作)(?:成|个|一部)?动画片?[吧啦了呀吗嘛呢]{0,2}[。！!~～?？]*$/;

interface Lesson2SampleContext {
  id: string;
  title: string;
  styleKey: string;
  styleName: string;
  coverUrl: string;
}

function readStoredLesson2Sample(): Lesson2SampleContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(LESSON2_SAMPLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Lesson2SampleContext> | null;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id.trim()) return null;
    return {
      id: parsed.id.trim(),
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '恐龙的冰淇淋店',
      styleKey: typeof parsed.styleKey === 'string' && parsed.styleKey.trim() ? parsed.styleKey.trim() : 'warm-handpainted',
      styleName: typeof parsed.styleName === 'string' && parsed.styleName.trim() ? parsed.styleName.trim() : '温暖手绘童话风',
      coverUrl: typeof parsed.coverUrl === 'string' && parsed.coverUrl.trim() ? parsed.coverUrl.trim() : './picturebook/dino/cover.webp',
    };
  } catch {
    return null;
  }
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  tone?: 'normal' | 'error';
  retryAction?: 'generate' | 'revise';
  retryScope?: PicturebookReviseScope;
}

interface ImageProgressSummary {
  totalCount: number;
  readyCount: number;
  errorCount: number;
  coverReady: boolean;
  backCoverReady: boolean;
  isComplete: boolean;
  isDisabled: boolean;
  isError: boolean;
  isPartial: boolean;
}

const MIN_NEW_BOOK_PAGES = 10;
const MAX_NEW_BOOK_PAGES = 20;
const QUICK_MAX_PAGES = 12;

const MIN_PAGES_MESSAGE = '每本新绘本至少需要 10 页正文（封面和封底另计）';
const LEGACY_SHORT_BOOK_MESSAGE = '这是早期短篇绘本，仍可继续阅读与修改文字；新建绘本从 10 页正文开始';
const IMAGE_DISABLED_MESSAGE = '插画绘制暂未开启，你可以先安心阅读和修改故事文字。';
const IMAGE_ERROR_MESSAGE = '这次插画没有全部画完，已保留故事和已画好的图片，在左侧点「补齐缺页」就能继续。';
const REDRAW_ERROR_MESSAGE = '这一页重画时遇到小状况，原来的画面和其他页都好好留着呢，可以稍后再试。';

const LOGO_URL =
  (typeof window !== 'undefined' &&
    (window as unknown as { __STARRY_LOGO_DATA_URI__?: string }).__STARRY_LOGO_DATA_URI__) ||
  `${import.meta.env.BASE_URL}assets/starry-logo.png`;

const NAV_ITEMS: { key: 'course' | 'create' | 'achievement' | 'profile'; label: string; href: string }[] = [
  { key: 'course', label: '课程', href: '#2' },
  { key: 'create', label: '自由创作', href: '#create' },
  { key: 'achievement', label: '学习成就', href: '#8' },
  { key: 'profile', label: '个人中心', href: '#9' },
];

const HELP = [
  '先在左侧和小蓝一步步确认小作者昵称、故事想法、画风和页数（每本新绘本至少 10 页正文，封面和封底另计），再点击左侧「开始创作绘本」。',
  '故事写好后，点左侧主按钮「绘制全书插画」为绘本配图；想改文字就在底部输入框直接说，想重画某一页可以说「重画第 3 页」。',
];

const STYLE_OPTIONS: { key: PicturebookStyleKey; label: string }[] = [
  { key: 'warm-handpainted', label: '温暖手绘童话风' },
  { key: 'fresh-geometric', label: '清新几何版画风' },
  { key: 'layered-paper', label: '精品立体剪纸风' },
  { key: 'cinematic-3d', label: '精品3D动画电影风' },
  { key: 'custom', label: '自定画风' },
];

const MODE_OPTIONS: {
  key: PicturebookMode;
  label: string;
  hint: string;
  minPages: number;
  maxPages: number;
}[] = [
  {
    key: 'quick',
    label: '课堂快速',
    hint: '10–12 页正文，默认 10 页（封面、封底另计）',
    minPages: 10,
    maxPages: QUICK_MAX_PAGES,
  },
  {
    key: 'premium',
    label: '精品绘本',
    hint: '10 页正文完整起伏（封面、封底另计）',
    minPages: 10,
    maxPages: 10,
  },
  {
    key: 'custom',
    label: '自定页数',
    hint: '自由选择 10–20 页正文（封面、封底另计）',
    minPages: 10,
    maxPages: MAX_NEW_BOOK_PAGES,
  },
];

const STEP_ORDER: StudioStep[] = ['nickname', 'age', 'storyIdea', 'style', 'mode'];

function isValidStyleKey(value?: string): value is PicturebookStyleKey {
  return STYLE_OPTIONS.some((o) => o.key === value);
}

function getStyleLabel(key: PicturebookStyleKey, customStyle?: string): string {
  if (key === 'custom') {
    const trimmed = customStyle?.trim();
    return trimmed ? `自定：${trimmed}` : '自定画风';
  }
  return STYLE_OPTIONS.find((o) => o.key === key)?.label ?? '温暖手绘童话风';
}

function getModeLabel(mode: PicturebookMode, pageCount: number): string {
  if (mode === 'quick') return `课堂快速 · ${pageCount} 页正文`;
  if (mode === 'premium') return `精品绘本 · ${pageCount} 页正文`;
  return `自定模式 · ${pageCount} 页正文`;
}

function getModeRange(mode: PicturebookMode): { min: number; max: number } {
  const opt = MODE_OPTIONS.find((m) => m.key === mode);
  return {
    min: opt?.minPages ?? MIN_NEW_BOOK_PAGES,
    max: opt?.maxPages ?? MAX_NEW_BOOK_PAGES,
  };
}

function describeScope(scope: PicturebookReviseScope): string {
  const parts: string[] = [];
  if (scope.targets.includes('title')) parts.push('书名');
  if (scope.targets.includes('cover')) parts.push('封面');
  if (scope.targets.includes('backcover')) parts.push('封底');
  if (scope.pageNumbers.length > 0) {
    parts.push(`第 ${scope.pageNumbers.join('、')} 页`);
  } else if (scope.targets.includes('text') || scope.targets.includes('interior')) {
    parts.push('内页故事');
  }
  return parts.length > 0 ? parts.join('、') : '指定内容';
}

function getImageTargetLabel(target: ImageTarget): string {
  if (target === 'cover') return '封面';
  if (target === 'backcover') return '封底';
  return `第 ${target} 页`;
}

function sanitizeFriendlyMessage(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const text = value.trim();
  if (!text || text.length > 180) return fallback;
  if (/[\r\n]/.test(text)) return fallback;
  if (!/[\u3400-\u9fff]/.test(text)) return fallback;
  if (/https?:\/\//i.test(text)) return fallback;
  if (/<\/?[a-z][^>]*>/i.test(text)) return fallback;
  if (/[{}[\]]/.test(text)) return fallback;
  if (
    /\b(?:mcp|stdio|mcporter|token|api[\s_-]?key|localhost|127\.0\.0\.1|st-p0\w*|error|stack|exception|timeout|econn\w*|bearer|sk-[a-z0-9_-]+|port|switch)\b/i.test(
      text,
    )
  ) {
    return fallback;
  }
  if (/(?:\/Users\/|\/tmp\/|[A-Z]:\\)/i.test(text)) return fallback;
  return text;
}

function computeImageProgress(
  draft: PicturebookDraft,
  imageStatus: PicturebookImageStatus | null,
): ImageProgressSummary {
  const coverReady = Boolean(draft.coverImage?.dataUri);
  const backCoverReady = Boolean(draft.backCoverImage?.dataUri);

  let readyPages = 0;
  let errorCount = 0;
  for (const page of draft.pages) {
    if (page.imageStatus === 'error') {
      errorCount += 1;
    } else if (page.imageDataUri) {
      readyPages += 1;
    }
  }

  const totalCount = draft.pages.length + 2;
  const readyCount = (coverReady ? 1 : 0) + (backCoverReady ? 1 : 0) + readyPages;
  const isDisabled =
    (imageStatus !== null && imageStatus.enabled === false) ||
    (draft.imageGenerationState === 'disabled' && !(imageStatus?.enabled && imageStatus?.ready));
  const isError = draft.imageGenerationState === 'error' || errorCount > 0;
  /* 画齐了就是画齐了，和这会儿能不能画插画没关系 */
  const isComplete =
    totalCount > 0 &&
    readyCount === totalCount &&
    !draft.isPlaceholderArt &&
    !isError &&
    draft.imageGenerationState !== 'partial';
  const isPartial = readyCount > 0 && readyCount < totalCount;

  return {
    totalCount,
    readyCount,
    errorCount,
    coverReady,
    backCoverReady,
    isComplete,
    isDisabled,
    isError,
    isPartial,
  };
}

function makeMsgId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 第 2 课 · 创想画室创作台：整屏对齐第 1 课收起态宿主、左对话单主按钮、右纯净作品画板。 */
export function PicturebookStudioPage({
  initialStyleKey,
  initialDraftId,
  initialSample,
  onNotice,
  onSaved,
}: PicturebookStudioPageProps) {
  const resolvedInitialStyle: PicturebookStyleKey = isValidStyleKey(initialStyleKey)
    ? initialStyleKey
    : 'warm-handpainted';

  const [stageTab, setStageTab] = useState<StudioStageTab>(initialDraftId ? 'build' : 'explore');
  const [pptComplete, setPptComplete] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [headerDialog, setHeaderDialog] = useState<'about' | 'help' | null>(null);
  const [step, setStep] = useState<StudioStep>(initialDraftId ? 'chat' : 'nickname');
  const [returnToConfirm, setReturnToConfirm] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>('chat');
  const [formError, setFormError] = useState<string | null>(null);
  const [healthReady, setHealthReady] = useState<boolean | null>(null);
  const [imageStatus, setImageStatus] = useState<PicturebookImageStatus | null>(null);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(Boolean(initialDraftId));
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRevising, setIsRevising] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingImages, setIsGeneratingImages] = useState(false);
  const [imageBusyLabel, setImageBusyLabel] = useState('正在画全书插画…');
  const [imageDisabledHint, setImageDisabledHint] = useState<string | null>(null);
  const [redrawingTarget, setRedrawingTarget] = useState<ImageTarget | null>(null);
  const [editingRedrawTarget, setEditingRedrawTarget] = useState<ImageTarget | null>(null);
  const [redrawInstruction, setRedrawInstruction] = useState('');

  const [form, setForm] = useState<PicturebookFormInput>(() => ({
    nickname: '',
    age: '',
    storyIdea: '',
    mode: 'quick',
    pageCount: MIN_NEW_BOOK_PAGES,
    style: resolvedInitialStyle,
    customStyle: '',
    referenceBookId: initialSample?.id,
    referenceBookTitle: initialSample?.title,
  }));

  const [draft, setDraft] = useState<PicturebookDraft | null>(null);
  const [composerInput, setComposerInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const intro = initialSample
      ? `你好呀！你挑选了《${initialSample.title}》作为参考，现在我陪你一步步创作属于自己的绘本故事。`
      : '嗨！我是小蓝，今天陪你一起创作一本可翻页的原创绘本。';
    return [
      {
        id: 'welcome',
        role: 'assistant',
        text: `${intro} 先告诉我小作者的昵称吧！`,
      },
    ];
  });

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pptFrameRef = useRef<HTMLIFrameElement | null>(null);
  const draftRef = useRef<PicturebookDraft | null>(null);
  draftRef.current = draft;
  /** 创作档案里存着的那一份；和手上的不是同一份，就是还有没存的改动 */
  const savedDraftRef = useRef<PicturebookDraft | null>(null);
  const singleFlightRef = useRef<ReturnType<typeof createSingleFlightGuard> | null>(null);
  const advancingStepRef = useRef<StudioStep | null>(null);
  if (!singleFlightRef.current) {
    singleFlightRef.current = createSingleFlightGuard();
  }

  const lesson2SampleContext = useMemo<Lesson2SampleContext>(() => {
    if (initialSample) {
      return {
        id: initialSample.id,
        title: initialSample.title,
        styleKey: resolvedInitialStyle,
        styleName: initialSample.styleName || getStyleLabel(resolvedInitialStyle),
        coverUrl: initialSample.coverUrl,
      };
    }
    const stored = readStoredLesson2Sample();
    if (stored) {
      return {
        ...stored,
        styleKey: isValidStyleKey(initialStyleKey) ? initialStyleKey : stored.styleKey,
      };
    }
    return {
      id: 'dino',
      title: '恐龙的冰淇淋店',
      styleKey: resolvedInitialStyle,
      styleName: getStyleLabel(resolvedInitialStyle),
      coverUrl: `${import.meta.env.BASE_URL}picturebook/dino/cover.webp`,
    };
  }, [initialSample, initialStyleKey, resolvedInitialStyle]);

  const lesson2PptSrc = useMemo(() => {
    const base = import.meta.env.BASE_URL || './';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const query = new URLSearchParams({
      sample: lesson2SampleContext.id,
      style: lesson2SampleContext.styleKey,
    }).toString();
    return `${normalizedBase}courseware/lesson2-ppt.html?${query}`;
  }, [lesson2SampleContext.id, lesson2SampleContext.styleKey]);

  const switchStageTab = (next: StudioStageTab) => {
    if (stageTab === 'explore' && next !== 'explore') {
      try {
        pptFrameRef.current?.contentWindow?.postMessage({ type: 'starry-ppt-pause' }, '*');
      } catch {
        /* ignore */
      }
    }
    setStageTab(next);
  };

  const postLesson2ContextToPpt = () => {
    try {
      const normalizedCover = lesson2SampleContext.coverUrl.startsWith('./picturebook/')
        ? `../${lesson2SampleContext.coverUrl.slice(2)}`
        : lesson2SampleContext.coverUrl.startsWith('picturebook/')
          ? `../${lesson2SampleContext.coverUrl}`
          : lesson2SampleContext.coverUrl;
      pptFrameRef.current?.contentWindow?.postMessage(
        {
          type: 'starry-lesson2-context',
          sample: {
            ...lesson2SampleContext,
            coverUrl: normalizedCover,
          },
        },
        '*',
      );
    } catch {
      /* ignore */
    }
  };

  const isLegacyShortBook = Boolean(draft && draft.pages.length < MIN_NEW_BOOK_PAGES);

  const imageProgress = useMemo(() => {
    if (!draft) return null;
    return computeImageProgress(draft, imageStatus);
  }, [draft, imageStatus]);

  const studioStage: StudioStage = useMemo(() => {
    return deriveStudioStage({
      hasDraft: Boolean(draft),
      isLegacyShort: isLegacyShortBook,
      isChecklistConfirmed: step === 'confirm',
      isGeneratingStory: isGenerating,
      isGeneratingImages,
      redrawingTarget,
      readyImageCount: imageProgress?.readyCount ?? 0,
      totalImageCount: imageProgress?.totalCount ?? 0,
      imageGenerationState: draft?.imageGenerationState,
    });
  }, [draft, isLegacyShortBook, step, isGenerating, isGeneratingImages, redrawingTarget, imageProgress]);

  const isImageUnavailable = Boolean(imageProgress?.isDisabled || imageDisabledHint);

  const primaryAction = useMemo(() => {
    return getPrimaryActionDescriptor(studioStage, {
      readyCount: imageProgress?.readyCount ?? 0,
      totalCount: imageProgress?.totalCount ?? 0,
      imageDisabled: isImageUnavailable,
    });
  }, [studioStage, imageProgress, isImageUnavailable]);

  const previewHtml = useMemo(() => {
    if (!draft) return '';
    try {
      return renderPicturebookHtml(draft);
    } catch {
      return '';
    }
  }, [draft]);

  const isFullBookReady = Boolean(
    draft &&
      draft.isPlaceholderArt === false &&
      draft.imageGenerationState === 'complete' &&
      imageProgress?.isComplete &&
      previewHtml,
  );

  const isBusy = isGenerating || isRevising || isGeneratingImages || redrawingTarget !== null;
  const isNewBookPageCountValid =
    Number.isInteger(form.pageCount) && form.pageCount >= MIN_NEW_BOOK_PAGES;

  useEffect(() => {
    if (stageTab !== 'build') return;
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [stageTab, messages.length, step, loadingInitial, isGenerating, isRevising, isGeneratingImages, redrawingTarget]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'starry-ppt-complete' && Number(d.lesson) === 2) {
        setPptComplete(true);
        if (d.action === 'enter-build') {
          if (typeof d.styleKey === 'string' && isValidStyleKey(d.styleKey) && !draftRef.current) {
            setForm((prev) => ({ ...prev, style: d.styleKey as PicturebookStyleKey }));
          }
          try {
            pptFrameRef.current?.contentWindow?.postMessage({ type: 'starry-ppt-pause' }, '*');
          } catch {
            /* ignore */
          }
          setStageTab('build');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navOpen]);

  useEffect(() => {
    let active = true;
    probePicturebookHealth()
      .then((res) => {
        if (!active) return;
        setHealthReady(Boolean(res && res.ok && res.configured));
      })
      .catch(() => {
        if (!active) return;
        setHealthReady(false);
      });

    probePicturebookImageStatus()
      .then((res) => {
        if (!active) return;
        setImageStatus(res);
      })
      .catch(() => {
        if (!active) return;
        setImageStatus(null);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!initialDraftId) return;
    let active = true;
    setLoadingInitial(true);
    setImageDisabledHint(null);
    setEditingRedrawTarget(null);
    loadPicturebookDraft(initialDraftId)
      .then((loaded) => {
        if (!active) return;
        if (loaded) {
          setDraft(loaded);
          savedDraftRef.current = loaded;
          setForm(loaded.input);
          setStep('chat');
          const isShort = loaded.pages.length < MIN_NEW_BOOK_PAGES;
          setMessages([
            {
              id: makeMsgId(),
              role: 'assistant',
              text: isShort
                ? `已帮你找回《${loaded.title}》！${LEGACY_SHORT_BOOK_MESSAGE}。右边可以继续阅读，想改文字就在下面告诉我吧。`
                : loaded.imageGenerationState === 'complete' && !loaded.isPlaceholderArt
                  ? `已帮你找回《${loaded.title}》！右边已经展开成书，想改文字或重画某一页就在下面告诉我吧。`
                  : `已帮你找回《${loaded.title}》！右边是故事正文。想改哪里，直接告诉我；满意了，就点下面的按钮接着做。`,
            },
          ]);
        } else {
          setStep('nickname');
          setMessages([
            {
              id: makeMsgId(),
              role: 'assistant',
              text: '没找到这份草稿，不过没关系，我们现在就能重新开始创作！先告诉我小作者的昵称吧。',
            },
          ]);
        }
      })
      .catch(() => {
        if (!active) return;
        setStep('nickname');
        setMessages([
          {
            id: makeMsgId(),
            role: 'assistant',
            text: '暂时没能打开之前的草稿，可以先重新填好故事信息再试一次。',
          },
        ]);
      })
      .finally(() => {
        if (active) setLoadingInitial(false);
      });
    return () => {
      active = false;
    };
  }, [initialDraftId]);

  const hydratedProgressBookRef = useRef<string | null>(null);
  useEffect(() => {
    if (!draft || draft.pages.length < MIN_NEW_BOOK_PAGES || !draft.isPlaceholderArt || isGeneratingImages) {
      return;
    }
    const targetBookId = draft.id;
    if (hydratedProgressBookRef.current === targetBookId) return;
    hydratedProgressBookRef.current = targetBookId;
    let active = true;
    fetchPicturebookImageProgress(targetBookId)
      .then((progress) => {
        if (!active || !progress) return;
        setDraft((prev) => {
          if (!prev || prev.id !== targetBookId || !prev.isPlaceholderArt) return prev;
          const merged = mergePicturebookImageProgress(prev, progress);
          return merged.addedCount > 0 ? merged.draft : prev;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [draft?.id, draft?.pages.length, draft?.isPlaceholderArt, isGeneratingImages]);

  const appendMessage = (msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [...prev, { ...msg, id: makeMsgId() }]);
  };

  const advanceFromStep = (nextStep: StudioStep, userSummary: string, assistantPrompt: string) => {
    if (advancingStepRef.current === step) return;
    advancingStepRef.current = step;
    setFormError(null);
    appendMessage({ role: 'user', text: userSummary });
    if (returnToConfirm) {
      setReturnToConfirm(false);
      setStep('confirm');
      appendMessage({ role: 'assistant', text: '已经帮你在确认清单里改好了，再看看还有没有想调整的吧。' });
      return;
    }
    setStep(nextStep);
    appendMessage({ role: 'assistant', text: assistantPrompt });
  };

  useEffect(() => {
    advancingStepRef.current = null;
  }, [step, returnToConfirm]);

  const handleNicknameNext = (overrideValue?: string) => {
    const raw = (overrideValue ?? composerInput ?? '').trim() || form.nickname.trim();
    if (!raw) {
      setFormError('请先在底部输入框写一个小作者昵称哦。');
      return;
    }
    setComposerInput('');
    setForm((prev) => ({ ...prev, nickname: raw }));
    advanceFromStep('age', raw, `${raw} 你好！今年几岁啦？不想写也可以点「跳过」。`);
  };

  const handleAgeNext = (skip = false, overrideValue?: string) => {
    const age = skip ? '' : (overrideValue ?? composerInput ?? '').trim() || (form.age ?? '').trim();
    setComposerInput('');
    setForm((prev) => ({ ...prev, age }));
    advanceFromStep(
      'storyIdea',
      age ? `${age}` : '跳过年龄',
      '现在说说你的故事想法吧！可以在底部输入一句话灵感，也可以贴上你写好的故事。',
    );
  };

  const handleStoryNext = (overrideValue?: string) => {
    const storyIdea = (overrideValue ?? composerInput ?? '').trim() || form.storyIdea.trim();
    if (!storyIdea) {
      setFormError('请先在底部输入框告诉小蓝一点故事想法或文字哦。');
      return;
    }
    setComposerInput('');
    setForm((prev) => ({ ...prev, storyIdea }));
    const shortPreview = storyIdea.length > 42 ? `${storyIdea.slice(0, 42)}…` : storyIdea;
    advanceFromStep('style', shortPreview, '这个想法很有趣！挑一种你喜欢的绘本画风吧。');
  };

  const handleStyleNext = (overrideValue?: string) => {
    const customInput = (overrideValue ?? composerInput ?? '').trim();
    if (form.style === 'custom') {
      const resolvedCustom = customInput || (form.customStyle ?? '').trim();
      if (!resolvedCustom) {
        setFormError('选了自定画风，请在底部输入框写一两个词描述一下风格哦。');
        return;
      }
      setComposerInput('');
      setForm((prev) => ({ ...prev, customStyle: resolvedCustom }));
      advanceFromStep(
        'mode',
        `自定：${resolvedCustom}`,
        '最后选一下创作模式和正文页数（至少 10 页，封面和封底另计），我们就准备开工啦！',
      );
      return;
    }
    advanceFromStep(
      'mode',
      getStyleLabel(form.style, form.customStyle),
      '最后选一下创作模式和正文页数（至少 10 页，封面和封底另计），我们就准备开工啦！',
    );
  };

  const handleModeSelect = (mode: PicturebookMode) => {
    const { min, max } = getModeRange(mode);
    setFormError(null);
    setForm((prev) => ({
      ...prev,
      mode,
      pageCount:
        mode === 'premium'
          ? MIN_NEW_BOOK_PAGES
          : Math.min(max, Math.max(min, prev.pageCount || MIN_NEW_BOOK_PAGES)),
    }));
  };

  const handlePageCountInput = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setFormError(MIN_PAGES_MESSAGE);
      setForm((prev) => ({ ...prev, pageCount: 0 }));
      return;
    }
    const { max } = getModeRange(form.mode);
    const nextValue = Math.min(max, parsed);
    setForm((prev) => ({ ...prev, pageCount: nextValue }));
    setFormError(nextValue < MIN_NEW_BOOK_PAGES ? MIN_PAGES_MESSAGE : null);
  };

  const clampPageCount = (mode: PicturebookMode, value: number) => {
    const { min, max } = getModeRange(mode);
    return Math.min(max, Math.max(min, value));
  };

  const handleModeNext = () => {
    if (!Number.isInteger(form.pageCount) || form.pageCount < MIN_NEW_BOOK_PAGES) {
      setFormError(MIN_PAGES_MESSAGE);
      return;
    }
    const { max } = getModeRange(form.mode);
    const safePages = Math.min(max, form.pageCount);
    if (safePages !== form.pageCount) {
      setForm((prev) => ({ ...prev, pageCount: safePages }));
    }
    advanceFromStep(
      'confirm',
      `${getModeLabel(form.mode, safePages)}（封面、封底另计）`,
      '都记下来啦！下面这张确认清单都可以点进去修改，确认没问题就点「开始创作绘本」。',
    );
  };

  const handleEditFromConfirm = (target: StudioStep) => {
    setFormError(null);
    setReturnToConfirm(true);
    setStep(target);
    if (target === 'nickname') setComposerInput(form.nickname);
    else if (target === 'age') setComposerInput(form.age ?? '');
    else if (target === 'storyIdea') setComposerInput(form.storyIdea);
    else if (target === 'style' && form.style === 'custom') setComposerInput(form.customStyle ?? '');
    else setComposerInput('');
  };

  const handleGenerate = async (userEchoText?: string) => {
    if (!form.nickname.trim() || !form.storyIdea.trim()) {
      setFormError('请确认小作者昵称和故事想法已经填好哦。');
      return;
    }
    if (!Number.isInteger(form.pageCount) || form.pageCount < MIN_NEW_BOOK_PAGES) {
      setFormError(MIN_PAGES_MESSAGE);
      setStep('confirm');
      return;
    }

    const guard = singleFlightRef.current!;
    await guard.run(async () => {
      onNotice('');
      if (userEchoText) appendMessage({ role: 'user', text: userEchoText });
      setFormError(null);
      setImageDisabledHint(null);
      setEditingRedrawTarget(null);
      setIsGenerating(true);
      setStep('chat');

      try {
        const result = await generatePicturebookDraft(
          {
            ...form,
            nickname: form.nickname.trim(),
            age: form.age?.trim() || undefined,
            storyIdea: form.storyIdea.trim(),
            customStyle: form.style === 'custom' ? form.customStyle?.trim() : undefined,
          },
          {
            draftId: draft?.id,
            sourceArtifactId: draft?.sourceArtifactId,
          },
        );

        if (result.ok) {
          setDraft(result.draft);
          if (typeof window !== 'undefined' && window.matchMedia('(max-width: 700px)').matches) {
            setMobilePane('board');
          }
          appendMessage({
            role: 'assistant',
            text: `《${result.draft.title}》的故事写好啦！右侧已经为你排好故事正文。想改哪里，直接告诉我；满意了，就点下面的按钮接着做。`,
          });
          onNotice(`绘本故事《${result.draft.title}》已生成`);
        } else {
          appendMessage({
            role: 'assistant',
            tone: 'error',
            retryAction: 'generate',
            text: sanitizeFriendlyMessage(
              result.error,
              '小蓝刚才没能顺利写完这本绘本，请稍后再试一次。你的故事想法都好好留着呢。',
            ),
          });
        }
      } catch {
        appendMessage({
          role: 'assistant',
          tone: 'error',
          retryAction: 'generate',
          text: '小蓝现在有点忙，暂时没生成出来。可以点下面「再试一次」，不会丢掉你填好的内容。',
        });
      } finally {
        setIsGenerating(false);
      }
    });
  };

  /** 仅修改文字、书名或封底寄语，零生图调用。 */
  const runRevision = async (scope: PicturebookReviseScope, userEchoText?: string) => {
    if (!draft) return;
    const guard = singleFlightRef.current!;
    await guard.run(async () => {
      onNotice('');
      const scopeText = describeScope(scope);
      if (userEchoText) {
        appendMessage({ role: 'user', text: userEchoText });
        appendMessage({
          role: 'assistant',
          text: `收到！我只帮你调整「${scopeText}」，其他页都会稳稳保留。`,
        });
      }
      setIsRevising(true);

      try {
        const result = await revisePicturebookDraft(draft, scope);
        if (result.ok) {
          setDraft(result.draft);
          appendMessage({
            role: 'assistant',
            text: sanitizeFriendlyMessage(
              result.summary,
              `已为你修改${scopeText}，其余页面和已画好的插画保持原样。`,
            ),
          });
          onNotice(`已修改${scopeText}`);
        } else {
          appendMessage({
            role: 'assistant',
            tone: 'error',
            retryAction: 'revise',
            retryScope: scope,
            text: `这次修改${scopeText}没成功，我已经保留了原来的版本。你可以点「再试一次」或换个说法告诉我。`,
          });
        }
      } catch {
        appendMessage({
          role: 'assistant',
          tone: 'error',
          retryAction: 'revise',
          retryScope: scope,
          text: `这次修改${scopeText}遇到小状况，原来的绘本完好无损。可以点「再试一次」。`,
        });
      } finally {
        setIsRevising(false);
      }
    });
  };

  const handleRetryProbeImages = async () => {
    const guard = singleFlightRef.current!;
    await guard.run(async () => {
      onNotice('');
      try {
        const probed = await probePicturebookImageStatus();
        setImageStatus(probed);
        if (probed && probed.enabled && probed.ready) {
          setImageDisabledHint(null);
          setDraft((prev) => {
            if (!prev || prev.imageGenerationState !== 'disabled') return prev;
            const total = prev.pages.length + 2;
            const ready =
              (prev.coverImage?.dataUri ? 1 : 0) +
              (prev.backCoverImage?.dataUri ? 1 : 0) +
              prev.pages.filter((p) => Boolean(p.imageDataUri)).length;
            const nextState =
              total > 0 && ready >= total && !prev.isPlaceholderArt
                ? 'complete'
                : ready > 0
                  ? 'partial'
                  : 'idle';
            return { ...prev, imageGenerationState: nextState };
          });
          appendMessage({
            role: 'assistant',
            text: '插画绘制已经准备好了！点下面的「绘制全书插画」就可以开始啦。',
          });
          onNotice('插画绘制已准备就绪');
        } else {
          const msg = sanitizeFriendlyMessage(probed?.message, IMAGE_DISABLED_MESSAGE);
          setImageDisabledHint(msg);
          onNotice('插画绘制暂未开启');
        }
      } catch {
        setImageDisabledHint(IMAGE_DISABLED_MESSAGE);
        onNotice('插画绘制暂未开启');
      }
    });
  };

  const handleGenerateImages = async (retryMissingOnly: boolean, userEchoText?: string) => {
    if (!draft) return;
    const guard = singleFlightRef.current!;
    await guard.run(async () => {
      onNotice('');
      if (userEchoText) appendMessage({ role: 'user', text: userEchoText });
      if (imageStatus && imageStatus.enabled === false) {
        const probed = await probePicturebookImageStatus().catch(() => null);
        if (probed) setImageStatus(probed);
        if (!probed || !probed.enabled) {
          const msg = sanitizeFriendlyMessage(probed?.message, IMAGE_DISABLED_MESSAGE);
          setImageDisabledHint(msg);
          appendMessage({ role: 'assistant', tone: 'error', text: msg });
          onNotice('插画绘制暂未开启');
          return;
        }
      }

      setIsGeneratingImages(true);
      setImageBusyLabel(retryMissingOnly ? '正在补齐缺页插画…' : '正在画全书插画…');
      setImageDisabledHint(null);

      try {
        const result = await generatePicturebookImages(draft, { retryMissingOnly });
        if (result.ok) {
          setDraft(result.draft);
          const nextProgress = computeImageProgress(result.draft, imageStatus);
          if (nextProgress.isComplete) {
            appendMessage({
              role: 'assistant',
              text: sanitizeFriendlyMessage(
                result.summary,
                `全书 ${nextProgress.totalCount} 张插画都画好啦！右侧已经为你展开可翻页成书，想调整哪一页可以直接跟我说「重画第 3 页」。`,
              ),
            });
            onNotice(`《${result.draft.title}》全书插画已完成`);
          } else {
            const remain = nextProgress.totalCount - nextProgress.readyCount;
            const partialText = `已完成 ${nextProgress.readyCount}/${nextProgress.totalCount} 张插画，还有 ${remain} 张待补齐。`;
            appendMessage({
              role: 'assistant',
              text: `${partialText} 已画好的页面都保存好了，点下面的「补齐缺页」就能继续。`,
            });
            onNotice(partialText);
          }
        } else {
          if (result.draft) {
            setDraft(result.draft);
          }
          if (result.disabled) {
            const disabledText = sanitizeFriendlyMessage(result.error, IMAGE_DISABLED_MESSAGE);
            setImageDisabledHint(disabledText);
            appendMessage({
              role: 'assistant',
              tone: 'error',
              text: `${disabledText} 你的故事和已画好的图片都稳稳保留着呢。`,
            });
            onNotice('插画绘制暂未开启');
          } else {
            const errText = sanitizeFriendlyMessage(result.error, IMAGE_ERROR_MESSAGE);
            appendMessage({
              role: 'assistant',
              tone: 'error',
              text: errText,
            });
            const failedProgress = result.draft ? computeImageProgress(result.draft, imageStatus) : null;
            onNotice(
              failedProgress && failedProgress.readyCount > 0
                ? '部分插画待补齐'
                : '插画还没有画出来，可以再试一次',
            );
          }
        }
      } catch {
        appendMessage({
          role: 'assistant',
          tone: 'error',
          text: IMAGE_ERROR_MESSAGE,
        });
      } finally {
        setIsGeneratingImages(false);
      }
    });
  };

  const handleRedrawTarget = async (target: ImageTarget, instruction?: string, userEchoText?: string) => {
    if (!draft) return;
    const guard = singleFlightRef.current!;
    await guard.run(async () => {
      onNotice('');
      const label = getImageTargetLabel(target);
      if (userEchoText) {
        appendMessage({ role: 'user', text: userEchoText });
        appendMessage({
          role: 'assistant',
          text: `收到！我来单独帮你重画${label}，其他页面都会稳稳保留。`,
        });
      }
      setRedrawingTarget(target);

      try {
        const cleanedInstruction = instruction?.trim() || undefined;
        const result = await redrawPicturebookImagePage(draft, target, cleanedInstruction);
        if (result.ok) {
          setDraft(result.draft);
          setEditingRedrawTarget(null);
          setRedrawInstruction('');
          appendMessage({
            role: 'assistant',
            text: sanitizeFriendlyMessage(
              result.summary,
              `${label}已经重新画好啦，其他页面的插画保持原样。`,
            ),
          });
          onNotice(`已重画${label}`);
        } else {
          const errText = result.disabled
            ? sanitizeFriendlyMessage(result.error, IMAGE_DISABLED_MESSAGE)
            : sanitizeFriendlyMessage(result.error, REDRAW_ERROR_MESSAGE);
          if (result.disabled) setImageDisabledHint(errText);
          appendMessage({
            role: 'assistant',
            tone: 'error',
            text: errText,
          });
          onNotice(result.disabled ? '插画绘制暂未开启' : `${label}重画未成功`);
        }
      } catch {
        appendMessage({
          role: 'assistant',
          tone: 'error',
          text: REDRAW_ERROR_MESSAGE,
        });
        onNotice(`${label}重画未成功`);
      } finally {
        setRedrawingTarget(null);
      }
    });
  };

  const handlePrimaryActionClick = () => {
    if (!primaryAction.visible || primaryAction.disabled || isBusy) return;
    if (primaryAction.action === 'generate-story') {
      void handleGenerate();
    } else if (primaryAction.action === 'draw-all') {
      void handleGenerateImages(false);
    } else if (primaryAction.action === 'fill-missing') {
      void handleGenerateImages(true);
    }
  };

  const handleComposerSubmit = (rawOverride?: string) => {
    const text = (rawOverride ?? composerInput).trim();
    if (!text || isBusy || singleFlightRef.current?.isBusy()) return;

    // 收集阶段：底部输入框可直接提交当前文字步骤，和第 1 课保持一致
    if (!draft && step !== 'confirm' && step !== 'chat') {
      setComposerInput('');
      if (step === 'nickname') {
        handleNicknameNext(text);
        return;
      }
      if (step === 'age') {
        handleAgeNext(false, text);
        return;
      }
      if (step === 'storyIdea') {
        handleStoryNext(text);
        return;
      }
      if (step === 'style') {
        setFormError(null);
        setForm((prev) => ({ ...prev, style: 'custom', customStyle: text }));
        advanceFromStep(
          'mode',
          `自定：${text}`,
          '收到你的画风想法！最后选一下创作模式和正文页数（至少 10 页，封面和封底另计）。',
        );
        return;
      }
      if (step === 'mode') {
        appendMessage({ role: 'user', text });
        appendMessage({
          role: 'assistant',
          text: '可以在上面的选项里挑选创作模式和页数（至少 10 页正文），选好后点「查看确认清单」。',
        });
        return;
      }
    }

    if (draft && FILM_REQUEST_RE.test(text)) {
      setComposerInput('');
      appendMessage({ role: 'user', text });
      void handleFilm();
      return;
    }

    const intent: StudioInputIntent = classifyStudioInput(
      text,
      studioStage,
      draft?.pages.length ?? form.pageCount,
    );

    if (intent.kind === 'noop') return;
    setComposerInput('');

    switch (intent.kind) {
      case 'confirm-story': {
        if (!draft) {
          void handleGenerate(text);
        }
        return;
      }
      case 'confirm-draw': {
        if (draft) {
          void handleGenerateImages(false, text);
        }
        return;
      }
      case 'fill-missing': {
        if (draft) {
          void handleGenerateImages(true, text);
        }
        return;
      }
      case 'blocked-negation':
      case 'blocked-question': {
        appendMessage({ role: 'user', text });
        appendMessage({
          role: 'assistant',
          text: sanitizeFriendlyMessage(
            intent.message,
            '好的，我先不绘制全书插画。有想改的文字或问题都可以继续告诉我！',
          ),
        });
        return;
      }
      case 'redraw-page': {
        if (draft) {
          void handleRedrawTarget(intent.target, intent.instruction, text);
        }
        return;
      }
      case 'revise-text': {
        if (!draft) {
          appendMessage({ role: 'user', text });
          appendMessage({
            role: 'assistant',
            text: '我们先完成上面的确认清单并写出故事，之后就能自由修改文字啦。',
          });
          return;
        }
        const scope = parseReviseIntent(intent.raw, draft.pages.length);
        void runRevision(scope, text);
        return;
      }
    }
  };

  const handleOpenNewTab = () => {
    if (!draft || !previewHtml) {
      onNotice('请先生成绘本故事，再在新页中打开');
      return;
    }
    const opened = openPicturebookHtmlInNewTab(previewHtml);
    if (!opened.ok) {
      onNotice(opened.error || '暂时无法在新标签页打开，可以试试点击「下载网页」');
    } else if (!isFullBookReady) {
      onNotice(`已在新页打开《${draft.title}》草稿预览`);
    }
  };

  const handleDownload = () => {
    if (!draft || !previewHtml) {
      onNotice('请先生成绘本故事，再下载网页');
      return;
    }
    if (!isFullBookReady) {
      const draftFilename = `${draft.title}-草稿预览.html`;
      downloadHtmlFile(previewHtml, draftFilename);
      onNotice(`插画尚未全部完成，已导出草稿预览《${draftFilename}》`);
      return;
    }
    downloadHtmlFile(previewHtml, `${draft.title}.html`);
    onNotice(`已开始下载成品绘本《${draft.title}.html》`);
  };

  /** 存进创作档案；没存成就提醒一句 */
  const saveDraft = async (book: PicturebookDraft): Promise<boolean> => {
    setIsSaving(true);
    try {
      await savePicturebookDraft(book, isFullBookReady ? 'saved' : 'draft');
      savedDraftRef.current = book;
      onSaved?.(book);
      return true;
    } catch {
      onNotice('保存时遇到小状况，请再试一次');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    if (!draft || isSaving) {
      if (!draft) onNotice('先生成绘本故事，才能保存到创作档案哦');
      return;
    }
    if (!(await saveDraft(draft))) return;
    onNotice(
      isFullBookReady
        ? `《${draft.title}》已作为成品保存到创作档案`
        : `《${draft.title}》已保存为草稿，补齐全部插画后可转为成品`,
    );
  };

  /** 带这本书去第 3 课开拍。片场按编号到创作档案里取书，所以没存的要先存好 */
  const handleFilm = async () => {
    if (!draft || isBusy || isSaving) return;
    const here = window.location.hash;
    if (savedDraftRef.current !== draft && !(await saveDraft(draft))) return;
    if (window.location.hash !== here) return; // 等着存的时候去了别的页，就别再把学生拉走
    const book = `?draft=${encodeURIComponent(draft.id)}`;
    try {
      // 在片场点「后退」，回来的还是这本书
      window.history.replaceState(null, '', `#lesson2-studio${book}`);
    } catch {
      /* 地址没记上也不影响去片场 */
    }
    window.location.hash = `#lesson3-studio${book}`;
  };

  const modeRange = getModeRange(form.mode);
  const currentStepIdx = STEP_ORDER.indexOf(step);
  const showWizardProgress = !loadingInitial && !draft && !isGenerating && step !== 'chat' && step !== 'confirm';
  const showLeftPrimaryCard =
    !loadingInitial &&
    Boolean(draft) &&
    !isGenerating &&
    !isGeneratingImages &&
    redrawingTarget === null &&
    (primaryAction.visible && (primaryAction.action === 'draw-all' || primaryAction.action === 'fill-missing'));
  const showFilmCard = !loadingInitial && isFullBookReady && !isBusy;

  const composerPlaceholder = !draft
    ? step === 'nickname'
      ? '输入你的昵称（必填），按回车继续'
      : step === 'age'
        ? '输入你的年龄（选填），或点跳过'
        : step === 'storyIdea'
          ? '写下你的故事想法，按回车继续'
          : step === 'style'
            ? '也可以直接输入想要的自定画风'
            : step === 'confirm'
              ? '点「开始创作绘本」，或说「开始写故事」'
              : '告诉小蓝你的想法吧'
    : '想改哪页文字或重画哪一页？告诉小蓝吧';

  const renderInlineRedrawBox = (target: ImageTarget) => {
    if (editingRedrawTarget !== target) return null;
    return (
      <div className="pb-inline-redraw">
        <input
          type="text"
          className="pb-field-input pb-inline-redraw-input"
          placeholder="想怎么调整这页画面？可留空直接重画"
          value={redrawInstruction}
          disabled={isBusy}
          maxLength={120}
          onChange={(e) => setRedrawInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleRedrawTarget(target, redrawInstruction);
            }
          }}
        />
        <div className="pb-inline-redraw-actions">
          <button
            type="button"
            className="pb-qa-btn-ghost pb-mini-btn"
            onClick={() => {
              setEditingRedrawTarget(null);
              setRedrawInstruction('');
            }}
          >
            取消
          </button>
          <button
            type="button"
            className="pb-qa-btn-primary pb-mini-btn"
            disabled={isBusy}
            onClick={() => void handleRedrawTarget(target, redrawInstruction)}
          >
            确认重画
          </button>
        </div>
      </div>
    );
  };

  const renderRightArtboard = () => {
    if (!draft) {
      return (
        <div className="pb-blueprint-stage">
          <div className="pb-bp-card">
            <span className="pb-bp-corner is-tl" aria-hidden="true" />
            <span className="pb-bp-corner is-tr" aria-hidden="true" />
            <span className="pb-bp-corner is-bl" aria-hidden="true" />
            <span className="pb-bp-corner is-br" aria-hidden="true" />
            <div className="pb-bp-chip">{getStyleLabel(form.style, form.customStyle)} · 待生成</div>
            <div className="pb-bp-icon">
              <img src={foxUrl} alt="小蓝" />
            </div>
            <h3>绘本画板已就位</h3>
            <p>
              在左侧和小蓝一步步聊好昵称、故事想法和页数（每本新绘本至少 10 页正文，封面和封底另计），确认清单后这里就会展开你的原创绘本。
            </p>
            {form.storyIdea.trim() && (
              <div className="pb-bp-preview">
                <strong>当前故事想法</strong>
                {form.storyIdea.trim().length > 72
                  ? `${form.storyIdea.trim().slice(0, 72)}…`
                  : form.storyIdea.trim()}
              </div>
            )}
            <div className="pb-bp-tip">← 在左侧完成问答并点「开始创作绘本」</div>
          </div>
        </div>
      );
    }

    if (isFullBookReady) {
      return (
        <iframe
          className="pb-preview-iframe"
          title={`${draft.title} 绘本阅读器`}
          sandbox="allow-scripts allow-downloads"
          referrerPolicy="no-referrer"
          srcDoc={previewHtml}
        />
      );
    }

    const readyCount = imageProgress?.readyCount ?? 0;
    const totalCount = imageProgress?.totalCount ?? draft.pages.length + 2;
    const hasPartialRealImages = readyCount > 0;

    return (
      <div className="pb-manuscript-wrap">
        <div className="pb-manuscript">
          <header className="pb-ms-cover">
            <h2 className="pb-ms-title">《{draft.title}》</h2>
            {draft.subtitle && <p className="pb-ms-subtitle">{draft.subtitle}</p>}
            <div className="pb-ms-meta">
              <span>
                小作者：{draft.authorNickname}
                {draft.authorAge ? `（${draft.authorAge}）` : ''}
              </span>
              <span>{draft.styleLabel}</span>
              <span>{draft.pages.length} 页正文（封面、封底另计）</span>
            </div>
            <p className="pb-ms-synopsis">{draft.synopsis}</p>
            {!isGeneratingImages && (
              <p className="pb-ms-status-line">
                {!hasPartialRealImages
                  ? '这是你的故事正文草稿，还没有插画。'
                  : readyCount < totalCount
                    ? `已画好 ${readyCount}/${totalCount} 张插画，其余页面待补齐。`
                    : `${totalCount} 张插画都画好了。`}
              </p>
            )}
          </header>

          {hasPartialRealImages && (
            <section className="pb-ms-ends" aria-label="封面与封底插画状态">
              {(
                [
                  { target: 'cover' as const, label: '封面', asset: draft.coverImage },
                  { target: 'backcover' as const, label: '封底', asset: draft.backCoverImage },
                ]
              ).map((item) => {
                const isReady = Boolean(item.asset?.dataUri);
                const isTargetBusy = redrawingTarget === item.target;
                return (
                  <article
                    key={item.target}
                    className={`pb-ms-end-card${isTargetBusy ? ' is-dimmed' : ''}`}
                  >
                    {isReady ? (
                      <div className="pb-ms-real-frame">
                        <img src={item.asset!.dataUri} alt={`${draft.title}${item.label}插画`} />
                      </div>
                    ) : (
                      <div className="pb-ms-pending-slot">
                        <span>{item.label}插画待补齐</span>
                      </div>
                    )}
                    <div className="pb-ms-card-foot">
                      <strong>{item.label}</strong>
                      {isReady ? (
                        <button
                          type="button"
                          className="pb-ms-redraw-link"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingRedrawTarget((prev) =>
                              prev === item.target ? null : item.target,
                            );
                            setRedrawInstruction('');
                          }}
                        >
                          重画
                        </button>
                      ) : (
                        <span className="pb-ms-pending-tag">待补齐</span>
                      )}
                    </div>
                    {renderInlineRedrawBox(item.target)}
                  </article>
                );
              })}
            </section>
          )}

          <ol className="pb-ms-pages">
            {draft.pages.map((page) => {
              const isErr = page.imageStatus === 'error';
              const isReady = Boolean(page.imageDataUri) && !isErr;
              const isTargetBusy = redrawingTarget === page.pageNumber;
              return (
                <li
                  key={page.pageNumber}
                  className={`pb-ms-page${isTargetBusy ? ' is-dimmed' : ''}`}
                >
                  <div className="pb-ms-page-head">
                    <span className="pb-ms-page-num">第 {page.pageNumber} 页</span>
                    {hasPartialRealImages && isReady && (
                      <button
                        type="button"
                        className="pb-ms-redraw-link"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingRedrawTarget((prev) =>
                            prev === page.pageNumber ? null : page.pageNumber,
                          );
                          setRedrawInstruction('');
                        }}
                      >
                        重画
                      </button>
                    )}
                    {hasPartialRealImages && !isReady && (
                      <span className="pb-ms-pending-tag">
                        {isErr ? '待重画' : '待补齐'}
                      </span>
                    )}
                  </div>
                  {hasPartialRealImages && (
                    isReady ? (
                      <div className="pb-ms-real-frame">
                        <img
                          src={page.imageDataUri}
                          alt={`${draft.title}第 ${page.pageNumber} 页插画`}
                        />
                      </div>
                    ) : (
                      <div className={`pb-ms-pending-slot is-compact${isErr ? ' is-error' : ''}`}>
                        <span>
                          {isErr
                            ? `第 ${page.pageNumber} 页待补齐或重画`
                            : `第 ${page.pageNumber} 页插画待补齐`}
                        </span>
                      </div>
                    )
                  )}
                  <p className="pb-ms-page-text">{page.text}</p>
                  {renderInlineRedrawBox(page.pageNumber)}
                </li>
              );
            })}
          </ol>

          {draft.backCoverNote && (
            <footer className="pb-ms-backnote">
              <strong>封底寄语</strong>
              <p>{draft.backCoverNote}</p>
            </footer>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="pb-studio-shell" data-page="picturebook-studio" data-stage={stageTab}>
      {/* 顶栏：对齐第 1 课 69px 高与「1 知识探险 ｜ 2 动手创作」双段切换 */}
      <header className="pb-studio-header">
        <div className="pb-header-course">
          <button
            type="button"
            className="pb-header-logo"
            title="返回首页"
            onClick={() => (window.location.hash = '#1')}
          >
            <img src={LOGO_URL} alt="Starry 星启" />
          </button>
          <nav className="pb-header-crumb" aria-label="当前位置">
            <button type="button" onClick={() => (window.location.hash = '#2')}>
              学生端
            </button>
            <i aria-hidden="true">/</i>
            <button type="button" onClick={() => (window.location.hash = '#2')}>
              课程
            </button>
            <i aria-hidden="true">/</i>
            <button type="button" aria-current="page" onClick={() => (window.location.hash = '#lesson2')}>
              第 2 课 · 创想画室
            </button>
          </nav>
          <button
            type="button"
            className="pb-header-back-samples"
            title="换画风 / 返回选样书"
            onClick={() => (window.location.hash = '#lesson2')}
          >
            <Icon name="left" size={14} />
            <span>换画风</span>
          </button>
        </div>

        <div className="pb-header-lesson">
          <nav
            aria-label="第 2 课阶段切换"
            className={`pb-step-segments${stageTab === 'explore' ? ' is-explore' : ' is-build'}`}
          >
            <span className="pb-step-thumb" aria-hidden="true" />
            <button
              type="button"
              aria-current={stageTab === 'explore' ? 'step' : undefined}
              onClick={() => switchStageTab('explore')}
            >
              <b className="is-explore" aria-hidden="true">
                <span>1</span>
              </b>
              <span>知识探险</span>
            </button>
            <button
              type="button"
              className={pptComplete && stageTab === 'explore' ? 'is-ppt-complete' : undefined}
              aria-current={stageTab === 'build' ? 'step' : undefined}
              onClick={() => switchStageTab('build')}
            >
              <b className="is-build" aria-hidden="true">
                <span>2</span>
              </b>
              <span>动手创作</span>
            </button>
          </nav>
        </div>

        <div className="pb-header-help">
          <button type="button" onClick={() => setHeaderDialog('about')}>
            关于星启
          </button>
          <button type="button" onClick={() => setHeaderDialog('help')}>
            <Icon name="help" size={15} />
            <span>帮助中心</span>
          </button>
          <span className="pb-header-divider" aria-hidden="true" />
          <button
            type="button"
            className="pb-header-student"
            title="个人中心"
            onClick={() => (window.location.hash = '#profile')}
          >
            <img src={studentUrl} alt="" />
            <span>喵喵</span>
          </button>
        </div>
      </header>

      {/* 收起态边缘把手 + 悬浮导航抽屉（不改动 starry_sidebar_collapsed 偏好） */}
      <button
        type="button"
        className={`pb-nav-toggle${navOpen ? ' is-hidden' : ''}`}
        aria-label="展开左侧导航"
        aria-controls="pb-studio-nav-drawer"
        aria-expanded={navOpen}
        title="展开导航栏"
        onClick={() => setNavOpen(true)}
      >
        <Icon name="next" size={15} />
      </button>

      <div
        className={`pb-nav-backdrop${navOpen ? ' is-open' : ''}`}
        aria-hidden="true"
        onClick={() => setNavOpen(false)}
      />

      <aside
        id="pb-studio-nav-drawer"
        className={`pb-nav-drawer${navOpen ? ' is-open' : ''}`}
        aria-label="学生端快捷导航"
        aria-hidden={!navOpen}
      >
        <div className="pb-nav-drawer-head">
          <span>星启导航</span>
          <button
            type="button"
            className="pb-nav-close"
            aria-label="收起左侧导航"
            onClick={() => setNavOpen(false)}
          >
            <Icon name="left" size={16} />
          </button>
        </div>
        <ul>
          {NAV_ITEMS.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className="pb-nav-item"
                aria-current={item.key === 'course' ? 'page' : undefined}
                onClick={() => {
                  setNavOpen(false);
                  window.location.hash = item.href;
                }}
              >
                <span className="pb-nav-ic">
                  <NavIcon name={item.key} />
                </span>
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Stage 1 · 知识探险（保活 iframe，切换不销毁 Stage 2 状态） */}
      <div className="pb-ppt-host" hidden={stageTab !== 'explore'}>
        <iframe
          id="lesson2PptFrame"
          ref={pptFrameRef}
          src={lesson2PptSrc}
          title="第 2 课 · 知识探险交互式课件"
          onLoad={postLesson2ContextToPpt}
        />
      </div>

      {/* Stage 2 · 动手创作（CSS/hidden 保活，零数据丢失） */}
      <main className="pb-studio-main" hidden={stageTab !== 'build'}>
        <div className="pb-mobile-switch" role="tablist" aria-label="视图切换">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'chat'}
            className={`pb-mobile-tab${mobilePane === 'chat' ? ' is-active' : ''}`}
            onClick={() => setMobilePane('chat')}
          >
            对话创作
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'board'}
            className={`pb-mobile-tab${mobilePane === 'board' ? ' is-active' : ''}`}
            onClick={() => setMobilePane('board')}
          >
            绘本画板
          </button>
        </div>

        <div className="pb-studio">
          {/* 左侧：小蓝对话区（严格照搬第 1 课结构） */}
          <section
            className={`pb-panel pb-assistant${mobilePane === 'board' ? ' is-mobile-hidden' : ''}`}
            aria-label="小蓝对话区"
          >
            <div className="pb-identity">
              <button
                type="button"
                className="pb-back"
                onClick={() => (window.location.hash = '#lesson2')}
              >
                <Icon name="left" size={16} />
                <span>换画风</span>
              </button>
              <svg viewBox="0 0 390 130" preserveAspectRatio="xMidYMid slice" className="pb-constellation" aria-hidden="true">
                <path d="M127 126Q157 75 219 94T340 87Q381 64 401 77" fill="none" stroke="#bad5ee" strokeDasharray="3 6" strokeWidth="1.5" />
                <path d="M130 138Q166 58 253 66T401 34" fill="none" stroke="#fff" strokeWidth="1.5" />
                <path transform="translate(149 7)" d="M29 33Q30 40 37 41Q30 42 29 49Q28 42 21 41Q28 40 29 33" fill="#ffc956" />
                <path d="M138 15Q139 21 144 22Q139 23 138 29Q137 23 132 22Q137 21 138 15" fill="#8cbcf2" />
                <path transform="translate(37 10)" d="M303 75Q304 85 314 86Q304 87 303 97Q302 87 292 86Q302 85 303 75" fill="#fff" />
                <circle cx="341" cy="64" r="3.5" fill="#bda7ee" />
                <circle cx="268" cy="25" r="2.5" fill="#8fd2f7" />
                <circle cx="158" cy="98" r="3.3" fill="#fff" />
              </svg>
              <img src={foxUrl} className="pb-bigfox" alt="小蓝" />
              <div>
                <h1>小蓝</h1>
                <p>{draft ? `已写好 ${draft.pages.length} 页正文` : '好奇的 AI 创作伙伴'}</p>
              </div>
            </div>

            {showWizardProgress && currentStepIdx >= 0 && (
              <div className="pb-qa-progress">
                <div className="pb-qa-prog-left">
                  <span className="pb-qa-prog-text">第 {currentStepIdx + 1} / 5 步</span>
                  <span className="pb-qa-prog-dots" aria-hidden="true">
                    {STEP_ORDER.map((s, idx) => (
                      <i
                        key={s}
                        className={
                          idx < currentStepIdx ? 'is-done' : idx === currentStepIdx ? 'is-now' : undefined
                        }
                      />
                    ))}
                  </span>
                </div>
                {returnToConfirm && (
                  <button
                    type="button"
                    className="pb-qa-skip-btn"
                    onClick={() => {
                      setReturnToConfirm(false);
                      setComposerInput('');
                      setStep('confirm');
                    }}
                  >
                    返回清单
                  </button>
                )}
              </div>
            )}

            {healthReady === false && (
              <div className="pb-health-note" role="status">
                小提示：创作服务正在准备中，你依然可以先填好故事信息。
              </div>
            )}

            <div className="pb-chat" role="log" aria-label="聊天记录" aria-live="polite">
              {loadingInitial && (
                <div className="pb-line pb-bot">
                  <img src={foxFaceUrl} alt="小蓝" />
                  <div className="pb-bubble pb-progress-bubble" role="status">
                    <span>正在帮你打开之前的绘本草稿…</span>
                    <div className="pb-progress-bar">
                      <div className="pb-progress-fill" />
                    </div>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`pb-line ${msg.role === 'assistant' ? 'pb-bot' : 'pb-me'}${msg.tone === 'error' ? ' is-error' : ''}`}
                >
                  {msg.role === 'assistant' && <img src={foxFaceUrl} alt="小蓝" />}
                  <div className="pb-bubble">
                    <div>{msg.text}</div>
                    {msg.retryAction === 'generate' && (
                      <button
                        type="button"
                        className="pb-retry-btn"
                        disabled={isBusy}
                        onClick={() => void handleGenerate()}
                      >
                        再试一次
                      </button>
                    )}
                    {msg.retryAction === 'revise' && msg.retryScope && (
                      <button
                        type="button"
                        className="pb-retry-btn"
                        disabled={isBusy}
                        onClick={() => void runRevision(msg.retryScope!)}
                      >
                        再试一次
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {/* 全局唯一一处进度指示：位于左侧对话流内 */}
              {isBusy && (
                <div className="pb-line pb-bot" role="status" aria-live="polite">
                  <img src={foxFaceUrl} alt="小蓝" />
                  <div className="pb-bubble pb-progress-bubble">
                    <span>
                      {isGenerating
                        ? '小蓝正在构思故事与章节，请稍等一下下…'
                        : isGeneratingImages
                          ? imageBusyLabel
                          : redrawingTarget !== null
                            ? `正在重画${getImageTargetLabel(redrawingTarget)}，其他页面好好留着…`
                            : '小蓝正在按你的想法修改文字…'}
                    </span>
                    <div className="pb-progress-bar">
                      <div className="pb-progress-fill" />
                    </div>
                  </div>
                </div>
              )}

              {/* 分步收集卡（仅保留必要选择与操作，所有文字输入统一使用底部输入框） */}
              {!loadingInitial && !isGenerating && step === 'nickname' && (
                <div className="pb-qa-card">
                  <div className="pb-qa-sec-title">
                    <span>小作者昵称</span>
                    <span className="pb-qa-sec-sub">必填 · 在底部输入</span>
                  </div>
                  <p className="pb-qa-hint">在底部输入框打上你的昵称，按回车或点下面按钮继续。</p>
                  {formError && <p className="pb-field-error">{formError}</p>}
                  <div className="pb-qa-actions">
                    <button
                      type="button"
                      className="pb-qa-btn-primary"
                      onClick={() => handleNicknameNext()}
                    >
                      {returnToConfirm ? '保存修改' : '填好了，下一步 →'}
                    </button>
                  </div>
                </div>
              )}

              {!loadingInitial && !isGenerating && step === 'age' && (
                <div className="pb-qa-card">
                  <div className="pb-qa-sec-title">
                    <span>小作者年龄</span>
                    <span className="pb-qa-sec-sub">选填 · 在底部输入</span>
                  </div>
                  <p className="pb-qa-hint">在底部输入框填写年龄（例如 9岁），也可以直接点「跳过」。</p>
                  <div className="pb-qa-actions">
                    <button type="button" className="pb-qa-btn-ghost" onClick={() => handleAgeNext(true)}>
                      跳过
                    </button>
                    <button
                      type="button"
                      className="pb-qa-btn-primary"
                      onClick={() => handleAgeNext(false)}
                    >
                      {returnToConfirm ? '保存修改' : '下一步 →'}
                    </button>
                  </div>
                </div>
              )}

              {!loadingInitial && !isGenerating && step === 'storyIdea' && (
                <div className="pb-qa-card">
                  <div className="pb-qa-sec-title">
                    <span>故事想法或已有文字</span>
                    <span className="pb-qa-sec-sub">必填 · 在底部输入</span>
                  </div>
                  <p className="pb-qa-hint">在底部输入框写一句话灵感，或者粘贴你的故事开头，再点下面按钮继续。</p>
                  {formError && <p className="pb-field-error">{formError}</p>}
                  <div className="pb-qa-actions">
                    <button
                      type="button"
                      className="pb-qa-btn-primary"
                      onClick={() => handleStoryNext()}
                    >
                      {returnToConfirm ? '保存修改' : '下一步 →'}
                    </button>
                  </div>
                </div>
              )}

              {!loadingInitial && !isGenerating && step === 'style' && (
                <div className="pb-qa-card">
                  <div className="pb-qa-sec-title">
                    <span>选择绘本画风</span>
                    <span className="pb-qa-sec-sub">点一下就好</span>
                  </div>
                  <div className="pb-qa-chips">
                    {STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        className={`pb-qa-chip${form.style === opt.key ? ' is-on' : ''}`}
                        aria-pressed={form.style === opt.key}
                        onClick={() => {
                          setFormError(null);
                          setForm((prev) => ({ ...prev, style: opt.key }));
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {form.style === 'custom' && (
                    <p className="pb-qa-hint">请在底部输入框写一两个词描述你想要的画风（例如：水彩星空感）。</p>
                  )}
                  {formError && <p className="pb-field-error">{formError}</p>}
                  <div className="pb-qa-actions">
                    <button type="button" className="pb-qa-btn-primary" onClick={() => handleStyleNext()}>
                      {returnToConfirm ? '保存修改' : '下一步 →'}
                    </button>
                  </div>
                </div>
              )}

              {!loadingInitial && !isGenerating && step === 'mode' && (
                <div className="pb-qa-card">
                  <div className="pb-qa-sec-title">
                    <span>创作模式与正文页数</span>
                    <span className="pb-qa-sec-sub">至少 10 页</span>
                  </div>
                  <div className="pb-qa-chips">
                    {MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        className={`pb-qa-chip${form.mode === opt.key ? ' is-on' : ''}`}
                        aria-pressed={form.mode === opt.key}
                        onClick={() => handleModeSelect(opt.key)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="pb-qa-hint">{MODE_OPTIONS.find((m) => m.key === form.mode)?.hint}</p>
                  {form.mode !== 'premium' && (
                    <div className="pb-page-count-row">
                      <label htmlFor="pb-page-count-input">正文页数（封面封底另计）</label>
                      <div className="pb-page-stepper">
                        <button
                          type="button"
                          aria-label="减少一页"
                          disabled={form.pageCount <= modeRange.min}
                          onClick={() => {
                            setFormError(null);
                            setForm((prev) => ({
                              ...prev,
                              pageCount: clampPageCount(prev.mode, prev.pageCount - 1),
                            }));
                          }}
                        >
                          −
                        </button>
                        <input
                          id="pb-page-count-input"
                          type="number"
                          className="pb-page-num-input"
                          min={modeRange.min}
                          max={modeRange.max}
                          value={form.pageCount > 0 ? form.pageCount : ''}
                          aria-label="正文页数"
                          onChange={(e) => handlePageCountInput(e.target.value)}
                        />
                        <button
                          type="button"
                          aria-label="增加一页"
                          disabled={form.pageCount >= modeRange.max}
                          onClick={() => {
                            setFormError(null);
                            setForm((prev) => ({
                              ...prev,
                              pageCount: clampPageCount(prev.mode, (prev.pageCount || modeRange.min) + 1),
                            }));
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}
                  {formError && (
                    <p className="pb-field-error" role="alert">
                      {formError}
                    </p>
                  )}
                  <div className="pb-qa-actions">
                    <button type="button" className="pb-qa-btn-primary" onClick={handleModeNext}>
                      {returnToConfirm ? '保存修改' : '查看确认清单 →'}
                    </button>
                  </div>
                </div>
              )}

              {/* 清单单项编辑 + 单一主确认按钮（开始创作绘本） */}
              {!loadingInitial && !isGenerating && step === 'confirm' && (
                <div className="pb-qa-card" aria-label="绘本创作确认清单">
                  <div className="pb-qa-sec-title">
                    <span>我的创作清单</span>
                    <span className="pb-qa-sec-sub">点右侧可修改</span>
                  </div>
                  <div className="pb-qa-summary-list">
                    <div className="pb-qa-sum-block">
                      <div className="pb-qa-sum-head">
                        <strong>小作者与年龄</strong>
                        <button type="button" className="pb-qa-edit-btn" onClick={() => handleEditFromConfirm('nickname')}>
                          修改昵称
                        </button>
                      </div>
                      <div className="pb-qa-sum-row">
                        <span>昵称：</span>{form.nickname || '未填写'}
                      </div>
                      <div className="pb-qa-sum-row">
                        <span>年龄：</span>{form.age?.trim() || '不填写'}
                        <button type="button" className="pb-inline-edit-link" onClick={() => handleEditFromConfirm('age')}>
                          改年龄
                        </button>
                      </div>
                    </div>
                    <div className="pb-qa-sum-block">
                      <div className="pb-qa-sum-head">
                        <strong>故事想法</strong>
                        <button type="button" className="pb-qa-edit-btn" onClick={() => handleEditFromConfirm('storyIdea')}>
                          修改
                        </button>
                      </div>
                      <div className="pb-qa-sum-row">
                        {form.storyIdea.length > 54 ? `${form.storyIdea.slice(0, 54)}…` : form.storyIdea}
                      </div>
                    </div>
                    <div className="pb-qa-sum-block">
                      <div className="pb-qa-sum-head">
                        <strong>画风与页数</strong>
                        <button type="button" className="pb-qa-edit-btn" onClick={() => handleEditFromConfirm('style')}>
                          改画风
                        </button>
                      </div>
                      <div className="pb-qa-sum-row">
                        <span>画风：</span>{getStyleLabel(form.style, form.customStyle)}
                      </div>
                      <div className="pb-qa-sum-row">
                        <span>页数：</span>{getModeLabel(form.mode, form.pageCount)}（封面、封底另计）
                        <button type="button" className="pb-inline-edit-link" onClick={() => handleEditFromConfirm('mode')}>
                          改页数
                        </button>
                      </div>
                    </div>
                  </div>
                  {!isNewBookPageCountValid && (
                    <p className="pb-field-error" role="alert">
                      {MIN_PAGES_MESSAGE}
                    </p>
                  )}
                  {formError && isNewBookPageCountValid && (
                    <p className="pb-field-error" role="alert">
                      {formError}
                    </p>
                  )}
                  <div className="pb-qa-actions">
                    <button
                      type="button"
                      className="pb-qa-btn-primary"
                      disabled={isBusy || !isNewBookPageCountValid || primaryAction.disabled}
                      onClick={handlePrimaryActionClick}
                    >
                      {primaryAction.action === 'generate-story' && primaryAction.label
                        ? primaryAction.label
                        : '开始创作绘本'}
                    </button>
                  </div>
                </div>
              )}

              {/* 故事就绪后 / 部分缺页时：左侧对话内单一主按钮（绘制全书插画 / 补齐缺页） */}
              {showLeftPrimaryCard && (
                <div className="pb-qa-card pb-draw-confirm-card">
                  <div className="pb-qa-sec-title">
                    <span>{primaryAction.action === 'fill-missing' ? '还有插画待补齐' : '准备好画插画啦'}</span>
                    <span className="pb-qa-sec-sub">
                      {imageProgress?.readyCount ?? 0} / {imageProgress?.totalCount ?? 0} 张
                    </span>
                  </div>
                  <p className="pb-qa-hint">
                    {imageDisabledHint ||
                      primaryAction.hint ||
                      (primaryAction.action === 'fill-missing'
                        ? '已画好的页面都会稳稳留着，点下面只会补画剩下的页面。'
                        : '也可以先在底部输入框修改故事文字，满意再点「绘制全书插画」。')}
                  </p>
                  <p className="pb-qa-hint">
                    {imageProgress?.readyCount
                      ? '插画没画齐也能先拍成动画：不够用的时候，片场会请纸偶来演。'
                      : '还没有插画也能先拍成动画：片场会请纸偶来演。'}
                  </p>
                  <div className="pb-qa-actions">
                    {isImageUnavailable ? (
                      <button
                        type="button"
                        className="pb-qa-btn-ghost"
                        disabled={isBusy}
                        onClick={() => void handleRetryProbeImages()}
                      >
                        重新检查
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="pb-qa-btn-primary"
                        disabled={isBusy || primaryAction.disabled}
                        onClick={handlePrimaryActionClick}
                      >
                        {primaryAction.label}
                      </button>
                    )}
                    <button
                      type="button"
                      className="pb-qa-btn-ghost pb-qa-btn-film"
                      disabled={isBusy || isSaving}
                      onClick={() => void handleFilm()}
                    >
                      先拍成动画
                    </button>
                  </div>
                </div>
              )}

              {/* 全书画好后：下一步是第 3 课 */}
              {showFilmCard && (
                <div className="pb-qa-card pb-film-card">
                  <div className="pb-qa-sec-title">
                    <span>书做好啦，拍成动画吧</span>
                    <span className="pb-qa-sec-sub">第 3 课</span>
                  </div>
                  <p className="pb-qa-hint">去造梦片场，让书里的角色动起来。这本书会先帮你存好。</p>
                  <div className="pb-qa-actions">
                    <button
                      type="button"
                      className="pb-qa-btn-primary"
                      disabled={isSaving}
                      onClick={() => void handleFilm()}
                    >
                      拍成动画
                    </button>
                  </div>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* 底部简洁输入框 + 发送按钮（严格对齐第 1 课 #chatform） */}
            <form
              className="pb-chatform"
              onSubmit={(e) => {
                e.preventDefault();
                handleComposerSubmit();
              }}
            >
              {draft && (
                <div className="pb-suggest">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setComposerInput('改书名为《')}
                  >
                    改书名
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setComposerInput('把第1页改成')}
                  >
                    改第1页文字
                  </button>
                  {imageProgress && imageProgress.readyCount > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setComposerInput('重画第1页')}
                    >
                      重画第1页
                    </button>
                  )}
                </div>
              )}
              <div className="pb-composer">
                <input
                  type="text"
                  className="pb-chat-input"
                  autoComplete="off"
                  enterKeyHint="send"
                  placeholder={composerPlaceholder}
                  aria-label="给小蓝发消息"
                  value={composerInput}
                  disabled={isBusy}
                  onChange={(e) => setComposerInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="v2-button v2-primary physical-control v2-icon pb-send-btn"
                  aria-label="发送"
                  disabled={!composerInput.trim() || isBusy}
                >
                  <span className="physical-face">
                    <Icon name="up" size={21} />
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* 右侧：干净大画板（第 1 课的正常作品操作：新页打开 / 下载网页 / 保存作品，加上去第 3 课的「拍成动画」） */}
          <section
            className={`pb-panel pb-canvas${mobilePane === 'chat' ? ' is-mobile-hidden' : ''}`}
            aria-label="作品工作区"
          >
            <div className="pb-toolbar">
              <div className="pb-toolbar-group">
                <h2>作品预览</h2>
                <span className="pb-version-pill">
                  {draft ? `第 ${draft.version} 版 · ${draft.pages.length} 页` : '待生成'}
                </span>
              </div>
              <div className="pb-toolbar-actions">
                <button
                  type="button"
                  className="v2-button physical-control v2-outline v2-button-small"
                  disabled={!draft || !previewHtml}
                  onClick={handleOpenNewTab}
                >
                  <span className="physical-face">
                    <span>新页打开</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="v2-button physical-control v2-secondary v2-button-small"
                  disabled={!draft || !previewHtml}
                  onClick={handleDownload}
                >
                  <span className="physical-face">
                    <span>下载网页</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="v2-button physical-control v2-outline v2-button-small pb-film-entry"
                  disabled={!draft || isBusy || isSaving}
                  onClick={() => void handleFilm()}
                >
                  <span className="physical-face">
                    <span>拍成动画</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="v2-button v2-primary physical-control v2-button-small pb-save-primary"
                  disabled={!draft || isSaving}
                  aria-busy={isSaving}
                  onClick={() => void handleSave()}
                >
                  <span className="physical-face">
                    <span>{isSaving ? '保存中…' : '保存作品'}</span>
                  </span>
                </button>
              </div>
            </div>

            {isLegacyShortBook && (
              <div className="pb-legacy-note" role="note">
                {LEGACY_SHORT_BOOK_MESSAGE}
              </div>
            )}

            <div className="pb-artboard">
              <div className="pb-browser-frame">{renderRightArtboard()}</div>
            </div>
          </section>
        </div>
      </main>

      <ModalDialog open={headerDialog === 'about'} title="关于星启" onClose={() => setHeaderDialog(null)}>
        <p>在星启，你可以和 AI 伙伴小蓝一起做网页、画绘本、编小游戏。</p>
        <p>学完 4 门基础课，小蓝会变成全能小蓝，陪你把任何奇思妙想变成作品。</p>
      </ModalDialog>
      <ModalDialog open={headerDialog === 'help'} title="帮助中心" onClose={() => setHeaderDialog(null)}>
        {HELP.map((t, i) => (
          <p key={i} className={i === HELP.length - 1 ? 'fine' : undefined}>
            {t}
          </p>
        ))}
      </ModalDialog>
    </div>
  );
}

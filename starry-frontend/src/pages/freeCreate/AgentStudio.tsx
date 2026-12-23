import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { foxFaceUrl, Icon, Sparkle, studentUrl } from '../../assets/icons';
import {
  applyTweak,
  BUILD_STEPS,
  buildReply,
  classifyPrompt,
  defaultOptions,
  MAX_PROMPT,
  normalizePrompt,
  suggestionsFor,
  workTitle,
  type WorkKind,
  type WorkVersion,
} from '../../domain/freeCreateWorks';
import { saveWork, type SavedWork } from '../../store/freeCreateStore';
import { DessertWork } from '../../works/DessertWork';
import { DinoWork } from '../../works/DinoWork';
import { GenericWork } from '../../works/GenericWork';
import { PizzaWork } from '../../works/PizzaWork';
import { FoxHero } from './shared';

type Message =
  | { id: number; role: 'me'; text: string }
  | { id: number; role: 'bot'; steps: string[]; done: number; text: string; typing: boolean };

export type StudioSeed = { type: 'new'; prompt: string } | { type: 'open'; work: SavedWork };

interface AgentStudioProps {
  seed: StudioSeed;
  onBack: () => void;
  onTitle: (title: string) => void;
  onSaved: (list: SavedWork[]) => void;
}

const STEP_MS = 760;
let msgSeq = 0;

function reducedMotion(): boolean {
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reducedMotion === 'true'
  );
}

/** 07D · Agent 对话执行态：左对话、右实时预览。 */
export function AgentStudio({ seed, onBack, onTitle, onSaved }: AgentStudioProps) {
  const initial = seed.type === 'open' ? seed.work : null;
  const [kind] = useState<WorkKind>(() => (initial ? initial.kind : classifyPrompt(seed.type === 'new' ? seed.prompt : '')));
  const [prompt] = useState(() => (initial ? initial.prompt : seed.type === 'new' ? normalizePrompt(seed.prompt) : ''));
  const [workId] = useState(() => (initial && !initial.id.startsWith('seed-') ? initial.id : `w-${Date.now().toString(36)}`));
  const [versions, setVersions] = useState<WorkVersion[]>(() => (initial ? [{ options: { ...initial.options }, note: '打开作品' }] : []));
  const [current, setCurrent] = useState(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(!initial);
  const [buildStep, setBuildStep] = useState(0);
  const [text, setText] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [full, setFull] = useState(false);
  const [menu, setMenu] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reveal, setReveal] = useState(0);
  const timers = useRef<number[]>([]);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const version = versions[current];
  const options = version?.options ?? defaultOptions(kind);
  const title = workTitle(kind, prompt, options);
  const ready = versions.length > 0;

  useEffect(() => onTitle(title), [title, onTitle]);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, reducedMotion() ? Math.min(ms, 60) : ms));
  }, []);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  /** 依次点亮执行标签，然后给出回复。 */
  const runBot = useCallback(
    (steps: string[], reply: string, onStep?: (i: number) => void, onDone?: () => void) => {
      const id = ++msgSeq;
      setMessages((m) => [...m, { id, role: 'bot', steps, done: 0, text: '', typing: true }]);
      steps.forEach((_, i) => {
        later(() => {
          setMessages((m) => m.map((msg) => (msg.id === id && msg.role === 'bot' ? { ...msg, done: i + 1 } : msg)));
          onStep?.(i + 1);
        }, STEP_MS * (i + 1));
      });
      later(() => {
        setMessages((m) => m.map((msg) => (msg.id === id && msg.role === 'bot' ? { ...msg, text: reply, typing: false } : msg)));
        onDone?.();
        setBusy(false);
      }, STEP_MS * (steps.length + 1) - (steps.length ? 260 : 0));
    },
    [later],
  );

  // 首轮：新建创作或打开已存作品（可重入，兼容 StrictMode 二次挂载）
  useEffect(() => {
    if (initial) {
      setMessages([{ id: ++msgSeq, role: 'bot', steps: [], done: 0, text: `「${initial.title}」已经打开啦，想改哪里？继续告诉全能小蓝吧～`, typing: false }]);
      setReveal(1);
      return;
    }
    setMessages([{ id: ++msgSeq, role: 'me', text: prompt }]);
    setBuildStep(0);
    const steps = BUILD_STEPS[kind];
    const first = defaultOptions(kind);
    runBot(
      steps,
      buildReply(kind, workTitle(kind, prompt, first)),
      (i) => setBuildStep(i),
      () => {
        setVersions([{ options: first, note: '初版' }]);
        setCurrent(0);
        setReveal((r) => r + 1);
      },
    );
    const pending = timers.current;
    return () => {
      pending.forEach((t) => window.clearTimeout(t));
      pending.length = 0;
    };
  }, [initial, kind, prompt, runBot]);

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [messages]);

  const send = (raw: string) => {
    const said = normalizePrompt(raw);
    if (!said) {
      inputRef.current?.focus();
      return;
    }
    if (busy || !ready) return;
    setText('');
    setBusy(true);
    setMenu(false);
    setMessages((m) => [...m, { id: ++msgSeq, role: 'me', text: said }]);
    const result = applyTweak(kind, options, said);
    if (!result.changed) {
      runBot([], result.reply);
      return;
    }
    runBot(result.notes, result.reply, undefined, () => {
      setVersions((vs) => [...vs.slice(0, current + 1), { options: result.options, note: result.notes.join('，').replace(/^已/, '') }]);
      setCurrent(current + 1);
      setReveal((r) => r + 1);
      setSaved(false);
    });
  };

  const undo = () => {
    if (current === 0 || busy) return;
    setVersions((vs) => vs.slice(0, current));
    setCurrent(current - 1);
    setReveal((r) => r + 1);
    setSaved(false);
  };

  const save = () => {
    if (!ready || busy) return;
    const list = saveWork({ id: workId, title, kind, options, prompt, savedAt: Date.now() });
    onSaved(list);
    setSaved(true);
    later(() => setSaved(false), 2200);
    setMessages((m) => [
      ...m,
      { id: ++msgSeq, role: 'bot', steps: [], done: 0, text: `「${title}」第 ${current + 1} 版已保存到作品列表，回到自由创作就能在最近作品里看到它！`, typing: false },
    ]);
  };

  // Esc 逐层退出：版本菜单 → 全屏
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (menu) setMenu(false);
      else if (full) setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, full]);

  const suggestions = ready ? suggestionsFor(kind, options) : [];

  return (
    <section className={`fc-studio${full ? ' is-full' : ''}`} aria-label="自由创作 · 全能小蓝 Agent">
      <div className="fc-chat-panel">
        <h2 className="fc-panel-title">全能小蓝 Agent 对话区</h2>
        <div className="fc-agent-banner">
          <button type="button" className="fc-back" onClick={onBack}>
            <Icon name="left" size={16} />
            返回自由创作
          </button>
          <div className="fc-agent-name">
            <strong>全能小蓝</strong>
            <span>网页 · 绘本 · 游戏 · 动画全能创作中</span>
          </div>
          <Sparkle className="fc-banner-spark s1" size={18} color="#FFF6B0" />
          <Sparkle className="fc-banner-spark s2" size={12} color="#FFFFFF" />
          <Sparkle className="fc-banner-spark s3" size={14} color="#FFE07A" />
          <FoxHero width={112} cape className="fc-banner-fox" />
        </div>

        <div className="fc-chat" ref={chatRef} role="log" aria-live="polite" aria-label="对话记录">
          {messages.map((m) =>
            m.role === 'me' ? (
              <div key={m.id} className="fc-line me">
                <div className="fc-bubble-msg">{m.text}</div>
                <img src={studentUrl} alt="喵喵" />
              </div>
            ) : (
              <div key={m.id} className="fc-line bot">
                <img src={foxFaceUrl} alt="小蓝" />
                <div className="fc-bubble-msg">
                  {m.steps.length > 0 && (
                    <ul className="fc-steps">
                      {m.steps.map((s, i) => (
                        <li key={s} className={i < m.done ? 'done' : i === m.done ? 'doing' : 'wait'} style={{ '--i': i } as CSSProperties}>
                          <span className="fc-step-mark" aria-hidden="true">
                            {i < m.done ? <Icon name="tick" size={14} strokeWidth={2.8} /> : <i />}
                          </span>
                          {i < m.done ? s : s.replace(/^已/, '正在')}
                        </li>
                      ))}
                    </ul>
                  )}
                  {m.typing && m.done >= m.steps.length && (
                    <span className="fc-typing" aria-label="小蓝正在输入">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  {m.text && <p className="fc-bot-text">{m.text}</p>}
                </div>
              </div>
            ),
          )}
        </div>

        <form
          className="fc-composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <div className="fc-suggest">
            {suggestions.map((s) => (
              <button key={s} type="button" disabled={busy} onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
          <div className="fc-input-row">
            <input
              ref={inputRef}
              value={text}
              maxLength={MAX_PROMPT}
              onChange={(e) => setText(e.target.value)}
              placeholder="想改哪里？继续告诉全能小蓝…"
              aria-label="继续告诉全能小蓝"
              autoComplete="off"
              enterKeyHint="send"
            />
            <button type="submit" className="fc-send" aria-label="发送" disabled={busy}>
              <Icon name="up" size={18} strokeWidth={2.6} />
            </button>
          </div>
        </form>
      </div>

      <div className="fc-preview-panel">
        <h2 className="fc-panel-title with-line">实时作品预览区</h2>
        <div className="fc-toolbar">
          <div className="fc-toolbar-left">
            <h3>作品预览</h3>
            <div className="fc-version">
              <button type="button" className="fc-version-btn" aria-haspopup="listbox" aria-expanded={menu} disabled={!ready || busy} onClick={() => setMenu((v) => !v)}>
                第 {current + 1} 版
                <Icon name="down" size={15} strokeWidth={2.2} />
              </button>
              {menu && (
                <ul className="fc-version-menu" role="listbox" aria-label="作品版本">
                  {versions.map((v, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={i === current}
                        onClick={() => {
                          setCurrent(i);
                          setMenu(false);
                          setReveal((r) => r + 1);
                        }}
                      >
                        <b>第 {i + 1} 版</b>
                        <span>{v.note}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="segments fc-devices" style={{ '--count': 2, '--position': device === 'desktop' ? 0 : 1 } as CSSProperties}>
            <div className="thumb" aria-hidden="true" />
            <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>
              <Icon name="desktop" size={17} />
              电脑
            </button>
            <button type="button" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>
              <Icon name="phone" size={17} />
              手机
            </button>
          </div>

          <div className="fc-actions">
            <button type="button" className="v2-button v2-outline physical-control fc-act" disabled={current === 0 || busy} onClick={undo}>
              <span className="physical-face">
                <Icon name="undo" size={18} />
                撤销
              </span>
            </button>
            <button type="button" className="v2-button v2-secondary physical-control fc-act fc-act-full" onClick={() => setFull((v) => !v)}>
              <span className="physical-face">
                <Icon name={full ? 'collapse' : 'expand'} size={18} />
                {full ? '退出' : '全屏'}
              </span>
            </button>
            <button type="button" className={`v2-button v2-primary physical-control fc-act fc-save${saved ? ' is-saved' : ''}`} disabled={!ready || busy} onClick={save}>
              <span className="physical-face">
                {saved ? <Icon name="tick" size={18} strokeWidth={2.6} /> : <Icon name="save" size={18} />}
                {saved ? '已保存' : '保存作品'}
              </span>
            </button>
          </div>
        </div>

        <div className={`fc-window ${device}`}>
          <div className="fc-window-bar">
            <span className="fc-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="fc-tab">{ready ? title : '创作中…'}</span>
          </div>
          <div className="fc-window-addr" aria-hidden="true">
            <span />
          </div>
          <div className="fc-window-body">
            <div className="fc-device-frame">
              {!ready ? (
                <BuildingView kind={kind} step={buildStep} />
              ) : (
                <div className="fc-work-reveal" key={reveal}>
                  {kind === 'pizza' && <PizzaWork options={options} compact={device === 'mobile'} />}
                  {kind === 'dino' && <DinoWork options={options} title={title} />}
                  {kind === 'dessert' && <DessertWork options={options} title={title} />}
                  {kind === 'generic' && <GenericWork options={options} title={title} prompt={prompt} />}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function BuildingView({ kind, step }: { kind: WorkKind; step: number }) {
  const steps = BUILD_STEPS[kind];
  const pct = Math.round((step / steps.length) * 100);
  return (
    <div className="fc-building" aria-live="polite">
      <div className="fc-building-grid" aria-hidden="true" />
      <div className="fc-building-scan" aria-hidden="true" />
      <div className="fc-building-blocks" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i < (step + 1) * 2 ? 'on' : ''} style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      <div className="fc-building-core">
        <FoxHero width={120} cape className="fc-building-fox" />
        <p>{step < steps.length ? steps[step].replace(/^已/, '正在') + '…' : '马上就好…'}</p>
        <div className="fc-building-bar">
          <span style={{ width: `${Math.max(8, pct)}%` }} />
        </div>
      </div>
    </div>
  );
}

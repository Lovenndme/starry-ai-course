import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, foxFaceUrl, foxUrl } from '../assets/icons';
import { FilmStage } from '../components/FilmStage';
import { ModalDialog } from '../components/ModalDialog';
import { useSound } from '../components/SoundButton';
import { assembleScript, filmOf, ideaText, linesOf } from '../lib/animation/books';
import { compareScripts } from '../lib/animation/director';
import { coursewareUrl } from '../lib/animation/engine';
import { readPickedFilm } from '../lib/animation/films';
import { versionOf } from '../lib/animation/project';
import { isMine, mineCount, preparedCount } from '../lib/animation/takes';
import type { FilmProject, FilmVersion } from '../lib/animation/types';
import { listPicturebookCatalog } from '../lib/picturebook/storage';
import { BookWall } from './animation/BookWall';
import { ChangeLines, CompareView } from './animation/CompareView';
import { CutTable } from './animation/CutTable';
import { MoveBook } from './animation/MoveBook';
import { CHECKS, PreviewCheck } from './animation/PreviewCheck';
import { LiveScript, ScriptSheet, type LiveScriptHandle } from './animation/ScriptSheet';
import { SetBoard } from './animation/SetBoard';
import { StudioShell, type StudioTab } from './animation/StudioShell';
import { Recording, TakeHome, useTape } from './animation/TakeHome';
import { Theater } from './animation/Theater';
import { leadOf, useStudio, type Studio, type StudioMessage } from './animation/useStudio';
import '../styles/onboarding.css';
import '../styles/profile.css';
import '../styles/picturebook.css';
import '../styles/animation.css';
import '../styles/film-studio.css';

export interface AnimationStudioPageProps {
  /** 从个人中心来：接着放这一部 */
  initialFilmId?: string;
  /** 从第 2 课来：直接打开这本绘本 */
  initialDraftId?: string;
  onNotice: (message: string) => void;
  onSaved?: (film: FilmProject) => void;
}

/** 第 3 课 · 造梦片场：先上课件，再当导演。左边和小蓝说话，右边是拍摄现场和放映厅。 */
export function AnimationStudioPage({ initialFilmId, initialDraftId, onNotice, onSaved }: AnimationStudioPageProps) {
  const [tab, setTab] = useState<StudioTab>(initialFilmId || initialDraftId ? 'build' : 'explore');
  const studio = useStudio({ initialFilmId, initialDraftId, onNotice, onSaved });
  const { phase, project, desk } = studio;
  const [picked] = useState(readPickedFilm);
  const [muted, setMuted] = useSound();
  const [captions, setCaptions] = useState(true);
  const [moves, setMoves] = useState(false);
  const [compare, setCompare] = useState<number | null>(null);
  const [check, setCheck] = useState<'first' | 'quiet' | 'done'>('first');
  const live = useRef<LiveScriptHandle | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const tape = useTape(onNotice);
  const version = project ? versionOf(project) : undefined;
  const shown = tab === 'build';
  /** 拍的是学生自己在第 2 课做的书：能回去改 */
  const bookId = project && project.book.art !== 'cutout' ? project.book.id : undefined;
  const isMyBook = useMemo(() => listPicturebookCatalog().some(({ id }) => id === bookId), [bookId]);

  /* 把一句现成的话放进输入框，光标停在最后，学生接着改。等弹窗关好再对焦，不然焦点会回到打开弹窗的按钮上 */
  const fill = (text: string) => {
    studio.setInput(text);
    window.setTimeout(() => field.current?.focus());
  };

  const pptSrc = useMemo(() => `${coursewareUrl('lesson3-ppt.html')}?${new URLSearchParams({ film: picked.id, title: picked.title, say: picked.flip.say })}`, [picked]);

  /* 头一回放一整版，要试映；只是改了一处、换了一版拍法，不用再从头问一遍 */
  useEffect(() => {
    setCompare(null);
    setCaptions(true);
    setCheck(version?.changed || version?.take ? 'done' : 'first');
  }, [version]);
  useEffect(() => {
    if (desk) setCompare(null);
  }, [desk]);

  const replayFrom = (segmentId: string | null) => {
    setCompare(null);
    studio.replay(segmentId);
  };

  const fix = (index: number) => {
    const { fix: note, where } = CHECKS[index];
    setCaptions(true);
    setCheck('done');
    if (where) studio.post('bot', `${where}点一段，我把话放进输入框，你再改改。`, { extra: { kind: 'which', note, draft: true } });
    else fill(`第 ${project?.book.segments.length} 段${note}`);
  };

  return (
    <StudioShell tab={tab} pptSrc={pptSrc} onTab={setTab}>
      <Assistant studio={studio} shown={shown} live={live} field={field} onFill={fill} onMoves={() => setMoves(true)} onCompare={setCompare} onReplay={replayFrom} />

      <section className="pb-panel pb-canvas film-canvas" aria-label="拍摄现场" data-phase={phase}>
        <div className="pb-toolbar">
          <div className="pb-toolbar-group">
            <h2>{project ? `《${project.title}》` : '挑一本绘本来拍'}</h2>
            {isMyBook && phase !== 'making' && !desk && (
              <button type="button" className="film-edit-book" title="回第 2 课改这本绘本，改完再回来拍" disabled={Boolean(studio.busy)} onClick={() => (window.location.hash = `#lesson2-studio?draft=${encodeURIComponent(bookId ?? '')}`)}>
                改绘本
              </button>
            )}
            {project && (phase === 'ideas' || phase === 'script') && <span className="pb-version-pill">{sharesOf(project)}</span>}
            {project && phase === 'film' && !desk && <Versions project={project} onPick={studio.showVersion} />}
          </div>
          {project && !desk && (
            <div className="pb-toolbar-actions">
              {(phase === 'ideas' || phase === 'script') && (
                <>
                  <ToolButton label="换一本" onClick={studio.leaveBook} />
                  {version && <ToolButton label="回放映厅" onClick={studio.backToFilm} />}
                </>
              )}
              {phase === 'film' && (
                <>
                  <ToolButton label="改整片" onClick={studio.showScript} />
                  <TakeHome project={project} tape={tape} onNotice={onNotice} />
                  <button type="button" className="v2-button v2-secondary physical-control v2-button-small" disabled={studio.saved} onClick={studio.save}>
                    <span className="physical-face">
                      <span>{studio.saved ? '已保存' : '保存作品'}</span>
                    </span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="v2-button v2-primary physical-control v2-button-small film-generate"
                disabled={phase === 'making' || Boolean(studio.busy)}
                onClick={phase === 'film' ? studio.regenerate : studio.generate}
              >
                <span className="physical-face">
                  <span>{phase === 'making' ? '正在生成…' : phase === 'film' ? '重新生成' : '生成动画'}</span>
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="pb-artboard">
          <div className="pb-browser-frame">
            {phase === 'pick' && (studio.arriving ? <Arriving /> : <BookWall studio={studio} />)}
            {project && desk && phase !== 'making' && <CutTable studio={studio} />}
            {(phase === 'ideas' || phase === 'script') && !desk && <SetBoard studio={studio} shown={shown} />}
            {phase === 'making' && project && <Making studio={studio} project={project} shown={shown} />}
            {phase === 'film' && project && version && compare === null && !desk && (
              <Theater
                studio={studio}
                script={version.script}
                changed={version.changed?.segmentId}
                shown={shown}
                muted={muted}
                onMuted={setMuted}
                captions={captions}
                onCaptions={setCaptions}
                onSpot={(spot) => live.current?.at(spot)}
                onEnd={() => check === 'first' && !captions && setCheck('quiet')}
                after={
                  <PreviewCheck
                    step={check}
                    saved={studio.saved}
                    onQuiet={() => {
                      setCaptions(false);
                      studio.replay();
                    }}
                    onReplay={() => studio.replay()}
                    onDone={() => {
                      setCaptions(true);
                      setCheck('done');
                    }}
                    onFix={fix}
                    onSave={studio.save}
                    onMore={studio.leaveBook}
                  />
                }
              />
            )}
            {phase === 'film' && project && compare !== null && !desk && (
              <CompareView project={project} before={project.versions[project.versions[compare].changed?.from ?? 0]} after={project.versions[compare]} shown={shown} onClose={() => setCompare(null)} />
            )}
          </div>
        </div>
      </section>

      <MoveBook
        open={moves}
        onClose={() => setMoves(false)}
        onUse={(text) => {
          fill(`${project ? leadOf(project.book, studio.active) : ''}${text}`);
        }}
      />
      <ChooseBook studio={studio} />
      <Recording tape={tape} />
    </StudioShell>
  );
}

/** 哪些是学生说的、哪些用小蓝准备的：没说完也能生成，这里先讲清楚 */
function sharesOf({ book, ideas }: FilmProject): string {
  const [mine, all] = [mineCount(book, ideas), book.segments.length];
  if (mine === 0) return '都用小蓝准备的演法';
  return mine === all ? `${all} 段都照你说的演` : `你说了 ${mine} 段，别的用小蓝准备的`;
}

/** 这一版是怎么来的 */
function storyOf({ book }: FilmProject, { changed, take }: FilmVersion): string {
  if (changed) return `第 ${book.segments.findIndex(({ segmentId }) => segmentId === changed.segmentId) + 1} 段${changed.note}`;
  return take ? '重新生成的' : '照着整片脚本生成的';
}

/** 拍过的每一版，点哪版看哪版。版本多了，只有正在看的这一版写全 */
function Versions({ project, onPick }: { project: FilmProject; onPick: (index: number) => void }) {
  const { versions, current } = project;
  const list = useRef<HTMLDivElement | null>(null);
  /* 正在看的这一版总在看得见的地方：换了一版、窗口变窄了，都挪过去 */
  useEffect(() => {
    const [box, now] = [list.current, list.current?.children[current] as HTMLElement | undefined];
    if (!box || !now) return;
    const watch = new ResizeObserver(() => box.scrollTo({ left: now.offsetLeft - (box.clientWidth - now.offsetWidth) / 2, behavior: 'smooth' }));
    watch.observe(box);
    return () => watch.disconnect();
  }, [current, versions.length]);
  return (
    <div className="film-versions" role="group" aria-label="看哪一版" ref={list} data-many={versions.length > 3 || undefined}>
      {versions.map((item, index) => (
        <button key={item.script.version} type="button" aria-pressed={index === current} aria-label={`第 ${item.script.version} 版，${storyOf(project, item)}`} title={storyOf(project, item)} onClick={() => onPick(index)}>
          <span>第&nbsp;</span>
          {item.script.version}
          <span>&nbsp;版</span>
        </button>
      ))}
    </div>
  );
}

/** 带着一本书、一部片子来的：正在打开 */
function Arriving() {
  return (
    <div className="film-arriving" role="status">
      <img src={foxUrl} alt="" />
      <strong>小蓝正在搬布景，马上就好…</strong>
    </div>
  );
}

/** 从第 2 课带着绘本来，可手上还有别的书没拍完、没保存：问一声，不悄悄丢掉 */
function ChooseBook({ studio }: { studio: Studio }) {
  /* 关上的时候字还留着，免得弹窗收起前先空了 */
  const last = useRef(studio.choice);
  last.current = studio.choice ?? last.current;
  if (!last.current) return null;
  const { left, book } = last.current;
  return (
    <ModalDialog open={Boolean(studio.choice)} title="先拍哪一本？" actionLabel={`存好它，开拍《${book.title}》`} onClose={studio.stay} onAction={studio.storeAndOpen}>
      <p>上次拍的《{left.title}》还没保存。</p>
      <button
        type="button"
        className="film-choice"
        onClick={() => {
          studio.stay();
          studio.resume(left);
        }}
      >
        接着拍《{left.title}》
      </button>
    </ModalDialog>
  );
}

function ToolButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="v2-button physical-control v2-outline v2-button-small" onClick={onClick}>
      <span className="physical-face">
        <span>{label}</span>
      </span>
    </button>
  );
}

/** 生成要等一会儿：先等角色剪好，再等小蓝写剧本。边等边看，不想等也行。 */
function Making({ studio, project, shown }: { studio: Studio; project: FilmProject; shown: boolean }) {
  const { making, cutting } = studio;
  const { book, ideas } = project;
  const script = versionOf(project)?.script;
  /* 等的时候又剪好一段，画面会换；从原来的地方接着放 */
  const at = useRef(0);
  const film = useMemo(() => filmOf(book, script ?? assembleScript(book, ideas)), [book, ideas, script]);
  return (
    <div className="film-making">
      <FilmStage film={film} label="彩排" autoPlay loop captions={false} active={shown} startAt={at.current} onTime={(time) => (at.current = time)} />
      <div className="film-making-card">
        <img src={foxUrl} alt="" />
        {making === 'cut' ? (
          <div>
            <strong role="status">{cutting && cutting.done > 0 ? `小蓝正在剪角色，剪好 ${cutting.done} / ${cutting.total} 段` : '小蓝拿起剪刀，先把整本书看一遍'}</strong>
            <p>剪下来，他们才能自己动。一般要半分钟，剪好就写剧本。</p>
            <progress className="film-making-bar" max={cutting?.total ?? 1} value={cutting?.done || undefined} aria-label="剪到哪里了" />
            <button type="button" onClick={studio.stopWaiting}>
              不等了，先写剧本
            </button>
          </div>
        ) : (
          <div>
            <strong>
              <span role="status">小蓝正在写剧本</span>，已经写了 <Seconds /> 秒
            </strong>
            <p>一般要 10～20 秒。先看看彩排，正式放映会更好看。</p>
            <div className="pb-progress-bar">
              <div className="pb-progress-fill" />
            </div>
            <button type="button" onClick={studio.stopWaiting}>
              不等了，先用彩排的剧本
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Seconds() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return seconds;
}

const PLACEHOLDER = {
  pick: '先在右边挑一本绘本',
  ideas: '谁先动？怎么动？说一句就行',
  script: '想改哪段？比如：第 2 段镜头推近',
  making: '小蓝正在写剧本…',
  film: '想改哪里？比如：把第 4 段慢一点',
} as const;

interface AssistantProps {
  studio: Studio;
  shown: boolean;
  live: React.RefObject<LiveScriptHandle | null>;
  field: React.RefObject<HTMLInputElement | null>;
  onFill: (text: string) => void;
  onMoves: () => void;
  onCompare: (version: number) => void;
  onReplay: (segmentId: string | null) => void;
}

/** 左边：和小蓝说话。 */
function Assistant({ studio, shown, live, field, onFill, onMoves, onCompare, onReplay }: AssistantProps) {
  const { phase, project, active, messages, input, busy, healthy, desk } = studio;
  const [picked] = useState(readPickedFilm);
  const chat = useRef<HTMLDivElement | null>(null);
  const version = project ? versionOf(project) : undefined;
  const segments = project?.book.segments ?? [];
  const segment = segments[active];
  const said = segment && project ? project.ideas[segment.segmentId] ?? [] : [];
  const mine = Boolean(segment) && isMine(segment, said);
  /** 改书以前对这一段说的话，收在一边 */
  const before = mine || !segment ? undefined : project?.aside?.[segment.segmentId];
  const locked = Boolean(busy) || desk || phase === 'making' || phase === 'pick';
  const latest = messages.at(-1)?.id;

  useEffect(() => {
    if (shown) chat.current?.scrollTo({ top: chat.current.scrollHeight, behavior: 'smooth' });
  }, [shown, latest, phase, active, said.length, busy, desk]);

  const status = {
    pick: '今天你是导演',
    ideas: `正在排第 ${active + 1} 段，一共 ${segments.length} 段`,
    script: '整片脚本排好了',
    making: '正在生成动画…',
    film: `正在放第 ${version?.script.version ?? 1} 版`,
  }[phase];

  return (
    <section className="pb-panel pb-assistant film-assistant" aria-label="小蓝对话区" data-phase={phase}>
      <div className="pb-identity">
        <button type="button" className="pb-back" onClick={() => (window.location.hash = '#lesson3')}>
          <Icon name="left" size={16} />
          <span>看案例</span>
        </button>
        <svg viewBox="0 0 390 130" preserveAspectRatio="xMidYMid slice" className="pb-constellation" aria-hidden="true">
          <path d="M127 126Q157 75 219 94T340 87Q381 64 401 77" fill="none" stroke="#bad5ee" strokeDasharray="3 6" strokeWidth="1.5" />
          <path d="M130 138Q166 58 253 66T401 34" fill="none" stroke="#fff" strokeWidth="1.5" />
          <path transform="translate(149 7)" d="M29 33Q30 40 37 41Q30 42 29 49Q28 42 21 41Q28 40 29 33" fill="#ffc956" />
          <path d="M138 15Q139 21 144 22Q139 23 138 29Q137 23 132 22Q137 21 138 15" fill="#8cbcf2" />
          <circle cx="341" cy="64" r="3.5" fill="#bda7ee" />
          <circle cx="268" cy="25" r="2.5" fill="#8fd2f7" />
          <circle cx="158" cy="98" r="3.3" fill="#fff" />
        </svg>
        <img src={foxUrl} className="pb-bigfox" alt="小蓝" />
        <div>
          <h1>小蓝</h1>
          <p>{status}</p>
        </div>
      </div>

      {phase === 'ideas' && project && (
        <div className="film-steps" role="group" aria-label="五段的进度">
          {segments.map((item, index) => (
            <button
              key={item.segmentId}
              type="button"
              aria-current={index === active ? 'step' : undefined}
              data-said={isMine(item, project.ideas[item.segmentId]) || undefined}
              disabled={desk}
              onClick={() => studio.enter(index)}
            >
              {index + 1}
            </button>
          ))}
          <span>{segment.title}</span>
        </div>
      )}

      {!healthy && phase !== 'pick' && (
        <div className="pb-health-note" role="status">
          小蓝这会儿连不上，写不了新剧本。照样能生成、能改，会按固定办法来排。
        </div>
      )}

      <div className="pb-chat" ref={chat} role="log" aria-label="聊天记录" aria-live="polite">
        {messages.map((message) => (
          <Bubble key={message.id} message={message} studio={studio} onFill={onFill} onCompare={onCompare} onReplay={onReplay} />
        ))}

        {phase === 'pick' && !busy && (
          <div className="pb-line pb-bot">
            <img src={foxFaceUrl} alt="小蓝" />
            <div className="pb-bubble">你带来的一招是「{picked.move}」，等会儿就能用上。</div>
          </div>
        )}

        {busy && (
          <div className="pb-line pb-bot" role="status">
            <img src={foxFaceUrl} alt="小蓝" />
            <div className="pb-bubble pb-progress-bubble">
              <span>{busy}</span>
              <div className="pb-progress-bar">
                <div className="pb-progress-fill" />
              </div>
            </div>
          </div>
        )}

        {phase === 'ideas' && project && segment && !busy && !desk && (
          <div className="pb-qa-card film-idea" key={segment.segmentId}>
            <div className="pb-qa-sec-title">
              <span>{mine ? '你说过的' : '小蓝准备的演法'}</span>
              <span className="pb-qa-sec-sub">{mine ? '可以接着说，接着改' : '你说一句，就换成你的'}</span>
            </div>
            {mine ? (
              <ol>
                {said.map((text, index) => (
                  <li key={`${index}-${text}`}>
                    {index < preparedCount(segment, said) && <b>小蓝准备的</b>}
                    {text}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="pb-qa-hint">{ideaText(project.ideas, segment)}</p>
            )}
            {before && (
              <div className="film-idea-before">
                <p>改书以前，你说的是：{before.words.join('，')}</p>
                <button type="button" onClick={studio.sayAgain}>
                  还这么演
                </button>
              </div>
            )}
            <div className="pb-qa-actions">
              {mine && (
                <button type="button" className="pb-qa-btn-ghost" onClick={studio.forget}>
                  重新说
                </button>
              )}
              <button type="button" className="pb-qa-btn-ghost" onClick={studio.next}>
                {active < segments.length - 1 ? (mine ? '就这样，拍下一段 →' : '用小蓝准备的，拍下一段') : mine ? '就这样，看整片脚本 →' : '用小蓝准备的，看整片脚本'}
              </button>
            </div>
            {active > 0 && active < segments.length - 1 && (
              <button type="button" className="film-idea-skip" onClick={studio.showScript}>
                剩下的都用小蓝准备的，直接看整片脚本
              </button>
            )}
          </div>
        )}

        {phase === 'script' && project && !busy && !desk && <ScriptSheet studio={studio} />}
        {phase === 'film' && project && version && !desk && (
          <LiveScript
            key={version.script.version}
            ref={live}
            project={project}
            script={version.script}
            changed={version.changed?.segmentId}
            onPick={(segmentId, time) => {
              onReplay(null);
              studio.replay(segmentId, time);
            }}
          />
        )}
      </div>

      <form
        className="pb-chatform"
        onSubmit={(event) => {
          event.preventDefault();
          studio.say(input);
        }}
      >
        {phase === 'ideas' && segment && !desk && (
          <div className="pb-suggest">
            {project && (
              <button type="button" disabled={locked} onClick={() => onFill(`${leadOf(project.book, active)}${picked.tryIt}`)}>
                用我带来的「{picked.move}」
              </button>
            )}
            {!mine && (
              <button type="button" disabled={locked} onClick={() => onFill(segment.hint.replace(/^比如：/, ''))}>
                给我一句参考
              </button>
            )}
            <button type="button" disabled={locked} onClick={onMoves}>
              翻招数本
            </button>
          </div>
        )}
        {phase === 'film' && !desk && (
          <div className="pb-suggest">
            {['把第 2 段慢一点', '第 4 段镜头推近', '最后一段多停一会儿'].map((text) => (
              <button key={text} type="button" disabled={locked} onClick={() => onFill(text)}>
                {text}
              </button>
            ))}
          </div>
        )}
        <div className="pb-composer">
          <input
            ref={field}
            type="text"
            className="pb-chat-input"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={120}
            placeholder={desk ? '先在右边剪好，再接着说' : PLACEHOLDER[phase]}
            aria-label="给小蓝发消息"
            value={input}
            disabled={locked}
            onChange={(event) => studio.setInput(event.target.value)}
          />
          <button type="submit" className="v2-button v2-primary physical-control v2-icon pb-send-btn" aria-label="发送" disabled={locked || !input.trim()}>
            <span className="physical-face">
              <Icon name="up" size={21} />
            </span>
          </button>
        </div>
      </form>
    </section>
  );
}

interface BubbleProps {
  message: StudioMessage;
  studio: Studio;
  onFill: (text: string) => void;
  onCompare: (version: number) => void;
  onReplay: (segmentId: string | null) => void;
}

function Bubble({ message, studio, onFill, onCompare, onReplay }: BubbleProps) {
  const { project, busy, phase, desk } = studio;
  const locked = Boolean(busy) || desk || phase === 'making';
  /* 换了一部片子，说上一部的话就只留着看 */
  const extra = message.film === project?.id ? message.extra : undefined;
  return (
    <div className={`pb-line ${message.who === 'bot' ? 'pb-bot' : 'pb-me'}${message.tone === 'error' ? ' is-error' : ''}`}>
      {message.who === 'bot' && <img src={foxFaceUrl} alt="小蓝" />}
      <div className="pb-bubble">
        <div>{message.text}</div>
        {extra?.kind === 'which' && project && (
          <div className="film-which">
            {project.book.segments.map((segment, index) => (
              <button key={segment.segmentId} type="button" disabled={locked} onClick={() => (extra.draft ? onFill(`第 ${index + 1} 段${extra.note}`) : studio.say(`第 ${index + 1} 段${extra.note}`))}>
                {index + 1} {segment.title}
              </button>
            ))}
          </div>
        )}
        {extra?.kind === 'keep' && project && (
          <button type="button" className="film-bubble-button" disabled={locked} onClick={() => studio.keepIdea(extra.index, extra.note)}>
            先记下来，写剧本时再演
          </button>
        )}
        {extra?.kind === 'rewrite' && (
          <button type="button" className="film-bubble-button" disabled={locked} onClick={studio.rewrite}>
            让小蓝再写一次
          </button>
        )}
        {extra?.kind === 'desk' && project && (
          <button type="button" className="film-bubble-button" disabled={locked} onClick={() => studio.openDesk(extra.index)}>
            {extra.label}
          </button>
        )}
        {extra?.kind === 'changed' && project && <Changed project={project} version={extra.version} disabled={locked || phase !== 'film'} onCompare={onCompare} onReplay={onReplay} />}
      </div>
    </div>
  );
}

interface ChangedProps {
  project: FilmProject;
  version: number;
  /** 不在放映厅，就没有地方重放、对着看 */
  disabled: boolean;
  onCompare: (version: number) => void;
  onReplay: (segmentId: string | null) => void;
}

function Changed({ project, version, disabled, onCompare, onReplay }: ChangedProps) {
  const after = project.versions[version];
  const before = project.versions[after?.changed?.from ?? -1];
  const change = useMemo(() => {
    const segmentId = after?.changed?.segmentId;
    return before && after ? compareScripts(before.script, after.script, (segment) => linesOf(project.book, segment)).find((item) => item.segmentId === segmentId) : undefined;
  }, [project.book, before, after]);
  if (!change) return null;
  return (
    <>
      {change.lines.some((line) => line.state !== 'same') && (
        <>
          <ChangeLines lines={change.lines} />
          {change.seconds[0] !== change.seconds[1] && (
            <p className="film-change-time">
              {change.seconds[0]} 秒 → {change.seconds[1]} 秒
            </p>
          )}
        </>
      )}
      <div className="film-which">
        <button type="button" disabled={disabled} onClick={() => onReplay(change.segmentId)}>
          再看这一段
        </button>
        <button type="button" disabled={disabled} onClick={() => onCompare(version)}>
          并排看两版
        </button>
      </div>
    </>
  );
}

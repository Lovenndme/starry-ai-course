import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, foxFaceUrl, foxUrl } from '../assets/icons';
import { FilmStage } from '../components/FilmStage';
import { useSound } from '../components/SoundButton';
import { assembleScript, filmOf, ideaText, isStudentIdea, linesOf } from '../lib/animation/books';
import { compareScripts } from '../lib/animation/director';
import { coursewareUrl } from '../lib/animation/engine';
import { readPickedFilm } from '../lib/animation/films';
import { versionOf } from '../lib/animation/project';
import type { FilmProject } from '../lib/animation/types';
import { BookWall } from './animation/BookWall';
import { ChangeLines, CompareView } from './animation/CompareView';
import { CutTable } from './animation/CutTable';
import { MoveBook } from './animation/MoveBook';
import { CHECKS, PreviewCheck } from './animation/PreviewCheck';
import { LiveScript, ScriptSheet, type LiveScriptHandle } from './animation/ScriptSheet';
import { SetBoard } from './animation/SetBoard';
import { StudioShell, type StudioTab } from './animation/StudioShell';
import { TakeHome } from './animation/TakeHome';
import { Theater } from './animation/Theater';
import { useStudio, type Studio, type StudioMessage } from './animation/useStudio';
import '../styles/onboarding.css';
import '../styles/profile.css';
import '../styles/picturebook.css';
import '../styles/animation.css';
import '../styles/film-studio.css';

export interface AnimationStudioPageProps {
  initialFilmId?: string;
  onNotice: (message: string) => void;
  onSaved?: (film: FilmProject) => void;
}

/** 第 3 课 · 造梦片场：先上课件，再当导演。左边和小蓝说话，右边是拍摄现场和放映厅。 */
export function AnimationStudioPage({ initialFilmId, onNotice, onSaved }: AnimationStudioPageProps) {
  const [tab, setTab] = useState<StudioTab>(initialFilmId ? 'build' : 'explore');
  const studio = useStudio({ initialFilmId, onNotice, onSaved });
  const { phase, project } = studio;
  const [picked] = useState(readPickedFilm);
  const [muted, setMuted] = useSound();
  const [captions, setCaptions] = useState(true);
  const [moves, setMoves] = useState(false);
  const [compare, setCompare] = useState<number | null>(null);
  const [check, setCheck] = useState<'first' | 'quiet' | 'done'>('first');
  const live = useRef<LiveScriptHandle | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const version = project ? versionOf(project) : undefined;
  const shown = tab === 'build';

  /* 把一句现成的话放进输入框，光标停在最后，学生接着改。等弹窗关好再对焦，不然焦点会回到打开弹窗的按钮上 */
  const fill = (text: string) => {
    studio.setInput(text);
    window.setTimeout(() => field.current?.focus());
  };

  const pptSrc = useMemo(() => `${coursewareUrl('lesson3-ppt.html')}?${new URLSearchParams({ film: picked.id, title: picked.title, say: picked.flip.say })}`, [picked]);

  /* 换了一版，就从头试映 */
  useEffect(() => {
    setCompare(null);
    setCaptions(true);
    setCheck(version?.changed ? 'done' : 'first');
  }, [version]);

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
            {project && phase !== 'film' && <span className="pb-version-pill">{phase === 'making' ? '正在写剧本' : `说了 ${Object.keys(project.ideas).length} / ${project.book.segments.length} 段`}</span>}
            {phase === 'film' && project && (
              <div className="film-versions" role="group" aria-label="看哪一版">
                {project.versions.map((item, index) => (
                  <button key={item.script.version} type="button" aria-pressed={index === project.current} onClick={() => studio.showVersion(index)}>
                    第 {item.script.version} 版
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="pb-toolbar-actions">
            {project && phase !== 'film' && phase !== 'making' && !studio.desk && <ToolButton label="换一本" onClick={studio.leaveBook} />}
            {phase === 'script' && version && !studio.desk && <ToolButton label="回放映厅" onClick={studio.backToFilm} />}
            {phase === 'film' && project && (
              <>
                <ToolButton label="改整片" onClick={studio.showScript} />
                <TakeHome project={project} onNotice={onNotice} />
                <button type="button" className="v2-button v2-primary physical-control v2-button-small pb-save-primary" disabled={studio.saved} onClick={studio.save}>
                  <span className="physical-face">
                    <span>{studio.saved ? '已保存' : '保存作品'}</span>
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="pb-artboard">
          <div className="pb-browser-frame">
            {phase === 'pick' && <BookWall studio={studio} />}
            {(phase === 'ideas' || phase === 'script') && (studio.desk ? <CutTable studio={studio} /> : <SetBoard studio={studio} shown={shown} />)}
            {phase === 'making' && project && <Making studio={studio} project={project} shown={shown} />}
            {phase === 'film' && project && version && compare === null && (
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
            {phase === 'film' && project && compare !== null && (
              <CompareView project={project} before={project.versions[project.versions[compare].changed?.from ?? 0]} after={project.versions[compare]} shown={shown} onClose={() => setCompare(null)} />
            )}
          </div>
        </div>
      </section>

      <MoveBook
        open={moves}
        onClose={() => setMoves(false)}
        onUse={(text) => {
          const lead = project?.book.segments[studio.active].cast[0]?.name ?? '';
          fill(`${lead}${text}`);
        }}
      />
    </StudioShell>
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

/** 小蓝写剧本要十几秒：边等边看彩排。 */
function Making({ studio, project, shown }: { studio: Studio; project: FilmProject; shown: boolean }) {
  const [seconds, setSeconds] = useState(0);
  const film = useMemo(() => filmOf(project.book, assembleScript(project.book, project.ideas)), [project]);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="film-making">
      <FilmStage film={film} label="彩排" autoPlay loop captions={false} active={shown} />
      <div className="film-making-card" role="status">
        <img src={foxUrl} alt="" />
        <div>
          <strong>小蓝正在写剧本，已经写了 {seconds} 秒</strong>
          <p>一般要 10～20 秒。先看看彩排，正式放映会更好看。</p>
          <div className="pb-progress-bar">
            <div className="pb-progress-fill" />
          </div>
          <button type="button" onClick={studio.stopWaiting}>
            不等了，先用彩排的剧本
          </button>
        </div>
      </div>
    </div>
  );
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
  const end = useRef<HTMLDivElement | null>(null);
  const version = project ? versionOf(project) : undefined;
  const segments = project?.book.segments ?? [];
  const segment = segments[active];
  const said = segment && project ? project.ideas[segment.segmentId] : undefined;
  const locked = Boolean(busy) || desk || phase === 'making' || phase === 'pick';

  useEffect(() => {
    if (shown) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [shown, messages.length, phase, active, said?.length, busy, desk]);

  const status = {
    pick: '今天你是导演',
    ideas: `正在拍第 ${active + 1} 段，一共 ${segments.length} 段`,
    script: '整片脚本排好了',
    making: '正在写剧本…',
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
              data-said={isStudentIdea(project.ideas, item.segmentId) || undefined}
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
          小蓝这会儿连不上，写不了新剧本。照样能拍，会按固定办法来排。
        </div>
      )}

      <div className="pb-chat" role="log" aria-label="聊天记录" aria-live="polite">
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
              <span>{said ? '你说过的' : '不知道怎么说？'}</span>
              <span className="pb-qa-sec-sub">{said ? '可以接着说，接着改' : '也可以用小蓝准备的'}</span>
            </div>
            {said ? (
              <ol>
                {said.map((text, index) => (
                  <li key={`${index}-${text}`}>
                    {index === 0 && text === segment.defaultIdea && <b>小蓝准备的</b>}
                    {text}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="pb-qa-hint">{ideaText(project.ideas, segment)}</p>
            )}
            <div className="pb-qa-actions">
              {said && (
                <button type="button" className="pb-qa-btn-ghost" onClick={studio.forget}>
                  重新说
                </button>
              )}
              <button type="button" className={said ? 'pb-qa-btn-primary' : 'pb-qa-btn-ghost'} onClick={studio.next}>
                {active < segments.length - 1 ? (said ? '就这样，拍下一段 →' : '用小蓝准备的，拍下一段') : said ? '就这样，看整片脚本 →' : '用小蓝准备的，看整片脚本'}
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
        {phase === 'film' && project && version && (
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
        <div ref={end} />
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
            {said ? (
              ['慢一点', '再跳高一点', '镜头推近'].map((text) => (
                <button key={text} type="button" disabled={locked} onClick={() => studio.say(text)}>
                  {text}
                </button>
              ))
            ) : (
              <>
                <button type="button" disabled={locked} onClick={() => onFill(`${segment.cast[0]?.name ?? ''}${picked.tryIt}`)}>
                  用我带来的「{picked.move}」
                </button>
                <button type="button" disabled={locked} onClick={() => onFill(segment.hint.replace(/^比如：/, ''))}>
                  给我一句参考
                </button>
              </>
            )}
            <button type="button" disabled={locked} onClick={onMoves}>
              翻招数本
            </button>
          </div>
        )}
        {phase === 'film' && (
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
  const { extra } = message;
  return (
    <div className={`pb-line ${message.who === 'bot' ? 'pb-bot' : 'pb-me'}${message.tone === 'error' ? ' is-error' : ''}`}>
      {message.who === 'bot' && <img src={foxFaceUrl} alt="小蓝" />}
      <div className="pb-bubble">
        <div>{message.text}</div>
        {extra?.kind === 'which' && project && (
          <div className="film-which">
            {project.book.segments.map((segment, index) => (
              <button key={segment.segmentId} type="button" disabled={Boolean(busy)} onClick={() => (extra.draft ? onFill(`第 ${index + 1} 段${extra.note}`) : studio.say(`第 ${index + 1} 段${extra.note}`))}>
                {index + 1} {segment.title}
              </button>
            ))}
          </div>
        )}
        {extra?.kind === 'keep' && project && (
          <button type="button" className="film-bubble-button" disabled={Boolean(busy)} onClick={() => studio.keepIdea(extra.index, extra.note)}>
            先记下来，写剧本时再演
          </button>
        )}
        {extra?.kind === 'rewrite' && (
          <button type="button" className="film-bubble-button" disabled={Boolean(busy)} onClick={studio.generate}>
            让小蓝再写一次
          </button>
        )}
        {extra?.kind === 'desk' && project && (phase === 'ideas' || phase === 'script') && (
          <button type="button" className="film-bubble-button" disabled={Boolean(busy) || desk} onClick={studio.openDesk}>
            {project.book.art === 'page' ? '拿剪刀，剪下角色' : '我来画演员'}
          </button>
        )}
        {extra?.kind === 'changed' && project && <Changed project={project} version={extra.version} onCompare={onCompare} onReplay={onReplay} />}
      </div>
    </div>
  );
}

function Changed({ project, version, onCompare, onReplay }: { project: FilmProject; version: number; onCompare: (version: number) => void; onReplay: (segmentId: string | null) => void }) {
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
        <button type="button" onClick={() => onReplay(change.segmentId)}>
          再看这一段
        </button>
        <button type="button" onClick={() => onCompare(version)}>
          并排看两版
        </button>
      </div>
    </>
  );
}

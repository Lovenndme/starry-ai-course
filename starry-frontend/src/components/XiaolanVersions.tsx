import { useRef, useState } from 'react';
import { Icon } from '../assets/icons';
import type { Media, Message } from '../lib/xiaolan';
import { canInspect, versionName, versionParts, versionTime } from '../lib/xiaolanFiles';
import { FileCover } from './XiaolanCover';
import { XiaolanMenu } from './XiaolanMenu';
import { Linger, Renamed } from './XiaolanTransitions';

type Props = { /** Of one work, the oldest first. */ versions: Media[]; file: Media; show: (item: Media) => void };

export function VersionMenu({ versions, file, show, messages }: Props & { messages: Message[] }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const at = versions.findIndex(v => v.name === file.name), { name, state, source } = versionParts(versions, at);
  return <>
    <button type="button" className="xlf-version" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-label={'文件版本，' + versionName(versions, at)} data-xl-tip="查看其他版本"
      onClick={() => setOpen(!open)} onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        setOpen(true);
      }}><Renamed key={versions[0].name}>{name + (state && ' · ' + state)}</Renamed>{source && <span className="xlf-version-from">（{source}）</span>}<Icon name="down"/></button>
    {open && <XiaolanMenu anchor={trigger} label="文件版本" prefer="down" className="xlf-version-list" close={() => setOpen(false)}>
      {versions.map((item, i) => {
        const { name, state, source } = versionParts(versions, i), current = item.name === file.name;
        return canInspect(item) && <button key={item.name} type="button" role="menuitemradio" aria-checked={current} onClick={() => {
          setOpen(false);
          trigger.current!.focus({ preventScroll: true });
          if (!current) show(item);
        }}>
          <FileCover file={item}/>
          <span>{name}<small>{[state, source, versionTime(messages, item)].filter(Boolean).join(' · ')}</small></span>
          {current && <Icon name="tick"/>}
        </button>;
      }).reverse()}
    </XiaolanMenu>}
  </>;
}

/** At the foot of an older version: back to the newest, or on from here. */
export function OlderVersion({ versions, file, show, latest, restore }: Props & {
  latest: Media; /** Missing while it cannot be done, null where another button does it. */ restore?: (() => void) | null;
}) {
  const name = (item: Media) => versionParts(versions, versions.findIndex(v => v.name === item.name)).name;
  return <Linger>{latest.name !== file.name && <div className="xlf-older">
    <p role="status">你在看{name(file)}<span>，{latest.live ? '小蓝正在做新的一版' : `最新的是${latest.draft ? '没做完的' : ''}${name(latest)}`}</span></p>
    <button type="button" className="xl-action" onClick={() => show(latest)}>{latest.live ? '看正在做的' : '回到最新'}</button>
    {!file.draft && !latest.live && restore !== null && <button type="button" className="xl-primary" disabled={!restore} onClick={restore}>从这一版接着改</button>}
  </div>}</Linger>;
}

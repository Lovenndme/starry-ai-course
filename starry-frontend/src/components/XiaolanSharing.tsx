import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Icon } from '../assets/icons';
import { extensionCatalog, saveExtensions, type Extension } from '../lib/xiaolan';
import { extensionSwitches, isOn } from '../lib/xiaolanExtensions';
import { ChatIcon } from './XiaolanReply';
import { Waiting } from './XiaolanTransitions';
import '../styles/xiaolan-sharing.css';

// At the foot of the page a notice covers nothing. The chat has its composer there.
const place = () => ({ position: document.querySelector('.xl-page') ? 'bottom-center' as const : undefined });
// Outlives the page. Leaving early loses nothing, and coming back waits for nothing.
const switches = extensionSwitches({ read: extensionCatalog, save: saveExtensions,
  tell: text => toast.error(text, { id: 'xiaolan-extensions', ...place() }) });

const kinds = [['plugin', '插件'], ['skill', '技能'], ['mcp', 'MCP']] as const;

/** Only plugins bring a mark of their own. The same stand-in on every skill would tell nothing. */
function Face({ item }: { item: Extension }) {
  return <>
    {item.type === 'plugin' && <i aria-hidden="true">{item.icon ? <img src={item.icon} alt=""/> : <ChatIcon name="blocks"/>}</i>}
    <span data-xl-tip={item.about}>
      <b>{item.label}{item.note && <em data-xl-tip="其余部分要靠 Codex 桌面版，或者要单独登录">{item.note}</em>}</b>
      <small>{item.about}</small>
    </span>
  </>;
}

/** What is installed in Codex, with a switch for each thing DeepSeek may use as well. */
export function XiaolanSharing({ sessionId }: { sessionId: string }) {
  const now = useSyncExternalStore(switches.subscribe, switches.get);
  const items = now.catalog?.items, problem = now.error || now.catalog?.warning;
  const load = useCallback(() => void switches.load(sessionId), [sessionId]);
  useEffect(load, [load]);
  const turn = (ids: string[], on: boolean) => void switches.turn(sessionId, ids, on);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // So the keys that scroll do so from the start.
  useLayoutEffect(() => list.current?.focus({ preventScroll: true }), []);
  const words = query.trim().toLowerCase();
  const found = items?.filter(item => (item.label + '\n' + item.id + '\n' + (item.about || '')).toLowerCase().includes(words)) || [];
  const beyond = found.filter(item => item.blocked);
  function turnAll(rows: Extension[], on: boolean) {
    const ids = rows.map(item => item.id).filter(id => isOn(now, id) !== on);
    turn(ids, on);
    // The same button takes it back, unless some of them stood this way before.
    if (ids.length < rows.length) toast((on ? '已打开 ' : '已关闭 ') + ids.length + ' 个扩展',
      { id: 'xiaolan-extensions-undo', ...place(), action: { label: '撤销', onClick: () => turn(ids, !on) } });
  }
  return <>
    <header className="xl-page-head">
      <div>
        <h2>扩展</h2>
        <p><span>你在 Codex 里装的扩展，DeepSeek 也能用。</span><span>不想给的，在这里关掉。</span></p>
      </div>
      <div className="xl-search">
        <ChatIcon name="search"/>
        <input ref={field} value={query} placeholder="搜索扩展" aria-label="搜索扩展" autoComplete="off" maxLength={60}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => {
            if (e.key !== 'Escape' || !query || e.nativeEvent.isComposing) return;
            e.preventDefault(); e.stopPropagation(); setQuery('');
          }}/>
        {query && <button type="button" className="xl-tool" aria-label="清空搜索" onClick={() => { setQuery(''); field.current?.focus(); }}><Icon name="close"/></button>}
      </div>
    </header>
    <div className="xl-page-list" ref={list} tabIndex={-1}>
      {!items && !problem && <Waiting label="正在读取扩展" lines={8}/>}
      {problem && <p role="alert" className="xl-page-note">{problem}
        <button type="button" className="xl-action" onClick={load}><ChatIcon name="retry"/>重试</button></p>}
      {kinds.map(([type, name]) => {
        const rows = found.filter(item => item.type === type && !item.blocked);
        const count = rows.filter(item => isOn(now, item.id)).length, all = count === rows.length;
        return rows.length > 0 && <section key={type} aria-label={name}>
          <h3>{name}<small>{all ? count : count + ' / ' + rows.length}</small>{type === 'mcp' && <small>只留信得过的</small>}
            {rows.length > 1 && <button type="button" className="xl-action" onClick={() => turnAll(rows, !all)}>
              {words ? (all ? '关闭这 ' : '打开这 ') + rows.length + ' 个' : all ? '全部关闭' : '全部打开'}</button>}
          </h3>
          {rows.map(item => <label key={item.id} className="xl-extension">
            <Face item={item}/>
            <input type="checkbox" role="switch" className="xl-switch" aria-label={item.label} checked={isOn(now, item.id)}
              onChange={e => turn([item.id], e.target.checked)}/>
          </label>)}
        </section>;
      })}
      {beyond.length > 0 && <section aria-label="DeepSeek 用不了的扩展">
        {words ? <h3>只能在 Codex 里用<small>{beyond.length}</small></h3>
          : <button type="button" className="xl-process" aria-expanded={open} onClick={() => setOpen(!open)}>
              另有 {beyond.length} 个只能在 Codex 里用<Icon name="next"/></button>}
        {(open || words) && [...new Set(beyond.map(item => item.blocked))].map(why => [<p key={why}>{why}</p>,
          ...beyond.filter(item => item.blocked === why).map(item => <div key={item.id} className="xl-extension"><Face item={item}/></div>)])}
      </section>}
      {items && !found.length && <p className="xl-page-note" role="status">{words ? '没有找到「' + query.trim() + '」' : '你在 Codex 里还没有装扩展，装好以后会出现在这里。'}</p>}
    </div>
  </>;
}

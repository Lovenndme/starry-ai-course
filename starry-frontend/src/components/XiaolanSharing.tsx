import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Icon } from '../assets/icons';
import { extensionCatalog, saveExtensions, type ExtensionCatalog, type SharedSelection } from '../lib/xiaolan';
import { ChatIcon } from './XiaolanReply';
import '../styles/xiaolan-sharing.css';

const kinds = { skill: '技能', plugin: '插件', mcp: 'MCP' };
type Kind = keyof typeof kinds;

export function XiaolanSharing({ sessionId, close }: { sessionId: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [catalog, setCatalog] = useState<ExtensionCatalog>();
  const [selected, setSelected] = useState<SharedSelection>({ deepseek: [] });
  const [kind, setKind] = useState<Kind>('skill');
  const [query, setQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setCatalog(undefined);
    extensionCatalog(sessionId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setCatalog(data);
      setSelected(data.selected);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [sessionId, retry]);

  const count = selected.deepseek.length;
  const filter = query.trim().toLowerCase();
  const items = catalog?.items.filter(item => item.type === kind &&
    (item.label + ' ' + item.id).toLowerCase().includes(filter)) || [];
  const outdated = catalog?.items.some(item => item.blocked && selected.deepseek.includes(item.id));
  const changed = selected.deepseek.length !== catalog?.selected.deepseek.length ||
    selected.deepseek.some(id => !catalog?.selected.deepseek.includes(id));

  function toggle(id: string) {
    const ids = selected.deepseek;
    setSelected({ deepseek: ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id] });
  }

  async function save() {
    if (!catalog || saving) return;
    setSaving(true);
    setError('');
    try {
      await saveExtensions(sessionId, catalog.revision, selected);
      close();
      toast.success(count ? '已同步所选扩展' : '已关闭扩展共享');
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : '无法保存共享设置。');
    }
  }

  return <dialog ref={dialog} className="xl-sharing" aria-labelledby="xl-sharing-title" aria-describedby="xl-sharing-info"
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!saving) close(); }}
    onKeyDown={e => e.stopPropagation()}>
    <header>
      <h3 id="xl-sharing-title">Codex 扩展共享</h3>
      <button type="button" className="xl-tool" aria-label="关闭扩展共享设置" disabled={saving} onClick={close}><Icon name="close"/></button>
    </header>
    <p id="xl-sharing-info">DeepSeek 使用这里的共享项。GPT 保留 Codex 原生能力，聊天和工作区独立保存。{kind === 'mcp' ? ' MCP 可运行本机程序，请只选择可信服务。' : ''}</p>
    <div className="xl-share-controls">
      <div role="group" aria-label="扩展类型">
        {(Object.keys(kinds) as Kind[]).map(key => <button key={key} type="button" aria-pressed={kind === key}
          onClick={() => { setKind(key); setQuery(''); }}>{kinds[key]}</button>)}
      </div>
      <label><ChatIcon name="search"/><input type="search" aria-label={'搜索' + kinds[kind]} value={query}
        placeholder={'搜索' + kinds[kind]} onChange={e => setQuery(e.target.value)}/></label>
    </div>
    <div className="xl-share-list" key={kind} aria-busy={!catalog && !error}>
      {catalog ? <table aria-label={kinds[kind] + '共享设置'}>
        <thead><tr><th scope="col">{kinds[kind]}</th><th scope="col">DeepSeek</th></tr></thead>
        <tbody>{items.map(item => <tr key={item.id} className={item.blocked ? 'is-blocked' : ''}>
          <th scope="row">{item.label}
            {(item.blocked || item.note) && <small>{item.blocked || item.note}</small>}
          </th>
          <td><label>
            <input type="checkbox" aria-label={'DeepSeek · ' + item.label} checked={selected.deepseek.includes(item.id)}
              disabled={saving || (!!item.blocked && !selected.deepseek.includes(item.id))} onChange={() => toggle(item.id)}/>
          </label></td>
        </tr>)}</tbody>
      </table> : !error && <p role="status">正在读取本机扩展…</p>}
      {catalog && !items.length && <p role="status">{filter ? '没有匹配的扩展' : '没有可用的' + kinds[kind]}</p>}
    </div>
    {(error || outdated || catalog?.warning) && <p role="alert">{error ||
      (outdated ? '部分已选扩展不可用，请取消勾选后保存。' : catalog?.warning)}</p>}
    <footer>
      <button type="button" disabled={saving || !count} onClick={() => setSelected({ deepseek: [] })}>
        清空选择</button>
      {error && <button type="button" onClick={() => setRetry(n => n + 1)}>重新加载</button>}
      <button type="button" disabled={saving} onClick={close}>取消</button>
      <button type="button" className="xl-primary" disabled={!catalog || saving || outdated || (!changed && !count)} onClick={save}>
        {saving ? '同步中…' : changed || !count ? '保存' : '重新同步'}
      </button>
    </footer>
  </dialog>;
}

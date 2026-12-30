import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChatError, memories, type MemoryEntry, type MemoryList } from '../lib/xiaolan';
import { ChatIcon } from './XiaolanReply';
import { Waiting } from './XiaolanTransitions';
import '../styles/xiaolan-memories.css';

type Draft = { action: 'add' | 'edit' | 'delete'; entry?: MemoryEntry; text: string };
const sources = { openai: 'GPT', deepseek: 'DeepSeek', manual: '手动' };

export function XiaolanMemories({ sessionId, changed }: { sessionId: string; changed: string }) {
  const [data, setData] = useState<MemoryList>();
  const [draft, setDraft] = useState<Draft>();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [refresh, setRefresh] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const editing = !!draft;
  const deleting = draft?.action === 'delete';

  // Keep the revision the user actually saw while editing, even when a chat
  // finishes saving another preference in the background.
  useEffect(() => {
    if (editing) return;
    let active = true, serial = 0;
    const load = () => {
      const request = ++serial;
      setProblem('');
      memories(sessionId).then(result => {
        if (active && request === serial) setData(result);
      }, error => {
        if (active && request === serial) setProblem(error instanceof ChatError && error.status === 404
          ? '暂时找不到记忆服务，请确认小蓝网关已更新。' : error.message);
      });
    };
    load();
    window.addEventListener('focus', load);
    return () => { active = false; window.removeEventListener('focus', load); };
  }, [sessionId, changed, editing, refresh]);

  useLayoutEffect(() => {
    if (editing) {
      // Disabling the submit button moves focus out of the form in Chrome.
      // Return it after a conflict so Escape cancels only this edit.
      form.current?.querySelector<HTMLElement>('textarea, button')?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: 'nearest' });
    } else {
      (opener.current?.isConnected ? opener.current : list.current)?.focus({ preventScroll: true });
    }
  }, [editing, problem]);

  function begin(button: HTMLButtonElement, action: Draft['action'], entry?: MemoryEntry) {
    opener.current = button;
    setProblem('');
    setDraft({ action, entry, text: entry?.text || '' });
  }
  function cancel() { setProblem(''); setDraft(undefined); }
  async function save() {
    if (!data || !draft || saving) return;
    setSaving(true);
    setProblem('');
    try {
      const next = await memories(sessionId, { action: draft.action, entryId: draft.entry?.id,
        revision: data.revision, text: deleting ? undefined : draft.text.trim() });
      setData(next);
      setDraft(undefined);
      if (!deleting) list.current?.scrollTo({ top: 0 });
    } catch (error) {
      setProblem(error instanceof ChatError ? error.message : '保存失败，请稍后重试。');
    } finally { setSaving(false); }
  }

  const editor = draft && <form className="xl-memory-editor" ref={form}
    onSubmit={event => { event.preventDefault(); void save(); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (!saving) cancel();
    }}>
    {deleting
      ? <><b>删除这条记忆？</b><p>{draft.entry?.text}</p></>
      : <textarea aria-label="记忆内容" rows={3} maxLength={160} value={draft.text} readOnly={saving}
          placeholder="例如，我喜欢先看结论，再看具体步骤。" autoComplete="off"
          onChange={event => setDraft({ ...draft, text: event.target.value.replace(/[\r\n]+/g, ' ') })}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (event.ctrlKey || event.metaKey) form.current?.requestSubmit();
          }}/>}
    {problem && <p className="xl-danger" role="alert">{problem}</p>}
    <div>
      <small>{deleting ? '原对话会保留' : draft.text.length + ' / 160'}</small>
      <button type="button" className="xl-action" disabled={saving} onClick={cancel}>取消</button>
      <button type="submit" className={deleting ? 'xl-delete' : 'xl-primary'}
        disabled={saving || (!deleting && (!draft.text.trim() || draft.text.trim() === draft.entry?.text))}>
        {deleting ? '确认删除' : saving ? '保存中' : '保存'}</button>
    </div>
  </form>;

  return <>
    <header className="xl-page-head xl-memory-head">
      <div>
        <h2>记忆</h2>
        <p>GPT 和 DeepSeek 在新对话中共用这些偏好。</p>
      </div>
      <button type="button" className="xl-primary" disabled={!data || editing || data.entries.length >= 24}
        onClick={event => begin(event.currentTarget, 'add')}><ChatIcon name="plus"/>添加记忆</button>
    </header>
    <div className="xl-page-list xl-memories" ref={list} tabIndex={-1}>
      {!data && !problem && <Waiting label="正在读取记忆" lines={3}/>}
      {!editing && problem && <p className="xl-page-note" role="alert">{problem}
        <button type="button" className="xl-action" onClick={() => setRefresh(v => v + 1)}><ChatIcon name="retry"/>重试</button></p>}
      {draft?.action === 'add' && editor}
      {data && !data.entries.length && !editing && !problem && <div className="xl-memory-empty">
        <ChatIcon name="memory"/>
        <b>还没有记忆</b>
        <p>在对话里告诉小蓝“请记住，我喜欢……”</p>
      </div>}
      {data && data.entries.length >= 24 && <p className="xl-page-note">已保存 24 条记忆，删除旧记忆后可以添加新的偏好。</p>}
      {data && !!data.entries.length && <ul aria-label="已保存的记忆">
        {data.entries.map(entry => <li key={entry.id}>
          {draft?.entry?.id === entry.id ? editor : <>
            <div>
              <span>{entry.text}</span>
              <small>{sources[entry.source]} · <time dateTime={new Date(entry.updated).toISOString()}>
                {new Date(entry.updated).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</time></small>
            </div>
            <button type="button" className="xl-tool" aria-label="编辑记忆" data-xl-tip="编辑" disabled={editing}
              onClick={event => begin(event.currentTarget, 'edit', entry)}><ChatIcon name="edit"/></button>
            <button type="button" className="xl-tool" aria-label="删除记忆" data-xl-tip="删除" disabled={editing}
              onClick={event => begin(event.currentTarget, 'delete', entry)}><ChatIcon name="trash"/></button>
          </>}
        </li>)}
      </ul>}
    </div>
  </>;
}

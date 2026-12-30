import path from 'node:path';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { id, Problem } from './storage.mjs';
import { ensureFolder, forBranch, removeWorkspace, validFolder, validName, workspaceFor } from './workspace.mjs';
import { openingTitle } from './titles.mjs';

const unavailable = () => new Problem(409, '无法确认这轮的原生历史，分叉未完成。请重新打开原对话再试。');
const missingFile = () => new Problem(409, '这轮有文件缺失或无法安全复制，分叉未完成。原对话未改动。');

// One web turn can span several native turns. Keep the root for reading the
// question, but cut at the last continuation for its final answer. A provider
// first used AFTER the cut must not contribute a thread, even an empty one.
async function cutBindings(agent, source, messages) {
  const positions = new Map();
  for (let i = 0; i < messages.length; i += 2) positions.set(messages[i].id, i + 2);
  const known = new Set();
  const refs = Object.entries(source.native);
  for (const [, ref] of refs) {
    for (const key of [...Object.keys(ref.turns), ...Object.keys(ref.boundaries || {})]) known.add(key);
  }
  const cuts = [];
  for (const [provider, ref] of refs) {
    const keep = map => Object.fromEntries(Object.entries(map || {}).filter(([key]) => positions.has(key)));
    const turns = keep(ref.turns), continuations = keep(ref.continuations), boundaries = keep(ref.boundaries);
    let through = 0, lastTurnId;
    for (const [key, end] of positions) {
      const tip = continuations[key] || turns[key] || boundaries[key];
      if (tip) { through = end; lastTurnId = tip; }
    }
    // Older gateways only recorded exact text readbacks. A plan, an upload,
    // or an interrupted turn may still have a native client message ID.
    const missing = new Set([...positions].filter(([key, end]) =>
      end > through && end <= ref.through && !known.has(key)).map(([key]) => key));
    if (missing.size) {
      const client = agent.historyClient(provider, source.permission);
      for await (const turn of client.savedTurns(ref.id)) {
        if (turn.id === lastTurnId) break;
        const user = turn.items.find(item => item.type === 'userMessage' && missing.has(item.clientId));
        if (!user) continue;
        through = positions.get(user.clientId);
        lastTurnId = boundaries[user.clientId] = turn.id;
        break;
      }
    }
    if (!lastTurnId) continue;
    const runtime = messages[through - 1].runtime;
    const profile = source.profile?.provider === provider ? source.profile : undefined;
    const model = runtime?.model || profile?.model ||
      (provider === 'deepseek' ? agent.options.deepseek?.model : agent.options.model);
    const effort = runtime?.effort || profile?.effort || agent.options.reasoning || 'max';
    cuts.push({
      threadId: ref.id, lastTurnId, profile: { provider, model, effort }, plan: !!runtime?.plan,
      ref: { through, turns, ...(ref.memoryTool && { memoryTool: true }),
        ...(Object.keys(continuations).length && { continuations }),
        ...(Object.keys(boundaries).length && { boundaries }) },
    });
  }
  return cuts.sort((a, b) => b.ref.through - a.ref.through);
}

// Rebuild from immutable deliveries only. Today's working directory may
// already contain the next version, deleted files, or an unrelated project.
async function copyVersions(chats, sourceId, child, cwd) {
  const names = new Map(), files = new Map();
  const oldDir = path.join(chats.root, sourceId);
  async function copy(name) {
    if (names.has(name)) return names.get(name);
    const from = chats.file(sourceId, name);
    const info = await lstat(from);
    if (!info.isFile() || info.nlink !== 1 || path.relative(oldDir, await realpath(oldDir)) ||
        path.relative(from, await realpath(from))) throw missingFile();
    const next = id() + path.extname(name);
    await copyFile(from, chats.file(child.id, next), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    names.set(name, next);
    return next;
  }
  const rebind = file => {
    if (file.from) file.from = names.get(file.from);
    file.name = names.get(file.name);
    file.url = '/api/xiaolan/media/' + child.id + '/' + file.name;
  };
  for (const message of child.messages) {
    for (const file of message.media) {
      await copy(file.name);
      rebind(file);
      if (file.relativePath) files.set(file.relativePath, file.name);
    }
    for (const step of message.progress || []) {
      if (!step.image) continue;
      if (names.has(step.image.name)) rebind(step.image);
      else delete step.image;
    }
    for (const entry of message.workDelta || []) {
      const [key, name] = entry;
      if (name === null) files.delete(key);
      else files.set(key, entry[1] = name ? await copy(name) : '');
    }
    // A manual restoration is recorded on the last reply after it finished.
    for (const file of message.media) if (file.at && file.relativePath) files.set(file.relativePath, file.name);
  }
  for (const [key, name] of files) {
    const parts = key.split('/'), filename = parts.pop();
    if (!validName(filename) || !parts.every(validFolder)) throw missingFile();
    const target = path.join(await ensureFolder(cwd, ...parts), filename);
    if (name) await copyFile(chats.file(child.id, name), target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    else await writeFile(target, '', { flag: 'wx', mode: 0o600 });
  }
}

export async function forkChat({ chats, agent, config, source, messageId, finishRemoval }) {
  const index = source.messages.findIndex(message => message.id === messageId);
  if (index < 0 || !messageId) throw new Problem(404, '在这段对话中找不到所选消息。');
  const end = index - index % 2 + 2;
  const tail = source.messages[end - 1];
  if (tail?.role !== 'assistant' || tail.status === 'running' || tail.compaction?.status === 'running') {
    throw new Problem(409, '请等这一轮结束后再分叉。');
  }
  // The caller supplies a freshly decoded, owner-checked row, never the
  // mutable in-memory transcript of an active request.
  const messages = structuredClone(source.messages.slice(0, end));
  const branch = { sessionId: source.id, messageId: tail.id };
  if (messages.some(m => m.role === 'assistant' && (m.workSaved === false ||
      (m.workSaved == null && (m.media.some(f => f.relativePath) || m.progress?.some(s => s.kind === 'tool')))))) {
    branch.limited = true;
  }
  const child = { id: id(), owner: source.owner, messages, branch, native: {}, queue: [],
    profile: source.profile, permission: source.permission };
  const isolated = forBranch(config, branch);
  const cwd = workspaceFor(isolated, child.id);
  const media = path.join(chats.root, child.id);
  let workCreated = false, mediaCreated = false;
  try {
    await ensureFolder(path.dirname(cwd));
    await mkdir(cwd, { mode: 0o700 });
    workCreated = true;
    await ensureFolder(chats.root);
    await mkdir(media, { mode: 0o700 });
    mediaCreated = true;
    await copyVersions(chats, source.id, child, cwd).catch(() => { throw missingFile(); });
    const cuts = await cutBindings(agent, source, messages);
    if (cuts[0]?.ref.through === end) child.profile = cuts[0].profile;
    let inheritedTitle = false;
    for (const { ref, ...cut } of cuts) {
      await agent.forkThread({ ...cut, cwd, permission: child.permission, created(threadId, name) {
        inheritedTitle ||= !!name;
        child.native[cut.profile.provider] = { ...ref, id: threadId, parent: cut.threadId };
      } });
    }
    // Verify that a restart could hydrate the copied bodies from the new IDs.
    // A legacy text-only chat uses the existing first-send history bridge.
    if (messages.some(m => m.text == null)) await agent.hydrate(child);
    if (messages.some(m => m.text == null)) throw unavailable();
    const lastQuestion = messages.at(-2);
    child.opening = openingTitle(messages[0].text, messages[0].media);
    child.title = '分支 · ' + openingTitle(lastQuestion.text, lastQuestion.media);
    // Native forks inherit a manual name even if it describes a later turn.
    // The next sidebar refresh reads native titles, so change the copy only.
    if (inheritedTitle) await agent.organize(child, 'title', child.title);
    chats.put(child);
    return { sessionId: child.id, title: child.title };
  } catch (error) {
    // A second provider may have failed after the first fork succeeded.
    for (const [provider, ref] of Object.entries(child.native)) {
      try { await agent.organize({ ...child, native: { [provider]: ref } }, 'delete'); }
      catch {
        // A busy writer can outlive a failed fork. Retry this verified child
        // on restart, never guess the thread from the source directory.
        try { chats.retainHistory(child, provider, ref); } catch { /* Still remove local files if the disk is full. */ }
      }
    }
    if (mediaCreated) await rm(media, { force: true, recursive: true });
    if (workCreated) {
      const empty = await removeWorkspace(isolated, child.id);
      if (empty) finishRemoval(child.id, empty);
    }
    if (error instanceof Problem) throw error;
    if (error.message === 'workspace' || error.code === 'ENOSPC') throw missingFile();
    throw unavailable();
  }
}

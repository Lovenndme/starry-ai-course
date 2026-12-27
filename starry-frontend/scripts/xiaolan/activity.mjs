import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

// Only these App Server item types may enter the user's activity log.
// Never serialize a whole item, plugin payload, reasoning or diagnostic stream.
const actions = {
  commandExecution: '执行命令', fileChange: '修改文件', webSearch: '搜索网页',
  mcpToolCall: '调用工具', imageGeneration: '生成图片', imageView: '查看图片',
  collabAgentToolCall: '协作处理', contextCompaction: '压缩上下文', dynamicToolCall: '调用工具',
};
const toolNames = { draw_image: '绘制图片', animate_image: '生成动画', render_art: '绘制作品' };
const leaf = value => String(value || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').slice(0, 90);
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;

export function describeAction(item) {
  if (!item || !Object.hasOwn(actions, item.type)) return;
  let label = actions[item.type], detail = '';
  if (item.type === 'commandExecution' && item.commandActions?.length) {
    const kind = item.commandActions[0].type;
    if (item.commandActions.every(a => a.type === kind)) {
      if (kind === 'read') {
        label = '读取文件';
        detail = item.commandActions.slice(0, 3).map(a => leaf(a.name || a.path)).filter(Boolean).join('、');
      } else if (kind === 'listFiles') label = '查看目录';
      else if (kind === 'search') label = '搜索文件';
    }
  } else if (item.type === 'fileChange') {
    detail = (item.changes || []).slice(0, 3).map(c => leaf(c.path)).filter(Boolean).join('、');
  } else if (item.type === 'imageView') detail = leaf(item.path);
  else if (item.type === 'dynamicToolCall' && Object.hasOwn(toolNames, item.tool)) label = toolNames[item.tool];
  else if (item.type === 'mcpToolCall' && /^[\w.-]{1,80}$/.test(item.tool || '')) detail = item.tool;
  const failed = ['failed','declined','cancelled','canceled'].includes(item.status) ||
    item.success === false || !!item.failure || (Number.isInteger(item.exitCode) && item.exitCode !== 0);
  const files = item.type === 'fileChange' ? item.changes : label === '读取文件' ? item.commandActions : undefined;
  const size = files && new Set(files.map(f => f.path || f.name).filter(Boolean)).size;
  return { kind: 'tool', label, detail: detail.slice(0, 180), failed, duration: count(item.durationMs),
    ...(size && { count: size }) };
}

const masked = '[已隐藏]';
const sensitiveFile = /(?:^|[/\\\s"'])(?:\.env(?:\.[\w-]+)?|auth\.json|\.npmrc|\.netrc|id_(?:rsa|ed25519)|credentials(?:\.json)?|[^/\\\s"']+\.(?:pem|pfx|key))(?=$|[/\\\s"';])/i;
const privateOutput = /(?:\b(?:printenv|env|set)(?=\s*(?:[|;]|$))|(?:Get-ChildItem|Get-Item|gci|dir|ls)\s+(?:-Path\s+)?env:|\$env:[\w]*(?:key|token|secret|pass)|\bprocess\.env\b|\bos\.environ\b)/im;
const secretField = /(?:authorization|cookie|password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|proxy[_-]?secret|(?:^|[^\w])(?:token|secret))["']?\s*[:=]/i;

export function displayFilter(config, cwd) {
  const secrets = [config.key, config.secret, config.deepseek?.key].filter(Boolean);
  const roots = [cwd, config.dir, process.env.USERPROFILE, process.env.HOME].filter(Boolean);
  return value => {
    if (typeof value !== 'string') return '';
    let text = stripVTControlCharacters(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
    for (const secret of secrets) text = text.replaceAll(secret, masked);
    for (const root of roots) {
      const name = root === cwd ? '.' : '~';
      text = text.replaceAll(root, name).replaceAll(root.replaceAll('\\', '/'), name);
    }
    if (/-----BEGIN [\w ]*PRIVATE KEY-----/.test(text)) return masked;
    return text.split(/\r?\n/).map(line => secretField.test(line) ? masked : line
      .replace(/\b(?:Bearer|Basic)\s+[\w.+=/-]+/gi, masked)
      .replace(/--(?:password|api-key|token|secret)\s+(?:"[^"]*"|'[^']*'|\S+)/gi, masked)
      .replace(/\b(?:sk-[\w-]{8,}|gh[pousr]_[\w-]{10,}|github_pat_[\w-]+|AKIA[A-Z0-9]{16})\b/g, masked)
      .replace(/(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1' + masked + '@')
      .replace(/([?&](?:key|token|sig|signature|code)=)[^&\s]+/gi, '$1' + masked)
      .replace(/(?:[a-z]:[\\/]users[\\/]|\/(?:Users|home)\/)[^\\/\s"']+/gi, '~')
    ).join('\n');
  };
}

// Codex describes the Windows shell using shell-escaped argv. Remove only a
// recognized launcher and its UTF-8 prelude, never evaluate the script.
export function displayCommand(command) {
  const wrapped = /^(?:"[^"\r\n]*[\\/](?:powershell|pwsh)\.exe"|(?:powershell|pwsh)(?:\.exe)?)\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i.exec(command);
  if (!wrapped) return command;
  const raw = wrapped[1];
  let quote = '', decoded = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (!quote && (c === "'" || c === '"')) quote = c;
    else if (quote && c === quote) quote = '';
    else if (c === '\\' && quote !== "'" && /[\\$"]/.test(raw[i + 1])) decoded += raw[++i];
    else if (!quote && /\s/.test(c)) return raw;
    else decoded += c;
  }
  return quote ? raw : decoded.replace(/^try \{ \[Console\]::OutputEncoding = \[System\.Text\.UTF8Encoding\]::new\(\$false\) \} catch \{\}\r?\n/, '');
}

export function toolDetails(item, { cwd, media, clean, output, running, limit }) {
  // Old records with no call identity cannot safely be matched to an output.
  if (!item.id || !cwd) return {};
  const result = {};
  let command = '', text = '';
  switch (item.type) {
    case 'commandExecution': {
      command = displayCommand(item.command || '');
      text = item.aggregatedOutput || output;
      if (sensitiveFile.test(command) || privateOutput.test(command) || secretField.test(command)) {
        if (text) text = '已隐藏可能包含凭据的输出';
      }
      if ((item.command || '').length > 32768 || output?.length >= 32768) result.truncated = true;
      if (Number.isInteger(item.exitCode)) result.exitCode = item.exitCode;
      break;
    }
    case 'fileChange':
      text = (item.changes || []).slice(0, 32).map(change => {
        const action = { add: '新增', delete: '删除', update: '修改' }[change.kind?.type] || '修改';
        const diff = sensitiveFile.test(change.path) ? masked : (change.diff || '').slice(0, 16000);
        return action + ' ' + leaf(change.path) + (diff ? '\n' + diff : '');
      }).join('\n');
      break;
    case 'webSearch':
      text = item.query;
      break;
    case 'imageView': {
      // Never serve a path supplied by a model. Link only an existing, conversation-owned image.
      if (!item.path) break;
      const match = media.find(file => file.relativePath &&
        path.resolve(cwd, file.relativePath) === path.resolve(cwd, item.path));
      if (match) result.image = match;
      break;
    }
    case 'dynamicToolCall':
      if (Object.hasOwn(toolNames, item.tool)) {
        result.detail = item.tool;
        text = item.contentItems?.filter(i => i.type === 'inputText').map(i => i.text).join('\n');
      }
      break;
    case 'mcpToolCall':
      if (/^[\w.-]{1,80}$/.test(item.server) && /^[\w.-]{1,80}$/.test(item.tool)) {
        result.detail = item.server + ' · ' + item.tool;
      }
      text = output;
      break;
    case 'collabAgentToolCall':
      if (/^[\w.-]{1,80}$/.test(item.tool)) result.detail = item.tool;
      break;
  }
  const write = (field, value, max) => {
    if (!value || typeof value !== 'string') return;
    // Only expose complete lines of live stdout. A key can straddle two deltas.
    const raw = running && field === 'output' && item.type === 'commandExecution'
      ? value.slice(0, value.lastIndexOf('\n') + 1) : value;
    // Filter a margin beyond the display length before clipping a credential.
    const visible = clean(raw.slice(0, 32768)).trimEnd();
    if (visible.length > max || raw.length > 32768) result.truncated = true;
    if (visible && max) result[field] = visible.slice(0, max);
  };
  write('command', command, Math.min(16384, Math.max(320, limit)));
  write('output', text, Math.min(12000, Math.max(0, limit - (result.command?.length || 0))));
  return result;
}

export function planSteps(plan) {
  return Array.isArray(plan) ? plan.slice(0, 32).filter(p => typeof p?.step === 'string' &&
    ['pending', 'inProgress', 'completed'].includes(p.status)).map(p => ({ step: p.step.slice(0, 260), status: p.status })) : [];
}

export function usageSummary(usage) {
  if (!usage?.last || !count(usage.last.totalTokens)) return;
  return { used: count(usage.last.totalTokens), window: count(usage.modelContextWindow) };
}

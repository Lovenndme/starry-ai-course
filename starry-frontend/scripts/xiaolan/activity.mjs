import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

// Only these App Server item types may enter the user's activity log.
// Never serialize a whole item, plugin payload, reasoning or diagnostic stream.
const actions = {
  commandExecution: '执行命令', fileChange: '修改文件', webSearch: '搜索网页',
  mcpToolCall: '调用工具', imageGeneration: '生成图片', imageView: '查看图片',
  collabAgentToolCall: '协作处理', contextCompaction: '压缩上下文', dynamicToolCall: '调用工具',
};
const toolNames = { draw_image: '绘制图片', animate_image: '生成动画', render_art: '绘制作品', write_output: '修改文件', remember_preference: '更新记忆' };
const leaf = value => String(value || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').slice(0, 90);
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;

// Interpret a single command for the activity log only. The model sees
// the native result and chooses what to do next.
const failedStatuses = new Set(['failed', 'declined', 'cancelled', 'canceled']);

// Only attribute a failure to a path if the command names one literal file.
// Do not treat variables, globs, or a pipeline's failure as a failed read.
function literalFile(command) {
  if (/[;\r\n|&]/.test(command)) return;
  const match = /^\s*(?:\$\w+\s*=\s*)?(Get-Content|Get-Item|Set-Content|Add-Content)\s+(?:-(?:LiteralPath|Path)\s+)?(?:'([^']+)'|"([^"]+)"|([^\s'"]+))(?=\s|$)/i.exec(command);
  if (!match) return;
  const path = match[2] || match[3] || match[4];
  if (/^[-~]|[\x60$*?,\[\]]/.test(path)) return;
  return { path, write: !/^Get-/i.test(match[1]) };
}

// Match only known tool diagnostics, never copy stderr into a status or
// mistake error strings printed by a file reader for an unsuccessful patch.
export function commandOutcome(item) {
  const command = item.command || '';
  const output = item.aggregatedOutput || '';
  const patch = /(?:\bapply_patch\b|--codex-run-as-apply-patch\b)/i.test(command) &&
    command.includes('*** Begin Patch');
  const target = patch && /^\*{3} (?:Add|Update|Delete) File: ([^\r\n]+)/m.exec(command)?.[1]?.trim();
  const failed = failedStatuses.has(item.status) || item.success === false || !!item.failure ||
    (Number.isInteger(item.exitCode) && item.exitCode !== 0);
  let reason;
  if (patch) {
    if (/^Error: --codex-run-as-apply-patch requires a UTF-8 PATCH argument/m.test(output)) reason = '补丁参数未按 UTF-8 传入';
    else if (/^Invalid patch: The last line of the patch must be/m.test(output)) reason = '补丁缺少有效的结束标记';
    else if (/codex\.exe: No such file or directory/m.test(output)) reason = '当前终端找不到补丁程序';
    else if (/^Invalid patch:|^Failed to find expected lines in /m.test(output)) reason = '补丁与文件内容不匹配';
  }
  if (failed && /(?:The command line is too long\.|命令行太长|命令行过长)/i.test(output)) reason = 'Windows 命令行过长';
  if (failed && !reason && /\b(?:Get-Content|Get-Item|Set-Content|Add-Content)\b/i.test(command)) {
    if (/Cannot find path|PathNotFound|找不到路径|No such file or directory/i.test(output)) reason = '找不到目标文件或目录';
    else if (/Access (?:to .* )?is denied|Permission denied|拒绝访问|UnauthorizedAccess/i.test(output)) reason = '目标路径拒绝访问';
  }
  // rg returns 1 for an empty search. Require a simple search, never an
  // arbitrary pipeline, shell conditional or a suppressed diagnostic.
  let empty = false;
  if (item.exitCode === 1 && !item.failure && !item.truncated && !/[\r\n]/.test(command)
      && !['declined','cancelled','canceled'].includes(item.status)) {
    const parts = command.replace(/'[^']*'|"[^"]*"/g, 'arg').split(';').map(s => s.trim());
    const rg = /^rg(?:\.exe)?\s+[^|;&<>$()]+$/i;
    const last = parts.pop();
    const onlyReads = parts.every(s => rg.test(s) ||
      /^Get-ChildItem\s+[^|;&<>$()]+(?:\|\s*Select-Object\s+[\w,\s]+)?$/i.test(s));
    empty = rg.test(last) && onlyReads && (!output.trim() ||
      (parts.length > 0 && !/error|exception|not found|denied|不存在|找不到|错误|失败|拒绝|^rg:/im.test(output)));
  }
  return { failed: !empty && (failed || !!reason), reason, target, empty,
    file: patch ? undefined : literalFile(command) };
}

function commandInfo(command, aggregatedOutput, item) {
  const outcome = commandOutcome({ ...item, command, aggregatedOutput });
  const info = { failed: outcome.failed };
  if (outcome.reason) info.reason = outcome.reason;
  if (outcome.empty) Object.assign(info, { label: '搜索文件', empty: true });
  else if (outcome.target) {
    const files = [...command.matchAll(/^\*{3} (?:Add|Update|Delete) File: ([^\r\n]+)/gm)].map(m => m[1].trim());
    const detail = [...new Set(files.map(leaf))].slice(0, 3).join('、');
    Object.assign(info, { label: '修改文件', detail, count: new Set(files).size });
  } else if (outcome.file) {
    info.label = outcome.file.write ? '修改文件' : '读取文件';
    const name = leaf(outcome.file.path);
    if (/^[\p{L}\p{N}_ -]{1,68}\.[a-z0-9]{1,8}$/iu.test(name) && !sensitiveFile.test(name)) {
      Object.assign(info, { detail: name, count: 1 });
    }
  } else if (/^\s*(?:\$\w+\s*=\s*)?Get-Content\s/i.test(command) && !/;|(?:Set|Add)-Content/i.test(command)) {
    info.label = '读取文件';
  } else if (/^\s*rg(?:\.exe)?\s/i.test(command)) info.label = '搜索文件';
  else if (/^\s*Get-ChildItem\s/i.test(command) && !command.includes(';')) info.label = '查看目录';
  return info;
}

// Earlier builds inserted one of these fixed phrases just before a tool.
// Match only that legacy pair. Keep the current model's own words verbatim
// even if it happens to use the same phrasing.
const legacyBridge = /^(?:我先|刚才有操作未成功，我接下来会|已完成 \d+ 项操作，接下来我会)(?:运行命令并查看结果|查看目录结构|读取相关文件|查找需要的文件|修改相关文件|查看图片|调用工具处理这一步|分配协作任务|整理上下文|搜索网页|生成图片|绘制图片|生成动画|绘制作品)。$/;

// Use the model that produced this reply, not today's selection for the chat.
// Only normalize legacy activity on the way out. Never edit stored messages.
export function publicActivity(message) {
  const deepseek = /^deepseek(?:[-./]|$)/i.test(message.runtime?.model || '');
  const oldHeading = row => deepseek && row.kind === 'update' && !row.titleSeparated &&
    typeof row.text === 'string' && row.text.trimStart().startsWith('**');
  if (!message.progress?.some(row => oldHeading(row) || (row.kind === 'tool' && !row.updatedAt))) return message;
  const progress = message.progress.filter((row, index, entries) => {
    if (row.kind !== 'update' || row.updatedAt || !legacyBridge.test(row.text)) return true;
    const next = entries[index + 1];
    return next?.kind !== 'tool' || !!next.updatedAt;
  })
    .map(row => {
      if (oldHeading(row)) {
        const { heading, body } = splitDeepSeekProgress(row.text);
        if (heading) return body ? { ...row, text: body } : null;
      }
      if (row.kind !== 'tool' || !row.command || row.updatedAt) return row;
      const info = commandInfo(row.command, row.output || '', { ...row, success: !row.failed });
      return { ...row, ...info };
    }).filter(Boolean);
  return { ...message, progress };
}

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

const boldHeading = /^[ \t]*\*\*([^*\r\n]{1,120})\*\*[ \t]*(?:[:：—-]|(?=[\r\n]|$))/u;
const progressHeading = /^【进度[：:]([^】\r\n]{1,120})】/u;

// Only the explicit prefix identifies progress without a following tool.
// Older threads use a Markdown title, which could also start a real answer.
export function splitDeepSeekProgress(text, streaming = false) {
  const start = text.trimStart();
  const tagged = progressHeading.exec(start);
  const match = tagged || boldHeading.exec(start);
  if (match) return { heading: match[1], tagged: !!tagged, body: start.slice(match[0].length).trimStart() };
  // A partial prefix must never flash in the preview, even one token at a time.
  if (streaming && ('【进度'.startsWith(start) || /^【进度[：:][^】\r\n]{0,120}$/u.test(start) ||
      /^(?:\*?|\*\*[^*\r\n]{0,120}\*?)$/u.test(start))) return { body: '' };
  return { body: text };
}

// Validate the extracted heading separately. Rejected headings must not
// reappear in the progress body just because they cannot become a live title.
export function publicTitle(heading, clean) {
  const title = heading?.trim() || '';
  if (!/[\p{L}\p{N}]/u.test(title) || /[\p{C}\p{Zl}\p{Zp}<>]|https?:\/\/|[a-z]:[\\/]/iu.test(title)
      || sensitiveFile.test(title) || clean(title) !== title) return '';
  return title;
}

export function publicSummaryTitle(section, clean) {
  if (typeof section !== 'string') return '';
  return publicTitle(boldHeading.exec(section.slice(0, 160))?.[1], clean);
}

// Only use an already public progress note, after the following tool has
// established its role. Never promote a guessed answer or raw summary prose.
// Keep the model's wording. Dropping introductory words is optional.
export function publicProgressTitle(note, clean) {
  const line = note.trim().split(/\r?\n/, 1)[0];
  if (!line || line.length > 200 || !publicTitle(line, clean) ||
      /[\x60<>{}\[\]\\/]|https?:|[?？]|【进度|[\w-]{36,}/iu.test(line) ||
      secretField.test(line) || privateOutput.test(line)) return '';
  const clauses = line.replace(/\*\*([^*]+)\*\*/g, '$1')
    .split(/[。！；，;!]|[,.](?=\s|$)/u).map(s => s.trim()).filter(Boolean);
  // A result followed by a next step is common. Prefer the announced action.
  if (!clauses.length) return '';
  const step = Math.max(0, clauses.findLastIndex(s => /^(?:接下来|下一步|现在|然后|随后|接着|再|我会|我先|我再)/.test(s)));
  const action = s => s.replace(/^(?:接下来|下一步|现在|然后|随后|接着|首先)?我?(?:会|将)?(?:先|再)?\s*/u, '')
    .replace(/^(?:使用|用)(?:另?一条|单独一条)?(?:独立的)?\s*PowerShell\s*(?:命令)?\s*/iu, '');
  const phrase = action(clauses[step]) || action(clauses[step + 1] || '');
  if (phrase.length < 4 || phrase.length > 48 || /[*#]|运行命令并查看结果|^(?:已完成\s*\d+\s*项操作|等待模型回复|正在处理)$/.test(phrase)) return '';
  return publicTitle(phrase, clean);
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
      Object.assign(result, commandInfo(command, text || '', item));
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
        if (item.tool === 'write_output') {
          result.detail = leaf(item.arguments?.filename);
          result.count = 1;
          const receipt = /^已写入 outputs\/([^/\\\r\n]+) 第 (\d+) 段，共 (\d+) 字节。/.exec(text);
          if (receipt) {
            // Restrict the visible output to the receipt even if an event
            // arrives before the final success flag or omits it entirely.
            if (!running && (item.success ?? item.status === 'completed')) {
              result.detail = leaf(receipt[1]);
              result.part = count(Number(receipt[2]));
              result.bytes = count(Number(receipt[3]));
              if (text.includes('网页尚未写完')) result.incomplete = true;
            }
            text = receipt[0];
          }
          if (item.success === false && text) result.reason = clean(text).slice(0, 90);
        }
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

export function planSteps(plan, clean = displayFilter({})) {
  // A plan is a full snapshot, not a page. Never truncate a pending tail and
  // present a completed prefix as 100%. Bound storage like the activity log.
  if (!Array.isArray(plan) || plan.length > 256) return [];
  const steps = [];
  for (const row of plan) {
    if (typeof row?.step !== 'string' || !['pending', 'inProgress', 'completed'].includes(row.status)) return [];
    const step = clean(row.step.slice(0, 4096)).replace(/\s+/gu, ' ').trim().slice(0, 260);
    if (!step) return [];
    steps.push({ step, status: row.status });
  }
  return steps;
}

export function usageSummary(usage) {
  if (!usage?.last || !count(usage.last.totalTokens)) return;
  return { used: count(usage.last.totalTokens), window: count(usage.modelContextWindow) };
}

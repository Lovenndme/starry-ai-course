import { createHash } from 'node:crypto';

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
  return { failed: !empty && (failed || !!reason), reason, target, patch, empty,
    file: patch ? undefined : literalFile(command) };
}

export function isFailedCommand(item) {
  return item?.type === 'commandExecution' && commandOutcome(item).failed;
}

function commandKey(command) {
  const normalized = String(command || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  return createHash('sha256').update(normalized).digest('hex');
}

function fileKey(name) {
  if (!name) return;
  const key = name.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
  return process.platform === 'win32' ? key.toLowerCase() : key;
}

/**
 * Stops a model that is repeatedly submitting failed shell commands.
 * One correction is allowed for an identical command. A short run of
 * unrelated failures is also stopped before it becomes an expensive loop.
 */
export function createCommandFailureGuard({ sameLimit = 2, consecutiveLimit = 4 } = {}) {
  const counts = new Map(), causes = new Map();
  function recovered(target, write) {
    if (!target) return;
    for (const operation of write ? ['read:', 'write:'] : ['read:']) {
      const scope = operation + target;
      for (const key of causes.get(scope)?.commands || []) counts.delete(key);
      causes.delete(scope);
    }
  }
  let consecutive = 0, writerFailures = 0;
  return {
    observe(item) {
      if (!item || item.status === 'inProgress') return;
      if (item.type === 'dynamicToolCall' && item.tool === 'write_output') {
        if (item.success === false || failedStatuses.has(item.status)) {
          if (++writerFailures >= sameLimit) return { reason: '连续写入作品失败' };
        } else if (item.success === true || item.status === 'completed') {
          consecutive = writerFailures = 0;
          if (item.arguments?.filename) recovered(fileKey('outputs/' + item.arguments.filename), true);
        }
        return;
      }
      if (item.type !== 'commandExecution') return;
      const outcome = commandOutcome(item);
      const key = commandKey(item.command);
      const target = fileKey(outcome.target || outcome.file?.path);
      const write = !!(outcome.patch || outcome.file?.write);
      if (!outcome.failed) {
        consecutive = 0;
        if (key) counts.delete(key);
        if (outcome.file || /^Success\. Updated the following files:/m.test(item.aggregatedOutput || '')) {
          recovered(target, write);
        }
        return;
      }
      consecutive++;
      const count = key ? (counts.get(key) || 0) + 1 : 0;
      if (key) counts.set(key, count);
      // Diagnose a changed command by its target and cause. Successful
      // directory listings and tool discovery do not prove a write worked.
      if (target) {
        const operation = (write ? 'write:' : 'read:') + target;
        const scope = causes.get(operation) || { commands: new Set(), reasons: new Map() };
        if (key) scope.commands.add(key);
        causes.set(operation, scope);
        if (outcome.reason) {
          const hits = (scope.reasons.get(outcome.reason) || 0) + 1;
          scope.reasons.set(outcome.reason, hits);
          if (hits >= sameLimit) return { count: hits, consecutive, reason: outcome.reason };
        }
      }
      if ((key && count >= sameLimit) || consecutive >= consecutiveLimit) {
        return { count, consecutive, ...(outcome.reason && { reason: outcome.reason }) };
      }
    },
    reset() {
      counts.clear();
      causes.clear();
      consecutive = writerFailures = 0;
    },
  };
}

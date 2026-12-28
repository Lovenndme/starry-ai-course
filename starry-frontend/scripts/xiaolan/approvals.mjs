import { id, Problem } from './storage.mjs';

// How long a question or an operation waits for the student.
export const patience = 5 * 60000;

function describe({ kind, params: p }) {
  if (kind === 'item/tool/requestUserInput') {
    if (p.questions?.some(q => q.isSecret)) return null;
    // Codex tells the model to end the label of its favourite with "(Recommended)".
    const best = /\s*[(（](?:recommended|推荐)[)）]\s*$/i;
    return { detail: '小蓝需要你补充信息', questions: p.questions?.map(q => ({
      label: q.question, free: true, required: true,
      options: q.options?.map(v => v.label.replace(best, '')),
      hints: q.options?.map(v => [best.test(v.label) && '推荐', v.description].filter(Boolean).join(' · ')),
    })) };
  }
  if (kind === 'mcpServer/elicitation/request') {
    // Never turn an OAuth challenge, credential prompt or external URL into a
    // blanket "approve" button. Handle ordinary MCP forms on this channel.
    if (p.mode !== 'form') return null;
    const fields = Object.entries(p.requestedSchema?.properties || {});
    if (fields.some(([, field]) => !['string','number','integer','boolean'].includes(field.type))) return null;
    return { detail: [p.serverName, p.message].filter(Boolean).join(' · '),
      questions: fields.map(([name, field]) => ({
        label: field.title || field.description || name,
        options: field.type === 'boolean' ? ['true','false'] : field.enum || field.oneOf?.map(v => v.const),
        type: field.type, required: p.requestedSchema.required?.includes(name),
      })) };
  }
  const scope = p.permissions || p.additionalPermissions;
  const lines = [p.reason, p.command, p.grantRoot || p.path, p.networkApprovalContext?.host,
    scope && JSON.stringify(scope)].filter(s => typeof s === 'string' && s);
  return { detail: lines.join('\n') || (kind.includes('fileChange') ? '允许修改工作区之外的文件？' : '允许执行这项操作？') };
}

export function waitForDecision(active, request, broadcast) {
  if (active.controller.signal.aborted || active.approvals.size >= 12) return 'decline';
  const prompt = describe(request);
  if (!prompt || JSON.stringify(prompt).length > 24000) {
    broadcast('status', '此操作需要其他授权方式，已拒绝');
    return 'decline';
  }
  const approvalId = id();
  const until = Date.now() + patience;
  // Worked out whenever it is sent: a window opened later shows the time that is left by then.
  const view = { approvalId, kind: request.kind, ...prompt, get left() { return until - Date.now(); } };
  return new Promise(resolve => {
    const decline = () => finish('decline');
    const timer = setTimeout(decline, patience).unref();
    const finish = (decision, answers) => {
      if (!active.approvals.delete(approvalId)) return;
      clearTimeout(timer);
      active.controller.signal.removeEventListener('abort', decline);
      broadcast('approvalClosed', approvalId);
      resolve(answers ? { decision, answers } : decision);
    };
    active.approvals.set(approvalId, { view, requestId: request.requestId, finish });
    active.controller.signal.addEventListener('abort', decline, { once: true });
    broadcast('approval', view);
  });
}

export function decide(active, body) {
  const item = active?.approvals.get(body.approvalId);
  if (!item || active.controller.signal.aborted || !['accept', 'decline'].includes(body.decision)) {
    throw new Problem(409, '这项操作已经结束或不存在。');
  }
  const questions = item.view.questions;
  if (body.decision === 'accept' && questions?.length) {
    if (!Array.isArray(body.answers) || body.answers.length !== questions.length ||
        questions.some((q, i) => {
          const value = body.answers[i];
          if (typeof value !== 'string' || value.length > 4000) return true;
          if (!value.trim()) return !!q.required;
          if (q.options?.length && !q.free && !q.options.includes(value)) return true;
          if (q.type === 'integer') return !Number.isSafeInteger(Number(value));
          if (q.type === 'number') return !Number.isFinite(Number(value));
          return false;
        })) throw new Problem(400, '请补全需要的回答。');
    item.finish('accept', body.answers);
  } else item.finish(body.decision);
}

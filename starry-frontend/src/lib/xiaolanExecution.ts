import type { Message, PlanStep } from './xiaolan';

export type Execution = Message & { steps: PlanStep[] };
export type ExecutionChoice = { turn: string; selected?: string; agents?: string; narrow: boolean };

export function subagentView(messages: Message[], narrow: boolean, choice?: ExecutionChoice) {
  const tail = messages.at(-1);
  const picked = choice && choice.turn === tail?.id && choice.narrow === narrow
    ? choice.agents && messages.find(m => m.id === choice.agents)
    : !narrow && tail;
  return picked && picked.role === 'assistant' && !picked.runtime?.plan && picked.agents?.length ? picked : undefined;
}
export const hasExecution = (reply?: Message): reply is Execution =>
  reply?.role === 'assistant' && !reply.runtime?.plan && !!reply.steps?.length;

// Only the latest reply can open itself. Past executions live in the
// corresponding message's activity history, never in the next task.
export function executionView(messages: Message[], narrow: boolean, choice?: ExecutionChoice) {
  const tail = messages.at(-1);
  const current = hasExecution(tail) ? tail : undefined;
  if (choice && choice.turn === tail?.id && choice.narrow === narrow) {
    const picked = choice.selected ? messages.find(m => m.id === choice.selected) : undefined;
    return { current, panel: hasExecution(picked) ? picked : undefined };
  }
  return { current, panel: narrow ? undefined : current };
}

export function completedSteps(steps: PlanStep[]) {
  return steps.reduce((n, row) => n + Number(row.status === 'completed'), 0);
}

// Completing a reply does not complete steps the model did not check off.
export function stepState(status: PlanStep['status'], reply: Message['status']) {
  if (status !== 'inProgress' || reply === 'running') return status;
  return reply === 'failed' ? 'failed' : 'stopped';
}

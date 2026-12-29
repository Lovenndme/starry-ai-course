import type { ReactNode } from 'react';
import type { PlanStep } from '../lib/xiaolan';
import '../styles/xiaolan-checklist.css';

const labels = { pending: '待完成', inProgress: '进行中', completed: '已完成', stopped: '未完成', failed: '执行失败' };

// Both a Markdown preview and a live plan report state owned elsewhere.
// Keep the marker non-interactive and the row's own label separate from its subtasks.
export function XiaolanTask({ status, children, details }: {
  status: PlanStep['status'] | 'failed' | 'stopped';
  children: ReactNode;
  details?: ReactNode;
}) {
  return <li className="xl-task" data-status={status} aria-current={status === 'inProgress' ? 'step' : undefined}>
    <span className="xl-task-mark" role="img" aria-label={labels[status]}>
      <svg aria-hidden="true" viewBox="0 0 16 16">
        <path d={status === 'failed' ? 'M8 3v6m0 3v.2' : status === 'stopped' ? 'M5.8 4.5v7M10.2 4.5v7'
          : 'm3.4 8.1 3 3 6.2-6.4'} pathLength="1"/>
      </svg>
    </span>
    <div className="xl-task-label">{children}</div>
    {details}
  </li>;
}

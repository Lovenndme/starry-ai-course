import { lazy, Suspense } from 'react';
import type { Media, Message } from '../lib/xiaolan';
export { canInspect } from '../lib/xiaolanFiles';

const Inspector = lazy(() => import('./XiaolanInspector'));

export interface InspectorProps {
  messages: Message[];
  selection: Media | 'list';
  select: (item: Media | 'list') => void;
  close: () => void;
  reuse: (file: Media) => void;
}

export function XiaolanFiles(props: InspectorProps) {
  return <Suspense fallback={<span role="status">打开文件中…</span>}>
    <Inspector {...props}/>
  </Suspense>;
}

import type { WorkKind, WorkOptions } from '../../domain/freeCreateWorks';
import { DessertWork } from '../../works/DessertWork';
import { DinoWork } from '../../works/DinoWork';
import { GenericWork } from '../../works/GenericWork';
import { PizzaWork } from '../../works/PizzaWork';

export interface RenderableWork {
  kind: WorkKind;
  options: WorkOptions;
  title: string;
  prompt: string;
}

/** 与 07D 预览区同一套作品组件，保证浏览与下载内容一致。 */
export function WorkRenderer({ work }: { work: RenderableWork }) {
  const { kind, options, title, prompt } = work;
  if (kind === 'pizza') return <PizzaWork options={options} compact={false} />;
  if (kind === 'dino') return <DinoWork options={options} title={title} />;
  if (kind === 'dessert') return <DessertWork options={options} title={title} />;
  return <GenericWork options={options} title={title} prompt={prompt} />;
}

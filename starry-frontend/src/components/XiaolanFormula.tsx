import { memo, Suspense, use } from 'react';
import { mathRenderer } from '../lib/xiaolanMarkdown';

type Formula = { text: string; raw: string; display: boolean };

export const XiaolanFormula = memo(function XiaolanFormula(props: Formula) {
  return <span className={props.display ? 'xl-math-block' : 'xl-math'} data-tex={props.raw.trim()}>
    <Suspense fallback={props.raw}><Typeset {...props}/></Suspense>
  </span>;
});

// Only KaTeX output goes into the DOM. Keep links, external images and HTML
// commands disabled, and never share user-defined macros between formulas.
function Typeset({ text, raw, display }: Formula) {
  const renderToString = use(mathRenderer());
  if (!renderToString) return raw;
  try {
    const html = renderToString(text, {
      displayMode: display, trust: false, throwOnError: true, strict: 'ignore', maxSize: 20, maxExpand: 1000,
    });
    return <span dangerouslySetInnerHTML={{ __html: html }}/>;
  } catch {
    return raw;
  }
}

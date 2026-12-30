// A chat is called by its opening words until something made in it has a name of its own. No model is asked.
const collapse = text => text.replace(/\s+/g, ' ').trim();
const wordless = '看图聊聊';

// Avoid expanding a whole pasted document to an array of code points just
// to name the chat or check whether the opening title is still in use.
function beginning(text, length) {
  let prefix = '';
  for (const [word] of text.matchAll(/\S+/g)) {
    if (prefix) prefix += ' ';
    prefix += word.slice(0, length - prefix.length);
    if (prefix.length >= length) break;
  }
  return prefix;
}

export function openingTitle(text, files) {
  // Allow two UTF-16 units per character, plus a space and punctuation.
  const title = beginning(text || files[0]?.title || wordless, 32 * 2 + 4);
  const chars = [...title];
  if (chars.length <= 32) return title;
  // Prefer a complete opening request to a fragment of the next sentence.
  const sentence = title.split(/[。！？!?]|\.\s/u, 1)[0].trim();
  if (sentence.length >= 6 && [...sentence].length <= 32) return sentence;
  return chars.slice(0, 31).join('').trimEnd() + '…';
}

/** Whether a title is still the start of the first message, wherever that was cut. Any other was chosen by somebody. */
export const isOpening = (title, text, files) => [text, files[0]?.title, wordless]
  .some(source => source && beginning(source, title.length).startsWith(title.replace(/…$/, '')));

// Words that say nothing about a work, alone or strung together. The names of untitled pictures are made of them too.
const plain = '(?:index|main|home|page|app|web|site|title|demo|test|example|sample|output|result|final|draft|new|my|untitled|' +
  'document|doc|file|html?|svg|css|js|canvas|[23]d|animat(?:ed|ion)|video|movie|clip|image|img|picture|photo|preview|screenshot|' +
  'art|work|project|game|style|frame|temp|v(?=\\d)|script|data|readme|note|report|gpt|starry|' +
  '无?标题|未命名|新建|文本|文档|文件|网页|页面|首页|主页|动画|动图|循环|短片|影片|视频|图片|图像|插画|绘画|改图|场景|作品|成品|项目|' +
  '小?游戏|草稿|最终版?|测试|示例|演示|展示|预览|截图|封面|说明|数据|报告|代码|互动|我的|小蓝|星启)';
const nothing = RegExp(`^(?:${plain}|[^\\p{L}])*$`, 'iu');
// 「御驾摇摇 · SVG 动画」 is called 「御驾摇摇」.
const tail = RegExp(`\\s*[-–—|｜·•:：(（][^\\p{L}]*(?:${plain}[^\\p{L}]*)+$`, 'iu');

/** The name of a work the way the sidebar shows it, or nothing if it could be any work. */
export function workTitle(name) {
  const title = collapse(name.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu, '')).slice(0, 80).replace(tail, '');
  return nothing.test(title) ? '' : title;
}

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&middot;': '·', '&mdash;': '—' };
export const pageTitle = html => (/<title[^>]*>([^<]*)/i.exec(html)?.[1] || '').replace(/&#?\w+;/g, code => entities[code] ?? code);

/*
 * 联调用的书。
 * hero   要指挥的主角
 * cut    每一段平时剪得出的人。同一本书每次剪出来的都一样，变了就是改动带来的
 * change 回第 2 课改哪一页、改成什么；acts 是改的字里看得见的动作，改完再拍一定要演出来。
 *        「来客」是书里没有的一种小动物，改的时候才来：没有插画的书，他也得上台
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './kit.mjs';

export const BOOKS = {
  /** 当场请 AI 写一本。没有插画，第 3 课请纸偶来演 */
  word: {
    name: '现写',
    hero: '团团',
    answers: ['喵喵', '9岁', '小兔子团团捡到一颗会发光的种子，和好朋友小刺猬阿球一起把它种在山坡上。他们每天浇水、唱歌，最后种子长成了一棵挂满星星的树。'],
    change: { page: 7, text: '夜里刮起了大风，团团跑过去紧紧抱住小芽，阿球撑开雨伞挡在前面。一只来客也赶来帮忙。', acts: ['跑'] },
  },
  /** 两本带插画的样书：第 3 课要先把角色从画上剪下来 */
  dragon: {
    name: '小龙',
    hero: '小龙宝宝',
    file: '03_样片与绘本/小龙宝宝的花丛午睡/绘本源/小龙宝宝的花丛午睡-完整绘本.html',
    characters: [
      { name: '小龙宝宝', role: '主角', appearance: '圆滚滚的绿色小龙，橙色小角，淡青色透明小翅膀，尾巴尖有一团白绒球', outfit: '红色围巾，上面有一朵小白花', traits: '好奇、勇敢' },
      { name: '豆豆', role: '好朋友', appearance: '胖乎乎的小蜜蜂，黄黑条纹', outfit: '背着一罐花蜜', traits: '爱打瞌睡' },
      { name: '蒲公英婆婆', role: '指路人', appearance: '白色蒲公英绒球脸，戴小眼镜', outfit: '绿色叶子', traits: '和蔼' },
    ],
    cut: [['小龙宝宝'], ['小龙宝宝', '蒲公英婆婆'], ['小龙宝宝', '豆豆'], ['小龙宝宝', '豆豆'], ['小龙宝宝', '豆豆']],
    /* 第 5 页在第 3 段，正好是前面说过话的那一段：以前的话要先收起来，不能照旧话演 */
    change: { page: 5, text: '花丛到了！小蜜蜂豆豆从花里飞出来，围着我转了三圈，然后落在我的鼻子上。', acts: ['飞', '转'] },
  },
  moon: {
    name: '小老虎',
    hero: '阿寅',
    file: '03_样片与绘本/小老虎的纸月亮/小老虎的纸月亮-完整绘本.html',
    characters: [
      { name: '阿寅', role: '主角', appearance: '橙色小老虎，黑色条纹，大嘴巴', outfit: '红色星星围巾', traits: '贪吃' },
      { name: '米粒', role: '好朋友', appearance: '白色小猫，粉色耳朵', outfit: '蓝色背带裤，挎着装彩纸和剪刀的小包', traits: '心灵手巧' },
    ],
    cut: [['阿寅'], ['阿寅'], ['阿寅', '米粒'], ['阿寅', '米粒'], ['阿寅', '米粒']],
    change: { page: 7, text: '米粒剪了一轮圆圆的纸月亮，阿寅高兴地跳起来，伸手去抱月亮。', acts: ['跳'] },
  },
};

/** 自己出一个故事：主角是谁，等书写出来才知道 */
export const storyBook = (story, n) => ({
  name: `自选${n}`,
  answers: ['喵喵', '9岁', story],
  change: { page: 7, text: '忽然下起了大雨，主角跑到大树下面，高兴地转了一圈。一只来客撑着伞走过来。', acts: ['跑', '转'] },
});

/** 书里还没有的一种小动物 */
export function guestFor({ characters, pages }) {
  const told = [...characters.map(({ name, appearance }) => name + appearance), ...pages.map(({ text }) => text)].join('\n');
  return ['小猫', '小鸭子', '小狗', '小猴子', '小熊', '小猪'].find((name) => !told.includes(name[1]));
}

/** 把一本完整绘本的网页，还原成第 2 课画齐插画以后存下来的样子 */
export function draftOf(id) {
  const { file, characters } = BOOKS[id];
  const html = readFileSync(path.join(ROOT, file), 'utf8');
  const [, title] = /<h1>([^<]+)<\/h1>/.exec(html);
  const picture = (alt) => ({ dataUri: new RegExp(`src="(data:image/[a-z]+;base64,[^"]+)" alt="${alt}`).exec(html)[1], hash: 'x', mimeType: 'image/png' });
  const page = /<article class="page story panel" data-kind="page" data-page-number="(\d+)" aria-label="([^"]*)">[\s\S]*?<img class="art"[^>]*src="(data:image[^"]+)"[\s\S]*?<div class="copy">([\s\S]*?)<\/div>/g;
  const now = new Date().toISOString();
  return {
    id: `pb_loop_${id}`,
    sourceArtifactId: `pb_art_loop_${id}`,
    version: 1,
    title,
    authorNickname: '喵喵',
    style: 'warm-handpainted',
    styleLabel: '温暖手绘童话风',
    mode: 'quick',
    synopsis: '一个关于朋友的故事。',
    backCoverNote: '勇敢飞出去，世界会对你笑。',
    characters,
    pages: [...html.matchAll(page)].map(([, number, scene, uri, copy]) => ({
      pageNumber: Number(number),
      sceneTitle: scene,
      text: copy.replace(/<\/p><p>/g, '\n').replace(/<[^>]+>/g, ''),
      visualDescription: `${scene}的画面`,
      imageDataUri: uri,
      imageStatus: 'ready',
    })),
    input: { nickname: '喵喵', storyIdea: title, mode: 'quick', pageCount: 10, style: 'warm-handpainted' },
    prompt: '',
    createdAt: now,
    updatedAt: now,
    isPlaceholderArt: false,
    coverImage: picture(`《${title}》封面插画`),
    backCoverImage: picture(`《${title}》封底插画`),
    imageGenerationState: 'complete',
  };
}

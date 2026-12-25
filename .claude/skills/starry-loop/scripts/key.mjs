/**
 * Key 通不通。只说「有没有、一样不一样、网址那头怎么回的」，从来不打印 Key 本身。
 * 小蓝的后台先看这个终端的环境变量，再看 starry-frontend/.env.local；电脑上只设了 Key、没设网址的，用文件里那一套。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { APP, readLog, use } from './kit.mjs';

const KEY = 'DEEPSEEK_API_KEY';
const URL = 'DEEPSEEK_BASE_URL';

/** Windows 上给整个用户、整台电脑设的环境变量：现在这个终端可能是改之前打开的，看不到新的 */
function saved(scope) {
  if (process.platform !== 'win32') return '';
  try {
    return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::Out.Write([Environment]::GetEnvironmentVariable('${KEY}','${scope}'))`], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/** 趁后台还没把 .env.local 读进环境变量，先看清楚各处放了什么 */
export async function whereKeyIs() {
  const { parseEnvFile } = await use(path.join(APP, 'scripts/deepseek-html-utils.mjs'));
  const file = path.join(APP, '.env.local');
  const inFile = existsSync(file) ? parseEnvFile(readFileSync(file, 'utf8')) : {};
  const mine = inFile[KEY]?.trim();
  const tell = (value) => (!value ? '没有' : !mine ? '有' : value.trim() === mine ? '有，和文件里一样' : '有，和文件里不一样');
  const [here, hereUrl] = [process.env[KEY], process.env[URL]];
  const used = here && (hereUrl || !(mine && inFile[URL])) ? '这个终端的环境变量' : mine ? '.env.local' : '哪儿都没有';
  const places = { user: tell(saved('User')), machine: tell(saved('Machine')) };
  return {
    used,
    noUrl: !(used === '.env.local' ? inFile[URL] : hereUrl || inFile[URL]),
    spare: used !== '.env.local' && Boolean(mine) && here.trim() !== mine,
    /** 用户说「换了 Key」，对一下这个时间就知道换的是不是这一份 */
    since: used === '.env.local' ? new Date(statSync(file).mtime).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '',
    other: [here && tell(here), places.user, places.machine].some((text) => text?.endsWith('不一样')),
    inFile: `Key ${mine ? '有' : '没有'}，网址${inFile[URL] ? '有' : '没有'}`,
    here: `Key ${tell(here)}，网址${hereUrl ? '有' : '没有'}`,
    ...places,
  };
}

const WHY = {
  401: '网址那头不认这个 Key。请用户核对：Key 复制全了没有、是不是这个网址发的。换过以后要重开后台。',
  403: '网址那头不让这个 Key 用。请用户核对：Key 是不是这个网址发的、有没有开通这个模型。',
  usedUp: 'Key 是对的，是它的用量到上限了，或者账上没钱了。请用户等恢复、充值，或者换一个 Key。代码没坏，不用去改。',
  404: '网址或模型名不对。看 .env.local 里的 DEEPSEEK_BASE_URL、DEEPSEEK_MODEL。',
  429: 'Key 是对的，用得太快了。等一会儿再试。',
};

/** 请 AI 写一小段剧本，真的通不通一试便知。健康检查里的 configured 只说明「填了」，不说明「能用」 */
export async function tryKey({ port, logDir }) {
  const began = Date.now();
  const job = {
    schema: 'starry-animation-film-job/v1', requestId: 'req_loop_key', sessionId: 'sess_loop_key', targetVersion: 1, targetTotalSeconds: 30, originalBook: { picturebookId: 'key', title: '小熊去散步' },
    segments: [{ order: 1, segmentId: 'seg1', title: '出门', pageNumbers: [1], approxSec: 6, source: 'student', studentIdea: '小熊先跳一下，再慢慢走到右边', sourceText: '小熊推开门，走进了阳光里。', cast: [{ id: 'bear', name: '小熊', kind: 'character', aliases: [] }] }],
  };
  const reply = await fetch(`http://127.0.0.1:${port}/api/animation/film-jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job }) });
  const { ok, error } = await reply.json();
  const seconds = ((Date.now() - began) / 1000).toFixed(1);
  const last = readLog(logDir).at(-1);
  const { USED_UP_MESSAGE } = await use(path.join(APP, 'scripts/deepseek-test-server.mjs'));
  if (ok) return { ok, text: `通了，写一小段用了 ${seconds} 秒（模型 ${last?.model ?? '没记下来'}）` };
  return { ok: false, text: `没通，${seconds} 秒。学生会看到：「${error}」\n   ${WHY[error === USED_UP_MESSAGE ? 'usedUp' : last?.upstreamStatus] ?? (last?.upstreamStatus ? `网址那头回的是 ${last.upstreamStatus}。` : '根本没连上那个网址：网断了，或者网址填错了。')}` };
}

/** 试一次通不通。通了就一句话；没通，或者专门来查 Key 的（all），再把各处放了什么都摆出来 */
export async function checkKey(where, proxy, all) {
  const empty = where.used === '哪儿都没有' || where.noUrl;
  const { ok, text } = empty ? { ok: false, text: '不用试，还没填齐。把 starry-frontend/.env.example 复制成 .env.local，请用户填好网址和 Key。' } : await tryKey(proxy);
  const used = where.used === '.env.local' ? `starry-frontend/.env.local（${where.since} 存的）` : where.used;
  console.log(`${ok ? '✓' : '✗'} Key ${text}\n   用的是：${used}${where.used !== '哪儿都没有' && where.noUrl ? '，可是没有网址' : ''}${ok && where.other ? '。电脑上别处还有一个不一样的，没用上，不碍事' : ''}`);
  if (!ok || all) console.log(`   各处放了什么\n     .env.local：${where.inFile}\n     这个终端的环境变量：${where.here}\n     Windows 用户环境变量：Key ${where.user}\n     Windows 系统环境变量：Key ${where.machine}`);
  if (!ok && where.spare) console.log('   现在用的是环境变量里的那一套，.env.local 里的 Key 和它不一样、没有用上。用户刚换的多半是文件里那个：在这个终端里去掉 DEEPSEEK_API_KEY 和 DEEPSEEK_BASE_URL 两个环境变量，再试一次。');
  return ok;
}

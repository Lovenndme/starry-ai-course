// Language Academy: Flying-Flower Poetry Duel & Poetry Solitaire powered by 7,445-line MIT classical corpus.
import POEMS from '../data/poems.json';
import { sfx } from '../audio.js';
import { judgePoemWithAI } from '../ai-hook.js';

const KEYWORDS = ['春', '花', '月', '风', '山', '水', '云', '日', '夜', '酒', '雪', '心'];

let indexCache = null;
function getIndex() {
  if (indexCache) return indexCache;
  const lineMap = new Map();
  const byChar = new Map();
  const byStart = new Map();
  for (const raw of POEMS) {
    const entry = { line: raw[0], title: raw[1], author: raw[2], dynasty: raw[3], k12: raw[4] === 1 };
    lineMap.set(entry.line, entry);
    const first = entry.line[0];
    if (!byStart.has(first)) byStart.set(first, []);
    byStart.get(first).push(entry);
    for (const ch of new Set([...entry.line])) {
      if (!byChar.has(ch)) byChar.set(ch, []);
      byChar.get(ch).push(entry);
    }
  }
  const sortK12 = arr => arr.sort((a, b) => (b.k12 ? 1 : 0) - (a.k12 ? 1 : 0));
  for (const arr of byChar.values()) sortK12(arr);
  for (const arr of byStart.values()) sortK12(arr);
  indexCache = { lineMap, byChar, byStart };
  return indexCache;
}

function normalizeSegments(input) {
  return String(input || '')
    .split(/[，。！？；：、\n\r,.;!?]+/)
    .map(s => s.replace(/[^\u4e00-\u9fff]/g, ''))
    .filter(s => s.length >= 3);
}

function highlightChar(line, targetChar, targetPos = -1) {
  const chars = [...line];
  let marked = false;
  return chars.map((ch, idx) => {
    const match = targetPos >= 0 ? idx === targetPos && ch === targetChar : (!marked && ch === targetChar);
    if (match) {
      marked = true;
      return `<mark class="seal-char">${ch}</mark>`;
    }
    return ch;
  }).join('');
}

function maskHint(entry, targetChar, pos = -1) {
  const chars = [...entry.line];
  return chars.map((ch, idx) => {
    if (pos >= 0 ? idx === pos : ch === targetChar) return ch;
    if (idx === 0 || idx === chars.length - 1) return ch;
    return '＿';
  }).join(' ');
}

export function mountLanguageLab(container, host) {
  const idx = getIndex();
  const saved = host.getLabData('language') || { bestFeihua: 0, bestSolitaire: 0 };

  container.innerHTML = `
    <section class="lab language-lab">
      <header class="lab-head language">
        <div class="lab-title">
          <i class="sprite"></i>
          <div>
            <span>语文书院 · 7,445 句唐诗宋词与名句宝库</span>
            <h2 id="panel-title" tabindex="-1">诗词擂台</h2>
          </div>
        </div>
        <div class="seg" role="tablist" aria-label="语文书院模式">
          <button type="button" role="tab" data-mode="feihua" aria-selected="true">飞花令对战</button>
          <button type="button" role="tab" data-mode="solitaire" aria-selected="false">诗词接龙</button>
        </div>
      </header>

      <div class="lab-strip ln-feihua-bar">
        <div class="kw-group" role="group" aria-label="选择令字">
          <span class="strip-label">令字</span>
          ${KEYWORDS.map(ch => `<button type="button" class="chip kw-chip" data-kw="${ch}" aria-pressed="${ch === '月'}">${ch}</button>`).join('')}
        </div>
        <div class="ln-rules">
          <label class="mini-check" title="第 1 句令字在第 1 字，第 2 句在第 2 字，依次递进！">
            <input type="checkbox" class="ln-strict">递进令（高手）
          </label>
          <button type="button" class="lab-btn ln-restart">重开一局</button>
        </div>
      </div>

      <div class="lab-strip ln-solitaire-bar" hidden>
        <div class="sol-info">
          <span class="strip-label">接龙规则</span>
          <span>以上一句的<b>尾字</b>作为下一句的<b>首字</b>，轮流与小蓝对诗！</span>
        </div>
        <button type="button" class="lab-btn ln-restart-sol">换句开局</button>
      </div>

      <div class="ln-arena">
        <div class="ln-scroll-col">
          <div class="ln-banner">
            <div class="ln-target-box">
              <span class="ln-target-seal">月</span>
              <div>
                <b class="ln-target-title">飞花令 · 令字「月」</b>
                <small class="ln-target-sub">诗库收录 235 句 · 连对 3 句即可点亮「拾诗人」徽章</small>
              </div>
            </div>
            <div class="ln-score-pill">
              <span>本局连对 <b class="ln-streak">0</b></span>
              <span>最高 <b class="ln-best">${saved.bestFeihua || 0}</b></span>
              <span class="ln-timer-wrap">倒计时 <b class="ln-timer">45s</b></span>
            </div>
          </div>

          <div class="ln-feed" role="log" aria-live="polite"></div>

          <div class="ln-hint-bar" hidden></div>

          <form class="ln-form">
            <input type="text" class="ln-input" maxlength="28" placeholder="输入一句含「月」的古诗词，例如：床前明月光" autocomplete="off">
            <button type="submit" class="lab-btn primary ln-submit">出句</button>
            <button type="button" class="lab-btn ln-clue-btn">求锦囊 (3)</button>
          </form>
          <div class="ln-feedback" role="status"></div>
        </div>

        <aside class="ln-side" aria-label="对弈说明">
          <div class="ln-xiaolan-card">
            <img src="${host.guideImage}" alt="小蓝">
            <div>
              <b>对手：小蓝诗童</b>
              <p class="ln-xiaolan-say">我先抛砖引玉，看看你能接上几回合！</p>
            </div>
          </div>
          <div class="ln-tips-card">
            <h4>擂台小贴士</h4>
            <ul>
              <li>支持直接打一整联，系统自动识别含令字或匹配首字的那一句。</li>
              <li>不区分标点和空格，已说过的诗句不能重复使用。</li>
              <li>卡壳了可以点「求锦囊」，查看残句线索或一键填入学习新诗！</li>
              <li>接龙模式里把小蓝逼到无诗可接，可以直接获胜！</li>
            </ul>
          </div>
          <div class="ln-used-card">
            <h4>本局诗签 (<em class="ln-used-count">0</em>)</h4>
            <div class="ln-used-list"></div>
          </div>
        </aside>
      </div>
    </section>
  `;

  const $ = sel => container.querySelector(sel);
  const $$ = sel => [...container.querySelectorAll(sel)];

  const state = {
    mode: 'feihua',
    keyword: '月',
    strict: false,
    used: new Set(),
    streak: 0,
    roundPos: 0, // 0..4 when strict mode enabled
    solTargetChar: '',
    cluesLeft: 3,
    secondsLeft: 45,
    timerId: 0,
    over: false,
    lastClueEntry: null,
    destroyed: false
  };

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = 0;
    }
  }

  function startTimer() {
    stopTimer();
    state.secondsLeft = 45;
    updateTimerUI();
    state.timerId = setInterval(() => {
      if (state.destroyed || state.over) { stopTimer(); return; }
      state.secondsLeft--;
      updateTimerUI();
      if (state.secondsLeft <= 0) {
        stopTimer();
        state.over = true;
        sfx.wrong();
        $('.ln-xiaolan-say').textContent = `时间到啦！这一局你连对了 ${state.streak} 句，点「重开一局」再来切磋！`;
        $('.ln-feedback').textContent = '倒计时结束，可以点右上角「重开一局」继续挑战！';
        $('.ln-submit').disabled = true;
      }
    }, 1000);
  }

  function updateTimerUI() {
    const el = $('.ln-timer');
    el.textContent = `${state.secondsLeft}s`;
    el.classList.toggle('is-urgent', state.secondsLeft <= 10);
  }

  function appendTurn(who, entry, char, pos = -1) {
    const feed = $('.ln-feed');
    const row = document.createElement('div');
    row.className = `ln-turn is-${who}`;
    const meta = entry.author ? `${entry.dynasty} · ${entry.author}《${entry.title}》` : entry.title || '古诗词';
    row.innerHTML = `
      <span class="ln-who">${who === 'bot' ? '小蓝' : host.getName()}</span>
      <div class="ln-bubble">
        <p class="ln-verse">${highlightChar(entry.line, char, pos)}</p>
        <small>${meta}</small>
      </div>
    `;
    feed.appendChild(row);
    feed.scrollTop = feed.scrollHeight;

    state.used.add(entry.line);
    $('.ln-used-count').textContent = state.used.size;
    const chip = document.createElement('span');
    chip.className = 'used-poem-chip';
    chip.textContent = entry.line;
    $('.ln-used-list').prepend(chip);
  }

  function pickBotFeihua(pos = -1) {
    const pool = (idx.byChar.get(state.keyword) || []).filter(e => {
      if (state.used.has(e.line)) return false;
      if (pos >= 0) return [...e.line][pos] === state.keyword;
      return true;
    });
    if (!pool.length) return null;
    // Prefer K12 verses among top candidates for educational familiarity
    const top = pool.slice(0, Math.min(pool.length, 14));
    return top[Math.floor(Math.random() * top.length)];
  }

  function pickBotSolitaire(startChar) {
    const pool = (idx.byStart.get(startChar) || []).filter(e => !state.used.has(e.line));
    if (!pool.length) return null;
    // Prefer lines whose ending char gives player >= 5 valid follow-ups!
    const rich = pool.filter(e => {
      const end = e.line[e.line.length - 1];
      const next = (idx.byStart.get(end) || []).filter(n => !state.used.has(n.line) && n.line !== e.line);
      return next.length >= 4;
    });
    const list = rich.length ? rich : pool;
    const top = list.slice(0, Math.min(list.length, 12));
    return top[Math.floor(Math.random() * top.length)];
  }

  function updateHeader() {
    $('.ln-streak').textContent = state.streak;
    $('.ln-best').textContent = state.mode === 'feihua' ? (saved.bestFeihua || 0) : (saved.bestSolitaire || 0);
    $('.ln-clue-btn').textContent = `求锦囊 (${state.cluesLeft})`;
    $('.ln-clue-btn').disabled = state.cluesLeft <= 0 || state.over;

    if (state.mode === 'feihua') {
      const total = (idx.byChar.get(state.keyword) || []).length;
      $('.ln-target-seal').textContent = state.keyword;
      const posNote = state.strict ? ` · 需在第 ${state.roundPos + 1} 字` : '';
      $('.ln-target-title').textContent = `飞花令 · 令字「${state.keyword}」${posNote}`;
      $('.ln-target-sub').textContent = `诗库收录 ${total} 句 · 连对 3 句点亮「拾诗人」徽章`;
      $('.ln-input').placeholder = state.strict
        ? `输入第 ${state.roundPos + 1} 个字是「${state.keyword}」的古诗词`
        : `输入一句含「${state.keyword}」的古诗词，回车出句`;
    } else {
      const total = (idx.byStart.get(state.solTargetChar) || []).filter(e => !state.used.has(e.line)).length;
      $('.ln-target-seal').textContent = state.solTargetChar;
      $('.ln-target-title').textContent = `诗词接龙 · 请接「${state.solTargetChar}」字开头`;
      $('.ln-target-sub').textContent = `诗库余 ${total} 句可接 · 连对 3 句点亮「拾诗人」徽章`;
      $('.ln-input').placeholder = `输入以「${state.solTargetChar}」字开头的古诗词，回车出句`;
    }
  }

  function startFeihua() {
    state.used.clear();
    state.streak = 0;
    state.roundPos = 0;
    state.cluesLeft = 3;
    state.over = false;
    state.lastClueEntry = null;
    $('.ln-feed').innerHTML = '';
    $('.ln-used-list').innerHTML = '';
    $('.ln-hint-bar').hidden = true;
    $('.ln-feedback').textContent = '';
    $('.ln-submit').disabled = false;

    const opener = pickBotFeihua(state.strict ? 0 : -1);
    if (opener) {
      appendTurn('bot', opener, state.keyword, state.strict ? 0 : -1);
      if (state.strict) state.roundPos = 1;
      $('.ln-xiaolan-say').textContent = state.strict
        ? `高手递进令！我第 1 字带「${state.keyword}」，该你出第 2 字带「${state.keyword}」的诗句啦！`
        : `我先出「${opener.line}」！该你接一句含「${state.keyword}」字的诗啦！`;
    }
    updateHeader();
    startTimer();
    if (matchMedia('(pointer:fine)').matches) $('.ln-input').focus({ preventScroll: true });
  }

  function startSolitaire() {
    state.used.clear();
    state.streak = 0;
    state.cluesLeft = 3;
    state.over = false;
    state.lastClueEntry = null;
    $('.ln-feed').innerHTML = '';
    $('.ln-used-list').innerHTML = '';
    $('.ln-hint-bar').hidden = true;
    $('.ln-feedback').textContent = '';
    $('.ln-submit').disabled = false;

    // Pick a famous K12 opener whose ending char has >= 12 follow-ups!
    const starters = POEMS
      .filter(p => p[4] === 1)
      .map(p => ({ line: p[0], title: p[1], author: p[2], dynasty: p[3], k12: true }))
      .filter(e => (idx.byStart.get(e.line[e.line.length - 1]) || []).length >= 10);
    const opener = starters[Math.floor(Math.random() * starters.length)];
    const tail = opener.line[opener.line.length - 1];
    state.solTargetChar = tail;
    appendTurn('bot', opener, tail, opener.line.length - 1);
    $('.ln-xiaolan-say').textContent = `我起句「${opener.line}」！请接一句「${tail}」字开头的古诗！`;
    updateHeader();
    startTimer();
    if (matchMedia('(pointer:fine)').matches) $('.ln-input').focus({ preventScroll: true });
  }

  function recordStreak() {
    state.streak++;
    if (state.mode === 'feihua' && state.streak > (saved.bestFeihua || 0)) {
      saved.bestFeihua = state.streak;
      host.setLabData('language', saved);
    } else if (state.mode === 'solitaire' && state.streak > (saved.bestSolitaire || 0)) {
      saved.bestSolitaire = state.streak;
      host.setLabData('language', saved);
    }
    if (state.streak === 3 && !host.isComplete('language')) {
      host.markComplete('language');
      sfx.win();
      host.celebrate();
      host.notify('连对 3 回合，点亮「拾诗人」徽章！继续冲刺刷新纪录吧！');
    } else {
      sfx.combo(state.streak);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (state.over) return;
    const input = $('.ln-input');
    const segs = normalizeSegments(input.value);
    if (!segs.length) {
      sfx.wrong();
      host.nudge($('.ln-form'));
      $('.ln-feedback').textContent = '先输入一句完整的古诗词（至少 3 个汉字）。';
      return;
    }

    const reqChar = state.mode === 'feihua' ? state.keyword : state.solTargetChar;
    const reqPos = state.mode === 'feihua' ? (state.strict ? state.roundPos : -1) : 0;

    // Look for a segment satisfying rule + in corpus
    let matched = null;
    let ruleMatchText = null;
    let duplicateHit = false;
    for (const seg of segs) {
      const okRule = reqPos >= 0 ? ([...seg][reqPos] === reqChar) : seg.includes(reqChar);
      if (!okRule) continue;
      ruleMatchText = seg;
      if (state.used.has(seg)) { duplicateHit = true; continue; }
      const hit = idx.lineMap.get(seg);
      if (hit) { matched = hit; break; }
    }

    if (!matched && duplicateHit) {
      sfx.wrong();
      host.nudge($('.ln-form'));
      $('.ln-feedback').textContent = '这句诗本局已经用过啦，换一句不重复的吧！';
      return;
    }

    if (!matched && !ruleMatchText) {
      sfx.wrong();
      host.nudge($('.ln-form'));
      $('.ln-feedback').textContent = state.mode === 'feihua'
        ? (state.strict ? `这句的第 ${reqPos + 1} 个字不是「${reqChar}」哦！` : `这句里没有包含令字「${reqChar}」哦！`)
        : `这句不是以「${reqChar}」字开头的哦！`;
      return;
    }

    // Optional future AI judge fallback for authentic poems beyond our 7,445-line corpus
    if (!matched && ruleMatchText) {
      const aiVerdict = await judgePoemWithAI({
        mode: state.mode,
        keyword: reqChar,
        position: reqPos,
        input: ruleMatchText,
        used: [...state.used]
      });
      if (aiVerdict?.valid) {
        matched = {
          line: ruleMatchText,
          title: aiVerdict.title || '古诗词',
          author: aiVerdict.author || '',
          dynasty: aiVerdict.dynasty || ''
        };
      }
    }

    if (!matched) {
      sfx.wrong();
      host.nudge($('.ln-form'));
      $('.ln-feedback').textContent = '词库里暂未查到这句原诗（请检查有没有错别字），也可以点「求锦囊」看灵感！';
      return;
    }

    // Player turn succeeded!
    input.value = '';
    $('.ln-hint-bar').hidden = true;
    $('.ln-feedback').textContent = '';
    appendTurn('user', matched, reqChar, reqPos);
    recordStreak();

    // Bot reply
    if (state.mode === 'feihua') {
      if (state.strict) state.roundPos = (state.roundPos + 1) % 5;
      const botPos = state.strict ? state.roundPos : -1;
      const reply = pickBotFeihua(botPos);
      if (!reply) {
        state.over = true;
        stopTimer();
        sfx.win();
        host.celebrate();
        host.markComplete('language');
        $('.ln-xiaolan-say').textContent = '甘拜下风！你把我的诗库都对空啦，真乃大诗人！';
        $('.ln-submit').disabled = true;
        updateHeader();
        return;
      }
      appendTurn('bot', reply, state.keyword, botPos);
      if (state.strict) state.roundPos = (state.roundPos + 1) % 5;
      $('.ln-xiaolan-say').textContent = state.strict
        ? `好句！我对「${reply.line}」，下一句令字「${state.keyword}」需在第 ${state.roundPos + 1} 字！`
        : `好句！我对「${reply.line}」，继续接招吧！`;
    } else {
      const playerTail = matched.line[matched.line.length - 1];
      const reply = pickBotSolitaire(playerTail);
      if (!reply) {
        state.over = true;
        stopTimer();
        sfx.win();
        host.celebrate();
        host.markComplete('language');
        $('.ln-xiaolan-say').textContent = `啊呀，「${playerTail}」字开头的诗我一时想不出来了，你把我将军了！`;
        $('.ln-feedback').textContent = `恭喜！你用「${playerTail}」字难倒了小蓝，本局大获全胜！`;
        $('.ln-submit').disabled = true;
        updateHeader();
        return;
      }
      appendTurn('bot', reply, playerTail, 0);
      const nextTail = reply.line[reply.line.length - 1];
      state.solTargetChar = nextTail;
      $('.ln-xiaolan-say').textContent = `妙接！我对「${reply.line}」，现在请接「${nextTail}」字开头！`;
    }

    updateHeader();
    startTimer();
  }

  // Clue helper: offers masked hint + 1-click fill so kids learn new poems
  $('.ln-clue-btn').onclick = () => {
    if (state.cluesLeft <= 0 || state.over) return;
    let candidate = null;
    if (state.mode === 'feihua') {
      candidate = pickBotFeihua(state.strict ? state.roundPos : -1);
    } else {
      candidate = pickBotSolitaire(state.solTargetChar);
    }
    if (!candidate) {
      $('.ln-feedback').textContent = '当前条件下诗库里已没有更多提示诗句了，换个令字再玩吧！';
      return;
    }
    state.cluesLeft--;
    state.lastClueEntry = candidate;
    sfx.pop(600);
    const reqChar = state.mode === 'feihua' ? state.keyword : state.solTargetChar;
    const reqPos = state.mode === 'feihua' ? (state.strict ? state.roundPos : -1) : 0;
    const masked = maskHint(candidate, reqChar, reqPos);
    const hintBar = $('.ln-hint-bar');
    hintBar.innerHTML = `
      <span>💡 锦囊线索：<b>${masked}</b>（${candidate.dynasty} · ${candidate.author}《${candidate.title}》）</span>
      <button type="button" class="chip ln-fill-clue">填入这句学习</button>
    `;
    hintBar.hidden = false;
    $('.ln-fill-clue').onclick = () => {
      $('.ln-input').value = candidate.line;
      $('.ln-input').focus();
      sfx.click();
    };
    updateHeader();
  };

  $('.ln-form').onsubmit = handleSubmit;

  for (const tab of $$('[data-mode]')) {
    tab.onclick = () => {
      sfx.click();
      state.mode = tab.dataset.mode;
      for (const t of $$('[data-mode]')) t.setAttribute('aria-selected', String(t.dataset.mode === state.mode));
      $('.ln-feihua-bar').hidden = state.mode !== 'feihua';
      $('.ln-solitaire-bar').hidden = state.mode !== 'solitaire';
      if (state.mode === 'feihua') startFeihua();
      else startSolitaire();
    };
  }
  for (const btn of $$('.kw-chip')) {
    btn.onclick = () => {
      sfx.click();
      state.keyword = btn.dataset.kw;
      for (const b of $$('.kw-chip')) b.setAttribute('aria-pressed', String(b.dataset.kw === state.keyword));
      startFeihua();
    };
  }
  $('.ln-strict').onchange = e => {
    state.strict = e.target.checked;
    sfx.click();
    startFeihua();
  };
  $('.ln-restart').onclick = () => { sfx.click(); startFeihua(); };
  $('.ln-restart-sol').onclick = () => { sfx.click(); startSolitaire(); };

  startFeihua();

  return () => {
    state.destroyed = true;
    stopTimer();
  };
}

// Shared immersive external simulation workbench shell (PhET zh_CN + NOBOOK Open Platform slot + offline fallback).
import { sfx } from '../audio.js';
import {
  LAB_CATALOG,
  getActiveProviderMeta,
  readNobookOverrides,
  resolveExperimentUrl,
  saveNobookOverrides
} from '../lab-provider.js';

export function mountExternalLabShell(container, host, options) {
  const { subject, badgeName, title, subtitle, extraTab, mountFallback } = options;
  const items = LAB_CATALOG[subject];
  const saved = host.getLabData(subject) || { tried: [] };
  const tried = new Set(saved.tried || []);

  let activeTab = 'sim'; // 'sim' | 'fallback' | 'extra'
  let activeExp = items[0];
  let fallbackCleanup = null;
  let loadTimer = 0;
  let badgeTimer = 0;
  let destroyed = false;
  let loadStartedAt = 0;
  let blockedByHost = false;
  const inEmbeddedPreview = (() => {
    try { return window.self !== window.top; } catch { return true; }
  })();

  const meta = getActiveProviderMeta(subject);

  container.innerHTML = `
    <section class="lab external-lab ${subject}-lab">
      <header class="lab-head ${subject}">
        <div class="lab-title">
          <i class="sprite"></i>
          <div>
            <span>${subtitle}</span>
            <h2 id="panel-title" tabindex="-1">${title}</h2>
          </div>
        </div>
        <div class="seg" role="tablist" aria-label="${title}视图">
          <button type="button" role="tab" data-view="sim" aria-selected="true">🔬 仿真实验台</button>
          ${extraTab ? `<button type="button" role="tab" data-view="extra" aria-selected="false">${extraTab.label}</button>` : ''}
          <button type="button" role="tab" data-view="fallback" aria-selected="false">离线轻量台</button>
        </div>
      </header>

      <div class="ext-view ext-view-sim">
        <div class="wb-strip ext-strip">
          <div class="preset-group ext-exp-tabs" role="tablist" aria-label="选择仿真实验">
            ${items.map((it, i) => `
              <button type="button" class="chip ext-exp-btn${tried.has(it.id) ? ' is-tried' : ''}" data-exp="${it.id}" aria-pressed="${i === 0}">${it.short}</button>
            `).join('')}
          </div>
          <div class="ctrl-group">
            <button type="button" class="lab-btn ext-nobook-btn" title="配置 NOBOOK 开放平台免密嵌入地址">NOBOOK 接入</button>
            <button type="button" class="lab-btn ext-full-btn">全屏实验</button>
            <button type="button" class="lab-btn primary ext-complete-btn">${host.isComplete(subject) ? '✓ 已获徽章' : '完成实验领徽章'}</button>
          </div>
        </div>

        ${inEmbeddedPreview ? `
        <div class="ext-preview-tip">
          <span>💡 检测到当前为内置预览窗口，可能会拦截外部仿真导致画面黑屏。建议用 <b>Chrome / Edge 浏览器</b>打开本文件体验完整 PhET 实验室，或</span>
          <button type="button" class="lab-btn ext-tip-offline">直接玩本地离线台</button>
        </div>` : ''}

        <div class="ext-nobook-drawer" hidden>
          <div class="nobook-card">
            <div class="nobook-card-head">
              <b>接入 NOBOOK 开放平台（open.nobook.com）</b>
              <button type="button" class="lab-btn ext-nobook-close">收起</button>
            </div>
            <p>支持两种方式直接把原版 NOBOOK 实验台嵌进本页面：① 后端通过 <code>window.__STARRY_LAB_PROVIDER__</code> 传入开放平台免密签名接口；② 或在下方粘贴你的 NOBOOK 机构嵌入 URL 立即在本机预览。留空则默认使用 PhET 简体中文官方仿真。</p>
            <form class="nobook-form">
              <input type="url" class="nobook-url-input" placeholder="粘贴 NOBOOK 嵌入链接（https://...），留空恢复 PhET 中文版">
              <button type="submit" class="lab-btn primary">保存并加载</button>
              <button type="button" class="lab-btn nobook-clear">恢复 PhET</button>
            </form>
          </div>
        </div>

        <div class="ext-stage-wrap">
          <div class="ext-frame-shell">
            <div class="ext-loading" role="status">
              <div class="ext-spinner" aria-hidden="true"></div>
              <b class="ext-loading-title">正在载入 ${activeExp.title}…</b>
              <small class="ext-loading-sub">${meta.label} · 首次加载可能需要几秒，请稍候</small>
              <div class="ext-loading-actions">
                <button type="button" class="lab-btn primary ext-go-offline">改用本地离线台</button>
                <a class="lab-btn ext-open-external" href="#" target="_blank" rel="noopener noreferrer" hidden>在浏览器中打开此实验 ↗</a>
                <button type="button" class="lab-btn ext-dismiss-overlay" hidden>查看底层画面</button>
              </div>
            </div>
            <iframe
              class="ext-iframe"
              title="${activeExp.title}"
              allow="fullscreen"
              allowfullscreen
              referrerpolicy="no-referrer"
            ></iframe>
          </div>
          <div class="ext-caption-bar">
            <span class="ext-exp-desc">${activeExp.desc}</span>
            <a class="ext-open-new" href="#" target="_blank" rel="noopener noreferrer">新窗口打开 ↗</a>
          </div>
        </div>

        <footer class="ext-foot">
          <span class="ext-attr">${meta.attribution}</span>
        </footer>
      </div>

      ${extraTab ? '<div class="ext-view ext-view-extra" hidden></div>' : ''}
      <div class="ext-view ext-view-fallback" hidden></div>
    </section>
  `;

  const $ = s => container.querySelector(s);
  const $$ = s => [...container.querySelectorAll(s)];
  const iframe = $('.ext-iframe');
  const loading = $('.ext-loading');
  const frameShell = $('.ext-frame-shell');

  function updateProviderTexts() {
    const cur = getActiveProviderMeta(subject);
    $('.ext-attr').textContent = cur.attribution;
    $('.ext-loading-sub').textContent = `${cur.label} · 首次加载可能需要几秒，请稍候`;
  }

  function awardBadge(manual = false) {
    const first = host.markComplete(subject);
    $('.ext-complete-btn').textContent = '✓ 已获徽章';
    if (first) {
      sfx.win();
      host.celebrate();
      host.notify(`实验探索完成，点亮「${badgeName}」徽章！`);
    } else if (manual) {
      sfx.pop(660);
      host.notify(`「${badgeName}」徽章已收入囊中，继续探索更多实验吧！`);
    }
  }

  function showBlockedNotice(reason, allowDismiss = false) {
    blockedByHost = true;
    clearTimeout(loadTimer);
    clearTimeout(badgeTimer);
    loading.hidden = false;
    loading.classList.add('is-slow', 'is-offline', 'is-blocked');
    $('.ext-loading-title').textContent = '当前预览窗口拦截了外部仿真页面';
    $('.ext-loading-sub').textContent = reason;
    $('.ext-open-external').hidden = false;
    $('.ext-dismiss-overlay').hidden = !allowDismiss;
  }

  function onCspViolation(e) {
    if (destroyed) return;
    const dir = String(e.effectiveDirective || e.violatedDirective || '');
    if (/^(frame-src|child-src|default-src)/.test(dir)) {
      showBlockedNotice(
        '客户端或编辑器内置预览的安全策略拦截了外部仿真（PhET / NOBOOK）。请用 Chrome / Edge 浏览器打开本 HTML 文件，或直接点下方切换内置本地离线实验台。'
      );
    }
  }
  document.addEventListener('securitypolicyviolation', onCspViolation);

  async function loadExperiment(item) {
    activeExp = item;
    blockedByHost = false;
    clearTimeout(loadTimer);
    clearTimeout(badgeTimer);
    for (const btn of $$('.ext-exp-btn')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.exp === item.id));
    }
    $('.ext-exp-desc').textContent = item.desc;
    $('.ext-loading-title').textContent = `正在载入 ${item.title}…`;
    updateProviderTexts();
    loading.hidden = false;
    loading.classList.remove('is-slow', 'is-offline', 'is-blocked');
    $('.ext-open-external').hidden = true;
    $('.ext-dismiss-overlay').hidden = true;

    // Immediately detect offline browser state
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      $('.ext-loading-title').textContent = '当前处于离线模式，无法加载在线仿真引擎';
      $('.ext-loading-sub').textContent = '你可以点击下方按钮直接进入内置的本地离线实验台继续体验。';
      loading.classList.add('is-slow', 'is-offline');
      return;
    }

    try {
      const { url } = await resolveExperimentUrl(subject, item);
      if (destroyed) return;
      loadStartedAt = performance.now();
      iframe.title = item.title;
      iframe.src = url;
      $('.ext-open-new').href = url;
      $('.ext-open-external').href = url;

      loadTimer = setTimeout(() => {
        if (!loading.hidden && !destroyed && !blockedByHost) {
          loading.classList.add('is-slow');
          $('.ext-loading-sub').textContent = '外部仿真资源体积较大或网络较慢，可继续等待，或先切到本地离线台体验。';
        }
      }, 9000);
    } catch {
      $('.ext-loading-title').textContent = '实验地址解析失败';
      loading.classList.add('is-slow', 'is-offline');
    }
  }

  iframe.addEventListener('load', () => {
    if (destroyed || !iframe.getAttribute('src') || iframe.getAttribute('src') === 'about:blank') return;
    clearTimeout(loadTimer);
    if (blockedByHost) return;

    // Check if the host environment blocked navigation to about:blank / empty same-origin doc
    let emptyOrBlank = false;
    try {
      const doc = iframe.contentDocument;
      if (doc && (!doc.URL || doc.URL.startsWith('about:') || (doc.body && doc.body.childElementCount === 0 && !doc.body.textContent.trim()))) {
        emptyOrBlank = true;
      }
    } catch {
      // SecurityError confirms cross-origin document loaded
    }

    const elapsed = performance.now() - loadStartedAt;
    if (emptyOrBlank) {
      showBlockedNotice(
        '内置预览阻止了外部仿真加载（页面为空白）。请右键用 Chrome / Edge 浏览器打开本 HTML 文件体验完整 PhET 实验室，或先玩内置本地离线台。'
      );
      return;
    }
    if (inEmbeddedPreview && elapsed < 120) {
      showBlockedNotice(
        '内置预览似乎快速拦截了外部仿真请求（极易显示黑屏）。建议用 Chrome / Edge 浏览器直接打开本文件，或点下方体验本地离线实验台。',
        true
      );
      return;
    }

    loading.hidden = true;
    tried.add(activeExp.id);
    const activeBtn = $(`.ext-exp-btn[data-exp="${activeExp.id}"]`);
    if (activeBtn) activeBtn.classList.add('is-tried');
    host.setLabData(subject, { tried: [...tried] });

    // Exploring 2 different experiments automatically unlocks the subject badge!
    if (tried.size >= 2 && !host.isComplete(subject)) {
      badgeTimer = setTimeout(() => { if (!destroyed) awardBadge(false); }, 1800);
    }
  });

  function switchView(view) {
    activeTab = view;
    for (const t of $$('[data-view]')) t.setAttribute('aria-selected', String(t.dataset.view === view));
    $('.ext-view-sim').hidden = view !== 'sim';
    if ($('.ext-view-extra')) $('.ext-view-extra').hidden = view !== 'extra';
    $('.ext-view-fallback').hidden = view !== 'fallback';

    if (view === 'extra' && extraTab && !$('.ext-view-extra').dataset.mounted) {
      $('.ext-view-extra').dataset.mounted = '1';
      extraTab.mount($('.ext-view-extra'), host);
    }
    if (view === 'fallback' && !fallbackCleanup) {
      fallbackCleanup = mountFallback($('.ext-view-fallback'), host);
    }
  }

  // Wire controls
  for (const t of $$('[data-view]')) {
    t.onclick = () => { sfx.click(); switchView(t.dataset.view); };
  }
  for (const btn of $$('.ext-exp-btn')) {
    btn.onclick = () => {
      sfx.click();
      const target = items.find(i => i.id === btn.dataset.exp);
      if (target) loadExperiment(target);
    };
  }
  $('.ext-go-offline').onclick = () => { sfx.click(); switchView('fallback'); };
  if ($('.ext-tip-offline')) $('.ext-tip-offline').onclick = () => { sfx.click(); switchView('fallback'); };
  $('.ext-dismiss-overlay').onclick = () => { sfx.click(); loading.hidden = true; };
  $('.ext-complete-btn').onclick = () => awardBadge(true);
  $('.ext-full-btn').onclick = async () => {
    sfx.click();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frameShell.requestFullscreen();
    } catch {
      host.notify('当前浏览器窗口不支持全屏，可点右下角「新窗口打开」全屏体验');
    }
  };

  // NOBOOK Open Platform config drawer
  const drawer = $('.ext-nobook-drawer');
  const urlInput = $('.nobook-url-input');
  $('.ext-nobook-btn').onclick = () => {
    sfx.click();
    const ov = readNobookOverrides();
    urlInput.value = subject === 'physics' ? ov.physicsUrl : ov.chemistryUrl;
    drawer.hidden = !drawer.hidden;
  };
  $('.ext-nobook-close').onclick = () => { sfx.click(); drawer.hidden = true; };
  $('.nobook-form').onsubmit = e => {
    e.preventDefault();
    const ov = readNobookOverrides();
    if (subject === 'physics') ov.physicsUrl = urlInput.value.trim();
    else ov.chemistryUrl = urlInput.value.trim();
    saveNobookOverrides(ov);
    drawer.hidden = true;
    sfx.pop(620);
    loadExperiment(activeExp);
    host.notify(urlInput.value.trim() ? '已切换为 NOBOOK / 自定义实验台地址' : '已恢复 PhET 官方简体中文仿真');
  };
  $('.nobook-clear').onclick = () => {
    urlInput.value = '';
    const ov = readNobookOverrides();
    if (subject === 'physics') ov.physicsUrl = '';
    else ov.chemistryUrl = '';
    saveNobookOverrides(ov);
    drawer.hidden = true;
    sfx.click();
    loadExperiment(activeExp);
    host.notify('已恢复 PhET 官方简体中文仿真');
  };

  loadExperiment(items[0]);

  return () => {
    destroyed = true;
    clearTimeout(loadTimer);
    clearTimeout(badgeTimer);
    document.removeEventListener('securitypolicyviolation', onCspViolation);
    if (fallbackCleanup) fallbackCleanup();
    iframe.src = 'about:blank';
  };
}

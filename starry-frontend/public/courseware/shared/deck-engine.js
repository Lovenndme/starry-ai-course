/* Starry Interactive Deck Engine — Reusable Kernel (IIFE, file:// & HTTP safe)
 * Exports window.StarryDeck = {
 *   StarryDeckEngine,
 *   CategorySortBoard,
 *   ImageVariantLab,
 *   ChatCompareStage,
 *   FlipCardGrid,
 *   showToast
 * }
 */
(function (global) {
  'use strict';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === 'className') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'dataset') {
          Object.keys(v).forEach(function (dk) { node.dataset[dk] = v[dk]; });
        } else if (k.indexOf('on') === 0 && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, '');
        } else {
          node.setAttribute(k, String(v));
        }
      });
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  function isEditableTarget(target) {
    if (!target) return false;
    var tag = target.tagName ? target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  var toastTimer = null;
  function showToast(message, duration) {
    var toast = document.getElementById('sdGlobalToast');
    if (!toast) {
      toast = el('div', { id: 'sdGlobalToast', className: 'sd-toast', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.hidden = true;
    }, duration || 2400);
  }

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  /* Typewriter helper (interrupt-safe, supports managed scheduler & reduced motion) */
  function typewriteText(targetEl, fullText, opts) {
    opts = opts || {};
    var text = String(fullText || '');
    var delay = opts.charDelay === undefined ? 26 : opts.charDelay;
    var schedule = typeof opts.schedule === 'function' ? opts.schedule : function (fn, ms) { return setTimeout(fn, ms); };
    var onDone = typeof opts.onDone === 'function' ? opts.onDone : null;
    var cancelled = false;
    var finished = false;
    var cursor = null;

    if (!targetEl) {
      return { cancel: function () {}, finish: function () {} };
    }

    function finish() {
      if (cancelled || finished) return;
      finished = true;
      targetEl.textContent = text;
      if (cursor && cursor.parentNode) cursor.parentNode.removeChild(cursor);
      if (onDone) onDone();
    }

    function cancel() {
      cancelled = true;
      if (cursor && cursor.parentNode) cursor.parentNode.removeChild(cursor);
    }

    if (prefersReducedMotion() || delay <= 0 || !text.length) {
      finish();
      return { cancel: cancel, finish: finish };
    }

    targetEl.textContent = '';
    cursor = el('span', { className: 'sd-typing-cursor', 'aria-hidden': 'true' });
    var textNode = document.createTextNode('');
    targetEl.appendChild(textNode);
    targetEl.appendChild(cursor);

    var idx = 0;
    function tick() {
      if (cancelled || finished) return;
      idx += 1;
      textNode.nodeValue = text.slice(0, idx);
      if (idx >= text.length) {
        schedule(finish, 180);
      } else {
        schedule(tick, delay);
      }
    }
    schedule(tick, Math.min(delay, 24));
    return { cancel: cancel, finish: finish };
  }

  /* Stagger helper: apply 50-95ms CSS staggered entrance across element list */
  function staggerElements(nodes, opts) {
    opts = opts || {};
    var stepMs = opts.stepMs === undefined ? 75 : opts.stepMs;
    var baseDelay = opts.baseDelay || 0;
    var cls = opts.className || 'sd-stagger-in';
    var arr = Array.prototype.slice.call(nodes || []);
    arr.forEach(function (node, i) {
      if (!node || !node.classList) return;
      node.style.setProperty('--sd-delay', (baseDelay + i * stepMs) + 'ms');
      node.classList.remove(cls);
      // Force reflow only when re-triggering
      if (opts.retrigger) void node.offsetWidth;
      node.classList.add(cls);
    });
  }

  /* =====================================================================
   * 1. StarryDeckEngine — Slide + Step Controller (with managed timers)
   * ===================================================================== */
  function StarryDeckEngine(config) {
    if (global.parent && global.parent !== global) document.body.classList.add('is-embedded');
    this.slides = config.slides || [];
    this.slideEls = Array.prototype.slice.call(document.querySelectorAll('.sd-slide'));
    this.navContainer = config.navContainer || document.getElementById('sdNav');
    this.onStepChange = config.onStepChange || null;
    this.onResetSlide = config.onResetSlide || null;
    this.finishLabel = config.finishLabel || '动手造梦 ›';
    this.finishButtonId = config.finishButtonId || 'enterBuildBtn';
    this.cleanups = [];
    this._managedTimeouts = [];
    this._managedRafs = [];
    this.state = {
      slideIndex: 0,
      stepIndex: 0,
      visitedSlides: [0],
      isTransitioning: false
    };
    this.jumperOpen = false;
    this._bindNav();
    this._bindKeyboard();
    this._applyState(true);
  }

  StarryDeckEngine.prototype.scheduleTimeout = function (fn, delayMs) {
    var self = this;
    var entry = { id: null, done: false };
    entry.id = setTimeout(function () {
      entry.done = true;
      var pos = self._managedTimeouts.indexOf(entry);
      if (pos !== -1) self._managedTimeouts.splice(pos, 1);
      fn();
    }, delayMs);
    this._managedTimeouts.push(entry);
    return entry;
  };

  StarryDeckEngine.prototype.scheduleRaf = function (fn) {
    var self = this;
    var entry = { id: null, isTimeout: false, done: false };
    if (typeof global.requestAnimationFrame === 'function') {
      entry.id = global.requestAnimationFrame(function () {
        entry.done = true;
        var pos = self._managedRafs.indexOf(entry);
        if (pos !== -1) self._managedRafs.splice(pos, 1);
        fn();
      });
    } else {
      entry.isTimeout = true;
      entry.id = setTimeout(function () {
        entry.done = true;
        var pos = self._managedRafs.indexOf(entry);
        if (pos !== -1) self._managedRafs.splice(pos, 1);
        fn();
      }, 16);
    }
    this._managedRafs.push(entry);
    return entry;
  };

  StarryDeckEngine.prototype.clearManagedTimers = function () {
    this._managedTimeouts.forEach(function (entry) {
      if (!entry.done) clearTimeout(entry.id);
    });
    this._managedTimeouts = [];
    this._managedRafs.forEach(function (entry) {
      if (!entry.done) {
        if (entry.isTimeout) clearTimeout(entry.id);
        else if (typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(entry.id);
      }
    });
    this._managedRafs = [];
  };

  StarryDeckEngine.prototype.registerCleanup = function (fn) {
    if (typeof fn === 'function') this.cleanups.push(fn);
  };

  StarryDeckEngine.prototype.runCleanups = function () {
    this.clearManagedTimers();
    this.cleanups.forEach(function (fn) {
      try { fn(); } catch (e) { /* noop */ }
    });
  };

  StarryDeckEngine.prototype._bindNav = function () {
    var self = this;
    var root = this.navContainer;
    if (!root) return;

    this.prevBtn = el('button', {
      type: 'button',
      className: 'sd-nav-btn',
      'aria-label': '上一步 / 上一页',
      text: '‹ 上一页',
      onClick: function () { self.prevStep(); }
    });

    this.stepDotsEl = el('span', { className: 'sd-step-dots', 'aria-hidden': 'true' });
    this.counterTextEl = el('span', { text: '1 / ' + this.slides.length });
    this.counterBtn = el('button', {
      type: 'button',
      className: 'sd-nav-counter',
      'aria-label': '快速跳页',
      title: '点击直达任意页',
      onClick: function (e) {
        e.stopPropagation();
        self.toggleJumper();
      }
    }, [this.counterTextEl, this.stepDotsEl]);

    this.nextBtn = el('button', {
      type: 'button',
      className: 'sd-nav-btn',
      'aria-label': '下一步 / 下一页',
      text: '下一步 ›',
      onClick: function () { self.next(); }
    });

    this.jumperEl = el('div', { className: 'sd-jumper', hidden: true, role: 'menu' });
    this.slides.forEach(function (s, idx) {
      var item = el('button', {
        type: 'button',
        className: 'sd-jumper-item',
        role: 'menuitem',
        dataset: { slideIdx: String(idx) },
        onClick: function () {
          self.closeJumper();
          self.goTo(idx, 0);
        }
      }, [
        el('span', { className: 'sd-jumper-num', text: '第 ' + (idx + 1) + ' 页' }),
        el('span', { className: 'sd-jumper-label', text: s.shortTitle || ('第 ' + (idx + 1) + ' 页') })
      ]);
      self.jumperEl.appendChild(item);
    });

    var pill = el('div', { className: 'sd-nav-pill' }, [
      this.prevBtn,
      el('span', { className: 'sd-nav-sep', 'aria-hidden': 'true' }),
      this.counterBtn,
      el('span', { className: 'sd-nav-sep', 'aria-hidden': 'true' }),
      this.nextBtn,
      this.jumperEl
    ]);
    root.innerHTML = '';
    root.appendChild(pill);

    document.addEventListener('click', function (e) {
      if (self.jumperOpen && !root.contains(e.target)) {
        self.closeJumper();
      }
    });
  };

  StarryDeckEngine.prototype.toggleJumper = function () {
    this.jumperOpen = !this.jumperOpen;
    if (this.jumperEl) this.jumperEl.hidden = !this.jumperOpen;
  };

  StarryDeckEngine.prototype.closeJumper = function () {
    this.jumperOpen = false;
    if (this.jumperEl) this.jumperEl.hidden = true;
  };

  StarryDeckEngine.prototype._bindKeyboard = function () {
    var self = this;
    document.addEventListener('keydown', function (e) {
      if (isEditableTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      var key = e.key;
      if (key === 'ArrowRight' || key === 'PageDown' || key === ' ') {
        e.preventDefault();
        self.closeJumper();
        self.next();
      } else if (key === 'ArrowLeft' || key === 'PageUp') {
        e.preventDefault();
        self.closeJumper();
        self.prevStep();
      } else if (key >= '1' && key <= String(self.slides.length)) {
        e.preventDefault();
        self.closeJumper();
        self.goTo(parseInt(key, 10) - 1, 0);
      } else if (key === 'r' || key === 'R') {
        e.preventDefault();
        self.closeJumper();
        self.resetCurrentSlide();
      } else if (key === 'Escape' && self.jumperOpen) {
        self.closeJumper();
      }
    });
  };

  StarryDeckEngine.prototype.next = function () {
    var s = this.state;
    var slide = this.slides[s.slideIndex];
    if (!slide) return;
    if (s.stepIndex < slide.maxStep) {
      this.goTo(s.slideIndex, s.stepIndex + 1);
    } else if (s.slideIndex < this.slides.length - 1) {
      this.goTo(s.slideIndex + 1, 0);
    } else {
      // On last slide last step, gently focus CTA if defined
      var cta = document.getElementById(this.finishButtonId || 'enterBuildBtn');
      if (cta) cta.focus();
    }
  };

  StarryDeckEngine.prototype.prevStep = function () {
    var s = this.state;
    if (s.stepIndex > 0) {
      this.goTo(s.slideIndex, s.stepIndex - 1);
    } else if (s.slideIndex > 0) {
      var prevSlide = this.slides[s.slideIndex - 1];
      this.goTo(s.slideIndex - 1, prevSlide ? prevSlide.maxStep : 0);
    }
  };

  StarryDeckEngine.prototype.goTo = function (slideIndex, stepIndex) {
    var clampedSlide = Math.max(0, Math.min(this.slides.length - 1, slideIndex));
    var maxStep = this.slides[clampedSlide].maxStep || 0;
    var clampedStep = Math.max(0, Math.min(maxStep, stepIndex || 0));
    var prevSlide = this.state.slideIndex;
    var prevStep = this.state.stepIndex;

    if (prevSlide === clampedSlide && prevStep === clampedStep) return;

    this.runCleanups();
    this.state.slideIndex = clampedSlide;
    this.state.stepIndex = clampedStep;
    if (this.state.visitedSlides.indexOf(clampedSlide) === -1) {
      this.state.visitedSlides.push(clampedSlide);
    }
    this._applyState(false, prevSlide, prevStep);
  };

  StarryDeckEngine.prototype.resetCurrentSlide = function () {
    this.runCleanups();
    var idx = this.state.slideIndex;
    if (this.onResetSlide) this.onResetSlide(idx);
    this.state.stepIndex = 0;
    this._applyState(true);
    showToast('已重置本页互动', 1500);
  };

  StarryDeckEngine.prototype._applyState = function (immediate, prevSlide, prevStep) {
    var self = this;
    var s = this.state;
    var slideDef = this.slides[s.slideIndex] || { maxStep: 0 };

    this.slideEls.forEach(function (node, idx) {
      if (idx === s.slideIndex) {
        node.classList.add('is-active');
        node.hidden = false;
      } else {
        node.classList.remove('is-active');
        node.hidden = true;
      }
    });

    // Update nav pill
    if (this.prevBtn) {
      this.prevBtn.disabled = (s.slideIndex === 0 && s.stepIndex === 0);
    }
    if (this.nextBtn) {
      var isLast = (s.slideIndex === this.slides.length - 1 && s.stepIndex === slideDef.maxStep);
      this.nextBtn.classList.toggle('is-soft-hidden', isLast);
      this.nextBtn.textContent = isLast ? this.finishLabel : '下一步 ›';
    }
    if (this.counterTextEl) {
      this.counterTextEl.textContent = (s.slideIndex + 1) + ' / ' + this.slides.length;
    }
    if (this.stepDotsEl) {
      this.stepDotsEl.innerHTML = '';
      var totalSteps = (slideDef.maxStep || 0) + 1;
      for (var i = 0; i < totalSteps; i++) {
        var dotCls = 'sd-step-dot';
        if (i < s.stepIndex) dotCls += ' is-done';
        else if (i === s.stepIndex) dotCls += ' is-current';
        this.stepDotsEl.appendChild(el('span', { className: dotCls }));
      }
    }
    if (this.jumperEl) {
      Array.prototype.slice.call(this.jumperEl.querySelectorAll('.sd-jumper-item')).forEach(function (btn) {
        btn.classList.toggle('is-current', Number(btn.dataset.slideIdx) === s.slideIndex);
      });
    }

    if (this.onStepChange) {
      this.onStepChange(s.slideIndex, s.stepIndex, {
        immediate: Boolean(immediate),
        prevSlide: prevSlide,
        prevStep: prevStep
      });
    }
  };

  /* Helper: switch Keynote scenes cleanly (hide old, show new) */
  StarryDeckEngine.switchScene = function (container, targetSceneKey) {
    if (!container) return;
    var scenes = Array.prototype.slice.call(container.querySelectorAll('[data-scene]'));
    scenes.forEach(function (sc) {
      var keys = sc.dataset.scene.split(',');
      var match = keys.indexOf(targetSceneKey) !== -1;
      sc.classList.remove('is-leaving');
      if (match) {
        if (!sc.classList.contains('is-active')) {
          sc.classList.add('is-active');
        }
      } else {
        sc.classList.remove('is-active');
      }
    });
  };

  /* =====================================================================
   * 2. CategorySortBoard — Dual-mode (Drag + Click) Sort & Reveal Board
   * ===================================================================== */
  function CategorySortBoard(options) {
    this.root = options.container;
    this.variant = options.variant || 'cards'; // 'cards' | 'pills'
    this.zones = options.zones || []; // [{ id, title, icon, theme, placeholder, revealTitle, revealDesc, revealBadgeMode }]
    this.items = options.items || []; // [{ id, label, icon, answer }]
    this.poolHint = options.poolHint || '';
    this.onChange = options.onChange || null;
    this.placements = {}; // itemId -> zoneId
    this.selectedId = null;
    this.draggedId = null;
    this.mode = 'sort'; // 'sort' | 'reveal'
    this.savedPlacements = null;
    this._shouldStagger = true;
    this._staggerStepMs = options.staggerStepMs || (this.variant === 'pills' ? 60 : 72);
    this.render();
  }

  CategorySortBoard.prototype.triggerStagger = function () {
    this._shouldStagger = true;
    if (this.mode === 'sort') this.render();
  };

  CategorySortBoard.prototype.reset = function () {
    this.placements = {};
    this.selectedId = null;
    this.draggedId = null;
    this.savedPlacements = null;
    this.mode = 'sort';
    this._shouldStagger = true;
    this.render();
  };

  CategorySortBoard.prototype.setMode = function (mode) {
    if (this.mode === mode) return;
    if (mode === 'reveal') {
      // Save student choices so returning to Step 0 restores them
      this.savedPlacements = Object.assign({}, this.placements);
      this.selectedId = null;
    } else if (mode === 'sort' && this.savedPlacements) {
      this.placements = Object.assign({}, this.savedPlacements);
    }
    this.mode = mode;
    this.render();
  };

  CategorySortBoard.prototype._place = function (itemId, zoneId) {
    if (this.mode !== 'sort') return;
    if (!zoneId) {
      delete this.placements[itemId];
    } else {
      this.placements[itemId] = zoneId;
    }
    this.selectedId = null;
    this.lastPlacedId = itemId;
    this.render();
    if (this.onChange) this.onChange(Object.assign({}, this.placements));
  };

  CategorySortBoard.prototype._buildItemEl = function (item, inZoneId, isReveal) {
    var self = this;
    var cls = 'sd-sort-item ' + (this.variant === 'pills' ? 'is-pill' : 'is-card');
    if (this.selectedId === item.id) cls += ' is-selected';
    if (this.lastPlacedId === item.id) cls += ' is-pop';

    var children = [];
    if (item.icon) {
      children.push(el('img', { src: item.icon, alt: item.label, draggable: false }));
    }
    children.push(el('span', { className: 'sd-sort-label', text: item.label }));

    if (isReveal) {
      var userZone = this.savedPlacements ? this.savedPlacements[item.id] : undefined;
      if (inZoneId === item.answer) {
        if (this.zones[1] && inZoneId === this.zones[1].id && this.zones[1].revealBadgeMode === 'lock') {
          if (userZone && userZone !== item.answer) {
            children.push(el('span', { className: 'sd-reveal-badge is-moved', text: '已归位保护' }));
          } else {
            children.push(el('span', { className: 'sd-reveal-badge is-lock', text: '保密' }));
          }
        } else if (userZone && userZone !== item.answer) {
          children.push(el('span', { className: 'sd-reveal-badge is-moved', text: '已归位' }));
        } else if (userZone === item.answer) {
          children.push(el('span', { className: 'sd-reveal-badge is-correct', text: '✓ 对啦' }));
        } else {
          children.push(el('span', { className: 'sd-reveal-badge is-correct', text: '✓' }));
        }
      }
    }

    var btn = el('button', {
      type: 'button',
      className: cls,
      draggable: !isReveal,
      'aria-pressed': this.selectedId === item.id ? 'true' : 'false',
      title: isReveal ? item.label : (inZoneId ? '点击移回待选区，或拖到另一框' : '点击选中后点目标框，或直接拖拽放入'),
      onClick: function (e) {
        e.stopPropagation();
        if (isReveal) return;
        if (inZoneId) {
          // Clicking an already placed item removes it back to pool
          self._place(item.id, null);
        } else {
          self.selectedId = (self.selectedId === item.id) ? null : item.id;
          self.render();
        }
      },
      onDragstart: function (e) {
        if (isReveal) return;
        self.draggedId = item.id;
        btn.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', item.id);
        }
      },
      onDragend: function () {
        self.draggedId = null;
        btn.classList.remove('is-dragging');
        Array.prototype.slice.call(self.root.querySelectorAll('.sd-sort-zone')).forEach(function (z) {
          z.classList.remove('is-drag-over');
        });
      }
    }, children);

    return btn;
  };

  CategorySortBoard.prototype.render = function () {
    var self = this;
    var isReveal = (this.mode === 'reveal');
    this.root.innerHTML = '';

    var board = el('div', { className: 'sd-sort-board' });

    if (!isReveal) {
      var poolItems = this.items.filter(function (it) { return !self.placements[it.id]; });
      var pool = el('div', {
        className: 'sd-sort-pool ' + (this.variant === 'pills' ? 'is-pills' : 'is-cards') + (this._shouldStagger ? ' is-staggering' : ''),
        onDragover: function (e) { e.preventDefault(); },
        onDrop: function (e) {
          e.preventDefault();
          var id = self.draggedId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
          if (id) self._place(id, null);
        }
      });
      poolItems.forEach(function (it, idx) {
        var btn = self._buildItemEl(it, null, false);
        if (self._shouldStagger) {
          btn.style.setProperty('--sd-delay', (idx * self._staggerStepMs) + 'ms');
        }
        pool.appendChild(btn);
      });
      this._shouldStagger = false;
      board.appendChild(el('div', { className: 'sd-sort-pool-wrap' }, pool));
    }

    var zonesEl = el('div', { className: 'sd-sort-zones' + (isReveal ? ' is-reveal' : '') });
    this.zones.forEach(function (z) {
      var itemsInZone = self.items.filter(function (it) {
        return isReveal ? (it.answer === z.id) : (self.placements[it.id] === z.id);
      });

      var headChildren = [];
      if (z.icon) headChildren.push(el('img', { src: z.icon, alt: '' }));
      headChildren.push(el('span', { text: isReveal && z.revealTitle ? z.revealTitle : z.title }));
      headChildren.push(el('span', { className: 'sd-zone-count', text: String(itemsInZone.length) }));

      var drop = el('div', {
        className: 'sd-zone-drop' + (itemsInZone.length === 0 ? ' is-empty' : ''),
        dataset: { placeholder: z.placeholder || '拖入或点击放入卡片' }
      });
      itemsInZone.forEach(function (it) {
        drop.appendChild(self._buildItemEl(it, z.id, isReveal));
      });

      var zoneChildren = [el('div', { className: 'sd-zone-head' }, headChildren)];
      if (isReveal && z.revealDesc) {
        zoneChildren.push(el('div', { className: 'sd-zone-desc', text: z.revealDesc }));
      }
      zoneChildren.push(drop);

      var zoneEl = el('div', {
        className: 'sd-sort-zone is-' + (z.theme || 'slate') + (self.selectedId && !isReveal ? ' is-awaiting-target' : ''),
        role: isReveal ? 'region' : 'button',
        tabindex: isReveal ? -1 : 0,
        'aria-label': z.title,
        onClick: function () {
          if (!isReveal && self.selectedId) {
            self._place(self.selectedId, z.id);
          }
        },
        onKeydown: function (e) {
          if (!isReveal && self.selectedId && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            self._place(self.selectedId, z.id);
          }
        },
        onDragover: function (e) {
          if (isReveal) return;
          e.preventDefault();
          zoneEl.classList.add('is-drag-over');
        },
        onDragleave: function () {
          zoneEl.classList.remove('is-drag-over');
        },
        onDrop: function (e) {
          if (isReveal) return;
          e.preventDefault();
          zoneEl.classList.remove('is-drag-over');
          var id = self.draggedId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
          if (id) self._place(id, z.id);
        }
      }, zoneChildren);

      zonesEl.appendChild(zoneEl);
    });

    board.appendChild(zonesEl);
    this.root.appendChild(board);
    this.lastPlacedId = null;
  };

  /* =====================================================================
   * 3. ImageVariantLab — Canvas + Scan Beam + Multi-Dimension Builder
   * ===================================================================== */
  function ImageVariantLab(options) {
    this.root = options.container;
    this.baseImage = options.baseImage;
    this.messyImage = options.messyImage;
    this.canvasLabel = options.canvasLabel || '生成效果预览';
    this.objects = options.objects || [];
    this.styles = options.styles || [];
    this.resolveImage = options.resolveImage;
    this.constraintText = options.constraintText || '其他内容保持不变';
    this.scanDuration = options.scanDuration || 450;

    this.defaultObj = options.defaultObj || (this.objects[0] && this.objects[0].id);
    this.defaultStyle = options.defaultStyle || (this.styles[0] && this.styles[0].id);
    this.defaultConstraint = Boolean(options.defaultConstraint); // false by default per spec
    this.selectedObj = this.defaultObj;
    this.selectedStyle = this.defaultStyle;
    this.constraintOn = this.defaultConstraint;
    this.currentImage = this.baseImage;
    this.isScanning = false;
    this.scanTimer = null;
    this.swapTimer = null;
    this.toastState = null; // { kind: 'ok' | 'warn', text }

    this._preload();
    this.render();
  }

  ImageVariantLab.prototype._preload = function () {
    var urls = [this.baseImage, this.messyImage];
    var self = this;
    this.objects.forEach(function (o) {
      self.styles.forEach(function (s) {
        var u = self.resolveImage(o.id, s.id);
        if (u && urls.indexOf(u) === -1) urls.push(u);
      });
    });
    urls.forEach(function (u) {
      if (!u) return;
      var img = new Image();
      img.src = u;
    });
  };

  ImageVariantLab.prototype.cancelPending = function () {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.swapTimer) {
      clearTimeout(this.swapTimer);
      this.swapTimer = null;
    }
    this.isScanning = false;
    if (this.scanOverlay) this.scanOverlay.classList.remove('is-scanning');
    if (this.sendBtn) {
      this.sendBtn.disabled = false;
      this.sendBtn.textContent = '发送给 AI 修改 →';
    }
  };

  ImageVariantLab.prototype.reset = function () {
    this.cancelPending();
    this.selectedObj = this.defaultObj;
    this.selectedStyle = this.defaultStyle;
    this.constraintOn = this.defaultConstraint;
    this.toastState = null;
    this._swapImage(this.baseImage);
    this._syncControls();
    this._syncToast();
  };

  ImageVariantLab.prototype.resetImageOnly = function () {
    this.cancelPending();
    this.toastState = null;
    this._swapImage(this.baseImage);
    this._syncToast();
  };

  ImageVariantLab.prototype._swapImage = function (nextSrc) {
    var self = this;
    this.currentImage = nextSrc;
    if (this.swapTimer) {
      clearTimeout(this.swapTimer);
      this.swapTimer = null;
    }
    if (!this.backImg || !this.frontImg) return;
    if (this.backImg.getAttribute('src') === nextSrc) {
      this.frontImg.classList.remove('is-visible');
      return;
    }
    var back = this.backImg;
    var front = this.frontImg;
    front.src = nextSrc;
    var finish = function () {
      if (self.currentImage !== nextSrc) return;
      front.classList.add('is-visible');
      self.swapTimer = setTimeout(function () {
        self.swapTimer = null;
        if (self.currentImage !== nextSrc) return;
        back.src = nextSrc;
        front.classList.remove('is-visible');
      }, 230);
    };
    if (front.complete) finish();
    else front.onload = finish;
  };

  ImageVariantLab.prototype._findObj = function () {
    var id = this.selectedObj;
    return this.objects.find(function (o) { return o.id === id; }) || this.objects[0];
  };

  ImageVariantLab.prototype._findStyle = function () {
    var id = this.selectedStyle;
    return this.styles.find(function (s) { return s.id === id; }) || this.styles[0];
  };

  ImageVariantLab.prototype._send = function () {
    var self = this;
    if (this.isScanning) return;
    this.isScanning = true;
    this.toastState = null;
    this._syncToast();
    if (this.sendBtn) {
      this.sendBtn.disabled = true;
      this.sendBtn.textContent = 'AI 正在修改...';
    }
    if (this.scanOverlay) {
      this.scanOverlay.classList.remove('is-scanning');
      // Force reflow so animation restarts reliably
      void this.scanOverlay.offsetWidth;
      this.scanOverlay.classList.add('is-scanning');
    }

    var obj = this._findObj();
    var sty = this._findStyle();
    var hasLimit = this.constraintOn;

    this.scanTimer = setTimeout(function () {
      self.scanTimer = null;
      self.isScanning = false;
      if (self.scanOverlay) self.scanOverlay.classList.remove('is-scanning');
      if (self.sendBtn) {
        self.sendBtn.disabled = false;
        self.sendBtn.textContent = '发送给 AI 修改 →';
      }

      if (!hasLimit) {
        self._swapImage(self.messyImage);
        self.toastState = {
          kind: 'warn',
          text: '哎呀！没说“其他别动”，AI 把天空、大海和小屋全顺带改乱啦！试试勾上限制再发一次。'
        };
      } else {
        var nextUrl = self.resolveImage(obj.id, sty.id);
        self._swapImage(nextUrl);
        self.toastState = {
          kind: 'ok',
          text: '精准命中！只有【' + obj.label + '】变成了【' + sty.label + '】，其他地方一点没乱！'
        };
      }
      self._syncToast();
    }, this.scanDuration);
  };

  ImageVariantLab.prototype._syncToast = function () {
    if (!this.toastEl) return;
    if (!this.toastState) {
      this.toastEl.hidden = true;
      return;
    }
    this.toastEl.className = 'sd-lab-toast is-' + this.toastState.kind;
    this.toastEl.textContent = this.toastState.text;
    this.toastEl.hidden = false;
  };

  ImageVariantLab.prototype._syncControls = function () {
    var self = this;
    Array.prototype.slice.call(this.root.querySelectorAll('[data-obj]')).forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.obj === self.selectedObj);
    });
    Array.prototype.slice.call(this.root.querySelectorAll('[data-style]')).forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.style === self.selectedStyle);
    });
    if (this.toggleBtn) {
      this.toggleBtn.setAttribute('aria-checked', this.constraintOn ? 'true' : 'false');
    }
    if (this.previewEl) {
      var obj = this._findObj();
      var sty = this._findStyle();
      this.previewEl.innerHTML = '';
      this.previewEl.appendChild(document.createTextNode('指令：把'));
      this.previewEl.appendChild(el('span', { className: 'sd-hl-task', text: obj.promptLabel || obj.label }));
      this.previewEl.appendChild(document.createTextNode('改成'));
      this.previewEl.appendChild(el('span', { className: 'sd-hl-style', text: sty.promptLabel || sty.label }));
      this.previewEl.appendChild(document.createTextNode('，'));
      this.previewEl.appendChild(el('span', {
        className: this.constraintOn ? 'sd-hl-limit' : 'sd-hl-nolimit',
        text: this.constraintOn ? this.constraintText : '未加限制'
      }));
    }
  };

  ImageVariantLab.prototype.render = function () {
    var self = this;
    this.root.innerHTML = '';

    this.backImg = el('img', { className: 'sd-lab-img-layer is-back', src: this.currentImage, alt: this.canvasLabel });
    this.frontImg = el('img', { className: 'sd-lab-img-layer is-front', src: this.currentImage, alt: '' });
    this.scanOverlay = el('div', { className: 'sd-scan-overlay' }, el('div', { className: 'sd-scan-beam' }));
    this.toastEl = el('div', { className: 'sd-lab-toast', hidden: true, role: 'status' });

    var topBar = el('div', { className: 'sd-lab-top-bar' }, [
      el('span', { className: 'sd-lab-tag', text: this.canvasLabel }),
      el('button', {
        type: 'button',
        className: 'sd-lab-reset',
        text: '↺ 恢复原图',
        onClick: function () { self.resetImageOnly(); }
      })
    ]);

    var canvasWrap = el('div', { className: 'sd-lab-canvas-wrap' }, [
      this.backImg,
      this.frontImg,
      this.scanOverlay,
      topBar,
      this.toastEl
    ]);

    var objPills = this.objects.map(function (o) {
      return el('button', {
        type: 'button',
        className: 'sd-opt-pill',
        dataset: { obj: o.id },
        text: o.label,
        onClick: function () {
          self.selectedObj = o.id;
          self._syncControls();
        }
      });
    });

    var stylePills = this.styles.map(function (s) {
      return el('button', {
        type: 'button',
        className: 'sd-opt-pill',
        dataset: { style: s.id },
        text: s.label,
        onClick: function () {
          self.selectedStyle = s.id;
          self._syncControls();
        }
      });
    });

    this.toggleBtn = el('button', {
      type: 'button',
      className: 'sd-toggle-row',
      role: 'switch',
      'aria-checked': this.constraintOn ? 'true' : 'false',
      onClick: function () {
        self.constraintOn = !self.constraintOn;
        self._syncControls();
      }
    }, [
      el('span', { text: this.constraintText }),
      el('span', { className: 'sd-switch', 'aria-hidden': 'true' })
    ]);

    this.previewEl = el('div', { className: 'sd-lab-preview' });
    this.sendBtn = el('button', {
      type: 'button',
      className: 'sd-btn sd-btn-blue',
      style: 'width:100%',
      text: '发送给 AI 修改 →',
      onClick: function () { self._send(); }
    });

    var controls = el('div', { className: 'sd-lab-controls' }, [
      el('div', { className: 'sd-lab-block is-task' }, [
        el('span', { className: 'sd-lab-badge', text: '1 选物件 · 做什么' }),
        el('div', { className: 'sd-pill-group' }, objPills)
      ]),
      el('div', { className: 'sd-lab-block is-style' }, [
        el('span', { className: 'sd-lab-badge', text: '2 选改法 · 什么样' }),
        el('div', { className: 'sd-pill-group' }, stylePills)
      ]),
      el('div', { className: 'sd-lab-block is-limit' }, [
        el('span', { className: 'sd-lab-badge', text: '3 加上限制 · 什么不能改' }),
        this.toggleBtn
      ]),
      this.previewEl,
      this.sendBtn
    ]);

    this.root.appendChild(el('div', { className: 'sd-lab' }, [canvasWrap, controls]));
    this._syncControls();
    this._syncToast();
  };

  /* =====================================================================
   * 4. ChatCompareStage — Calm 4-Stage Dual-Window Context Lab (Slide 3)
   * ===================================================================== */
  function ChatCompareStage(options) {
    this.root = options.container;
    this.avatars = options.avatars || {};
    this.onReplay = options.onReplay || null;
    this.onStageChange = options.onStageChange || null;
    this.stage = 0; // 0: base 2 rounds, 1: round 3 compare, 2: 10-round drift, 3: rescue
    this.timers = [];
    this.reset();
  }

  ChatCompareStage.prototype.cancelTimers = function () {
    this.timers.forEach(function (t) { clearTimeout(t); });
    this.timers = [];
  };

  ChatCompareStage.prototype.scrollToBottom = function () {
    var root = this.root;
    var doScroll = function () {
      Array.prototype.slice.call(root.querySelectorAll('.sd-chat-list')).forEach(function (list) {
        list.scrollTop = list.scrollHeight;
      });
    };
    doScroll();
    if (typeof global.requestAnimationFrame === 'function') {
      global.requestAnimationFrame(doScroll);
    }
  };

  ChatCompareStage.prototype.reset = function () {
    this.cancelTimers();
    this.stage = 0;
    if (typeof this.onStageChange === 'function') this.onStageChange(this.stage);
    this.render();
  };

  ChatCompareStage.prototype.setStage = function (nextStage) {
    var clamped = Math.max(0, Math.min(3, Number(nextStage) || 0));
    this.cancelTimers();
    if (this.stage === clamped) {
      this.scrollToBottom();
      return;
    }
    this.stage = clamped;
    if (typeof this.onStageChange === 'function') this.onStageChange(this.stage);
    this.render();
  };

  ChatCompareStage.prototype.ensureComparisonDone = function () {
    this.cancelTimers();
    if (this.stage < 1) {
      this.stage = 1;
      if (typeof this.onStageChange === 'function') this.onStageChange(this.stage);
      this.render();
    } else {
      this.scrollToBottom();
    }
  };

  ChatCompareStage.prototype._renderMsg = function (m) {
    var cls = 'sd-msg is-' + m.role;
    if (m.extraClass) cls += ' ' + m.extraClass;
    var avatarSrc = m.role === 'user'
      ? this.avatars.student
      : (this.avatars[m.avatarKey || 'aiHappy'] || this.avatars.aiHappy);
    var bubbleChildren = [document.createTextNode(m.text)];
    if (m.driftAlert) {
      bubbleChildren.push(el('br'));
      bubbleChildren.push(el('span', { className: 'sd-drift-alert', text: m.driftAlert }));
    }
    return el('div', { className: cls }, [
      el('img', { className: 'sd-msg-avatar', src: avatarSrc, alt: m.role === 'user' ? '同学' : 'AI' }),
      el('div', { className: 'sd-msg-bubble' }, bubbleChildren)
    ]);
  };

  ChatCompareStage.prototype.render = function () {
    var self = this;
    var stage = this.stage;
    this.root.innerHTML = '';

    var chips = [
      { label: '小橘猫', state: 'ok' },
      { label: '会飞', state: stage === 2 ? 'forgot' : (stage === 3 ? 'rescued' : 'ok') },
      { label: '蓝色护目镜', state: stage === 2 ? 'forgot' : (stage === 3 ? 'rescued' : 'ok') },
      { label: '爱讲冷笑话', state: 'ok' }
    ];
    if (stage >= 1) {
      chips.push({ label: '黄色探险帽', state: stage === 1 ? 'pop' : 'ok' });
    }

    var sameMemBar = el('div', { className: 'sd-mem-bar' }, [
      el('span', { text: 'AI 记住的设定：' })
    ].concat(chips.map(function (c) {
      var cls = 'sd-mem-chip' +
        (c.state === 'pop' ? ' is-pop' : '') +
        (c.state === 'forgot' ? ' is-forgot' : '') +
        (c.state === 'rescued' ? ' is-rescued' : '');
      return el('span', {
        className: cls,
        text: c.state === 'rescued' ? ('✓ ' + c.label) : c.label
      });
    })));

    var sameItems = [
      this._renderMsg({ role: 'user', text: '帮我设计秘密基地小管家：会飞的小橘猫，戴蓝色护目镜。' }),
      this._renderMsg({ role: 'ai', avatarKey: 'aiHappy', text: '好呀！小管家叫团子，背着迷你喷气包、戴蓝色护目镜在树屋门口迎接你！' }),
      this._renderMsg({ role: 'user', text: '再加一个爱讲冷笑话的本领，说话俏皮一点。' }),
      this._renderMsg({ role: 'ai', avatarKey: 'aiHappy', text: '收到！团子推推护目镜：“欢迎回家！先听个冷笑话：猫爱看电脑因为有鼠标～”' })
    ];

    if (stage >= 1) {
      sameItems.push(this._renderMsg({
        role: 'user',
        extraClass: 'is-highlight',
        text: '给它换一顶黄色探险帽，开场白改得更热情！'
      }));
      sameItems.push(this._renderMsg({
        role: 'ai',
        extraClass: 'is-result',
        avatarKey: 'aiSparkle',
        text: '没问题！团子戴上黄色探险帽、扶稳蓝色护目镜飞到你肩上喊：“队长回来啦！基地全速启动，今日冷笑话开播！”'
      }));
    }

    if (stage >= 2) {
      sameItems.push(el('div', {
        className: 'sd-chat-divider is-fold',
        text: '…… 又聊了 10 轮（改基地颜色、加零食柜、定暗号）……'
      }));
      sameItems.push(this._renderMsg({
        role: 'user',
        text: '帮我输出最终版小管家开场白吧！'
      }));
      sameItems.push(this._renderMsg({
        role: 'ai',
        extraClass: 'is-drift',
        avatarKey: 'aiConfused',
        text: '大家好！我是戴黄色探险帽的小橘猫团子，爱讲冷笑话、管着零食柜，队长回来啦，基地启动！',
        driftAlert: '聊太长，漏掉了：会飞、蓝色护目镜'
      }));
    }

    if (stage >= 3) {
      sameItems.push(this._renderMsg({
        role: 'user',
        extraClass: 'is-highlight',
        text: '别忘了保留「会飞」和「蓝色护目镜」哦！'
      }));
      sameItems.push(this._renderMsg({
        role: 'ai',
        extraClass: 'is-result',
        avatarKey: 'aiSparkle',
        text: '马上补齐！会飞的小橘猫团子戴着黄色探险帽和蓝色护目镜，扑棱小翅膀冲到你肩上喊：“队长回来啦！基地全速启动，冷笑话开播！”'
      }));
    }

    var sameWin = el('div', { className: 'sd-chat-win is-same' }, [
      el('div', { className: 'sd-chat-win-badge', text: '✓ 同一个对话 · 记得全部前文' }),
      sameMemBar,
      el('div', { className: 'sd-chat-list' }, sameItems)
    ]);

    var newItems = [el('div', { className: 'sd-chat-divider', text: '新对话 · 从头开始' })];
    var missingCard;
    if (stage >= 1) {
      newItems.push(this._renderMsg({
        role: 'user',
        extraClass: 'is-highlight',
        text: '给它换一顶黄色探险帽，开场白改得更热情！'
      }));
      newItems.push(this._renderMsg({
        role: 'ai',
        extraClass: 'is-confused',
        avatarKey: 'aiConfused',
        text: '咦？“它”是谁呀？小狗、机器人还是宇航员？原来的开场白又是什么？这里没有聊天记录，我猜不到哦！'
      }));
      missingCard = el('div', { className: 'sd-missing-card' }, [
        el('div', { className: 'sd-missing-title', text: '缺失的前文记忆' }),
        el('div', { className: 'sd-missing-row' }, [
          el('span', { className: 'sd-missing-dot', text: '?' }),
          el('span', { text: '主角是谁：未知' })
        ]),
        el('div', { className: 'sd-missing-row' }, [
          el('span', { className: 'sd-missing-dot', text: '?' }),
          el('span', { text: '已有设定：空（没见过小橘猫与护目镜）' })
        ]),
        el('div', { className: 'sd-missing-row' }, [
          el('span', { className: 'sd-missing-dot', text: '?' }),
          el('span', { text: '原开场白：空（不知道改哪一句）' })
        ])
      ]);
    } else {
      missingCard = el('div', {
        className: 'sd-missing-card is-idle',
        text: '点击下方「一键双窗发送追问」，看看没有任何前文的新对话会发生什么'
      });
    }

    var newWin = el('div', { className: 'sd-chat-win is-new' }, [
      el('div', { className: 'sd-chat-win-badge', text: '? 全新对话 · 空白失忆' }),
      el('div', { className: 'sd-mem-bar' }, [
        el('span', { text: 'AI 记住的设定：' }),
        el('span', { className: 'sd-mem-empty', text: '空白（0 条前文记录）' })
      ]),
      el('div', { className: 'sd-chat-list' }, newItems),
      missingCard
    ]);

    var actionRow = el('div', { className: 'sd-chat-actions' }, [
      el('button', {
        type: 'button',
        className: 'sd-btn sd-btn-primary',
        disabled: stage >= 1,
        text: stage >= 1 ? '已同步发送第 3 轮 ✓' : '一键双窗发送追问 ▶',
        onClick: function () { if (self.stage < 1) self.setStage(1); }
      }),
      el('button', {
        type: 'button',
        className: 'sd-btn ' + (stage === 1 ? 'sd-btn-primary' : 'sd-btn-secondary'),
        hidden: stage >= 2,
        text: '演一演：聊了 10 轮以后…',
        onClick: function () { self.setStage(2); }
      }),
      el('button', {
        type: 'button',
        className: 'sd-btn sd-btn-primary',
        hidden: stage !== 2,
        text: '提醒 AI 保留项',
        onClick: function () { self.setStage(3); }
      }),
      el('button', {
        type: 'button',
        className: 'sd-btn sd-btn-ghost',
        text: '↺ 重演',
        onClick: function () {
          self.reset();
          if (typeof self.onReplay === 'function') self.onReplay();
        }
      })
    ]);

    this.root.appendChild(el('div', { className: 'sd-chat-stage' }, [
      el('div', { className: 'sd-chat-grid' }, [sameWin, newWin]),
      actionRow
    ]));

    this.scrollToBottom();
  };

  /* =====================================================================
   * 5. FlipCardGrid — Reusable Reveal/Flip Card Helper (Slides 4 & 6)
   * ===================================================================== */
  function FlipCardGrid(options) {
    this.cards = options.cards || [];
    this.root = options.container;
    this.onRender = options.onRender;
    this.choices = {};
    this.flipped = {};
    this.revealed = false;
    this.timers = [];
    this.render();
  }

  FlipCardGrid.prototype.clearTimers = function () {
    this.timers.forEach(function (t) { clearTimeout(t); });
    this.timers = [];
  };

  FlipCardGrid.prototype.reset = function () {
    this.clearTimers();
    this.choices = {};
    this.flipped = {};
    this.revealed = false;
    this.render();
  };

  FlipCardGrid.prototype.ensureAllFlipped = function () {
    var self = this;
    this.clearTimers();
    this.revealed = true;
    this.cards.forEach(function (c) {
      self.flipped[c.id] = true;
      var cardEl = self.root.querySelector('[data-flip-id="' + c.id + '"]');
      if (cardEl) cardEl.classList.add('is-flipped');
    });
  };

  FlipCardGrid.prototype.setRevealed = function (revealed, staggerMs) {
    var self = this;
    this.clearTimers();
    this.revealed = Boolean(revealed);
    if (!revealed) {
      this.flipped = {};
      this.render();
      return;
    }
    this.render();
    var delay = staggerMs === undefined ? 120 : staggerMs;
    if (delay <= 0) {
      this.ensureAllFlipped();
      return;
    }
    this.cards.forEach(function (c, idx) {
      var t = setTimeout(function () {
        self.flipped[c.id] = true;
        var cardEl = self.root.querySelector('[data-flip-id="' + c.id + '"]');
        if (cardEl) cardEl.classList.add('is-flipped');
      }, idx * delay);
      self.timers.push(t);
    });
  };

  FlipCardGrid.prototype.toggleCard = function (id) {
    this.flipped[id] = !this.flipped[id];
    var cardEl = this.root.querySelector('[data-flip-id="' + id + '"]');
    if (cardEl) cardEl.classList.toggle('is-flipped', Boolean(this.flipped[id]));
  };

  FlipCardGrid.prototype.setChoice = function (id, val) {
    this.choices[id] = val;
    this.render();
  };

  FlipCardGrid.prototype.render = function () {
    if (typeof this.onRender === 'function') {
      this.onRender(this);
    }
  };

  /* =====================================================================
   * 6. FocalConclusionCard — High-contrast Deep Navy Conclusion Card
   * ===================================================================== */
  function FocalConclusionCard(options) {
    options = options || {};
    this.container = options.container || null;
    this.badge = options.badge === undefined ? '核心结论' : options.badge;
    this.stacked = Boolean(options.stacked);
    this.textEl = el('p', { className: 'sd-focal-text' });
    this.badgeEl = el('span', { className: 'sd-focal-badge', text: this.badge });
    this.subEl = el('span', { className: 'sd-focal-sub', hidden: true });
    this.el = el('div', {
      className: 'sd-focal-card' + (this.stacked ? ' is-stacked' : ''),
      hidden: !options.visible,
      role: 'note'
    }, [
      el('div', { className: 'sd-focal-main' }, [this.badgeEl, this.textEl]),
      this.subEl
    ]);
    this.setContent(options);
    if (this.container) {
      this.container.innerHTML = '';
      this.container.appendChild(this.el);
    }
    if (options.visible) this.el.classList.add('is-visible');
  }

  FocalConclusionCard.prototype.setContent = function (opts) {
    opts = opts || {};
    if (opts.badge !== undefined) {
      this.badge = opts.badge;
      this.badgeEl.textContent = opts.badge;
      this.badgeEl.hidden = !opts.badge;
    }
    this.textEl.innerHTML = '';
    if (Array.isArray(opts.parts) && opts.parts.length) {
      var self = this;
      opts.parts.forEach(function (part) {
        if (!part) return;
        if (typeof part === 'string') {
          self.textEl.appendChild(document.createTextNode(part));
        } else if (part.hl) {
          var cls = 'sd-focal-hl' + (part.tone ? ' is-' + part.tone : '');
          self.textEl.appendChild(el('span', { className: cls, text: part.text || '' }));
        } else {
          self.textEl.appendChild(document.createTextNode(part.text || ''));
        }
      });
    } else if (opts.text !== undefined) {
      this.textEl.textContent = String(opts.text);
    }
    if (opts.subBadge !== undefined) {
      this.subEl.textContent = opts.subBadge || '';
      this.subEl.hidden = !opts.subBadge;
    }
  };

  FocalConclusionCard.prototype.setVisible = function (visible) {
    var show = Boolean(visible);
    this.el.hidden = !show;
    this.el.classList.toggle('is-visible', show);
  };

  /* =====================================================================
   * 7. DenoiseWipeSlider — 5-Stage Crossfade Foggy-Glass Slider
   * ===================================================================== */
  function DenoiseWipeSlider(options) {
    options = options || {};
    this.root = options.container;
    this.frames = (options.frames || []).slice().sort(function (a, b) { return a.pct - b.pct; });
    this.value = typeof options.initialValue === 'number' ? options.initialValue : 0;
    this.cornerTag = options.cornerTag || '示意画面';
    this.leftLabel = options.leftLabel || '0% 乱糟糟的雪花';
    this.midLabel = options.midLabel || '50% 轮廓浮现';
    this.rightLabel = options.rightLabel || '100% 清晰画面';
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.autoRaf = null;
    this.autoTimer = null;
    this.dragging = false;
    this._onWindowMove = null;
    this._onWindowUp = null;
    this.render();
    this.setValue(this.value, true);
  }

  DenoiseWipeSlider.prototype.getValue = function () {
    return this.value;
  };

  DenoiseWipeSlider.prototype._stageLabel = function (pct) {
    if (pct <= 12) return '雪花噪点 (' + Math.round(pct) + '%)';
    if (pct < 38) return '朦胧色块 (' + Math.round(pct) + '%)';
    if (pct < 63) return '轮廓浮现 (' + Math.round(pct) + '%)';
    if (pct < 88) return '细节渐显 (' + Math.round(pct) + '%)';
    return '清晰画面 (' + Math.round(pct) + '%)';
  };

  DenoiseWipeSlider.prototype.setValue = function (rawPct, silent) {
    var pct = Math.max(0, Math.min(100, Number(rawPct) || 0));
    this.value = pct;
    var frames = this.frames;
    if (frames.length && this.layerEls && this.layerEls.length === frames.length) {
      var lowIdx = 0;
      for (var i = 0; i < frames.length; i++) {
        if (frames[i].pct <= pct) lowIdx = i;
      }
      var highIdx = Math.min(frames.length - 1, lowIdx + 1);
      var lowPct = frames[lowIdx].pct;
      var highPct = frames[highIdx].pct;
      var t = (highIdx === lowIdx || highPct === lowPct) ? 0 : (pct - lowPct) / (highPct - lowPct);

      for (var j = 0; j < frames.length; j++) {
        var op = 0;
        if (j === lowIdx && j === highIdx) op = 1;
        else if (j === lowIdx) op = 1 - t;
        else if (j === highIdx) op = t;
        this.layerEls[j].style.opacity = op.toFixed(3);
      }
    }
    if (this.veilEl) {
      this.veilEl.style.opacity = ((1 - pct / 100) * 0.5).toFixed(3);
    }
    if (this.fillEl) this.fillEl.style.width = pct + '%';
    if (this.thumbEl) this.thumbEl.style.left = pct + '%';
    if (this.trackEl) this.trackEl.setAttribute('aria-valuenow', String(Math.round(pct)));
    if (this.stagePillEl) this.stagePillEl.textContent = this._stageLabel(pct);
    if (!silent && this.onChange) this.onChange(pct);
  };

  DenoiseWipeSlider.prototype.stopAuto = function () {
    if (this.autoRaf !== null && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(this.autoRaf);
      this.autoRaf = null;
    }
    if (this.autoTimer !== null) {
      clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
    if (this.playBtn) {
      this.playBtn.textContent = this.value >= 99 ? '↺ 再擦一遍' : '▶ 慢慢擦干净';
    }
  };

  DenoiseWipeSlider.prototype.playAuto = function () {
    var self = this;
    this.stopAuto();
    var startPct = this.value >= 98 ? 0 : this.value;
    if (startPct === 0) this.setValue(0, false);
    if (prefersReducedMotion()) {
      this.setValue(100, false);
      if (this.playBtn) this.playBtn.textContent = '↺ 再擦一遍';
      return;
    }
    var duration = Math.max(420, (100 - startPct) * 20);
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (this.playBtn) this.playBtn.textContent = '⏸ 正在擦亮…';

    var step = function () {
      var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var p = Math.min(1, (now - t0) / duration);
      var eased = 1 - Math.pow(1 - p, 2);
      self.setValue(startPct + (100 - startPct) * eased, false);
      if (p < 1) {
        if (typeof global.requestAnimationFrame === 'function') {
          self.autoRaf = global.requestAnimationFrame(step);
        } else {
          self.autoTimer = setTimeout(step, 16);
        }
      } else {
        self.stopAuto();
      }
    };
    if (typeof global.requestAnimationFrame === 'function') {
      this.autoRaf = global.requestAnimationFrame(step);
    } else {
      this.autoTimer = setTimeout(step, 16);
    }
  };

  DenoiseWipeSlider.prototype.reset = function () {
    this.stopAuto();
    this.setValue(0, true);
    if (this.playBtn) this.playBtn.textContent = '▶ 慢慢擦干净';
  };

  DenoiseWipeSlider.prototype._updateFromClientX = function (clientX) {
    if (!this.trackEl) return;
    var rect = this.trackEl.getBoundingClientRect();
    if (!rect.width) return;
    var ratio = (clientX - rect.left) / rect.width;
    this.setValue(Math.max(0, Math.min(1, ratio)) * 100, false);
  };

  DenoiseWipeSlider.prototype.render = function () {
    var self = this;
    this.root.innerHTML = '';

    this.layerEls = this.frames.map(function (f, i) {
      return el('img', {
        className: 'sd-denoise-layer',
        src: f.src,
        alt: i === self.frames.length - 1 ? '小猫在夜空下看月亮' : '',
        draggable: false,
        style: 'z-index:' + (i + 1) + ';opacity:' + (i === 0 ? '1' : '0')
      });
    });

    this.veilEl = el('div', { className: 'sd-denoise-veil' });
    this.stagePillEl = el('span', { className: 'sd-denoise-pill', text: this._stageLabel(this.value) });
    var notePill = el('span', { className: 'sd-denoise-pill is-note', text: this.cornerTag });

    var viewport = el('div', { className: 'sd-denoise-viewport' },
      this.layerEls.concat([
        this.veilEl,
        el('div', { className: 'sd-denoise-top' }, [this.stagePillEl, notePill])
      ])
    );

    this.fillEl = el('div', { className: 'sd-denoise-fill' });
    this.thumbEl = el('div', { className: 'sd-denoise-thumb', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
    this.trackEl = el('div', {
      className: 'sd-denoise-track',
      role: 'slider',
      tabindex: 0,
      'aria-label': '把雪花擦清晰进度条',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(this.value))
    }, [this.fillEl, this.thumbEl]);

    this.trackEl.addEventListener('pointerdown', function (e) {
      self.stopAuto();
      self.dragging = true;
      self._updateFromClientX(e.clientX);
      try { self.trackEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    this.trackEl.addEventListener('pointermove', function (e) {
      if (!self.dragging) return;
      self._updateFromClientX(e.clientX);
    });
    var endDrag = function () { self.dragging = false; };
    this.trackEl.addEventListener('pointerup', endDrag);
    this.trackEl.addEventListener('pointercancel', endDrag);

    this.trackEl.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        self.stopAuto();
        self.setValue(self.value + 5, false);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        self.stopAuto();
        self.setValue(self.value - 5, false);
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        self.stopAuto();
        self.setValue(0, false);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        self.stopAuto();
        self.setValue(100, false);
      }
    });

    this.playBtn = el('button', {
      type: 'button',
      className: 'sd-btn sd-btn-blue',
      style: 'padding:7px 16px;font-size:13.5px;border-radius:999px',
      text: '▶ 慢慢擦干净',
      onClick: function () {
        if (self.autoRaf !== null || self.autoTimer !== null) {
          self.stopAuto();
        } else {
          self.playAuto();
        }
      }
    });

    var resetBtn = el('button', {
      type: 'button',
      className: 'sd-btn sd-btn-ghost',
      text: '↺ 回到雪花',
      onClick: function () {
        self.reset();
        if (self.onChange) self.onChange(0);
      }
    });

    var labelsRow = el('div', { className: 'sd-denoise-labels' }, [
      el('span', { text: this.leftLabel }),
      el('span', { text: this.midLabel }),
      el('span', { text: this.rightLabel })
    ]);

    var actionsRow = el('div', { className: 'sd-denoise-actions' }, [this.playBtn, resetBtn]);

    this.root.appendChild(el('div', { className: 'sd-denoise' }, [
      viewport,
      el('div', { className: 'sd-denoise-controls' }, [this.trackEl, labelsRow, actionsRow])
    ]));
  };

  /* =====================================================================
   * 8. HotspotInspectBoard — Responsive Percentage-Coordinate Flaw Finder
   * ===================================================================== */
  function HotspotInspectBoard(options) {
    options = options || {};
    this.root = options.container;
    this.imageSrc = options.imageSrc || '';
    this.fixedImageSrc = options.fixedImageSrc || '';
    this.alt = options.alt || '待检查插图';
    this.hotspots = options.hotspots || []; // [{ id, num, x, y, r, title, fixText }]
    this.onFoundChange = typeof options.onFoundChange === 'function' ? options.onFoundChange : null;
    this.onMiss = typeof options.onMiss === 'function' ? options.onMiss : null;
    this.foundIds = [];
    this.mode = 'flaws'; // 'flaws' | 'fixed'
    this.scanTimer = null;
    this.render();
  }

  HotspotInspectBoard.prototype.cancelPending = function () {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.scanOverlay) this.scanOverlay.classList.remove('is-scanning');
  };

  HotspotInspectBoard.prototype.getFoundIds = function () {
    return this.foundIds.slice();
  };

  HotspotInspectBoard.prototype.setMode = function (mode, animate) {
    var self = this;
    var targetMode = mode === 'fixed' ? 'fixed' : 'flaws';
    if (this.mode === targetMode && !animate) return;
    this.cancelPending();
    if (animate && !prefersReducedMotion() && this.scanOverlay) {
      this.scanOverlay.classList.remove('is-scanning');
      void this.scanOverlay.offsetWidth;
      this.scanOverlay.classList.add('is-scanning');
      this.scanTimer = setTimeout(function () {
        self.scanTimer = null;
        self.mode = targetMode;
        if (self.boardEl) self.boardEl.classList.toggle('is-fixed-mode', targetMode === 'fixed');
        if (self.scanOverlay) self.scanOverlay.classList.remove('is-scanning');
      }, 240);
    } else {
      this.mode = targetMode;
      if (this.boardEl) this.boardEl.classList.toggle('is-fixed-mode', targetMode === 'fixed');
    }
  };

  HotspotInspectBoard.prototype.revealAll = function () {
    var self = this;
    var changed = false;
    this.hotspots.forEach(function (h) {
      if (self.foundIds.indexOf(h.id) === -1) {
        self.foundIds.push(h.id);
        changed = true;
      }
    });
    this._syncSpots();
    if (changed && this.onFoundChange) {
      this.onFoundChange(this.getFoundIds(), null);
    }
  };

  HotspotInspectBoard.prototype.reset = function () {
    this.cancelPending();
    this.foundIds = [];
    this.mode = 'flaws';
    if (this.boardEl) this.boardEl.classList.remove('is-fixed-mode');
    this._syncSpots();
    if (this.onFoundChange) this.onFoundChange([], null);
  };

  HotspotInspectBoard.prototype._syncSpots = function () {
    var self = this;
    if (!this.spotsLayer) return;
    this.spotsLayer.innerHTML = '';
    this.hotspots.forEach(function (h) {
      if (self.foundIds.indexOf(h.id) === -1) return;
      var diam = (h.r * 2);
      var ring = el('div', {
        className: 'sd-spot-ring',
        style: 'left:' + h.x + '%;top:' + h.y + '%;width:' + diam + '%;aspect-ratio:1/1;'
      }, el('span', { className: 'sd-spot-num', text: String(h.num || '') }));
      self.spotsLayer.appendChild(ring);
    });
  };

  HotspotInspectBoard.prototype._handleClick = function (e) {
    if (this.mode === 'fixed' || !this.boardEl) return;
    var rect = this.boardEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var px = ((e.clientX - rect.left) / rect.width) * 100;
    var py = ((e.clientY - rect.top) / rect.height) * 100;
    var aspect = rect.width / rect.height;

    var hit = null;
    for (var i = 0; i < this.hotspots.length; i++) {
      var h = this.hotspots[i];
      var dx = px - h.x;
      var dy = (py - h.y) / aspect; // scale vertical distance into width % units
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= (h.r * 1.15)) {
        hit = h;
        break;
      }
    }

    if (hit) {
      if (this.foundIds.indexOf(hit.id) === -1) {
        this.foundIds.push(hit.id);
        this._syncSpots();
        if (this.onFoundChange) this.onFoundChange(this.getFoundIds(), hit);
      } else if (this.onFoundChange) {
        this.onFoundChange(this.getFoundIds(), hit);
      }
    } else {
      var ripple = el('span', {
        className: 'sd-spot-miss',
        style: 'left:' + px + '%;top:' + py + '%'
      });
      this.boardEl.appendChild(ripple);
      setTimeout(function () {
        if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      }, 540);
      if (this.onMiss) this.onMiss(px, py);
    }
  };

  HotspotInspectBoard.prototype.render = function () {
    var self = this;
    this.root.innerHTML = '';

    var flawImg = el('img', { className: 'sd-inspect-img is-flaw', src: this.imageSrc, alt: this.alt, draggable: false });
    var fixedImg = this.fixedImageSrc
      ? el('img', { className: 'sd-inspect-img is-fixed', src: this.fixedImageSrc, alt: '修好后的装订版', draggable: false })
      : null;
    this.spotsLayer = el('div', { className: 'sd-inspect-spots' });
    this.scanOverlay = el('div', { className: 'sd-scan-overlay' }, el('div', { className: 'sd-scan-beam' }));

    this.boardEl = el('div', {
      className: 'sd-inspect-board' + (this.mode === 'fixed' ? ' is-fixed-mode' : ''),
      onClick: function (e) { self._handleClick(e); }
    }, [flawImg, fixedImg, this.spotsLayer, this.scanOverlay]);

    this.root.appendChild(this.boardEl);
    this._syncSpots();
  };

  /* =====================================================================
   * 9. BookSpreadFlipper — Multi-Page Flip Compare & Ref Anchor Helper
   * ===================================================================== */
  function BookSpreadFlipper(options) {
    options = options || {};
    this.root = options.container;
    this.pages = options.pages || []; // [{ num, label, src, closedHint }]
    this.revealedCount = typeof options.initialRevealed === 'number' ? options.initialRevealed : 1;
    this.onRevealChange = typeof options.onRevealChange === 'function' ? options.onRevealChange : null;
    this.draggableIndex = typeof options.draggableIndex === 'number' ? options.draggableIndex : -1;
    this.onDragPageStart = typeof options.onDragPageStart === 'function' ? options.onDragPageStart : null;
    this.render();
  }

  BookSpreadFlipper.prototype.flipNext = function () {
    if (this.revealedCount < this.pages.length) {
      this.revealedCount += 1;
      this.render();
      if (this.onRevealChange) this.onRevealChange(this.revealedCount);
    }
    return this.revealedCount;
  };

  BookSpreadFlipper.prototype.flipAll = function () {
    this.revealedCount = this.pages.length;
    this.render();
    if (this.onRevealChange) this.onRevealChange(this.revealedCount);
  };

  BookSpreadFlipper.prototype.setRevealedCount = function (count) {
    this.revealedCount = Math.max(0, Math.min(this.pages.length, Number(count) || 0));
    this.render();
  };

  BookSpreadFlipper.prototype.reset = function (initial) {
    this.revealedCount = typeof initial === 'number' ? initial : 1;
    this.render();
  };

  BookSpreadFlipper.prototype.render = function () {
    var self = this;
    this.root.innerHTML = '';
    var row = el('div', { className: 'sd-spread-row' });

    this.pages.forEach(function (p, idx) {
      var isShown = idx < self.revealedCount;
      if (!isShown) {
        var closedCard = el('button', {
          type: 'button',
          className: 'sd-spread-card is-cover-closed',
          'aria-label': '翻开' + (p.label || ('第 ' + (idx + 1) + ' 页')),
          onClick: function () {
            if (self.revealedCount <= idx) {
              self.revealedCount = idx + 1;
              self.render();
              if (self.onRevealChange) self.onRevealChange(self.revealedCount);
            }
          }
        }, [
          el('span', { style: 'font-size:20px;font-weight:900;color:#62a6d4', text: '📖' }),
          el('span', { style: 'font-size:13.5px;font-weight:800', text: p.label || ('第 ' + (idx + 1) + ' 页') }),
          el('span', { style: 'font-size:11.5px;font-weight:700;color:#6f8aa3', text: p.closedHint || '点开翻看' })
        ]);
        row.appendChild(closedCard);
      } else {
        var cardAttrs = {
          className: 'sd-spread-card is-revealed',
          draggable: idx === self.draggableIndex
        };
        if (idx === self.draggableIndex) {
          cardAttrs.style = 'cursor:grab';
          cardAttrs.title = '拖到参考图格子里，或直接点「放入参考图」';
          cardAttrs.onDragstart = function (e) {
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'copy';
              e.dataTransfer.setData('text/plain', 'ref-page-1');
            }
            if (self.onDragPageStart) self.onDragPageStart(idx, p);
          };
        }
        var openCard = el('div', cardAttrs, [
          el('img', { src: p.src, alt: p.label || ('第 ' + (idx + 1) + ' 页'), draggable: false }),
          el('span', { className: 'sd-spread-tag', text: p.label || ('第 ' + (idx + 1) + ' 页') })
        ]);
        row.appendChild(openCard);
      }
    });

    this.root.appendChild(row);
  };

  global.StarryDeck = {
    StarryDeckEngine: StarryDeckEngine,
    CategorySortBoard: CategorySortBoard,
    ImageVariantLab: ImageVariantLab,
    ChatCompareStage: ChatCompareStage,
    FlipCardGrid: FlipCardGrid,
    FocalConclusionCard: FocalConclusionCard,
    DenoiseWipeSlider: DenoiseWipeSlider,
    HotspotInspectBoard: HotspotInspectBoard,
    BookSpreadFlipper: BookSpreadFlipper,
    showToast: showToast,
    typewriteText: typewriteText,
    staggerElements: staggerElements,
    prefersReducedMotion: prefersReducedMotion,
    el: el
  };
})(window);

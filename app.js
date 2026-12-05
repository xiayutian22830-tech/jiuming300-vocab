/*
 * 王无术《救你命300 · 核心1000词+V0底表》PWA 移动端与平板交互程序
 * 原著版权归原创者「王无术」所有；本程序为开源二创学习工具，仅供个人学习与非商业交流使用。
 */
(function () {
  'use strict';

  const DATA = window.VOCAB_DATA;
  const N = 1282;
  const STATE_KEY = 'wangwushu_jiuming1282_v1';
  const PREFS_KEY = 'wangwushu_jiuming1282_prefs_v1';

  if (!Array.isArray(DATA) || DATA.length !== N) {
    alert('词库加载异常，请刷新重试。');
    return;
  }

  const DEFAULT_PREFS = {
    theme: 'auto',
    autoSpeak: false,
    ttsEngine: 'tts',
    accent: 'en-US',
    rate: 0.95,
    splitView: true,
    swipeEnabled: true,
    shuffle: false
  };

  let state = loadState();
  let prefs = loadPrefs();
  let filter = 'all';
  let view = [];
  let pos = 0;
  let historyStack = [];
  let face = 'core';
  let revealed = false;
  let deferredInstallPrompt = null;
  let audioPlayer = null;
  let cachedVoices = [];

  const FILTER_GROUPS = {
    tier: [
      { id: 'all', name: '全部词库' },
      { id: 'core', name: '核心正表 (1–1000)' },
      { id: 't1', name: 'T1 · 考前3天急救 (1–300)' },
      { id: 't2', name: 'T2 · 英二过线拐点 (301–500)' },
      { id: 't3', name: 'T3 · 英一冲高封顶 (501–1000)' },
      { id: 'v0', name: '附录 V0 · 小学底表' }
    ],
    spec: [
      { id: 'logic', name: '专项 · 审题逻辑骨架词' },
      { id: 'sense', name: '专项 · 高频熟词僻义' },
      { id: 'diff', name: '专项 · 英一/英二差异补丁' },
      { id: 'freq', name: '高频解题 (≥ 5 次)' }
    ],
    state: [
      { id: 'todo', name: '只看还没判断的' },
      { id: 'review', name: '只看模糊 + 不认识' },
      { id: 'known', name: '只看已认识' }
    ]
  };

  const FILTER_NAME_MAP = {};
  Object.values(FILTER_GROUPS).flat().forEach(item => {
    FILTER_NAME_MAP[item.id] = item.name;
  });

  // 快捷 DOM 获取
  const $ = id => document.getElementById(id);

  // =========================================================================
  // 本地存储与设置管理
  // =========================================================================
  function loadState() {
    try {
      const s = localStorage.getItem(STATE_KEY);
      if (s && s.length === N && /^[0-3]+$/.test(s)) return s;
    } catch (e) {}
    return '0'.repeat(N);
  }

  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, state);
    } catch (e) {}
  }

  function setWordState(index, val) {
    state = state.slice(0, index) + val + state.slice(index + 1);
    saveState();
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) return Object.assign({}, DEFAULT_PREFS, JSON.parse(raw));
    } catch (e) {}
    return Object.assign({}, DEFAULT_PREFS);
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (e) {}
  }

  // =========================================================================
  // 词库筛选与统计
  // =========================================================================
  function tagsFor(tag) {
    const out = [];
    for (let i = 0; i < N; i++) {
      if ((DATA[i][10] || []).includes(tag)) out.push(i);
    }
    return out;
  }

  function listFor(k) {
    if (k === 'logic') return tagsFor('逻辑词');
    if (k === 'sense') return tagsFor('熟词僻义');
    if (k === 'diff') return tagsFor('英一/英二差异');
    const out = [];
    for (let i = 0; i < N; i++) {
      const d = DATA[i];
      const s = state[i];
      const id = d[0];
      if (
        k === 'all' ||
        (k === 'core' && id <= 1000) ||
        (k === 't1' && id <= 300) ||
        (k === 't2' && id >= 301 && id <= 500) ||
        (k === 't3' && id >= 501 && id <= 1000) ||
        (k === 'v0' && d[1] === 'V0') ||
        (k === 'freq' && d[5] >= 5) ||
        (k === 'todo' && s === '0') ||
        (k === 'review' && (s === '2' || s === '3')) ||
        (k === 'known' && s === '1')
      ) {
        out.push(i);
      }
    }
    return out;
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function getCounts() {
    const c = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) c[+state[i]]++;
    return c;
  }

  // =========================================================================
  // 工具函数
  // =========================================================================
  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }

  function highlight(text, word) {
    if (!text) return '';
    const base = word.replace(/\s+(to|of|than|with|rather than)$/i, '').split(/\s+/)[0];
    if (!base) return esc(text);
    const re = new RegExp('(' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:s|es|ed|ing|er|est)?)(?=[^A-Za-z]|$)', 'gi');
    let out = '';
    let last = 0;
    String(text).replace(re, (m, _, offset) => {
      out += esc(text.slice(last, offset)) + '<span class="highlight">' + esc(m) + '</span>';
      last = offset + m.length;
      return m;
    });
    return out + esc(text.slice(last));
  }

  function vibrate(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // =========================================================================
  // 主题与布局偏好应用
  // =========================================================================
  function applyPrefsToUI() {
    document.documentElement.setAttribute('data-theme', prefs.theme);
    document.body.classList.toggle('split-mode', !!prefs.splitView);
    $('btn-toggle-shuffle').classList.toggle('active-toggle', !!prefs.shuffle);

    // 同步状态栏颜色（iOS/Android 顶部栏更融洽）
    const isDark =
      prefs.theme === 'dark' ||
      (prefs.theme === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const metaTheme = $('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0c141c' : '#f3f7fb');

    // 同步设置弹窗控件值
    $('set-auto-speak').checked = !!prefs.autoSpeak;
    $('set-tts-engine').value = prefs.ttsEngine;
    $('set-accent').value = prefs.accent;
    $('set-rate').value = String(prefs.rate);
    $('set-split-view').checked = !!prefs.splitView;
    $('set-swipe').checked = !!prefs.swipeEnabled;
    $('set-theme').value = prefs.theme;

    updateCardHint();
  }

  function updateCardHint() {
    const isWide = window.innerWidth >= 900;
    const hint = $('card-hint');
    if (!hint) return;
    if (isWide) {
      hint.textContent = prefs.swipeEnabled
        ? '点击释义区展开 · 触屏可左/上/右滑快筛 · 键盘 1/2/3 判定 · Space 展开 · S/R 朗读'
        : '点击释义区展开 · 键盘 1/2/3 判定 · Space 展开 · S 读词 · R 读例句 · Bksp 撤销';
    } else {
      hint.textContent = prefs.swipeEnabled
        ? '点释义区展开 · 左滑不认识 · 上滑模糊 · 右滑认识'
        : '点击释义区展开 · 点击底部按钮完成判定';
    }
  }

  // =========================================================================
  // 语音朗读引擎（离线系统 TTS + 可选在线词典音频兜底）
  // =========================================================================
  function refreshVoices() {
    if (window.speechSynthesis && typeof window.speechSynthesis.getVoices === 'function') {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    }
  }
  refreshVoices();
  if (window.speechSynthesis && 'onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  function pickBestVoice(lang) {
    if (!cachedVoices.length) refreshVoices();
    const prefix = lang.toLowerCase();
    const exact = cachedVoices.filter(v => (v.lang || '').toLowerCase().replace('_', '-') === prefix);
    const preferred = exact.find(v => /samantha|alex|daniel|serena|google|natural|enhanced/i.test(v.name));
    if (preferred) return preferred;
    if (exact.length) return exact[0];
    const anyEn = cachedVoices.find(v => (v.lang || '').toLowerCase().startsWith('en'));
    return anyEn || null;
  }

  function speakText(text, isExample) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return;

    // 停止旧语音
    if (audioPlayer) {
      try { audioPlayer.pause(); } catch (e) {}
      audioPlayer = null;
    }
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }

    // 在线词典语音模式（仅在联网且非长句或用户主动选择时优先尝试）
    if (prefs.ttsEngine === 'online' && navigator.onLine && cleaned.length <= 260) {
      const type = prefs.accent === 'en-GB' ? 1 : 2;
      const url = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(cleaned) + '&type=' + type;
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.75, Math.min(1.25, Number(prefs.rate) || 0.95));
      audioPlayer = audio;
      audio.play().catch(() => {
        speakWithSystemTTS(cleaned, isExample);
      });
      return;
    }

    speakWithSystemTTS(cleaned, isExample);
  }

  function speakWithSystemTTS(text, isExample) {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      showToast('当前浏览器不支持离线语音，可在设置切换在线词典音');
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = prefs.accent || 'en-US';
      const voice = pickBestVoice(u.lang);
      if (voice) u.voice = voice;
      const baseRate = Number(prefs.rate) || 0.95;
      u.rate = isExample ? Math.max(0.75, baseRate - 0.05) : baseRate;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch (e) {
      showToast('语音播放失败，请检查设备是否静音');
    }
  }

  function speakCurrentWord() {
    if (pos < 0 || !view.length) return;
    speakText(DATA[view[pos]][2], false);
  }

  function speakCurrentExample() {
    if (pos < 0 || !view.length) return;
    const d = DATA[view[pos]];
    if (!d[7]) {
      showToast('附录 V0 词汇无真题例句');
      return;
    }
    const t = d[7].replace(/___\s*->\s*\[[A-Z]\]/g, '');
    speakText(t, true);
  }

  // =========================================================================
  // 渲染逻辑
  // =========================================================================
  function renderSidebarFilters() {
    const renderList = (containerId, items) => {
      const box = $(containerId);
      box.innerHTML = items.map(item => {
        const count = listFor(item.id).length;
        const active = item.id === filter ? ' active' : '';
        return '<button type="button" class="filter-item' + active + '" data-filter="' + item.id + '">' +
          '<span>' + esc(item.name) + '</span>' +
          '<span class="filter-badge">' + count + '</span>' +
          '</button>';
      }).join('');
    };
    renderList('filter-tier-list', FILTER_GROUPS.tier);
    renderList('filter-spec-list', FILTER_GROUPS.spec);
    renderList('filter-state-list', FILTER_GROUPS.state);
  }

  function renderMeta(d) {
    const id = d[0];
    const tier = d[1];
    const num = tier === 'V0' ? id - 1000 : id;
    const leftHtml =
      '<span class="badge ' + (tier === 'V0' ? 'v0' : '') + '">' + tier + ' · #' + String(num).padStart(3, '0') + '</span>' +
      (d[10] || []).map(t => {
        const cls = t === '逻辑词' ? 'logic' : t === '熟词僻义' ? 'sense' : t === '英一/英二差异' ? 'diff' : '';
        return '<span class="tag ' + cls + '">' + esc(t) + '</span>';
      }).join('');
    const rightText = tier === 'V0' ? '零门槛小学底表' : '解题 ' + d[5] + ' 次 · ' + d[6];

    $('meta-left').innerHTML = leftHtml;
    $('meta-right').textContent = rightText;
  }

  function renderCore(d) {
    const el = $('panel-core');
    const warn = /非“|非"|……|易混|防坑/.test(d[4]);
    const content = revealed
      ? '<div><span class="pos">' + esc(d[3]) + '</span> · ' + esc(d[4]) + '</div>'
      : '<div>轻点此处展开「词性 + 真题核心考义」</div>';

    el.innerHTML =
      '<div class="panel-heading"><span>核心考义</span><span>' + (revealed ? '已展开' : '点击显示') + '</span></div>' +
      '<div class="core-box' + (warn && revealed ? ' warning' : '') + (revealed ? '' : ' hidden-state') + '">' +
      content +
      '</div>';

    $('b-reveal-toggle').textContent = revealed ? '🙈 隐藏' : '👁 释义';
  }

  function renderExample(d) {
    const el = $('panel-example');
    if (d[1] === 'V0' || !d[7]) {
      el.innerHTML =
        '<div class="panel-heading"><span>真题例句 &amp; 顺译</span></div>' +
        '<div class="v0-note">该词收录于《附录 · 透明底表 V0》，原表未收录真题例句，建议直接掌握基础释义即可。</div>';
      $('b-say-example-bar').disabled = true;
      return;
    }
    $('b-say-example-bar').disabled = false;
    el.innerHTML =
      '<div class="panel-heading"><span>真题例句 &amp; 顺译</span><span class="source-pill">' + esc(d[9]) + '</span></div>' +
      '<div class="example-box">' +
        '<div class="example-head">' +
          '<span class="source-pill">' + esc(d[9]) + '</span>' +
          '<button type="button" class="speak-pill" id="b-say-example-inline">🔊 朗读整句</button>' +
        '</div>' +
        '<div class="example-en">' + highlight(d[7], d[2]) + '</div>' +
        '<div class="example-zh">' + esc(d[8]) + '</div>' +
      '</div>';

    const btn = $('b-say-example-inline');
    if (btn) btn.onclick = e => { e.stopPropagation(); speakCurrentExample(); };
  }

  function isSplitActive() {
    return !!prefs.splitView && window.innerWidth >= 1024;
  }

  function setFace(next) {
    face = next;
    const split = isSplitActive();
    $('panel-core').hidden = !split && next !== 'core';
    $('panel-example').hidden = !split && next !== 'example';
    $('tab-core').classList.toggle('active', next === 'core');
    $('tab-example').classList.toggle('active', next === 'example');
  }

  function renderStats() {
    const c = getCounts();
    const judged = N - c[0];
    const pct = ((100 * judged) / N).toFixed(1) + '%';

    $('m-total').textContent = N;
    $('m-judged').textContent = judged;
    $('m-know').textContent = c[1];
    $('m-mid').textContent = c[2];
    $('m-no').textContent = c[3];
    $('m-fill').style.width = pct;

    $('s-progress-pct').textContent = pct;
    $('s-fill').style.width = pct;
    $('s-know').textContent = c[1];
    $('s-mid').textContent = c[2];
    $('s-no').textContent = c[3];
    $('s-todo').textContent = c[0];

    $('c-know').textContent = c[1];
    $('c-mid').textContent = c[2];
    $('c-no').textContent = c[3];
  }

  function render(shouldAutoSpeak) {
    renderStats();
    renderSidebarFilters();

    $('current-filter-name').textContent = FILTER_NAME_MAP[filter] || '全部词库';
    $('b-undo').disabled = historyStack.length === 0;

    if (pos < 0 || !view.length) {
      $('quiz-stage').hidden = true;
      $('done-stage').hidden = false;
      $('top-pos').textContent = '0 / 0';
      const c = getCounts();
      $('done-text').textContent =
        '当前总计：认识 ' + c[1] + ' · 模糊 ' + c[2] + ' · 不认识 ' + c[3] + ' · 未判断 ' + c[0] + '。可以切换其他分组继续刷词，或导出词表复习。';
      return;
    }

    $('quiz-stage').hidden = false;
    $('done-stage').hidden = true;
    $('top-pos').textContent = (pos + 1) + ' / ' + view.length;

    const d = DATA[view[pos]];
    renderMeta(d);
    $('word').textContent = d[2];
    $('vocab-id').textContent = d[1] === 'V0' ? '附录 V0 · 基础释义补全' : '核心正表 · 2020–2026 真题';

    renderCore(d);
    renderExample(d);
    setFace(face);

    // 切词后重置内容区滚动位置
    const panelsWrap = $('panels-wrap');
    if (panelsWrap) panelsWrap.scrollTop = 0;

    if (shouldAutoSpeak && prefs.autoSpeak) {
      speakCurrentWord();
    }
  }

  // =========================================================================
  // 核心快筛流程
  // =========================================================================
  function firstUnjudged() {
    for (let k = 0; k < view.length; k++) {
      if (state[view[k]] === '0') return k;
    }
    return -1;
  }

  function nextPositionAfterJudge() {
    if (!view.length) return -1;
    // 在状态筛选下（如 todo / review），重新计算列表以防残留已移除词条
    if (filter === 'todo' || filter === 'review' || filter === 'known') {
      const nextList = listFor(filter);
      view = prefs.shuffle ? shuffleArray(nextList) : nextList;
      if (!view.length) return -1;
      return Math.min(pos, view.length - 1);
    }
    for (let step = 1; step <= view.length; step++) {
      const k = (pos + step) % view.length;
      if (state[view[k]] === '0') return k;
    }
    return (pos + 1) % view.length;
  }

  function judge(val) {
    if (pos < 0 || !view.length) return;
    const wordIdx = view[pos];
    historyStack.push([wordIdx, state[wordIdx], filter]);
    if (historyStack.length > 200) historyStack.shift();

    setWordState(wordIdx, val);
    vibrate(12);

    pos = nextPositionAfterJudge();
    face = 'core';
    revealed = false;
    render(true);
  }

  function undo() {
    const last = historyStack.pop();
    if (!last) return;
    setWordState(last[0], last[1]);
    vibrate(8);

    // 重新同步当前筛选视图，确保撤销的词可见
    if (filter === 'todo' || filter === 'review' || filter === 'known') {
      view = listFor(filter);
    }
    const idxInView = view.indexOf(last[0]);
    if (idxInView >= 0) {
      pos = idxInView;
    } else {
      // 如果撤销的词不在当前状态筛选下，切回全部或保持当前位置
      view.unshift(last[0]);
      pos = 0;
    }
    face = 'core';
    revealed = false;
    render(false);
    showToast('已撤销：' + DATA[last[0]][2]);
  }

  function stepBrowse(delta) {
    if (!view.length) return;
    pos = (pos + delta + view.length) % view.length;
    face = 'core';
    revealed = false;
    render(true);
  }

  function applyFilter(k, closeMenu) {
    filter = k;
    const raw = listFor(k);
    view = prefs.shuffle ? shuffleArray(raw) : raw;
    pos = firstUnjudged();
    if (pos < 0) pos = view.length ? 0 : -1;
    face = 'core';
    revealed = false;
    render(false);
    if (closeMenu) closeSidebar();
  }

  function jumpToWord(wordIndex) {
    // 优先在当前视图查找；找不到则切到 all 定位
    let idx = view.indexOf(wordIndex);
    if (idx < 0) {
      filter = 'all';
      view = listFor('all');
      idx = view.indexOf(wordIndex);
    }
    pos = idx >= 0 ? idx : 0;
    face = 'core';
    revealed = true;
    render(false);
    closeModal('modal-search');
    closeSidebar();
    showToast('已定位：' + DATA[wordIndex][2]);
  }

  // =========================================================================
  // 卡片手势滑动交互（手机 & 平板触屏）
  // =========================================================================
  function setupSwipeGestures() {
    const card = $('flashcard');
    const viewport = $('card-viewport');
    const stampKnow = $('stamp-know');
    const stampNo = $('stamp-no');
    const stampMid = $('stamp-mid');

    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    let tracking = false;
    let lockedAxis = null; // 'swipe' | 'scroll'

    function resetStamps() {
      stampKnow.style.opacity = '0';
      stampNo.style.opacity = '0';
      stampMid.style.opacity = '0';
    }

    function resetCardPosition() {
      card.classList.add('animating');
      card.style.transform = '';
      card.style.opacity = '';
      resetStamps();
      setTimeout(() => card.classList.remove('animating'), 250);
    }

    function flyOutAndJudge(dir, val) {
      card.classList.add('animating');
      if (dir === 'right') card.style.transform = 'translate3d(125%, 18px, 0) rotate(14deg)';
      if (dir === 'left') card.style.transform = 'translate3d(-125%, 18px, 0) rotate(-14deg)';
      if (dir === 'up') card.style.transform = 'translate3d(0, -110%, 0) scale(0.94)';
      card.style.opacity = '0';

      setTimeout(() => {
        card.classList.remove('animating');
        card.style.transform = '';
        card.style.opacity = '';
        resetStamps();
        judge(val);
      }, 200);
    }

    viewport.addEventListener('touchstart', e => {
      if (!prefs.swipeEnabled || e.touches.length !== 1) return;
      // 忽略按钮点击
      if (e.target.closest('button')) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      dx = 0;
      dy = 0;
      tracking = true;
      lockedAxis = null;
      card.classList.remove('animating');
    }, { passive: true });

    viewport.addEventListener('touchmove', e => {
      if (!tracking || e.touches.length !== 1) return;
      const t = e.touches[0];
      dx = t.clientX - startX;
      dy = t.clientY - startY;

      if (!lockedAxis) {
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        const panels = $('panels-wrap');
        const insideScrollable = e.target.closest('.panels-wrap') && panels && panels.scrollHeight > panels.clientHeight + 4;
        // 明显横向滑动，或在非滚动区明显上滑，才判定为卡片手势
        if (Math.abs(dx) > Math.abs(dy) * 1.15 || (!insideScrollable && dy < -18 && Math.abs(dx) < 40)) {
          lockedAxis = 'swipe';
        } else {
          lockedAxis = 'scroll';
          tracking = false;
          return;
        }
      }

      if (lockedAxis === 'swipe') {
        e.preventDefault();
        const rot = dx * 0.045;
        const moveY = dy < 0 ? dy * 0.55 : dy * 0.2;
        card.style.transform = 'translate3d(' + dx + 'px, ' + moveY + 'px, 0) rotate(' + rot + 'deg)';

        resetStamps();
        if (dx > 28) {
          stampKnow.style.opacity = String(Math.min(1, (dx - 28) / 70));
        } else if (dx < -28) {
          stampNo.style.opacity = String(Math.min(1, (-dx - 28) / 70));
        } else if (dy < -32 && Math.abs(dx) < 48) {
          stampMid.style.opacity = String(Math.min(1, (-dy - 32) / 70));
        }
      }
    }, { passive: false });

    viewport.addEventListener('touchend', () => {
      if (!tracking || lockedAxis !== 'swipe') {
        tracking = false;
        return;
      }
      tracking = false;
      const thresholdX = Math.min(110, window.innerWidth * 0.24);
      if (dx > thresholdX) {
        flyOutAndJudge('right', '1');
      } else if (dx < -thresholdX) {
        flyOutAndJudge('left', '3');
      } else if (dy < -88 && Math.abs(dx) < 60) {
        flyOutAndJudge('up', '2');
      } else {
        resetCardPosition();
      }
    });

    viewport.addEventListener('touchcancel', () => {
      if (tracking) {
        tracking = false;
        resetCardPosition();
      }
    });
  }

  // =========================================================================
  // 导出与移动端系统分享
  // =========================================================================
  function buildExportPayload(kind) {
    const ids = view.length ? view : Array.from({ length: N }, (_, i) => i);
    let body = '';
    let title = '';
    if (kind === 'words') {
      body = [...new Set(ids.map(i => DATA[i][2]))].join('\r\n') + '\r\n';
      title = '纯词表';
    } else {
      const lines = [
        '王无术教研《王无术极乐宝典·单词篇｜零基础 1000 词三阶救命词表》原著溯源；本文件为开源二创学习工具，仅供个人学习与非商业交流使用。',
        ''
      ];
      for (const i of ids) {
        const d = DATA[i];
        lines.push('[' + d[0] + '] ' + d[2] + ' | ' + d[1] + ' | ' + d[3] + ' ' + d[4]);
        if (d[7]) lines.push('真题：' + d[7]);
        if (d[8]) lines.push('顺译：' + d[8]);
        lines.push('');
      }
      body = lines.join('\r\n');
      title = '复习笔记';
    }
    const filename = '王无术救命词表_' + title + '_' + ids.length + '条.txt';
    return { body, title, filename, count: ids.length };
  }

  async function copyTextToClipboard(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(okMsg || '已复制到剪贴板');
        return true;
      }
    } catch (e) {}
    // 兜底复制方案
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    showToast(ok ? (okMsg || '已复制到剪贴板') : '复制失败，请尝试下载文件');
    return ok;
  }

  async function shareExport(kind) {
    const payload = buildExportPayload(kind);
    if (navigator.share) {
      try {
        const file = new File([payload.body], payload.filename, { type: 'text/plain;charset=utf-8' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: payload.filename, files: [file] });
          return;
        }
        await navigator.share({ title: payload.filename, text: payload.body });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    downloadExport(kind);
  }

  function downloadExport(kind) {
    const payload = buildExportPayload(kind);
    const blob = new Blob([payload.body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = payload.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showToast('已开始下载 ' + payload.filename);
  }

  // =========================================================================
  // 学习进度压缩编码与跨设备恢复（手机 <-> 平板）
  // =========================================================================
  function encodeProgressCode() {
    const byteLen = Math.ceil(N / 4);
    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < N; i++) {
      const val = Number(state[i]) & 3;
      bytes[i >> 2] |= val << ((i & 3) * 2);
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return 'WWS1:' + btoa(bin);
  }

  function decodeProgressCode(raw) {
    const text = String(raw || '').trim();
    if (!text.startsWith('WWS1:')) return null;
    try {
      const bin = atob(text.slice(5).replace(/\s+/g, ''));
      const byteLen = Math.ceil(N / 4);
      if (bin.length !== byteLen) return null;
      const chars = new Array(N);
      for (let i = 0; i < N; i++) {
        const b = bin.charCodeAt(i >> 2);
        const val = (b >> ((i & 3) * 2)) & 3;
        chars[i] = String(val);
      }
      return chars.join('');
    } catch (e) {
      return null;
    }
  }

  // =========================================================================
  // 查词实时搜索
  // =========================================================================
  function renderSearchResults(query) {
    const q = String(query || '').trim().toLowerCase();
    const box = $('search-results');
    const meta = $('search-meta');

    if (!q) {
      meta.textContent = '输入英文、中文释义或词号（1–1282）快速定位';
      box.innerHTML = '';
      return;
    }

    const matches = [];
    for (let i = 0; i < N; i++) {
      const d = DATA[i];
      if (
        String(d[0]) === q ||
        d[2].toLowerCase().includes(q) ||
        d[4].toLowerCase().includes(q)
      ) {
        matches.push(i);
        if (matches.length >= 40) break;
      }
    }

    meta.textContent = matches.length
      ? '找到 ' + matches.length + (matches.length === 40 ? '+' : '') + ' 条匹配结果，点击直接跳转：'
      : '未找到匹配的单词';

    const statusTag = s => (s === '1' ? '认识' : s === '2' ? '模糊' : s === '3' ? '不认识' : '未判');
    box.innerHTML = matches.map(i => {
      const d = DATA[i];
      return '<button type="button" class="search-row" data-jump="' + i + '">' +
        '<div>' +
          '<div class="search-word">' + esc(d[2]) + ' <span class="vocab-id">(' + d[1] + ' #' + d[0] + ')</span></div>' +
          '<div class="search-def">' + esc(d[3] + ' ' + d[4]) + '</div>' +
        '</div>' +
        '<span class="filter-badge">' + statusTag(state[i]) + '</span>' +
      '</button>';
    }).join('');
  }

  // =========================================================================
  // 侧边抽屉与弹窗控制
  // =========================================================================
  function openSidebar() {
    $('sidebar').classList.add('open');
    $('drawer-backdrop').classList.add('open');
  }

  function closeSidebar() {
    $('sidebar').classList.remove('open');
    $('drawer-backdrop').classList.remove('open');
  }

  function openModal(id) {
    closeSidebar();
    const modal = $(id);
    if (!modal) return;
    if (id === 'modal-export') {
      const count = view.length || N;
      $('export-summary').textContent = '当前筛选「' + (FILTER_NAME_MAP[filter] || filter) + '」，共 ' + count + ' 词。';
    }
    if (id === 'modal-search') {
      $('search-input').value = '';
      renderSearchResults('');
      setTimeout(() => $('search-input').focus(), 60);
    }
    modal.hidden = false;
  }

  function closeModal(id) {
    const modal = $(id);
    if (modal) modal.hidden = true;
  }

  function isAnyModalOpen() {
    return Array.from(document.querySelectorAll('.modal')).some(m => !m.hidden);
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  function bindEvents() {
    // 抽屉控制
    $('btn-open-sidebar').onclick = openSidebar;
    $('btn-group-chip').onclick = () => {
      if (window.innerWidth < 900) openSidebar();
    };
    $('btn-close-sidebar').onclick = closeSidebar;
    $('drawer-backdrop').onclick = closeSidebar;

    // 侧边栏分组点击（事件委托）
    $('sidebar').addEventListener('click', e => {
      const btn = e.target.closest('.filter-item');
      if (btn && btn.dataset.filter) {
        applyFilter(btn.dataset.filter, true);
      }
    });

    // 卡片交互
    $('panel-core').onclick = () => {
      revealed = !revealed;
      if (pos >= 0 && view.length) renderCore(DATA[view[pos]]);
    };
    $('b-reveal-toggle').onclick = () => {
      revealed = !revealed;
      if (pos >= 0 && view.length) renderCore(DATA[view[pos]]);
    };
    $('tab-core').onclick = () => setFace('core');
    $('tab-example').onclick = () => setFace('example');

    // 底部判定与辅助按钮
    $('b-know').onclick = () => judge('1');
    $('b-mid').onclick = () => judge('2');
    $('b-no').onclick = () => judge('3');
    $('b-undo').onclick = undo;
    $('b-say').onclick = speakCurrentWord;
    $('b-say-example-bar').onclick = speakCurrentExample;
    $('b-prev-card').onclick = () => stepBrowse(-1);
    $('b-next-card').onclick = () => stepBrowse(1);

    // 完成页按钮
    $('done-review').onclick = () => applyFilter('review', false);
    $('done-all').onclick = () => applyFilter('all', false);
    $('done-export').onclick = () => openModal('modal-export');

    // 顶部快捷按钮
    $('btn-quick-search').onclick = () => openModal('modal-search');
    $('btn-open-search').onclick = () => openModal('modal-search');
    $('btn-open-export').onclick = () => openModal('modal-export');
    $('btn-open-backup').onclick = () => openModal('modal-backup');
    $('btn-open-settings').onclick = () => openModal('modal-settings');
    $('btn-top-settings').onclick = () => openModal('modal-settings');
    $('btn-install-guide').onclick = () => openModal('modal-install');
    $('btn-open-about').onclick = () => openModal('modal-about');

    $('btn-toggle-shuffle').onclick = () => {
      prefs.shuffle = !prefs.shuffle;
      savePrefs();
      applyPrefsToUI();
      applyFilter(filter, false);
      showToast(prefs.shuffle ? '已开启乱序模式' : '已切回词表顺序');
    };

    $('btn-toggle-theme').onclick = () => {
      const order = ['auto', 'light', 'dark'];
      const next = order[(order.indexOf(prefs.theme) + 1) % order.length];
      prefs.theme = next;
      savePrefs();
      applyPrefsToUI();
      showToast(next === 'dark' ? '已切换：暗黑护眼' : next === 'light' ? '已切换：浅色纸感' : '已切换：跟随系统');
    };

    // 关闭弹窗
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.onclick = () => closeModal(btn.dataset.close);
    });
    document.querySelectorAll('.modal').forEach(modal => {
      modal.addEventListener('click', e => {
        if (e.target === modal) modal.hidden = true;
      });
    });

    // 搜索框与跳转
    $('search-input').addEventListener('input', e => renderSearchResults(e.target.value));
    $('search-results').addEventListener('click', e => {
      const row = e.target.closest('.search-row');
      if (row && row.dataset.jump !== undefined) {
        jumpToWord(Number(row.dataset.jump));
      }
    });

    // 导出按钮
    $('x-words-share').onclick = () => shareExport('words');
    $('x-words-copy').onclick = () => copyTextToClipboard(buildExportPayload('words').body, '已复制纯词表');
    $('x-words-dl').onclick = () => downloadExport('words');
    $('x-notes-share').onclick = () => shareExport('notes');
    $('x-notes-copy').onclick = () => copyTextToClipboard(buildExportPayload('notes').body, '已复制复习笔记');
    $('x-notes-dl').onclick = () => downloadExport('notes');

    // 进度备份与同步
    $('btn-copy-backup').onclick = () => {
      const code = encodeProgressCode();
      copyTextToClipboard(code, '进度备份码已复制，可粘贴到平板或手机恢复');
    };
    $('btn-share-backup').onclick = async () => {
      const code = encodeProgressCode();
      if (navigator.share) {
        try {
          await navigator.share({ title: '救你命300 学习进度备份码', text: code });
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      copyTextToClipboard(code, '进度备份码已复制');
    };
    $('btn-restore-backup').onclick = () => {
      const decoded = decodeProgressCode($('backup-textarea').value);
      if (!decoded) {
        showToast('备份码格式无效，请确认完整粘贴 WWS1: 开头的内容');
        return;
      }
      state = decoded;
      saveState();
      historyStack = [];
      applyFilter(filter, false);
      closeModal('modal-backup');
      showToast('进度已成功恢复！');
    };
    $('btn-reset-progress').onclick = () => {
      if (!confirm('确定要清空全部 1,282 个单词的判定记录吗？建议先复制一份进度备份码。')) return;
      state = '0'.repeat(N);
      saveState();
      historyStack = [];
      applyFilter(filter, false);
      closeModal('modal-backup');
      showToast('学习进度已清空');
    };

    // 设置项监听
    $('set-auto-speak').onchange = e => { prefs.autoSpeak = e.target.checked; savePrefs(); };
    $('set-tts-engine').onchange = e => { prefs.ttsEngine = e.target.value; savePrefs(); };
    $('set-accent').onchange = e => { prefs.accent = e.target.value; savePrefs(); };
    $('set-rate').onchange = e => { prefs.rate = Number(e.target.value); savePrefs(); };
    $('set-split-view').onchange = e => { prefs.splitView = e.target.checked; savePrefs(); applyPrefsToUI(); setFace(face); };
    $('set-swipe').onchange = e => { prefs.swipeEnabled = e.target.checked; savePrefs(); applyPrefsToUI(); };
    $('set-theme').onchange = e => { prefs.theme = e.target.value; savePrefs(); applyPrefsToUI(); };

    // PWA 一键安装按钮（Android / Chrome / Edge）
    $('btn-trigger-pwa-install').onclick = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('正在安装到桌面...');
        closeModal('modal-install');
      }
      deferredInstallPrompt = null;
      $('native-install-box').hidden = true;
    };

    // 外接键盘 / 电脑快捷键（兼容原版快捷键 + 左右键浏览）
    document.addEventListener('keydown', e => {
      if (isAnyModalOpen()) {
        if (e.key === 'Escape') {
          document.querySelectorAll('.modal').forEach(m => (m.hidden = true));
        }
        return;
      }
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key;
      if (k === '1' || k === 'j' || k === 'J') { e.preventDefault(); judge('1'); }
      else if (k === '2' || k === 'k' || k === 'K') { e.preventDefault(); judge('2'); }
      else if (k === '3' || k === 'l' || k === 'L') { e.preventDefault(); judge('3'); }
      else if (k === ' ') {
        e.preventDefault();
        revealed = !revealed;
        if (pos >= 0 && view.length) renderCore(DATA[view[pos]]);
      } else if (k === 'Backspace') { e.preventDefault(); undo(); }
      else if (k === 's' || k === 'S') { e.preventDefault(); speakCurrentWord(); }
      else if (k === 'r' || k === 'R') { e.preventDefault(); speakCurrentExample(); }
      else if (k === 'e' || k === 'E' || k === 'Tab') { e.preventDefault(); setFace(face === 'core' ? 'example' : 'core'); }
      else if (k === 'ArrowLeft') { e.preventDefault(); stepBrowse(-1); }
      else if (k === 'ArrowRight') { e.preventDefault(); stepBrowse(1); }
    });

    window.addEventListener('resize', () => {
      updateCardHint();
      setFace(face);
    });
  }

  // =========================================================================
  // PWA Service Worker 与安装事件
  // =========================================================================
  function registerPWA() {
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      $('native-install-box').hidden = false;
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  // 启动初始化
  applyPrefsToUI();
  bindEvents();
  setupSwipeGestures();
  applyFilter('all', false);
  registerPWA();
})();

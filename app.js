/*
 * FreeCell UI Controller — Muji Minimalist Dual-Pane Desktop / 8-Col 3-Tab Mobile.
 * Uses pure FreeCellCore, FreeCellAI, PokerCards, QrEncode. Zero external dependencies.
 * MIT License (c) 2026 TaiOne.
 */
(() => {
  'use strict';

  const Core = window.FreeCellCore;
  const AI = window.FreeCellAI;
  const Cards = window.PokerCards;

  const PREF_KEY = 'freecell:v1:prefs';
  const STATS_KEY = 'freecell:v1:stats';
  const GAME_KEY = 'freecell:v1:game';
  const SCHEMA_VERSION = 1;

  // Safe browser storage wrapper (handles private mode / quota / corrupted JSON gracefully)
  function storageRead(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  function storageWrite(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  function storageClear(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }

  // Application state
  const prefs = Object.assign({
    schemaVersion: SCHEMA_VERSION,
    lang: '', // '' = auto detect
    felt: 'pine',
    shellTheme: 'warm',
    shellCustomColor: '#e6dfd3',
    fourColor: false,
    level: 6,
    evalOn: false,
    allowSolver: true,
    rules: { ...Core.DEFAULT_RULES }
  }, storageRead(PREF_KEY, {}));
  prefs.rules = Core.normalizeRules(prefs.rules);

  const statsMap = storageRead(STATS_KEY, { schemaVersion: SCHEMA_VERSION, buckets: {} });
  if (!statsMap.buckets || typeof statsMap.buckets !== 'object' || Array.isArray(statsMap.buckets)) statsMap.buckets = {};

  let state = null;
  let history = [];       // [{ state, move, autoMoves, token }]
  let histIndex = 0;      // points to current snapshot inside history
  let countedWin = false;
  let countedPlay = false;
  let autoTimer = null;
  let autoBaseState = null;
  let clockTimer = null;
  let hintHighlight = null; // { from, to, count }
  let lastEval = null;
  let dragState = null;
  let toastTimer = null;
  let resetStatsArmed = 0;
  let newDealArmed = 0;
  let newDealArmTimer = null;
  let challengeTarget = null; // { moves, sec } parsed from shared victory link
  let resultDismissed = false;
  let lastClickStamp = { id: '', time: 0 };

  const $ = id => document.getElementById(id);

  function getActiveLang() {
    const paramLang = new URLSearchParams(location.search).get('lang');
    if (paramLang && window.messages[paramLang]) return paramLang;
    if (prefs.lang && window.messages[prefs.lang]) return prefs.lang;
    return window.detectLanguage(navigator.languages || [], navigator.language);
  }

  function t(key, vars) {
    const lang = getActiveLang();
    const pack = window.messages[lang] || window.messages.en;
    let str = pack[key] != null ? pack[key] : (window.messages.en[key] || '');
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll('{' + k + '}', String(v));
      }
    }
    return str;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = msg;
    try {
      if (!el.matches(':popover-open')) el.showPopover();
    } catch {
      el.classList.add('show');
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try {
        if (el.matches(':popover-open')) el.hidePopover();
      } catch { /* ignore */ }
      el.classList.remove('show');
    }, 1850);
  }

  function savePrefs() {
    prefs.schemaVersion = SCHEMA_VERSION;
    storageWrite(PREF_KEY, prefs);
  }

  function saveGame() {
    if (!state) return;
    const tokens = history.slice(1, histIndex + 1).map(h => h.token).filter(Boolean);
    storageWrite(GAME_KEY, {
      schemaVersion: SCHEMA_VERSION,
      seed: state.seed,
      dailyKey: state.dailyKey,
      puzzleId: state.puzzleId,
      rules: state.rules,
      elapsedSec: state.elapsedSec,
      tokens,
      countedPlay,
      countedWin
    });
  }

  function bucketFor(rules) {
    const key = Core.rulesKey(rules);
    if (!statsMap.buckets[key]) {
      statsMap.buckets[key] = { plays: 0, wins: 0, bestMoves: null, bestTime: null };
    }
    return statsMap.buckets[key];
  }

  function saveStats() {
    statsMap.schemaVersion = SCHEMA_VERSION;
    storageWrite(STATS_KEY, statsMap);
  }

  function recordPlayStart() {
    if (countedPlay || (state && state.puzzleId)) return;
    countedPlay = true;
    const b = bucketFor(state.rules);
    b.plays += 1;
    saveStats();
  }

  function recordWin() {
    if (countedWin || (state && state.puzzleId)) return;
    countedWin = true;
    const b = bucketFor(state.rules);
    if (!countedPlay) { countedPlay = true; b.plays += 1; }
    b.wins += 1;
    if (b.bestMoves === null || state.moves < b.bestMoves) b.bestMoves = state.moves;
    const sec = Math.max(1, Math.floor(state.elapsedSec || 0));
    if (b.bestTime === null || sec < b.bestTime) b.bestTime = sec;
    saveStats();
  }

  function cancelDrag() {
    if (!dragState) return;
    dragState = null;
    const ghost = $('dragGhost');
    if (ghost) { ghost.hidden = true; ghost.replaceChildren(); }
    clearDropHighlights();
    for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
  }

  function stopAutoComplete(restoreBase = true) {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    if (autoBaseState) {
      const base = autoBaseState;
      autoBaseState = null;
      if (restoreBase && state && !state.won) {
        const keepTime = state.elapsedSec || 0;
        state = Core.cloneState(base);
        state.elapsedSec = keepTime;
      }
    }
  }

  function cleanup() {
    stopAutoComplete();
    cancelDrag();
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (newDealArmTimer) {
      clearTimeout(newDealArmTimer);
      newDealArmTimer = null;
    }
    if (window._fcResizeTimer) {
      clearTimeout(window._fcResizeTimer);
      window._fcResizeTimer = null;
    }
  }

  function disarmNewDeal() {
    newDealArmed = 0;
    if (newDealArmTimer) {
      clearTimeout(newDealArmTimer);
      newDealArmTimer = null;
    }
    const btn = $('tableNewBtn');
    if (btn) {
      btn.classList.remove('is-armed');
      btn.textContent = t('newRound');
    }
  }

  function requestNewDeal() {
    if (state && state.moves > 0 && !state.won) {
      const now = Date.now();
      if (now - newDealArmed > 3500) {
        newDealArmed = now;
        const btn = $('tableNewBtn');
        if (btn) {
          btn.classList.add('is-armed');
          btn.textContent = t('newRoundConfirmBtn');
        }
        clearTimeout(newDealArmTimer);
        newDealArmTimer = setTimeout(disarmNewDeal, 3500);
        showToast(t('newRoundConfirm'));
        return;
      }
    }
    disarmNewDeal();
    startRandomMsDeal(prefs.rules);
  }

  function startClock() {
    clearInterval(clockTimer);
    clockTimer = setInterval(() => {
      if (!state || state.won || document.visibilityState !== 'visible') return;
      if (state.moves === 0 && !autoTimer) return;
      state.elapsedSec = (state.elapsedSec || 0) + 1;
      const tm = $('hudTime');
      if (tm) tm.textContent = formatTime(state.elapsedSec);
    }, 1000);
  }

  function clearHint() {
    hintHighlight = null;
  }

  function initGame(newState, opts) {
    const o = opts || {};
    stopAutoComplete();
    cancelDrag();
    disarmNewDeal();
    clearHint();
    resultDismissed = false;
    if (!o.keepTarget) challengeTarget = null;
    state = Core.cloneState(newState);
    history = [{ state: Core.cloneState(state), move: null, autoMoves: [], token: '' }];
    histIndex = 0;
    countedPlay = Boolean(o.countedPlay);
    countedWin = Boolean(o.countedWin || state.won);
    lastEval = null;
    if (!o.skipSave) saveGame();
    renderAll();
    if (prefs.evalOn) runEval();
  }

  function startSeedDeal(seed, rulesOverride, dailyKey, opts) {
    const rules = Core.normalizeRules(rulesOverride || prefs.rules);
    const next = Core.createGame({ seed, rules, dailyKey });
    initGame(next, opts);
  }

  function startRandomMsDeal(rulesOverride) {
    const rand = new Uint32Array(1);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(rand);
    } else {
      rand[0] = Math.floor(Math.random() * 0xffffffff);
    }
    let seed = (rand[0] % Core.MAX_MS_DEAL) + 1;
    // Skip #11982 on random deals under standard 4-cell FreeCell so random games stay fair
    const r = Core.normalizeRules(rulesOverride || prefs.rules);
    if (Core.isKnownUnsolvable(seed, r)) seed = (seed % Core.MAX_MS_DEAL) + 1;
    startSeedDeal(seed, r, null);
  }

  function startPuzzleById(id, opts) {
    const pState = Core.loadPuzzle(id);
    if (!pState) return false;
    initGame(pState, opts);
    return true;
  }

  function commitMove(move, opts) {
    const o = opts || {};
    if (!state || state.won) return false;
    if (autoTimer && !o.fromAuto) return false;
    const res = Core.applyMove(state, move, { forceNoAuto: o.forceNoAuto });
    if (!res) {
      explainIllegalMove(move);
      return false;
    }
    if (!countedPlay && !state.puzzleId) recordPlayStart();
    disarmNewDeal();
    clearHint();

    // Truncate forward branch when branching from an undone state
    if (histIndex < history.length - 1) {
      history = history.slice(0, histIndex + 1);
    }
    const elapsed = state.elapsedSec || 0;
    state = res.state;
    state.elapsedSec = elapsed;
    const tok = Core.formatMoveToken(move);
    history.push({
      state: Core.cloneState(state),
      move,
      autoMoves: res.autoMoves,
      token: tok
    });
    histIndex = history.length - 1;

    if (state.won) {
      stopAutoComplete();
      resultDismissed = false;
      recordWin();
      showToast(state.puzzleId ? t('puzzleSolvedToast') : t('wonTitle'));
    }
    saveGame();
    renderAll();
    if (prefs.evalOn && !autoTimer) runEval();
    return true;
  }

  function explainIllegalMove(move) {
    if (!move || !move.to || move.to.type !== 'c') return;
    const dst = state.cascades[move.to.index];
    const cnt = move.count || 1;
    if (dst.length === 0 && state.rules.variant === 'eightoff') {
      let lead = -1;
      if (move.from.type === 't') lead = state.freeCells[move.from.index];
      else {
        const col = state.cascades[move.from.index];
        if (cnt <= col.length) lead = col[col.length - cnt];
      }
      if (lead !== -1 && Core.faceOf(lead) !== 12) {
        showToast(t('kingOnlyBlocked'));
        return;
      }
    }
    const isEmptyDst = dst.length === 0;
    const cap = Core.supermoveLimit(state, isEmptyDst);
    if (cnt > cap) {
      const fc = Core.emptyFreeCellCount(state);
      const ec = Math.max(0, Core.emptyCascadeCount(state) - (isEmptyDst ? 1 : 0));
      showToast(t('supermoveBlocked', { cap, fc, ec }));
    }
  }

  function undoMove() {
    const wasSweeping = Boolean(autoBaseState);
    stopAutoComplete();
    cancelDrag();
    if (wasSweeping) {
      clearHint();
      renderAll();
      if (prefs.evalOn) runEval();
      return;
    }
    if (histIndex <= 0) return;
    clearHint();
    resultDismissed = false;
    const keepTime = state.elapsedSec || 0;
    histIndex -= 1;
    state = Core.cloneState(history[histIndex].state);
    state.elapsedSec = keepTime;
    saveGame();
    renderAll();
    if (prefs.evalOn) runEval();
  }

  function redoMove() {
    stopAutoComplete();
    cancelDrag();
    if (histIndex >= history.length - 1) return;
    clearHint();
    const keepTime = state.elapsedSec || 0;
    histIndex += 1;
    state = Core.cloneState(history[histIndex].state);
    state.elapsedSec = keepTime;
    saveGame();
    renderAll();
    if (prefs.evalOn) runEval();
  }

  function jumpHistory(targetIdx) {
    stopAutoComplete();
    cancelDrag();
    if (targetIdx < 0 || targetIdx >= history.length || targetIdx === histIndex) return;
    clearHint();
    const keepTime = state.elapsedSec || 0;
    histIndex = targetIdx;
    state = Core.cloneState(history[histIndex].state);
    state.elapsedSec = keepTime;
    saveGame();
    renderAll();
    if (prefs.evalOn) runEval();
  }

  function runAutoComplete() {
    if (!state || state.won || !Core.canAutoComplete(state)) return;
    stopAutoComplete();
    cancelDrag();

    // When safeAuto is enabled, a single lowest-rank move deterministically sweeps the board in replayRecord;
    // animate card-by-card visually without recording incompatible intermediate forceNoAuto tokens.
    if (state.rules.safeAuto) {
      const baseState = Core.cloneState(state);
      const firstMove = Core.findNextAutoCompleteMove(baseState);
      const sweepRes = firstMove ? Core.applyMove(baseState, firstMove) : null;
      if (sweepRes && Core.isWon(sweepRes.state)) {
        autoBaseState = baseState;
        clearHint();
        const stepSafe = () => {
          if (!state || !autoBaseState) {
            stopAutoComplete(false);
            return;
          }
          const mv = Core.findNextAutoCompleteMove(state);
          const r = mv ? Core.applyMove(state, mv, { forceNoAuto: true }) : null;
          if (!r) {
            stopAutoComplete(true);
            renderAll();
            return;
          }
          const elapsed = state.elapsedSec || 0;
          state = r.state;
          state.elapsedSec = elapsed;
          state.moves = baseState.moves + 1;
          if (state.won) {
            autoTimer = null;
            autoBaseState = null;
            if (!countedPlay && !state.puzzleId) recordPlayStart();
            if (histIndex < history.length - 1) history = history.slice(0, histIndex + 1);
            state = Core.cloneState(sweepRes.state);
            state.elapsedSec = elapsed;
            history.push({
              state: Core.cloneState(state),
              move: firstMove,
              autoMoves: sweepRes.autoMoves,
              token: Core.formatMoveToken(firstMove)
            });
            histIndex = history.length - 1;
            resultDismissed = false;
            recordWin();
            showToast(state.puzzleId ? t('puzzleSolvedToast') : t('autoCompleteDone'));
            saveGame();
            renderAll();
            return;
          }
          renderTopMeta();
          renderBoard();
          autoTimer = setTimeout(stepSafe, 55);
        };
        stepSafe();
        return;
      }
    }

    const step = () => {
      if (!state || state.won) {
        stopAutoComplete();
        return;
      }
      const mv = Core.findNextAutoCompleteMove(state);
      if (!mv) {
        stopAutoComplete();
        return;
      }
      commitMove(mv, { forceNoAuto: true, fromAuto: true });
      if (state.won) {
        showToast(t('autoCompleteDone'));
        return;
      }
      autoTimer = setTimeout(step, 55);
    };
    step();
  }

  function runEval() {
    if (!state) return;
    const prevMove = history[histIndex]?.move || null;
    const res = AI.evaluateState(state, {
      level: prefs.level,
      allowSolver: prefs.allowSolver,
      lastMove: prevMove
    });
    lastEval = res;
    renderEvalPanel();
    renderMobileEvalBar();
    renderStatusBanner();
  }

  function requestHint() {
    if (!state || state.won || autoTimer) return;
    const prevMove = history[histIndex]?.move || null;
    const res = AI.evaluateState(state, {
      level: prefs.level,
      allowSolver: prefs.allowSolver,
      lastMove: prevMove
    });
    lastEval = res;
    if (res.topMoves && res.topMoves.length > 0) {
      hintHighlight = res.topMoves[0].move;
      showToast(`${t('evalHintToast')}: ${res.topMoves[0].label}`);
    } else {
      hintHighlight = null;
      showToast(t('evalNoMoves'));
    }
    renderBoard();
    renderEvalPanel();
    renderMobileEvalBar();
  }

  function playAiOneStep() {
    if (!state || state.won || autoTimer) return;
    const prevMove = history[histIndex]?.move || null;
    const mv = AI.pickMoveForLevel(state, prefs.level, { lastMove: prevMove });
    if (mv) commitMove(mv);
    else showToast(t('evalNoMoves'));
  }

  function ruleSummaryText(rules) {
    const r = Core.normalizeRules(rules);
    const vName = r.variant === 'bakers' ? t('varShortB')
      : r.variant === 'eightoff' ? t('varShortE') : t('varShortF');
    const cTag = t('cellsShort', { n: r.freeCells });
    const aTag = r.safeAuto ? t('autoOnShort') : t('autoOffShort');
    return `${vName} · ${cTag} · ${aTag}`;
  }

  function puzzleTitle(p) {
    const lang = getActiveLang();
    return (p.title && (p.title[lang] || p.title.en)) || p.id;
  }
  function puzzleGoal(p) {
    const lang = getActiveLang();
    return (p.goal && (p.goal[lang] || p.goal.en)) || '';
  }

  // Rendering helpers
  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, r) {
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r];
  }
  function relLum(rgb) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = ['warm', 'parchment', 'moss', 'stone', 'pineDark', 'walnut', 'custom'].includes(prefs.shellTheme) ? prefs.shellTheme : 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      metaBg = rgbToHex(bg);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', metaBg);
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#284a3b');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f4ec');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaBg);
    const swatchKeys = {
      warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss',
      stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut'
    };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const key = btn.dataset.swatch;
      const on = key === (SHELL_PRESETS[theme] ? theme : (theme === 'custom' ? '' : 'warm'));
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = t(swatchKeys[key] || 'shellWarm');
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const inp = $('helpShellColor');
    if (inp) { inp.value = customHex; inp.setAttribute('aria-label', t('shellCustom')); }
    const customWrap = inp?.closest('.shell-swatch-custom');
    if (customWrap) { customWrap.classList.toggle('active', theme === 'custom'); customWrap.title = t('shellCustom'); }
  }

  function applyLocale() {
    const lang = getActiveLang();
    const pack = window.messages[lang] || window.messages.en;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = pack.appTitle;

    for (const el of document.querySelectorAll('[data-text]')) {
      const k = el.getAttribute('data-text');
      if (pack[k] == null) continue;
      if (k.startsWith('help') || k === 'installApple' || k === 'installAndroid') {
        el.innerHTML = pack[k];
      } else {
        el.textContent = pack[k];
      }
    }

    // Populate language selector
    const langSel = $('language');
    if (langSel && langSel.options.length !== 19) {
      langSel.replaceChildren();
      const autoOpt = document.createElement('option');
      autoOpt.value = '';
      autoOpt.textContent = pack.autoLang;
      langSel.append(autoOpt);
      for (const [code, label] of Object.entries(window.LANG_NAMES)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = label;
        langSel.append(opt);
      }
    }
    if (langSel) {
      langSel.options[0].textContent = pack.autoLang;
      langSel.value = prefs.lang || '';
    }

    // Populate level selector
    const lvSel = $('levelSelect');
    if (lvSel) {
      lvSel.replaceChildren();
      for (let i = 1; i <= 6; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${pack.levelPrefix}${i}`;
        lvSel.append(opt);
      }
      lvSel.value = String(prefs.level);
    }

    const verEl = $('version');
    if (verEl && typeof RELEASE === 'string') {
      verEl.textContent = `${RELEASE} by TaiOne`;
    }

    // Sync appearance controls (unified inside Help dialog)
    document.documentElement.dataset.felt = prefs.felt || 'pine';
    if ($('helpFeltSelect')) $('helpFeltSelect').value = prefs.felt || 'pine';
    if ($('helpFourColor')) $('helpFourColor').checked = Boolean(prefs.fourColor);
    if ($('allowSolverToggle')) $('allowSolverToggle').checked = Boolean(prefs.allowSolver);
    applyShellTheme();
  }

  function renderTopMeta() {
    if (!state) return;
    const badge = $('modeBadge');
    if (badge) {
      if (state.puzzleId) badge.textContent = t('puzzleBadge');
      else if (state.dailyKey) badge.textContent = t('dailyBadge', { daily: state.dailyKey });
      else badge.textContent = t('dealBadge', { seed: state.seed });
    }
    if ($('ruleTag')) $('ruleTag').textContent = ruleSummaryText(state.rules);
    if ($('hudMoves')) $('hudMoves').textContent = String(state.moves);
    if ($('hudCap')) $('hudCap').textContent = String(Core.supermoveLimit(state, false));
    if ($('hudTime')) $('hudTime').textContent = formatTime(state.elapsedSec);

    const tb = $('targetBanner');
    if (tb) {
      if (challengeTarget && !state.won) {
        tb.textContent = t('targetBanner', { moves: challengeTarget.moves, time: formatTime(challengeTarget.sec) });
        tb.hidden = false;
      } else {
        tb.hidden = true;
      }
    }

    const pb = $('puzzleBanner');
    if (pb) {
      const p = state.puzzleId ? Core.getPuzzleById(state.puzzleId) : null;
      pb.hidden = !p;
      if (p) {
        $('puzzleBannerTitle').textContent = puzzleTitle(p);
        $('puzzleBannerGoal').textContent = puzzleGoal(p);
      }
    }

    // Undo / forward button states
    const canUndo = histIndex > 0;
    const canRedo = histIndex < history.length - 1;
    if ($('undoBtn')) $('undoBtn').disabled = !canUndo;
    if ($('redoBtn')) $('redoBtn').disabled = !canRedo;

    const canAuto = Core.canAutoComplete(state);
    const autoRow = $('autoCompleteRow');
    const autoBtn = $('autoCompleteBtn');
    if (autoRow) autoRow.hidden = !canAuto;
    if (autoBtn) autoBtn.hidden = !canAuto;

    const newBtn = $('tableNewBtn');
    if (newBtn && !newDealArmed) {
      newBtn.classList.remove('is-armed');
      newBtn.textContent = t('newRound');
    }

    const evalBtn = $('evalToggleBtn');
    if (evalBtn) evalBtn.setAttribute('aria-pressed', prefs.evalOn ? 'true' : 'false');

    const resOverlay = $('roundResult');
    if (resOverlay) {
      resOverlay.hidden = !state.won || resultDismissed;
      if (state.won) {
        $('resultSub').textContent = state.puzzleId
          ? t('wonPuzzleSub', { moves: state.moves, time: formatTime(state.elapsedSec) })
          : t('wonSub', { seed: state.seed, moves: state.moves, time: formatTime(state.elapsedSec) });
      }
    }
  }

  function renderStatusBanner() {
    const el = $('statusBanner');
    if (!el || !state) return;
    if (!state.puzzleId && Core.isKnownUnsolvable(state.seed, state.rules)) {
      el.textContent = t('unsolvableBanner');
      el.hidden = false;
      return;
    }
    if (!state.won && Core.listLegalMoves(state).length === 0) {
      el.textContent = t('deadlockBanner');
      el.hidden = false;
      return;
    }
    if (lastEval && lastEval.deadlock && !state.won) {
      el.textContent = t('deadlockBanner');
      el.hidden = false;
      return;
    }
    el.hidden = true;
  }

  function isCardHinted(locType, idx, cardPosFromEnd) {
    if (!hintHighlight) return false;
    const { from, count } = hintHighlight;
    if (from.type !== locType || from.index !== idx) return false;
    if (locType === 't') return true;
    return cardPosFromEnd < (count || 1);
  }

  function isSlotHintTarget(locType, idx) {
    if (!hintHighlight) return false;
    const dst = hintHighlight.to;
    if (dst.type !== locType) return false;
    if (locType === 'h') return true;
    return dst.index === idx;
  }

  function makeCardElement(cardId, opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opts.className;
    if (opts.hinted) btn.classList.add('hinted');
    btn.innerHTML = Cards.renderCardSVG(cardId, { fourColor: prefs.fourColor, hinted: opts.hinted });
    btn.setAttribute('aria-label', Cards.cardLabel(cardId));
    btn.dataset.cardId = String(cardId);
    btn.dataset.locType = opts.locType;
    btn.dataset.locIndex = String(opts.locIndex);
    if (opts.count != null) btn.dataset.count = String(opts.count);
    return btn;
  }

  function computeOverlapPx(colLen, colHeight, cardWidth) {
    const cardHeight = cardWidth * (100 / 70);
    const mobile = window.innerWidth <= 959;
    const preferred = mobile ? Math.max(22, Math.min(27, cardHeight * 0.41)) : Math.max(26, Math.min(40, cardHeight * 0.32));
    if (colLen <= 1 || colHeight <= cardHeight + 4) return preferred;
    const maxAllowed = (colHeight - cardHeight - 4) / (colLen - 1);
    return Math.max(15, Math.min(preferred, maxAllowed));
  }

  function renderBoard() {
    if (!state) return;
    const fcCount = state.freeCells.length;
    const topZone = $('topZone');
    if (topZone) {
      topZone.style.setProperty('--fc-cols', `${fcCount}fr`);
      topZone.style.setProperty('--fc-count', String(fcCount));
    }

    // Free cells
    const fcGroup = $('freeCellsGroup');
    if (fcGroup) {
      fcGroup.replaceChildren();
      for (let i = 0; i < fcCount; i++) {
        const slot = document.createElement('div');
        slot.id = `t${i}`;
        slot.className = 'pile-slot freecell-slot';
        slot.dataset.freeIndex = String(i);
        slot.setAttribute('aria-label', `${t('freeCellAria')} ${i + 1}`);
        const cid = state.freeCells[i];
        if (isSlotHintTarget('t', i)) slot.classList.add('hinted');
        if (cid !== -1) {
          slot.classList.add('has-cards');
          const btn = makeCardElement(cid, {
            className: 'kcard-btn',
            locType: 't',
            locIndex: i,
            count: 1,
            hinted: isCardHinted('t', i, 0)
          });
          attachPointerHandlers(btn, { type: 't', index: i }, 1);
          slot.append(btn);
        }
        fcGroup.append(slot);
      }
    }

    // Foundations
    for (let s = 0; s < 4; s++) {
      const slot = $(`f${s}`);
      if (!slot) continue;
      slot.replaceChildren();
      slot.classList.toggle('has-cards', state.foundations[s] > 0);
      let hintSuit = -1;
      if (isSlotHintTarget('h', s) && hintHighlight && hintHighlight.from) {
        const hf = hintHighlight.from;
        const hCid = hf.type === 't'
          ? state.freeCells[hf.index]
          : (state.cascades[hf.index] && state.cascades[hf.index][state.cascades[hf.index].length - 1]);
        if (typeof hCid === 'number' && hCid >= 0) hintSuit = Cards.suitOf(hCid);
      }
      slot.classList.toggle('hinted', hintSuit === s);
      if (state.foundations[s] > 0) {
        const topCard = Cards.makeCard(s, state.foundations[s] - 1);
        const div = document.createElement('div');
        div.className = 'kcard-btn';
        div.style.cursor = 'default';
        div.innerHTML = Cards.renderCardSVG(topCard, { fourColor: prefs.fourColor });
        div.setAttribute('aria-label', `${t('foundationAria')} ${Cards.cardLabel(topCard)}`);
        slot.append(div);
      }
    }

    // Cascades (8 columns)
    const sampleCol = $('col0');
    const colRect = sampleCol ? sampleCol.getBoundingClientRect() : { width: 44, height: 380 };
    const cardW = colRect.width > 16 ? colRect.width : (window.innerWidth <= 959 ? 44 : 84);
    const colH = colRect.height > 80 ? colRect.height : (window.innerHeight - 280);

    for (let c = 0; c < 8; c++) {
      const el = $(`col${c}`);
      if (!el) continue;
      el.replaceChildren();
      const col = state.cascades[c];
      el.classList.toggle('has-cards', col.length > 0);
      el.classList.toggle('hinted', isSlotHintTarget('c', c) && col.length === 0);
      const validTail = Core.validTailLength(col, state.rules.variant);
      const stepPx = computeOverlapPx(col.length, colH, cardW);

      for (let i = 0; i < col.length; i++) {
        const cid = col[i];
        const posFromEnd = col.length - 1 - i;
        const count = posFromEnd + 1;
        const movable = posFromEnd < validTail;
        const btn = makeCardElement(cid, {
          className: 'ccard',
          locType: 'c',
          locIndex: c,
          count,
          hinted: isCardHinted('c', c, posFromEnd)
        });
        btn.style.top = `${Math.round(i * stepPx)}px`;
        btn.style.zIndex = String(i + 1);
        if (!movable) {
          btn.style.cursor = 'default';
          btn.dataset.movable = '0';
        } else {
          btn.dataset.movable = '1';
          attachPointerHandlers(btn, { type: 'c', index: c }, count);
        }
        el.append(btn);
      }
    }
  }

  function renderStats() {
    const b = bucketFor(state.rules);
    $('statWins').textContent = String(b.wins);
    const rate = b.plays > 0 ? Math.round((b.wins / b.plays) * 100) : 0;
    $('statRate').textContent = `${rate}%`;
    $('statBestMoves').textContent = b.bestMoves != null ? String(b.bestMoves) : '—';
    $('statBestTime').textContent = b.bestTime != null ? formatTime(b.bestTime) : '—';
  }

  function renderMoveLog() {
    const ol = $('moveLog');
    if (!ol) return;
    ol.replaceChildren();
    if (history.length <= 1) {
      const li = document.createElement('li');
      li.className = 'empty-log';
      li.textContent = t('noMovesLog');
      ol.append(li);
      return;
    }
    for (let i = 1; i < history.length; i++) {
      const entry = history[i];
      const li = document.createElement('li');
      if (i === histIndex) li.classList.add('current');
      const prevSt = history[i - 1].state;
      const desc = entry.move ? Core.describeMove(prevSt, entry.move) : entry.token;
      const autoTag = entry.autoMoves && entry.autoMoves.length ? ` (+${entry.autoMoves.length})` : '';
      li.textContent = `${desc}${autoTag}`;
      li.onclick = () => jumpHistory(i);
      ol.append(li);
    }
    const active = ol.querySelector('.current');
    if (active && active.scrollIntoView) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderEvalPanel() {
    const tag = $('evalStatusTag');
    const body = $('evalBody');
    if (!tag || !body) return;
    tag.textContent = prefs.evalOn ? t('evalOn') : t('evalOff');
    tag.classList.toggle('on', Boolean(prefs.evalOn));
    tag.setAttribute('aria-pressed', prefs.evalOn ? 'true' : 'false');

    body.replaceChildren();
    if (!prefs.evalOn && !lastEval) {
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t('evalPrompt');
      body.append(p);
      return;
    }
    const ev = lastEval;
    if (!ev) return;

    const sum = document.createElement('div');
    sum.className = 'eval-summary';
    const rate = document.createElement('span');
    rate.className = 'eval-rate';
    rate.textContent = `${ev.winnability}%`;
    const meta = document.createElement('span');
    meta.className = 'eval-badge';
    if (ev.status === 'solvable') meta.textContent = `${t('evalSolvable')} · ${ev.nodes} ${t('evalNodes')}`;
    else if (ev.status === 'autocomplete') meta.textContent = t('evalAuto');
    else if (ev.status === 'won') meta.textContent = t('evalWon');
    else if (ev.status === 'knownUnsolvable') meta.textContent = t('evalKnownUnsolvable');
    else if (ev.status === 'deadlock') meta.textContent = t('evalDeadlock');
    else meta.textContent = t('evalUncertain');
    sum.append(rate, meta);
    body.append(sum);

    if (ev.estimatedMoves != null) {
      const est = document.createElement('div');
      est.className = 'eval-ok';
      est.textContent = `${t('evalEstMoves')} ${ev.estimatedMoves} · (${ev.elapsedMs}ms)`;
      body.append(est);
    } else if (ev.status === 'knownUnsolvable' || ev.status === 'deadlock') {
      const warn = document.createElement('div');
      warn.className = 'eval-warn';
      warn.textContent = ev.status === 'knownUnsolvable' ? t('unsolvableBanner') : t('evalNoMoves');
      body.append(warn);
    }

    if (ev.topMoves && ev.topMoves.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'eval-move-list';
      for (const item of ev.topMoves) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'eval-move-item';
        const left = document.createElement('span');
        left.className = 'eval-cards-txt';
        left.textContent = item.label;
        const right = document.createElement('span');
        right.className = 'eval-meta';
        const tagText = item.tag === 'best' ? t('evalTagBest')
          : item.tag === 'auto' ? t('evalTagAuto')
          : item.tag === 'alt' ? `${t('evalTagAlt')} +${item.delta}`
          : t('evalTagHeu');
        right.textContent = tagText;
        btn.append(left, right);
        btn.onclick = () => {
          hintHighlight = item.move;
          commitMove(item.move);
        };
        li.append(btn);
        ul.append(li);
      }
      body.append(ul);
    }

    if (!state.won) {
      const actions = document.createElement('div');
      actions.className = 'eval-actions';
      const stepBtn = document.createElement('button');
      stepBtn.type = 'button';
      stepBtn.className = 'act-btn primary';
      stepBtn.textContent = t('evalStepBtn');
      stepBtn.onclick = playAiOneStep;
      actions.append(stepBtn);
      if (Core.canAutoComplete(state)) {
        const acBtn = document.createElement('button');
        acBtn.type = 'button';
        acBtn.className = 'act-btn';
        acBtn.textContent = t('autoComplete');
        acBtn.onclick = runAutoComplete;
        actions.append(acBtn);
      }
      body.append(actions);
    }
  }

  function renderMobileEvalBar() {
    const bar = $('mobileEvalBar');
    if (!bar) return;
    if ((!prefs.evalOn && !hintHighlight) || !lastEval || state.won) {
      bar.hidden = true;
      return;
    }
    const best = lastEval.topMoves && lastEval.topMoves[0];
    if (lastEval.estimatedMoves != null && best) {
      bar.textContent = `◎ ${best.label} · ~${lastEval.estimatedMoves} ${t('movesLabel')}`;
      bar.hidden = false;
    } else if (best) {
      bar.textContent = `◎ ${best.label} (${lastEval.winnability}%)`;
      bar.hidden = false;
    } else if (lastEval.deadlock) {
      bar.textContent = `◎ ${t('evalDeadlock')}`;
      bar.hidden = false;
    } else {
      bar.hidden = true;
    }
  }

  function renderAll() {
    applyLocale();
    renderTopMeta();
    renderStatusBanner();
    renderBoard();
    renderStats();
    renderMoveLog();
    renderEvalPanel();
    renderMobileEvalBar();
  }

  // Pointer drag + single-click smart move + double-click foundation/cell
  function clearDropHighlights() {
    for (const el of document.querySelectorAll('.drop-valid')) {
      el.classList.remove('drop-valid');
    }
  }

  function highlightDropTargets(from, count) {
    clearDropHighlights();
    const targets = Core.getValidDropTargets(state, from, count);
    if (targets.foundation) {
      const lead = from.type === 't'
        ? state.freeCells[from.index]
        : (state.cascades[from.index] && state.cascades[from.index][state.cascades[from.index].length - 1]);
      if (typeof lead === 'number' && lead >= 0) {
        $(`f${Cards.suitOf(lead)}`)?.classList.add('drop-valid');
      }
    }
    for (const idx of targets.freeCells) $(`t${idx}`)?.classList.add('drop-valid');
    for (const idx of targets.cascades) $(`col${idx}`)?.classList.add('drop-valid');
  }

  function attachPointerHandlers(btn, from, count) {
    btn.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      if (!state || state.won || autoTimer || dragState) return;
      ev.preventDefault();
      ev.stopPropagation();

      const cards = from.type === 't'
        ? [state.freeCells[from.index]]
        : state.cascades[from.index].slice(state.cascades[from.index].length - count);
      const rect = btn.getBoundingClientRect();

      dragState = {
        pointerId: ev.pointerId,
        from,
        count,
        cards,
        startX: ev.clientX,
        startY: ev.clientY,
        offsetX: ev.clientX - rect.left,
        offsetY: ev.clientY - rect.top,
        cardWidth: rect.width,
        moved: false,
        originBtn: btn
      };
      try { btn.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    });

    btn.addEventListener('pointermove', ev => {
      if (!dragState || dragState.pointerId !== ev.pointerId) return;
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) >= 6) {
        dragState.moved = true;
        const ghost = $('dragGhost');
        ghost.replaceChildren();
        ghost.style.width = `${dragState.cardWidth}px`;
        const gap = Math.max(18, Math.round(dragState.cardWidth * 0.34));
        dragState.cards.forEach((cid, idx) => {
          const item = document.createElement('div');
          item.className = 'drag-ghost-card';
          item.style.top = `${idx * gap}px`;
          item.innerHTML = Cards.renderCardSVG(cid, { fourColor: prefs.fourColor, selected: true });
          ghost.append(item);
        });
        ghost.hidden = false;
        // Fade original stack cards
        if (from.type === 't') {
          dragState.originBtn.classList.add('is-dragging');
        } else {
          const colEl = $(`col${from.index}`);
          const all = colEl ? [...colEl.querySelectorAll('.ccard')] : [];
          for (let i = all.length - count; i < all.length; i++) {
            if (all[i]) all[i].classList.add('is-dragging');
          }
        }
        highlightDropTargets(from, count);
      }
      if (dragState.moved) {
        const ghost = $('dragGhost');
        ghost.style.left = `${ev.clientX - dragState.offsetX}px`;
        ghost.style.top = `${ev.clientY - dragState.offsetY}px`;
      }
    });

    const endDrag = ev => {
      if (!dragState || dragState.pointerId !== ev.pointerId) return;
      const ds = dragState;
      dragState = null;
      const ghost = $('dragGhost');
      if (ghost) { ghost.hidden = true; ghost.replaceChildren(); }
      clearDropHighlights();
      for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');

      if (!ds.moved) {
        // Distinguish single-click smart move vs rapid double-click
        const key = `${ds.from.type}${ds.from.index}:${ds.count}`;
        const now = Date.now();
        const isDouble = (lastClickStamp.id === key && now - lastClickStamp.time < 340);
        lastClickStamp = isDouble ? { id: '', time: 0 } : { id: key, time: now };
        if (isDouble && ds.count === 1) {
          const mv = Core.findDoubleClickMove(state, ds.from);
          if (mv && commitMove(mv)) return;
        }
        const smart = Core.findBestSmartMove(state, ds.from, ds.count);
        if (smart) {
          commitMove(smart);
        } else {
          // Explain if supermove or king-only prevented move
          const emptyCol = state.cascades.findIndex(col => col.length === 0);
          if (emptyCol !== -1) explainIllegalMove({ from: ds.from, to: { type: 'c', index: emptyCol }, count: ds.count });
          else {
            const cap = Core.supermoveLimit(state, false);
            if (ds.count > cap) {
              showToast(t('supermoveBlocked', {
                cap,
                fc: Core.emptyFreeCellCount(state),
                ec: Core.emptyCascadeCount(state)
              }));
            }
          }
        }
        return;
      }

      // Hit-test drop target via bounding rects so outer/empty slots stay pointer-events: none
      const hitInRect = (el, x, y) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };
      let attempted = false;
      for (let s = 0; s < 4; s++) {
        if (hitInRect($(`f${s}`), ev.clientX, ev.clientY)) {
          attempted = true;
          if (commitMove({ from: ds.from, to: { type: 'h' }, count: ds.count })) return;
          break;
        }
      }
      if (!attempted) {
        for (let i = 0; i < state.freeCells.length; i++) {
          if (hitInRect($(`t${i}`), ev.clientX, ev.clientY)) {
            attempted = true;
            if (commitMove({ from: ds.from, to: { type: 't', index: i }, count: ds.count })) return;
            break;
          }
        }
      }
      if (!attempted) {
        for (let c = 0; c < 8; c++) {
          if (hitInRect($(`col${c}`), ev.clientX, ev.clientY)) {
            attempted = true;
            if (commitMove({ from: ds.from, to: { type: 'c', index: c }, count: ds.count })) return;
            break;
          }
        }
      }
      // Fallback: check nearest column horizontally only when no explicit target was hit
      if (!attempted) {
        const grid = $('cascadesGrid');
        if (grid) {
          const gr = grid.getBoundingClientRect();
          if (ev.clientY >= gr.top - 12 && ev.clientY <= gr.bottom + 12 && ev.clientX >= gr.left && ev.clientX <= gr.right) {
            const cIdx = Math.max(0, Math.min(7, Math.floor(((ev.clientX - gr.left) / gr.width) * 8)));
            commitMove({ from: ds.from, to: { type: 'c', index: cIdx }, count: ds.count });
          }
        }
      }
    };

    btn.addEventListener('pointerup', endDrag);
    btn.addEventListener('pointercancel', endDrag);
  }

  // Deep link building & parsing
  function buildShareUrl() {
    const base = location.origin && location.origin !== 'null'
      ? `${location.origin}${location.pathname}`
      : 'https://peterkuo.github.io/freecell/';
    const rCode = Core.encodeRules(state.rules);
    const targetSuffix = state.won
      ? `&target=${state.moves}.${Math.max(1, Math.floor(state.elapsedSec || 0))}`
      : '';
    if (state.puzzleId) return `${base}#puzzle=${encodeURIComponent(state.puzzleId)}${targetSuffix}`;
    if (state.dailyKey) return `${base}#daily=${state.dailyKey}&r=${rCode}${targetSuffix}`;
    return `${base}#deal=${state.seed}&r=${rCode}${targetSuffix}`;
  }

  function parseTargetParam(raw) {
    if (!raw || !/^\d{1,5}\.\d{1,6}$/.test(raw)) return null;
    const [mStr, sStr] = raw.split('.');
    const moves = Number(mStr);
    const sec = Number(sStr);
    if (!Number.isInteger(moves) || moves < 1 || !Number.isInteger(sec) || sec < 1) return null;
    return { moves, sec };
  }

  function applyDeepLink(hashStr) {
    const raw = String(hashStr || '').replace(/^#/, '');
    if (!raw) return false;
    const params = new URLSearchParams(raw);
    const rulesToken = params.get('r');
    const rules = rulesToken ? Core.decodeRules(rulesToken) : prefs.rules;
    const parsedTarget = parseTargetParam(params.get('target'));

    const pz = params.get('puzzle');
    if (pz && Core.getPuzzleById(pz)) {
      challengeTarget = parsedTarget;
      startPuzzleById(pz, { keepTarget: Boolean(parsedTarget) });
      return true;
    }
    const daily = params.get('daily');
    if (daily && /^\d{8}$/.test(daily)) {
      challengeTarget = parsedTarget;
      startSeedDeal(Core.dailySeedFromKey(daily), rules, daily, { keepTarget: Boolean(parsedTarget) });
      return true;
    }
    const deal = params.get('deal');
    if (deal && /^\d+$/.test(deal)) {
      const n = Number(deal);
      if (n >= 1 && n <= Core.MAX_SEED) {
        challengeTarget = parsedTarget;
        startSeedDeal(n, rules, null, { keepTarget: Boolean(parsedTarget) });
        return true;
      }
    }
    return false;
  }

  async function copyText(str) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(str);
        showToast(t('copied'));
        return true;
      }
    } catch { /* fallback below */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      showToast(ok ? t('copied') : t('copyFailed'));
      return ok;
    } catch {
      showToast(t('copyFailed'));
      return false;
    }
  }

  function openShareDialog() {
    const url = buildShareUrl();
    const rulesTxt = ruleSummaryText(state.rules);
    const timeStr = formatTime(state.elapsedSec);
    if (state.puzzleId) {
      const p = Core.getPuzzleById(state.puzzleId);
      const title = p ? puzzleTitle(p) : state.puzzleId;
      $('shareDesc').textContent = state.won
        ? t('shareWonPuzzle', { title, moves: state.moves, time: timeStr })
        : t('shareDescPuzzle', { title, rules: rulesTxt });
    } else if (state.dailyKey) {
      $('shareDesc').textContent = state.won
        ? t('shareWonDaily', { daily: state.dailyKey, seed: state.seed, rules: rulesTxt, moves: state.moves, time: timeStr })
        : t('shareDescDaily', { daily: state.dailyKey, seed: state.seed, rules: rulesTxt });
    } else {
      $('shareDesc').textContent = state.won
        ? t('shareWonDeal', { seed: state.seed, rules: rulesTxt, moves: state.moves, time: timeStr })
        : t('shareDescDeal', { seed: state.seed, rules: rulesTxt });
    }
    $('shareUrlInput').value = url;
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    try {
      if (typeof window.QrEncode === 'function') {
        qrBox.innerHTML = window.QrEncode(url, 'M').toSvg({ pixelSize: 184, margin: 2 });
      }
    } catch {
      qrBox.textContent = url;
    }
    const nativeBtn = $('shareNativeBtn');
    if (nativeBtn) nativeBtn.hidden = !navigator.share;
    $('shareDialog').showModal();
  }

  function openModeDialog() {
    $('rVariant').value = state.rules.variant;
    $('rFreeCells').value = String(state.rules.freeCells);
    $('rSafeAuto').checked = Boolean(state.rules.safeAuto);
    $('dealJumpInput').value = state.puzzleId ? '' : String(state.seed);
    $('modeDialog').showModal();
  }

  function openIoDialog() {
    const tokens = history.slice(1, histIndex + 1).map(h => h.token).filter(Boolean);
    const deadlock = lastEval ? lastEval.deadlock : false;
    $('ioTextarea').value = Core.exportRecord(state, tokens, { deadlock });
    $('ioStatus').textContent = '';
    $('ioDialog').showModal();
  }

  function openPuzzleDialog() {
    const list = $('puzzleList');
    list.replaceChildren();
    for (const p of Core.PUZZLES) {
      const card = document.createElement('div');
      card.className = 'puzzle-item';
      const h = document.createElement('h3');
      h.textContent = puzzleTitle(p);
      const d = document.createElement('p');
      d.textContent = puzzleGoal(p);
      const acts = document.createElement('div');
      acts.className = 'puzzle-item-actions';
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'mini-btn';
      playBtn.textContent = t('dealJumpBtn');
      playBtn.onclick = () => {
        $('puzzleDialog').close();
        startPuzzleById(p.id);
      };
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mini-btn';
      shareBtn.textContent = t('share');
      shareBtn.onclick = () => {
        $('puzzleDialog').close();
        startPuzzleById(p.id);
        openShareDialog();
      };
      acts.append(playBtn, shareBtn);
      card.append(h, d, acts);
      list.append(card);
    }
    $('puzzleDialog').showModal();
  }

  function switchMobileTab(target) {
    $('workspace').dataset.tab = target;
    for (const btn of document.querySelectorAll('.tab-btn')) {
      btn.classList.toggle('active', btn.dataset.tabTarget === target);
    }
    if (target === 'table') renderBoard();
    if (target === 'eval' && prefs.evalOn && !lastEval) runEval();
  }

  function switchSideTab(target) {
    $('paneSide').dataset.sideTab = target;
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      const active = btn.dataset.sideTarget === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function bindEvents() {
    $('language').onchange = ev => {
      prefs.lang = ev.target.value;
      savePrefs();
      renderAll();
    };
    $('levelSelect').onchange = ev => {
      prefs.level = Number(ev.target.value) || 6;
      savePrefs();
      if (prefs.evalOn) runEval();
    };
    $('shareBtn').onclick = openShareDialog;
    $('help').onclick = () => $('helpDialog').showModal();

    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.onclick = () => $(btn.dataset.close)?.close();
    }

    $('undoBtn').onclick = undoMove;
    $('redoBtn').onclick = redoMove;
    $('tableHintBtn').onclick = requestHint;
    $('puzzleHintBtn').onclick = requestHint;
    $('autoCompleteBtn').onclick = runAutoComplete;
    $('tableNewBtn').onclick = requestNewDeal;
    $('tableModeBtn').onclick = openModeDialog;
    $('resultNextBtn').onclick = () => startRandomMsDeal(prefs.rules);
    $('resultReplayBtn').onclick = () => {
      if (state.puzzleId) startPuzzleById(state.puzzleId);
      else startSeedDeal(state.seed, state.rules, state.dailyKey);
    };
    $('resultShareBtn').onclick = openShareDialog;
    $('resultDismissBtn').onclick = () => {
      resultDismissed = true;
      if ($('roundResult')) $('roundResult').hidden = true;
    };
    $('dailyBtn').onclick = () => {
      const dk = Core.todayDailyKey();
      startSeedDeal(Core.dailySeedFromKey(dk), prefs.rules, dk);
    };
    $('modeBtn').onclick = openModeDialog;
    $('ioBtn').onclick = openIoDialog;
    $('puzzleBtn').onclick = openPuzzleDialog;
    $('capPill').onclick = () => {
      if (!state) return;
      const cap = Core.supermoveLimit(state, false);
      const fc = Core.emptyFreeCellCount(state);
      const ec = Core.emptyCascadeCount(state);
      showToast(state.rules.variant === 'eightoff'
        ? t('capFormulaEightOff', { cap, fc })
        : t('capFormulaToast', { cap, fc, ec }));
    };

    const toggleEval = () => {
      prefs.evalOn = !prefs.evalOn;
      savePrefs();
      if (prefs.evalOn) {
        switchSideTab('eval');
        runEval();
      } else {
        lastEval = null;
        clearHint();
        renderBoard();
        renderStatusBanner();
        renderEvalPanel();
        renderMobileEvalBar();
      }
      renderTopMeta();
    };
    $('evalToggleBtn').onclick = toggleEval;
    $('evalStatusTag').onclick = toggleEval;
    $('allowSolverToggle').onchange = ev => {
      prefs.allowSolver = ev.target.checked;
      savePrefs();
      if (prefs.evalOn) runEval();
    };

    $('resetStatsBtn').onclick = () => {
      const now = Date.now();
      if (now - resetStatsArmed > 3500) {
        resetStatsArmed = now;
        showToast(t('resetStatsConfirm'));
        return;
      }
      resetStatsArmed = 0;
      statsMap.buckets[Core.rulesKey(state.rules)] = { plays: 0, wins: 0, bestMoves: null, bestTime: null };
      saveStats();
      renderStats();
    };

    // Mode dialog controls (clean separation: random deal / specific seed / #11982 / daily / replay / puzzles)
    const readModeFormRules = () => Core.normalizeRules({
      variant: $('rVariant').value,
      freeCells: Number($('rFreeCells').value),
      safeAuto: $('rSafeAuto').checked
    });
    $('applyModeBtn').onclick = () => {
      const nextRules = readModeFormRules();
      prefs.rules = nextRules;
      savePrefs();
      $('modeDialog').close();
      startRandomMsDeal(nextRules);
    };
    $('dealJumpBtn').onclick = () => {
      const targetSeed = Number($('dealJumpInput').value);
      const nextRules = readModeFormRules();
      prefs.rules = nextRules;
      savePrefs();
      $('modeDialog').close();
      const clamped = Number.isInteger(targetSeed) && targetSeed >= 1 && targetSeed <= Core.MAX_SEED ? targetSeed : 1;
      startSeedDeal(clamped, nextRules, null);
    };
    $('jump11982Btn').onclick = () => {
      const stdRules = Core.normalizeRules({ variant: 'freecell', freeCells: 4, safeAuto: $('rSafeAuto').checked });
      prefs.rules = stdRules;
      savePrefs();
      $('modeDialog').close();
      startSeedDeal(11982, stdRules, null);
    };
    $('modeDailyBtn').onclick = () => {
      const nextRules = readModeFormRules();
      prefs.rules = nextRules;
      savePrefs();
      const dk = Core.todayDailyKey();
      $('modeDialog').close();
      startSeedDeal(Core.dailySeedFromKey(dk), nextRules, dk);
    };
    $('modeReplayBtn').onclick = () => {
      $('modeDialog').close();
      if (state.puzzleId) startPuzzleById(state.puzzleId);
      else startSeedDeal(state.seed, state.rules, state.dailyKey);
    };
    $('modePuzzleBtn').onclick = () => {
      $('modeDialog').close();
      openPuzzleDialog();
    };

    const syncFelt = val => {
      prefs.felt = val;
      document.documentElement.dataset.felt = val;
      if ($('helpFeltSelect')) $('helpFeltSelect').value = val;
      savePrefs();
    };
    const syncFourColor = val => {
      prefs.fourColor = val;
      if ($('helpFourColor')) $('helpFourColor').checked = val;
      savePrefs();
      renderBoard();
    };
    $('helpFeltSelect').onchange = e => syncFelt(e.target.value);
    $('helpFourColor').onchange = e => syncFourColor(e.target.checked);
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.onclick = () => { prefs.shellTheme = btn.dataset.swatch; savePrefs(); applyShellTheme(); };
    });
    if ($('helpShellColor')) {
      $('helpShellColor').oninput = e => {
        prefs.shellCustomColor = e.target.value;
        prefs.shellTheme = 'custom';
        savePrefs();
        applyShellTheme();
      };
    }

    // Record Save / Load dialog
    $('ioCopyBtn').onclick = () => copyText($('ioTextarea').value);
    $('ioDownloadBtn').onclick = () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const dlLink = document.createElement('a');
      dlLink.setAttribute('href', blobUrl);
      dlLink.download = `freecell-${state.puzzleId || state.dailyKey || state.seed}.txt`;
      document.body.append(dlLink);
      dlLink.click();
      dlLink.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    };
    $('ioImportBtn').onclick = () => {
      const txt = $('ioTextarea').value;
      const res = Core.replayRecord(txt);
      if (!res.ok) {
        $('ioStatus').textContent = t('ioInvalid', { err: res.error });
        return;
      }
      stopAutoComplete();
      clearHint();
      resultDismissed = false;
      state = res.state;
      history = res.history.map((h, i) => ({
        state: Core.cloneState(h.state),
        move: h.move,
        autoMoves: h.autoMoves,
        token: i === 0 ? '' : res.tokens[i - 1]
      }));
      histIndex = history.length - 1;
      countedPlay = true;
      countedWin = Boolean(state.won);
      lastEval = null;
      saveGame();
      $('ioStatus').textContent = t('ioLoaded', { n: res.tokens.length });
      renderAll();
      if (prefs.evalOn) runEval();
    };

    // Share dialog actions
    $('shareCopyLinkBtn').onclick = () => {
      const url = $('shareUrlInput').value;
      const text = state && state.won ? `${$('shareDesc').textContent}\n${url}` : url;
      copyText(text);
    };
    $('shareCopyRecordBtn').onclick = () => {
      const tokens = history.slice(1, histIndex + 1).map(h => h.token).filter(Boolean);
      copyText(Core.exportRecord(state, tokens, { deadlock: lastEval ? lastEval.deadlock : false }));
    };
    $('shareNativeBtn').onclick = async () => {
      try {
        await navigator.share({ title: t('appTitle'), text: $('shareDesc').textContent, url: $('shareUrlInput').value });
      } catch { /* user cancelled */ }
    };

    // Tabs
    for (const btn of document.querySelectorAll('.tab-btn')) {
      btn.onclick = () => switchMobileTab(btn.dataset.tabTarget);
    }
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      btn.onclick = () => switchSideTab(btn.dataset.sideTarget);
    }

    // Keyboard shortcuts
    document.addEventListener('keydown', ev => {
      const tag = ev.target && ev.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (ev.key === 'Escape') {
        const openDialogs = document.querySelectorAll('dialog[open]');
        if (openDialogs.length > 0) {
          for (const d of openDialogs) d.close();
        } else if ($('roundResult') && !$('roundResult').hidden) {
          resultDismissed = true;
          $('roundResult').hidden = true;
        }
        return;
      }
      if (ev.key === '?' && !ev.ctrlKey && !ev.metaKey) {
        ev.preventDefault();
        $('helpDialog').showModal();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) redoMove();
        else undoMove();
      }
    });

    window.addEventListener('resize', () => {
      cancelDrag();
      clearTimeout(window._fcResizeTimer);
      window._fcResizeTimer = setTimeout(renderBoard, 80);
    });
    window.addEventListener('pagehide', cleanup);
    window.addEventListener('pageshow', ev => {
      if (ev && ev.persisted && !clockTimer) startClock();
    });
    window.addEventListener('hashchange', () => {
      if (applyDeepLink(location.hash)) showToast(t('dealBadge', { seed: state.seed }));
    });

    // Fatal error escape hatch
    $('fatalReloadBtn').onclick = () => location.replace(location.href);
    $('fatalResetBtn').onclick = () => {
      storageClear(PREF_KEY);
      storageClear(GAME_KEY);
      location.replace(location.href);
    };
  }

  function showFatal(msg) {
    const ov = $('fatalOverlay');
    if (ov) {
      $('fatalMsg').textContent = String(msg || 'Unknown error');
      ov.hidden = false;
    }
  }

  function boot() {
    window.addEventListener('error', ev => {
      if (ev && ev.message) showFatal(ev.message);
    });
    window.addEventListener('unhandledrejection', ev => {
      const r = ev && ev.reason;
      showFatal(r && r.message ? r.message : String(r || 'Promise rejected'));
    });

    // Safe update hook for installed PWA manual updates
    window.freecellCanRefresh = () => !state || state.won || state.moves === 0;

    // Minimal inspection handle for E2E verification (no cheat methods)
    window.FreeCellApp = {
      getState: () => state ? Core.cloneState(state) : null,
      getHistoryLength: () => history.length,
      getHistoryIndex: () => histIndex,
      loadDeal: (seed, rules) => startSeedDeal(seed, rules, null),
      loadPuzzle: id => startPuzzleById(id),
      getEval: () => lastEval,
      getShareUrl: buildShareUrl
    };

    bindEvents();

    // Priority: Deep link > Saved in-progress game > Microsoft Deal #1
    if (!applyDeepLink(location.hash)) {
      const saved = storageRead(GAME_KEY, null);
      if (saved && saved.schemaVersion === SCHEMA_VERSION) {
        const savedTokens = Array.isArray(saved.tokens) ? saved.tokens.filter(x => typeof x === 'string') : [];
        const rec = Core.exportRecord({
          seed: saved.seed || 1,
          dailyKey: saved.dailyKey || null,
          puzzleId: saved.puzzleId || null,
          rules: Core.normalizeRules(saved.rules || prefs.rules),
          moves: savedTokens.length,
          elapsedSec: Number.isFinite(saved.elapsedSec) ? Math.max(0, saved.elapsedSec) : 0,
          won: false
        }, savedTokens);
        const replayed = Core.replayRecord(rec);
        if (replayed.ok) {
          state = replayed.state;
          state.elapsedSec = saved.elapsedSec || 0;
          history = replayed.history.map((h, i) => ({
            state: Core.cloneState(h.state),
            move: h.move,
            autoMoves: h.autoMoves,
            token: i === 0 ? '' : replayed.tokens[i - 1]
          }));
          histIndex = history.length - 1;
          countedPlay = Boolean(saved.countedPlay);
          countedWin = Boolean(saved.countedWin);
          renderAll();
        } else {
          startSeedDeal(1, prefs.rules, null);
        }
      } else {
        startSeedDeal(1, prefs.rules, null);
      }
    }

    startClock();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();

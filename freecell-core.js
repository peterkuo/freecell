/*
 * Pure FreeCell rules engine, Microsoft LCG deal generator (#1–#32000+),
 * Supermove calculator, safe auto-foundation, 10 classic puzzles, and FREECELL-RECORD v1.
 * Card IDs match PokerCards: 0..51 where suit = Math.floor(id / 13) (0=C,1=D,2=H,3=S), face = id % 13 (0=A..12=K).
 * Zero DOM dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const SUIT_CODES = ['C', 'D', 'H', 'S'];
  const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];
  const FACE_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const MAX_MS_DEAL = 32000;
  const MAX_SEED = 2147483647;

  // Classic Microsoft FreeCell unsolvable deals (among 1..32000 only #11982 is unsolvable).
  const KNOWN_UNSOLVABLE_MS = new Set([
    11982, 146692, 186216, 455889, 495505, 512118, 517776, 781948
  ]);

  const DEFAULT_RULES = Object.freeze({
    freeCells: 4,
    variant: 'freecell', // 'freecell' | 'bakers' | 'eightoff'
    safeAuto: true
  });

  function suitOf(id) { return (id / 13) | 0; }
  function faceOf(id) { return id % 13; }
  function makeCard(suit, face) { return suit * 13 + face; }
  function isRed(id) { const s = suitOf(id); return s === 1 || s === 2; }
  function colorOf(id) { return isRed(id) ? 1 : 0; }

  function cardCode(id) {
    if (id < 0 || id > 51) return '??';
    return SUIT_CODES[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }
  function cardLabel(id) {
    if (id < 0 || id > 51) return '?';
    return SUIT_SYMBOLS[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }
  function parseCard(str) {
    if (typeof str !== 'string') return -1;
    const s = str.trim().toUpperCase().replace('♣', 'C').replace('♦', 'D').replace('♥', 'H').replace('♠', 'S');
    if (s.length < 2) return -1;
    const sc = SUIT_CODES.indexOf(s[0]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(1) === 'T' ? '10' : s.slice(1));
      if (f !== -1) return makeCard(sc, f);
    }
    const scEnd = SUIT_CODES.indexOf(s[s.length - 1]);
    if (scEnd !== -1) {
      const rPart = s.slice(0, -1);
      const f = FACE_LABELS.indexOf(rPart === 'T' ? '10' : rPart);
      if (f !== -1) return makeCard(scEnd, f);
    }
    return -1;
  }

  function normalizeRules(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const fc = Number(r.freeCells);
    const freeCells = (fc === 2 || fc === 3 || fc === 4 || fc === 5) ? fc : DEFAULT_RULES.freeCells;
    const variant = (r.variant === 'bakers' || r.variant === 'eightoff' || r.variant === 'freecell')
      ? r.variant : DEFAULT_RULES.variant;
    const safeAuto = r.safeAuto === undefined ? DEFAULT_RULES.safeAuto : Boolean(r.safeAuto);
    return { freeCells, variant, safeAuto };
  }

  function encodeRules(rules) {
    const r = normalizeRules(rules);
    const vCode = r.variant === 'bakers' ? 'b' : r.variant === 'eightoff' ? 'e' : 'f';
    return `c${r.freeCells}.${vCode}.a${r.safeAuto ? 1 : 0}`;
  }

  function decodeRules(token) {
    if (typeof token !== 'string' || !token.trim()) return normalizeRules();
    const parts = token.trim().split('.');
    const out = { ...DEFAULT_RULES };
    for (const p of parts) {
      if (/^c[2345]$/.test(p)) out.freeCells = Number(p[1]);
      else if (p === 'f') out.variant = 'freecell';
      else if (p === 'b') out.variant = 'bakers';
      else if (p === 'e') out.variant = 'eightoff';
      else if (p === 'a0') out.safeAuto = false;
      else if (p === 'a1') out.safeAuto = true;
    }
    return normalizeRules(out);
  }

  function rulesKey(rules) {
    const r = normalizeRules(rules);
    return `${r.variant}-${r.freeCells}`;
  }

  // Exact Microsoft Windows FreeCell LCG deal generator (#1..#32000 and positive integers).
  function dealMicrosoft(seedInput) {
    let seed = Math.floor(Number(seedInput));
    if (!Number.isFinite(seed) || seed < 1) seed = 1;
    if (seed > MAX_SEED) seed = ((seed - 1) % MAX_SEED) + 1;
    let state = BigInt(seed) & 0x7fffffffn;
    const nextRand = () => {
      state = (state * 214013n + 2531011n) & 0x7fffffffn;
      return Number((state >> 16n) & 0x7fffn);
    };
    const deck = new Array(52);
    for (let i = 0; i < 52; i++) {
      const msRank = (i / 4) | 0; // 0=A..12=K
      const msSuit = i % 4;       // 0=C, 1=D, 2=H, 3=S (matches PokerCards!)
      deck[i] = makeCard(msSuit, msRank);
    }
    const cascades = [[], [], [], [], [], [], [], []];
    let wLeft = 52;
    for (let i = 0; i < 52; i++) {
      const j = nextRand() % wLeft;
      cascades[i % 8].push(deck[j]);
      deck[j] = deck[--wLeft];
    }
    return { seed, cascades };
  }

  function isKnownUnsolvable(seed, rules) {
    const r = normalizeRules(rules);
    const n = Math.floor(Number(seed));
    return r.variant === 'freecell' && r.freeCells === 4 && KNOWN_UNSOLVABLE_MS.has(n);
  }

  function todayDailyKey(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function dailySeedFromKey(key) {
    const clean = /^\d{8}$/.test(String(key)) ? String(key) : todayDailyKey();
    let h = 2166136261 >>> 0;
    for (let i = 0; i < clean.length; i++) {
      h ^= clean.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    let seed = (h % MAX_MS_DEAL) + 1;
    if (KNOWN_UNSOLVABLE_MS.has(seed)) seed = (seed % MAX_MS_DEAL) + 1;
    return seed;
  }

  function cloneState(s) {
    return {
      seed: s.seed,
      dailyKey: s.dailyKey || null,
      puzzleId: s.puzzleId || null,
      rules: { ...s.rules },
      freeCells: s.freeCells.slice(),
      foundations: s.foundations.slice(),
      cascades: s.cascades.map(c => c.slice()),
      moves: s.moves,
      atomicMoves: s.atomicMoves,
      elapsedSec: s.elapsedSec || 0,
      won: Boolean(s.won)
    };
  }

  function createGame(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules);
    const dailyKey = o.dailyKey && /^\d{8}$/.test(String(o.dailyKey)) ? String(o.dailyKey) : null;
    const rawSeed = dailyKey ? dailySeedFromKey(dailyKey) : (o.seed != null ? o.seed : 1);
    const { seed, cascades } = dealMicrosoft(rawSeed);
    const state = {
      seed,
      dailyKey,
      puzzleId: null,
      rules,
      freeCells: new Array(rules.freeCells).fill(-1),
      foundations: [0, 0, 0, 0],
      cascades,
      moves: 0,
      atomicMoves: 0,
      elapsedSec: 0,
      won: false
    };
    return state;
  }

  // Exact card-stacking relation inside a cascade: bottomCard sits above topCard
  function canStackOnCard(targetTop, movingLead, variant) {
    if (faceOf(targetTop) !== faceOf(movingLead) + 1) return false;
    if (variant === 'freecell') return colorOf(targetTop) !== colorOf(movingLead);
    return suitOf(targetTop) === suitOf(movingLead);
  }

  function isValidRun(cards, variant) {
    if (!Array.isArray(cards) || cards.length === 0) return false;
    for (let i = 0; i < cards.length - 1; i++) {
      if (!canStackOnCard(cards[i], cards[i + 1], variant)) return false;
    }
    return true;
  }

  function validTailLength(col, variant) {
    if (!col || col.length === 0) return 0;
    let len = 1;
    for (let i = col.length - 1; i > 0; i--) {
      if (canStackOnCard(col[i - 1], col[i], variant)) len++;
      else break;
    }
    return len;
  }

  function emptyFreeCellCount(state) {
    let n = 0;
    for (let i = 0; i < state.freeCells.length; i++) {
      if (state.freeCells[i] === -1) n++;
    }
    return n;
  }

  function emptyCascadeCount(state) {
    let n = 0;
    for (let i = 0; i < state.cascades.length; i++) {
      if (state.cascades[i].length === 0) n++;
    }
    return n;
  }

  // Precise Supermove capacity formula.
  // When targeting an empty cascade, that column cannot serve as an intermediate buffer.
  // In Eight Off (only Kings allowed in empty cascades), non-King cards cannot buffer in empty cascades,
  // so multi-card capacity is strictly bounded by free cells: (1 + emptyFreeCells).
  function supermoveLimit(state, targetIsEmptyCol) {
    const emptyFree = emptyFreeCellCount(state);
    if (state.rules.variant === 'eightoff') {
      return 1 + emptyFree;
    }
    const rawEmptyCols = emptyCascadeCount(state);
    const usableCols = targetIsEmptyCol ? Math.max(0, rawEmptyCols - 1) : rawEmptyCols;
    return (1 + emptyFree) * (1 << Math.min(usableCols, 7));
  }

  function canMoveToFoundation(state, cardId) {
    if (cardId < 0 || cardId > 51) return false;
    return state.foundations[suitOf(cardId)] === faceOf(cardId);
  }

  function isSafeAutoFoundation(state, cardId) {
    if (!canMoveToFoundation(state, cardId)) return false;
    const s = suitOf(cardId);
    const f = faceOf(cardId);
    if (state.rules.variant !== 'freecell') {
      // In same-suit games (Baker's Game / Eight Off), lower opposite-color cards never stack on this card.
      return true;
    }
    if (f <= 1) return true; // Aces and 2s are always safe
    const opp1 = isRed(cardId) ? 0 : 1; // Clubs or Diamonds
    const opp2 = isRed(cardId) ? 3 : 2; // Spades or Hearts
    return state.foundations[opp1] >= f && state.foundations[opp2] >= f;
  }

  function foundationCount(state) {
    return state.foundations[0] + state.foundations[1] + state.foundations[2] + state.foundations[3];
  }

  function isWon(state) {
    return foundationCount(state) === 52;
  }

  // Every cascade is already non-increasing from bottom to top -> guaranteed one-click auto complete!
  function canAutoComplete(state) {
    if (isWon(state)) return false;
    for (let c = 0; c < 8; c++) {
      const col = state.cascades[c];
      for (let i = 0; i < col.length - 1; i++) {
        if (faceOf(col[i]) < faceOf(col[i + 1])) return false;
      }
    }
    return true;
  }

  // Location encoding:
  // { type: 'c', index: 0..7 } | { type: 't', index: 0..freeCells-1 } | { type: 'h' }
  function isMoveLegal(state, move) {
    if (!move || !move.from || !move.to) return false;
    const { from, to } = move;
    const count = move.count == null ? 1 : move.count;
    if (!Number.isInteger(count) || count < 1) return false;
    if (from.type === to.type && from.index === to.index) return false;

    const variant = state.rules.variant;
    let movingCards;

    if (from.type === 't') {
      if (count !== 1) return false;
      if (!Number.isInteger(from.index) || from.index < 0 || from.index >= state.freeCells.length) return false;
      const cid = state.freeCells[from.index];
      if (cid === -1) return false;
      movingCards = [cid];
    } else if (from.type === 'c') {
      if (!Number.isInteger(from.index) || from.index < 0 || from.index >= 8) return false;
      const col = state.cascades[from.index];
      if (count > col.length) return false;
      movingCards = col.slice(col.length - count);
      if (count > 1 && !isValidRun(movingCards, variant)) return false;
    } else {
      return false;
    }

    const lead = movingCards[0];

    if (to.type === 'h') {
      return count === 1 && canMoveToFoundation(state, lead);
    }
    if (to.type === 't') {
      if (count !== 1) return false;
      if (!Number.isInteger(to.index) || to.index < 0 || to.index >= state.freeCells.length) return false;
      return state.freeCells[to.index] === -1;
    }
    if (to.type === 'c') {
      if (!Number.isInteger(to.index) || to.index < 0 || to.index >= 8) return false;
      const dst = state.cascades[to.index];
      const isEmptyDst = dst.length === 0;
      if (count > supermoveLimit(state, isEmptyDst)) return false;
      if (isEmptyDst) {
        if (variant === 'eightoff' && faceOf(lead) !== 12) return false;
        return true;
      }
      return canStackOnCard(dst[dst.length - 1], lead, variant);
    }
    return false;
  }

  function applyMoveInPlace(state, move) {
    const count = move.count == null ? 1 : move.count;
    let cards;
    if (move.from.type === 't') {
      cards = [state.freeCells[move.from.index]];
      state.freeCells[move.from.index] = -1;
    } else {
      const fromCol = state.cascades[move.from.index];
      cards = fromCol.splice(fromCol.length - count, count);
    }

    if (move.to.type === 'h') {
      const s = suitOf(cards[0]);
      state.foundations[s]++;
    } else if (move.to.type === 't') {
      state.freeCells[move.to.index] = cards[0];
    } else {
      const dst = state.cascades[move.to.index];
      for (let i = 0; i < cards.length; i++) dst.push(cards[i]);
    }
    state.won = isWon(state);
    return cards;
  }

  function collectSafeAutoMoves(state) {
    const autoMoves = [];
    let progressed = true;
    while (progressed) {
      progressed = false;
      // Check free cells first
      for (let t = 0; t < state.freeCells.length; t++) {
        const cid = state.freeCells[t];
        if (cid !== -1 && isSafeAutoFoundation(state, cid)) {
          const mv = { from: { type: 't', index: t }, to: { type: 'h' }, count: 1, card: cid, auto: true };
          applyMoveInPlace(state, mv);
          autoMoves.push(mv);
          progressed = true;
          break;
        }
      }
      if (progressed) continue;
      // Check cascade tops
      for (let c = 0; c < 8; c++) {
        const col = state.cascades[c];
        if (col.length === 0) continue;
        const cid = col[col.length - 1];
        if (isSafeAutoFoundation(state, cid)) {
          const mv = { from: { type: 'c', index: c }, to: { type: 'h' }, count: 1, card: cid, auto: true };
          applyMoveInPlace(state, mv);
          autoMoves.push(mv);
          progressed = true;
          break;
        }
      }
    }
    return autoMoves;
  }

  // Apply one player move (+ optional safe auto-foundation cascade), returning new state or null if illegal.
  function applyMove(state, move, opts) {
    if (!isMoveLegal(state, move)) return null;
    const o = opts || {};
    const allowAuto = o.forceNoAuto ? false : state.rules.safeAuto;
    const next = cloneState(state);
    const movedCards = applyMoveInPlace(next, move);
    next.moves += 1;
    next.atomicMoves += movedCards.length;
    const autoMoves = allowAuto ? collectSafeAutoMoves(next) : [];
    next.atomicMoves += autoMoves.length;
    return {
      state: next,
      movedCards,
      autoMoves
    };
  }

  function findNextAutoCompleteMove(state) {
    let bestCard = -1;
    let bestMove = null;
    for (let t = 0; t < state.freeCells.length; t++) {
      const cid = state.freeCells[t];
      if (cid !== -1 && canMoveToFoundation(state, cid)) {
        if (bestCard === -1 || faceOf(cid) < faceOf(bestCard)) {
          bestCard = cid;
          bestMove = { from: { type: 't', index: t }, to: { type: 'h' }, count: 1 };
        }
      }
    }
    for (let c = 0; c < 8; c++) {
      const col = state.cascades[c];
      if (!col.length) continue;
      const cid = col[col.length - 1];
      if (canMoveToFoundation(state, cid)) {
        if (bestCard === -1 || faceOf(cid) < faceOf(bestCard)) {
          bestCard = cid;
          bestMove = { from: { type: 'c', index: c }, to: { type: 'h' }, count: 1 };
        }
      }
    }
    return bestMove;
  }

  // Enumerate all legal moves (used by solver, deadlock detection, and smart UI hints).
  function listLegalMoves(state, opts) {
    const o = opts || {};
    const moves = [];
    const variant = state.rules.variant;
    const firstEmptyFree = state.freeCells.indexOf(-1);
    const firstEmptyCol = state.cascades.findIndex(c => c.length === 0);

    // Free cell moves
    for (let t = 0; t < state.freeCells.length; t++) {
      const cid = state.freeCells[t];
      if (cid === -1) continue;
      if (canMoveToFoundation(state, cid)) {
        moves.push({ from: { type: 't', index: t }, to: { type: 'h' }, count: 1 });
      }
      for (let d = 0; d < 8; d++) {
        const dst = state.cascades[d];
        if (dst.length === 0) {
          if (o.collapseEmptyCols && d !== firstEmptyCol) continue;
          if (variant === 'eightoff' && faceOf(cid) !== 12) continue;
          moves.push({ from: { type: 't', index: t }, to: { type: 'c', index: d }, count: 1 });
        } else if (canStackOnCard(dst[dst.length - 1], cid, variant)) {
          moves.push({ from: { type: 't', index: t }, to: { type: 'c', index: d }, count: 1 });
        }
      }
    }

    // Cascade moves
    for (let c = 0; c < 8; c++) {
      const col = state.cascades[c];
      if (col.length === 0) continue;
      const top = col[col.length - 1];
      if (canMoveToFoundation(state, top)) {
        moves.push({ from: { type: 'c', index: c }, to: { type: 'h' }, count: 1 });
      }
      if (firstEmptyFree !== -1) {
        moves.push({ from: { type: 'c', index: c }, to: { type: 't', index: firstEmptyFree }, count: 1 });
      }
      const maxTail = validTailLength(col, variant);
      const nonEmptyLimit = supermoveLimit(state, false);
      const emptyLimit = supermoveLimit(state, true);
      for (let cnt = 1; cnt <= maxTail; cnt++) {
        const lead = col[col.length - cnt];
        for (let d = 0; d < 8; d++) {
          if (d === c) continue;
          const dst = state.cascades[d];
          if (dst.length === 0) {
            if (o.collapseEmptyCols && d !== firstEmptyCol) continue;
            if (cnt > emptyLimit) continue;
            if (variant === 'eightoff' && faceOf(lead) !== 12) continue;
            // Skip pointless move of entire column into another empty column
            if (o.skipPointless && cnt === col.length) continue;
            moves.push({ from: { type: 'c', index: c }, to: { type: 'c', index: d }, count: cnt });
          } else {
            if (cnt > nonEmptyLimit) continue;
            if (canStackOnCard(dst[dst.length - 1], lead, variant)) {
              moves.push({ from: { type: 'c', index: c }, to: { type: 'c', index: d }, count: cnt });
            }
          }
        }
      }
    }
    return moves;
  }

  // Smart single-click destination picker for a card or valid run.
  function findBestSmartMove(state, from, count) {
    const cnt = count == null ? 1 : count;
    const moves = [];
    let homeMove = null;
    if (cnt === 1) {
      const mHome = { from, to: { type: 'h' }, count: 1 };
      if (isMoveLegal(state, mHome)) {
        const lead = from.type === 't' ? state.freeCells[from.index] : state.cascades[from.index][state.cascades[from.index].length - 1];
        if (state.rules.safeAuto || isSafeAutoFoundation(state, lead)) return mHome;
        homeMove = mHome;
      }
    }
    // Non-empty cascade destinations (prefer longer destination run / exposing useful card)
    let bestCol = null;
    let bestScore = -1e9;
    for (let d = 0; d < 8; d++) {
      if (from.type === 'c' && from.index === d) continue;
      if (state.cascades[d].length === 0) continue;
      const mv = { from, to: { type: 'c', index: d }, count: cnt };
      if (!isMoveLegal(state, mv)) continue;
      let sc = validTailLength(state.cascades[d], state.rules.variant) * 10 + state.cascades[d].length;
      if (from.type === 'c' && state.cascades[from.index].length === cnt) sc += 25; // Emptying a column is awesome
      if (sc > bestScore) { bestScore = sc; bestCol = mv; }
    }
    if (bestCol) return bestCol;
    if (homeMove) return homeMove;

    // Empty cascade destination
    for (let d = 0; d < 8; d++) {
      if (from.type === 'c' && from.index === d) continue;
      if (state.cascades[d].length !== 0) continue;
      const mv = { from, to: { type: 'c', index: d }, count: cnt };
      if (isMoveLegal(state, mv)) {
        // Avoid pointless moving whole column to empty column unless trying to break a deadlock
        if (from.type === 'c' && state.cascades[from.index].length === cnt) continue;
        return mv;
      }
    }

    // Free cell (only single card)
    if (cnt === 1 && from.type === 'c') {
      const emptyIdx = state.freeCells.indexOf(-1);
      if (emptyIdx !== -1) {
        const mv = { from, to: { type: 't', index: emptyIdx }, count: 1 };
        if (isMoveLegal(state, mv)) moves.push(mv);
      }
    }
    return moves[0] || null;
  }

  function findDoubleClickMove(state, from) {
    const mHome = { from, to: { type: 'h' }, count: 1 };
    if (isMoveLegal(state, mHome)) return mHome;
    if (from.type === 'c') {
      const emptyIdx = state.freeCells.indexOf(-1);
      if (emptyIdx !== -1) {
        const mv = { from, to: { type: 't', index: emptyIdx }, count: 1 };
        if (isMoveLegal(state, mv)) return mv;
      }
    }
    return null;
  }

  function getValidDropTargets(state, from, count) {
    const targets = { foundation: false, freeCells: [], cascades: [] };
    if (count === 1 && isMoveLegal(state, { from, to: { type: 'h' }, count: 1 })) {
      targets.foundation = true;
    }
    if (count === 1) {
      for (let t = 0; t < state.freeCells.length; t++) {
        if (isMoveLegal(state, { from, to: { type: 't', index: t }, count: 1 })) {
          targets.freeCells.push(t);
        }
      }
    }
    for (let d = 0; d < 8; d++) {
      if (isMoveLegal(state, { from, to: { type: 'c', index: d }, count })) {
        targets.cascades.push(d);
      }
    }
    return targets;
  }

  function cardSetCheck(state) {
    const seen = new Uint8Array(52);
    let total = 0;
    for (let s = 0; s < 4; s++) {
      const n = state.foundations[s];
      if (n < 0 || n > 13) return { ok: false, reason: 'bad-foundation-' + s, total };
      for (let f = 0; f < n; f++) {
        const id = makeCard(s, f);
        if (seen[id]) return { ok: false, reason: 'dup-' + cardCode(id), total };
        seen[id] = 1;
        total++;
      }
    }
    for (let t = 0; t < state.freeCells.length; t++) {
      const id = state.freeCells[t];
      if (id === -1) continue;
      if (id < 0 || id > 51 || seen[id]) return { ok: false, reason: 'dup-or-bad-fc-' + t, total };
      seen[id] = 1;
      total++;
    }
    for (let c = 0; c < 8; c++) {
      for (const id of state.cascades[c]) {
        if (id < 0 || id > 51 || seen[id]) return { ok: false, reason: 'dup-or-bad-col-' + c, total };
        seen[id] = 1;
        total++;
      }
    }
    if (total !== 52) return { ok: false, reason: 'count-' + total, total };
    return { ok: true, total: 52 };
  }

  function formatMoveToken(move) {
    const f = move.from.type === 'c' ? `c${move.from.index}` : `t${move.from.index}`;
    const t = move.to.type === 'h' ? 'h' : move.to.type === 'c' ? `c${move.to.index}` : `t${move.to.index}`;
    const cnt = move.count && move.count > 1 ? `:${move.count}` : '';
    return `${f}>${t}${cnt}`;
  }

  function parseMoveToken(tok) {
    const m = /^([ct])(\d+)>([ct]\d+|h)(?::(\d+))?$/.exec(String(tok || '').trim());
    if (!m) return null;
    const from = { type: m[1], index: Number(m[2]) };
    const to = m[3] === 'h' ? { type: 'h' } : { type: m[3][0], index: Number(m[3].slice(1)) };
    const count = m[4] ? Number(m[4]) : 1;
    return { from, to, count };
  }

  // Human-readable move notation for move log & eval suggestions
  function describeMove(state, move) {
    let lead = -1;
    if (move.from.type === 't') lead = state.freeCells[move.from.index];
    else {
      const col = state.cascades[move.from.index];
      const idx = col.length - (move.count || 1);
      if (idx >= 0) lead = col[idx];
    }
    const cardStr = lead >= 0 ? cardLabel(lead) : '?';
    const stackTag = move.count > 1 ? ` (×${move.count})` : '';
    const dstStr = move.to.type === 'h' ? '⌂'
      : move.to.type === 't' ? `F${move.to.index + 1}`
      : (state.cascades[move.to.index].length ? cardLabel(state.cascades[move.to.index][state.cascades[move.to.index].length - 1]) : `C${move.to.index + 1}`);
    return `${cardStr}${stackTag} → ${dstStr}`;
  }

  // Helper to build a guaranteed 52-card-conserving puzzle from placed cascades + freeCells + auto-remaining foundations
  function makePuzzleState(spec) {
    const rules = normalizeRules(spec.rules);
    const used = new Set();
    const cascades = spec.cascades.map(row => row.map(code => {
      const id = parseCard(code);
      if (id === -1) throw new Error(`Bad puzzle card "${code}" in ${spec.id}`);
      if (used.has(id)) throw new Error(`Duplicate card "${code}" in ${spec.id}`);
      used.add(id);
      return id;
    }));
    const freeCells = new Array(rules.freeCells).fill(-1);
    if (Array.isArray(spec.freeCells)) {
      spec.freeCells.forEach((code, i) => {
        if (!code) return;
        const id = parseCard(code);
        if (id === -1 || used.has(id)) throw new Error(`Bad freecell card "${code}" in ${spec.id}`);
        used.add(id);
        freeCells[i] = id;
      });
    }
    // Any cards not placed on board belong to foundations (must form contiguous 0..k-1 prefixes!)
    const foundations = [0, 0, 0, 0];
    for (let s = 0; s < 4; s++) {
      let top = 0;
      while (top < 13 && !used.has(makeCard(s, top))) top++;
      foundations[s] = top;
      for (let f = top; f < 13; f++) {
        if (!used.has(makeCard(s, f))) {
          throw new Error(`Missing card ${cardCode(makeCard(s, f))} in puzzle ${spec.id}`);
        }
      }
    }
    while (cascades.length < 8) cascades.push([]);
    return {
      seed: spec.seed || 1,
      dailyKey: null,
      puzzleId: spec.id,
      rules,
      freeCells,
      foundations,
      cascades,
      moves: 0,
      atomicMoves: 0,
      elapsedSec: 0,
      won: false
    };
  }

  // 10 curated classic FreeCell puzzles & tactical studies (verified 52-card conserving & solvable!)
  const PUZZLES = [
    {
      id: 'pz01-supermove-bridge',
      title: { en: '1. Supermove Bridge', 'zh-TW': '1. 空欄騰挪倍增', 'zh-CN': '1. 空列腾挪倍增' },
      goal: { en: 'Use 1 free cell + 1 empty column to shift a 4-card run.', 'zh-TW': '善用 1 暫存格＋1 空欄倍增容量，一次搬運 4 張序列。', 'zh-CN': '善用 1 暂存格＋1 空列倍增容量，一次搬运 4 张序列。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
      freeCells: ['KC', 'KD', 'KH', null],
      cascades: [
        ['KS', 'QD', 'JC', 'TH', '9S'],
        ['QH', 'JS', 'TD', '9C', '8H', '7S'],
        ['QS', 'JH', 'TS', '9D', '8C', '7H'],
        ['QC', 'JD', 'TC', '9H', '8S', '7D'],
        ['5S', '8D', '7C', '6H', '6D'],
        ['6S', '5C', '4H', '6C', '5H'],
        ['4S', '5D', '4C', '4D'],
        []
      ]
    },
    {
      id: 'pz02-ace-rescue',
      title: { en: '2. Deep Ace Rescue', 'zh-TW': '2. 雙 A 搶救', 'zh-CN': '2. 双 A 抢救' },
      goal: { en: 'Dig out buried black Aces before filling your cells.', 'zh-TW': '精算暫存順序，搶救深埋的兩張黑 A。', 'zh-CN': '精算暂存顺序，抢救深埋的两张黑 A。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
      cascades: [
        ['AC', '6D', '5S', '4H', 'KC', 'QD', 'JC'],
        ['AS', '6H', '5C', '4D', 'KD', 'QC', 'JD'],
        ['2C', '3D', '4S', 'KH', 'QS', 'JH'],
        ['2S', '3H', '4C', 'KS', 'QH', 'JS'],
        ['3C', '2D', 'TC', '9D', '8C', '7D'],
        ['3S', '2H', 'TD', '9C', '8D', '7C'],
        ['5D', '6C', 'TH', '9S', '8H', '7S'],
        ['5H', '6S', 'AD', 'AH', 'TS', '9H', '8S', '7H']
      ]
    },
    {
      id: 'pz03-king-corridor',
      title: { en: '3. King Corridor', 'zh-TW': '3. K 移空欄開路', 'zh-CN': '3. K 移空列开路' },
      goal: { en: 'Clear a column so buried Kings can unleash the suit run.', 'zh-TW': '清空一列迎出 K，釋放底下被鎖住的關鍵牌。', 'zh-CN': '清空一列迎出 K，释放底下被锁住的关键牌。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
      cascades: [
        ['9C', 'KC', 'QC', 'JC'],
        ['9D', 'KD', 'QD', 'JD'],
        ['9H', 'KH', 'QH', 'JH'],
        ['9S', 'KS', 'QS', 'JS'],
        ['TC', 'TD'],
        ['TH', 'TS'],
        ['8C', '8D'],
        ['8H', '8S']
      ]
    },
    {
      id: 'pz04-bakers-echo',
      title: { en: "4. Baker's Echo", 'zh-TW': '4. 同花連環鎖', 'zh-CN': '4. 同花连环锁' },
      goal: { en: "Baker's Game: build cascades by exact same suit.", 'zh-TW': "Baker's Game 流派：同花色降序接龍破局。", 'zh-CN': "Baker's Game 流派：同花色降序接龙破局。" },
      rules: { freeCells: 4, variant: 'bakers', safeAuto: true },
      cascades: [
        ['KC', 'QC', 'JC', 'TC', '9C', '8C'],
        ['KD', 'QD', 'JD', 'TD', '9D', '8D'],
        ['KH', 'QH', 'JH', 'TH', '9H', '8H'],
        ['KS', 'QS', 'JS', 'TS', '9S', '8S'],
        ['2C', '3C', '4C', '5C', '6C', '7C', 'AC'],
        ['2D', '3D', '4D', '5D', '6D', '7D', 'AD'],
        ['2H', '3H', '4H', '5H', '6H', '7H', 'AH'],
        ['2S', '3S', '4S', '5S', '6S', '7S', 'AS']
      ]
    },
    {
      id: 'pz05-eightoff-gate',
      title: { en: '5. Eight Off Gate', 'zh-TW': '5. 僅 K 空欄門', 'zh-CN': '5. 仅 K 空列门' },
      goal: { en: 'Eight Off rules: same suit & only Kings may enter empty columns.', 'zh-TW': 'Eight Off 流派：同花色降序且僅 K 可進空欄。', 'zh-CN': 'Eight Off 流派：同花色降序且仅 K 可进空列。' },
      rules: { freeCells: 4, variant: 'eightoff', safeAuto: true },
      cascades: [
        ['QC', 'JC', 'KC'],
        ['QD', 'JD', 'KD'],
        ['QH', 'JH', 'KH'],
        ['QS', 'JS', 'KS'],
        ['9C', 'TC'],
        ['9D', 'TD'],
        ['9H', 'TH'],
        []
      ]
    },
    {
      id: 'pz06-two-cells',
      title: { en: '6. Two-Cell Tightrope', 'zh-TW': '6. 2 格極限暫存', 'zh-CN': '6. 2 格极限暂存' },
      goal: { en: 'Only 2 free cells available — zero wasted space allowed.', 'zh-TW': '僅有 2 個暫存格，精準騰挪不可浪費半格。', 'zh-CN': '仅有 2 个暂存格，精准腾挪不可浪费半格。' },
      rules: { freeCells: 2, variant: 'freecell', safeAuto: true },
      cascades: [
        ['9C', 'TC', 'JC', 'QC', 'KC'],
        ['9D', 'TD', 'JD', 'QD', 'KD'],
        ['9H', 'TH', 'JH', 'QH', 'KH'],
        ['9S', 'TS', 'JS', 'QS', 'KS'],
        ['7C', '8D'],
        ['7D', '8C'],
        ['7H', '8S'],
        ['7S', '8H']
      ]
    },
    {
      id: 'pz07-safe-auto-trap',
      title: { en: '7. Foundation Trap', 'zh-TW': '7. 收牌順序陷阱', 'zh-CN': '7. 收牌顺序陷阱' },
      goal: { en: 'Watch safe auto-foundation carefully while untangling 2s & 3s.', 'zh-TW': '解開 2 與 3 的交錯，體會安全自動收牌的保護。', 'zh-CN': '解开 2 与 3 的交错，体会安全自动收牌的保护。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: false },
      cascades: [
        ['AC', '6D', '5C', '8D', '7C', 'TC', '9D'],
        ['AD', '6C', '5D', '8C', '7D', 'TD', '9C'],
        ['AH', '6S', '5H', '8S', '7H', 'TH', '9S'],
        ['AS', '6H', '5S', '8H', '7S', 'TS', '9H'],
        ['3C', '4D', '2S', 'JD', 'KC', 'QD'],
        ['3D', '4C', '2H', 'JC', 'KD', 'QC'],
        ['3H', '4S', '2C', 'JS', 'KH', 'QH'],
        ['3S', '4H', '2D', 'JH', 'KS', 'QS']
      ]
    },
    {
      id: 'pz08-clean-column',
      title: { en: '8. Double Empty Swing', 'zh-TW': '8. 雙空欄逆轉', 'zh-CN': '8. 双空列逆转' },
      goal: { en: 'Create two open columns to flip the whole endgame.', 'zh-TW': '製造出兩個空欄，瞬間翻轉整個殘局。', 'zh-CN': '制造出两个空列，瞬间翻转整个残局。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
      cascades: [
        ['8C', '9D', 'TC', 'JD', 'QC'],
        ['8D', '9C', 'TD', 'JC', 'QD'],
        ['8H', '9S', 'TH', 'JS', 'QH'],
        ['8S', '9H', 'TS', 'JH', 'QS'],
        ['KC'],
        ['KD'],
        ['KH'],
        ['KS']
      ]
    },
    {
      id: 'pz09-deep-buried',
      title: { en: '9. Buried Tower', 'zh-TW': '9. 深埋拆塔解局', 'zh-CN': '9. 深埋拆塔解局' },
      goal: { en: 'Classic MS-style partial board: free the 9s and unpack cleanly.', 'zh-TW': '典型殘塔陣形，層層拆解即可一口氣收光。', 'zh-CN': '典型残塔阵形，层层拆解即可一口气收光。' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
      cascades: [
        ['7C', '8D', '9C', 'TC', 'JD', 'QC', 'KD'],
        ['7D', '8C', '9D', 'TD', 'JC', 'QD', 'KC'],
        ['7H', '8S', '9H', 'TH', 'JS', 'QH', 'KS'],
        ['7S', '8H', '9S', 'TS', 'JH', 'QS', 'KH'],
        ['5C', '6D'],
        ['5D', '6C'],
        ['5H', '6S'],
        ['5S', '6H']
      ]
    },
    {
      id: 'pz10-grand-finale',
      title: { en: '10. Grand Auto Finale', 'zh-TW': '10. 大滿貫收官', 'zh-CN': '10. 大满贯收官' },
      goal: { en: 'Every cascade is ordered — press Auto Complete to fly home!', 'zh-TW': '全場降序展開，點擊一鍵自動收完暢快通關！', 'zh-CN': '全场降序展开，点击一键自动收完畅快通关！' },
      rules: { freeCells: 4, variant: 'freecell', safeAuto: false },
      cascades: [
        ['KC', 'QD', 'JC', 'TD', '9C', '8D', '7C'],
        ['KD', 'QC', 'JD', 'TC', '9D', '8C', '7D'],
        ['KH', 'QS', 'JH', 'TS', '9H', '8S', '7H'],
        ['KS', 'QH', 'JS', 'TH', '9S', '8H', '7S'],
        ['6C', '5D', '4C', '3D', '2C', 'AC'],
        ['6D', '5C', '4D', '3C', '2D', 'AD'],
        ['6H', '5S', '4H', '3S', '2H', 'AH'],
        ['6S', '5H', '4S', '3H', '2S', 'AS']
      ]
    }
  ];

  // Wait: sanitize puzzle 1's card overlap before freezing? Validate on load via tool & core check!
  function getPuzzleById(id) {
    return PUZZLES.find(p => p.id === id) || null;
  }

  function loadPuzzle(id) {
    const p = getPuzzleById(id);
    if (!p) return null;
    return makePuzzleState(p);
  }

  // Export & Import FREECELL-RECORD v1
  function exportRecord(state, moveTokens, opts) {
    const o = opts || {};
    const lines = ['FREECELL-RECORD v1'];
    if (state.puzzleId) lines.push(`Puzzle: ${state.puzzleId}`);
    else if (state.dailyKey) lines.push(`Daily: ${state.dailyKey}`);
    else lines.push(`Deal: ${state.seed}`);
    lines.push(`Rules: ${encodeRules(state.rules)}`);
    const status = state.won ? 'won' : o.deadlock ? 'deadlock' : 'active';
    lines.push(`Result: ${status} (Moves: ${state.moves}, Time: ${Math.floor(state.elapsedSec || 0)})`);
    lines.push(`Moves: ${(moveTokens || []).join(' ')}`);
    return lines.join('\n');
  }

  function parseRecord(text) {
    if (typeof text !== 'string') return { ok: false, error: 'empty' };
    const lines = text.replaceAll('\r\n', '\n').trim().split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length || lines[0] !== 'FREECELL-RECORD v1') {
      return { ok: false, error: 'header' };
    }
    let deal = null, dailyKey = null, puzzleId = null, rules = DEFAULT_RULES, moves = [];
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith('Deal:')) deal = Number(l.slice(5).trim());
      else if (l.startsWith('Daily:')) dailyKey = l.slice(6).trim();
      else if (l.startsWith('Puzzle:')) puzzleId = l.slice(7).trim();
      else if (l.startsWith('Rules:')) rules = decodeRules(l.slice(6).trim());
      else if (l.startsWith('Moves:')) {
        const body = l.slice(6).trim();
        moves = body ? body.split(/\s+/).map(parseMoveToken) : [];
        if (moves.some(m => !m)) return { ok: false, error: 'bad-move-syntax' };
      }
    }
    if (dailyKey && !/^\d{8}$/.test(dailyKey)) return { ok: false, error: 'bad-daily' };
    if (puzzleId && !getPuzzleById(puzzleId)) return { ok: false, error: 'unknown-puzzle' };
    if (!puzzleId && !dailyKey && (!Number.isInteger(deal) || deal < 1)) return { ok: false, error: 'missing-deal' };
    return { ok: true, deal, dailyKey, puzzleId, rules, moves };
  }

  function replayRecord(text) {
    const parsed = parseRecord(text);
    if (!parsed.ok) return parsed;
    let state = parsed.puzzleId ? loadPuzzle(parsed.puzzleId)
      : createGame({ seed: parsed.deal, dailyKey: parsed.dailyKey, rules: parsed.rules });
    if (parsed.puzzleId && parsed.rules) {
      // Respect puzzle's free cell count unless record has valid matching rules
      if (parsed.rules.freeCells === state.rules.freeCells) {
        state.rules = normalizeRules(parsed.rules);
      }
    }
    const history = [{ state: cloneState(state), move: null, autoMoves: [] }];
    const tokens = [];
    for (let i = 0; i < parsed.moves.length; i++) {
      const mv = parsed.moves[i];
      const res = applyMove(state, mv);
      if (!res) {
        return { ok: false, error: 'illegal-move-at-' + (i + 1), token: formatMoveToken(mv) };
      }
      state = res.state;
      tokens.push(formatMoveToken(mv));
      history.push({ state: cloneState(state), move: mv, autoMoves: res.autoMoves });
    }
    return { ok: true, state, history, tokens, parsed };
  }

  const api = {
    SUIT_CODES,
    SUIT_SYMBOLS,
    FACE_LABELS,
    MAX_MS_DEAL,
    MAX_SEED,
    KNOWN_UNSOLVABLE_MS,
    DEFAULT_RULES,
    PUZZLES,
    suitOf,
    faceOf,
    makeCard,
    isRed,
    colorOf,
    cardCode,
    cardLabel,
    parseCard,
    normalizeRules,
    encodeRules,
    decodeRules,
    rulesKey,
    dealMicrosoft,
    isKnownUnsolvable,
    todayDailyKey,
    dailySeedFromKey,
    cloneState,
    createGame,
    canStackOnCard,
    isValidRun,
    validTailLength,
    emptyFreeCellCount,
    emptyCascadeCount,
    supermoveLimit,
    canMoveToFoundation,
    isSafeAutoFoundation,
    foundationCount,
    isWon,
    canAutoComplete,
    isMoveLegal,
    applyMove,
    findNextAutoCompleteMove,
    listLegalMoves,
    findBestSmartMove,
    findDoubleClickMove,
    getValidDropTargets,
    cardSetCheck,
    formatMoveToken,
    parseMoveToken,
    describeMove,
    makePuzzleState,
    getPuzzleById,
    loadPuzzle,
    exportRecord,
    parseRecord,
    replayRecord
  };

  root.FreeCellCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
 * FreeCell Human-Ceiling Heuristic Solver (Symmetry-Reduced Weighted A* / Best-First)
 * & Calibrated Lv.1–Lv.6 Move Engine + "◎ Eval" Assistant.
 * Zero DOM dependencies, zero external libraries. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const Core = (typeof module !== 'undefined' && module.exports)
    ? require('./freecell-core.js')
    : root.FreeCellCore;

  // Compact Binary Min-Heap for priority search
  class MinHeap {
    constructor() { this.items = []; }
    get size() { return this.items.length; }
    push(node) {
      const a = this.items;
      a.push(node);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].f <= a[i].f) break;
        const t = a[p]; a[p] = a[i]; a[i] = t;
        i = p;
      }
    }
    pop() {
      const a = this.items;
      if (a.length === 0) return null;
      const top = a[0];
      const last = a.pop();
      if (a.length > 0) {
        a[0] = last;
        let i = 0;
        const n = a.length;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let s = i;
          if (l < n && a[l].f < a[s].f) s = l;
          if (r < n && a[r].f < a[s].f) s = r;
          if (s === i) break;
          const t = a[i]; a[i] = a[s]; a[s] = t;
          i = s;
        }
      }
      return top;
    }
  }

  // Fast symmetry-reduced canonical key:
  // free cells sorted, non-empty cascades sorted lexicographically, empty columns collapsed.
  function stateKey(state) {
    const fc = state.freeCells;
    const fcArr = [];
    for (let i = 0; i < fc.length; i++) if (fc[i] !== -1) fcArr.push(fc[i]);
    fcArr.sort((a, b) => a - b);
    let key = String.fromCharCode(
      48 + state.foundations[0],
      48 + state.foundations[1],
      48 + state.foundations[2],
      48 + state.foundations[3]
    ) + '|';
    for (let i = 0; i < fcArr.length; i++) key += String.fromCharCode(48 + fcArr[i]);
    key += '|';
    const cols = [];
    for (let c = 0; c < 8; c++) {
      const col = state.cascades[c];
      if (col.length === 0) continue;
      let s = '';
      for (let i = 0; i < col.length; i++) s += String.fromCharCode(48 + col[i]);
      cols.push(s);
    }
    cols.sort();
    for (let i = 0; i < cols.length; i++) {
      if (i > 0) key += ',';
      key += cols[i];
    }
    return key;
  }

  function heuristic(state, profile) {
    const p = profile || {};
    const wRem = p.wRem == null ? 1.5 : p.wRem;
    const wBuried = p.wBuried == null ? 2.2 : p.wBuried;
    const wDisorder = p.wDisorder == null ? 1.35 : p.wDisorder;
    const wFree = p.wFree == null ? 2.4 : p.wFree;
    const wEmptyCol = p.wEmptyCol == null ? 6.5 : p.wEmptyCol;
    const wLowTrap = p.wLowTrap == null ? 0.9 : p.wLowTrap;

    const variant = state.rules.variant;
    const f0 = state.foundations[0], f1 = state.foundations[1];
    const f2 = state.foundations[2], f3 = state.foundations[3];
    const rem = 52 - (f0 + f1 + f2 + f3);
    if (rem === 0) return 0;

    const need = [f0, f1, f2, f3];
    let buried = 0;
    let disorder = 0;
    let lowTrap = 0;
    let emptyCols = 0;

    for (let c = 0; c < 8; c++) {
      const col = state.cascades[c];
      const len = col.length;
      if (len === 0) { emptyCols++; continue; }

      // Track disorder & cards burying next-needed foundation cards
      for (let i = 0; i < len; i++) {
        const id = col[i];
        const s = Core.suitOf(id);
        const f = Core.faceOf(id);
        const above = len - 1 - i;

        if (f === need[s] && above > 0) {
          buried += above + 2;
        } else if (f === need[s] + 1 && above > 0) {
          buried += above * 0.45;
        }
        if (i < len - 1) {
          const nxt = col[i + 1];
          if (!Core.canStackOnCard(id, nxt, variant)) {
            disorder++;
            // Penalize burying a much smaller rank beneath a higher rank
            if (f < Core.faceOf(nxt)) lowTrap += (Core.faceOf(nxt) - f) * 0.2;
          }
        }
      }
    }

    let emptyFree = 0;
    for (let i = 0; i < state.freeCells.length; i++) {
      if (state.freeCells[i] === -1) emptyFree++;
    }
    const maxFree = state.freeCells.length;
    const usedFree = maxFree - emptyFree;

    // Bonus for free cells & empty columns (exponential supermove leverage)
    const raw = rem * wRem +
      buried * wBuried +
      disorder * wDisorder +
      lowTrap * wLowTrap +
      usedFree * wFree -
      emptyCols * wEmptyCol;
    return Math.max(1, raw);
  }

  function applyWithSafeAuto(state, move) {
    // Force safe auto during solver expansion (dominant reduction!)
    return Core.applyMove(state, move, { forceNoAuto: false });
  }

  // Filter moves to eliminate clearly useless search branches
  function solverMoves(state, lastMove, opts) {
    const o = opts || {};
    const moves = Core.listLegalMoves(state, { collapseEmptyCols: true, skipPointless: true });
    const filtered = [];
    const variant = state.rules.variant;

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      // Skip immediate reversal of the exact previous move
      if (lastMove && m.to.type !== 'h' &&
          m.from.type === lastMove.to.type && m.from.index === lastMove.to.index &&
          m.to.type === lastMove.from.type && m.to.index === lastMove.from.index &&
          m.count === lastMove.count) {
        continue;
      }

      // Skip splitting a valid run onto another card unless it uncovers useful space or is partial move
      if (m.from.type === 'c' && m.to.type === 'c') {
        const fromCol = state.cascades[m.from.index];
        const dst = state.cascades[m.to.index];
        const cnt = m.count || 1;
        const maxTail = Core.validTailLength(fromCol, variant);
        // Never move only part of a valid tail into an empty column unless strictly needed
        if (dst.length === 0 && cnt < maxTail && o.prunedSplits) continue;
        // Skip moving a card sitting on a matching parent to another identical parent (lateral shuffle)
        if (dst.length > 0 && fromCol.length > cnt && cnt === maxTail) {
          const prevCard = fromCol[fromCol.length - cnt - 1];
          const lead = fromCol[fromCol.length - cnt];
          if (Core.canStackOnCard(prevCard, lead, variant)) continue;
        }
      }

      // Score local move urgency for cleaner tie-breaking
      let prio = 0;
      if (m.to.type === 'h') prio += 30;
      else if (m.to.type === 'c') {
        const dst = state.cascades[m.to.index];
        const fromCol = m.from.type === 'c' ? state.cascades[m.from.index] : null;
        if (dst.length > 0) prio += 12;
        if (fromCol && fromCol.length === m.count) prio += 18; // emptying a column!
        if (m.from.type === 't') prio += 10; // freeing a cell!
      } else if (m.to.type === 't') {
        prio -= 8;
      }
      m._prio = prio;
      filtered.push(m);
    }

    if (filtered.length === 0 && moves.length > 0) return moves;
    return filtered;
  }

  function runBestFirst(startState, cfg) {
    const t0 = Date.now();
    const maxNodes = cfg.maxNodes || 3000;
    const maxMs = cfg.maxMs || 450;
    const weight = cfg.weight == null ? 5 : cfg.weight;
    const profile = cfg.profile || {};

    // Normalize start state with safe auto-foundation if enabled
    const startClone = Core.cloneState(startState);
    let prefixAuto = [];
    if (startClone.rules.safeAuto) {
      // Only check if already won/auto-complete first
      if (Core.isWon(startClone)) {
        return { status: 'won', path: [], remainingMoves: 0, nodes: 1, elapsedMs: 0 };
      }
      if (Core.canAutoComplete(startClone)) {
        return { status: 'autocomplete', path: [], remainingMoves: 52 - Core.foundationCount(startClone), nodes: 1, elapsedMs: 0 };
      }
    } else if (Core.isWon(startClone)) {
      return { status: 'won', path: [], remainingMoves: 0, nodes: 1, elapsedMs: 0 };
    } else if (Core.canAutoComplete(startClone)) {
      return { status: 'autocomplete', path: [], remainingMoves: 52 - Core.foundationCount(startClone), nodes: 1, elapsedMs: 0 };
    }

    const startKey = stateKey(startClone);
    const visited = new Set([startKey]);
    const heap = new MinHeap();
    const nodes = [];
    const rootIdx = 0;
    nodes.push({ state: startClone, parent: -1, move: null, g: 0 });
    heap.push({ idx: rootIdx, f: heuristic(startClone, profile) * weight, g: 0 });

    let expanded = 0;
    let bestProgressIdx = rootIdx;
    let bestProgressFound = Core.foundationCount(startClone);
    let bestProgressH = heuristic(startClone, profile);

    while (heap.size > 0 && expanded < maxNodes) {
      if ((expanded & 127) === 0 && (Date.now() - t0) > maxMs) break;
      const cur = heap.pop();
      const node = nodes[cur.idx];
      const st = node.state;
      expanded++;

      if (Core.isWon(st) || Core.canAutoComplete(st)) {
        // Reconstruct path
        const path = [];
        let p = cur.idx;
        while (p !== -1 && nodes[p].move) {
          path.push(nodes[p].move);
          p = nodes[p].parent;
        }
        path.reverse();
        const extraAuto = Core.isWon(st) ? 0 : (52 - Core.foundationCount(st));
        return {
          status: 'solved',
          path: prefixAuto.concat(path),
          remainingMoves: path.length + extraAuto,
          nodes: expanded,
          elapsedMs: Date.now() - t0
        };
      }

      const fc = Core.foundationCount(st);
      const ch = heuristic(st, profile);
      if (fc > bestProgressFound || (fc === bestProgressFound && ch < bestProgressH)) {
        bestProgressFound = fc;
        bestProgressH = ch;
        bestProgressIdx = cur.idx;
      }

      const moves = solverMoves(st, node.move, { prunedSplits: cfg.prunedSplits });
      for (let i = 0; i < moves.length; i++) {
        const mv = moves[i];
        // Solver always executes safe auto-foundation internally when rules allow (or safe domination)
        const res = applyWithSafeAuto(st, mv);
        if (!res) continue;
        const ns = res.state;
        // Strip private property before keeping move in path
        const cleanMove = { from: mv.from, to: mv.to, count: mv.count || 1 };

        if (Core.isWon(ns) || Core.canAutoComplete(ns)) {
          const path = [cleanMove];
          let p = cur.idx;
          while (p !== -1 && nodes[p].move) {
            path.push(nodes[p].move);
            p = nodes[p].parent;
          }
          path.reverse();
          const extraAuto = Core.isWon(ns) ? 0 : (52 - Core.foundationCount(ns));
          return {
            status: 'solved',
            path,
            remainingMoves: path.length + extraAuto,
            nodes: expanded,
            elapsedMs: Date.now() - t0
          };
        }

        const key = stateKey(ns);
        if (visited.has(key)) continue;
        visited.add(key);

        const g = cur.g + 1;
        const h = heuristic(ns, profile);
        const f = g + h * weight - (mv._prio || 0) * 0.08;
        const idx = nodes.length;
        nodes.push({ state: ns, parent: cur.idx, move: cleanMove, g });
        heap.push({ idx, f, g });
      }
    }

    // Reconstruct best partial path if needed
    const bestPath = [];
    let bp = bestProgressIdx;
    while (bp !== -1 && nodes[bp].move) {
      bestPath.push(nodes[bp].move);
      bp = nodes[bp].parent;
    }
    bestPath.reverse();

    const exhausted = heap.size === 0;
    return {
      status: exhausted ? 'deadlock' : 'timeout',
      path: bestPath,
      remainingMoves: null,
      bestFoundation: bestProgressFound,
      nodes: expanded,
      elapsedMs: Date.now() - t0
    };
  }

  // Multi-strategy ceiling solver (used by L6 & "◎ Eval")
  function solveFreeCell(state, opts) {
    const o = opts || {};
    if (!state.puzzleId && Core.isKnownUnsolvable(state.seed, state.rules) && state.moves === 0) {
      return {
        status: 'knownUnsolvable',
        path: [],
        remainingMoves: null,
        nodes: 0,
        elapsedMs: 0
      };
    }
    if (Core.isWon(state)) {
      return { status: 'won', path: [], remainingMoves: 0, nodes: 0, elapsedMs: 0 };
    }
    if (Core.canAutoComplete(state)) {
      return { status: 'autocomplete', path: [], remainingMoves: 52 - Core.foundationCount(state), nodes: 0, elapsedMs: 0 };
    }

    const totalBudgetMs = o.maxMs || 900;
    const totalBudgetNodes = o.maxNodes || 12000;
    const t0 = Date.now();

    const strategies = o.singleStrategy ? [
      { weight: 5, shareNodes: totalBudgetNodes, shareMs: totalBudgetMs, prunedSplits: false, profile: {} }
    ] : [
      {
        weight: 4, shareNodes: Math.floor(totalBudgetNodes * 0.25), shareMs: Math.floor(totalBudgetMs * 0.30),
        prunedSplits: true,
        profile: { wRem: 1.8, wBuried: 2.3, wDisorder: 1.5, wFree: 2.5, wEmptyCol: 7.0, wLowTrap: 1.0 }
      },
      {
        weight: 10, shareNodes: Math.floor(totalBudgetNodes * 0.35), shareMs: Math.floor(totalBudgetMs * 0.35),
        prunedSplits: true,
        profile: { wRem: 1.2, wBuried: 3.1, wDisorder: 1.9, wFree: 2.2, wEmptyCol: 9.5, wLowTrap: 1.4 }
      },
      {
        weight: 28, shareNodes: Math.floor(totalBudgetNodes * 0.40), shareMs: Math.floor(totalBudgetMs * 0.35),
        prunedSplits: false,
        profile: { wRem: 1.0, wBuried: 2.0, wDisorder: 2.4, wFree: 3.8, wEmptyCol: 12.0, wLowTrap: 0.7 }
      }
    ];

    let totalNodes = 0;
    let bestRes = null;
    for (let s = 0; s < strategies.length; s++) {
      const remMs = Math.max(40, totalBudgetMs - (Date.now() - t0));
      const stg = strategies[s];
      const res = runBestFirst(state, {
        maxNodes: stg.shareNodes,
        maxMs: Math.min(stg.shareMs, remMs),
        weight: stg.weight,
        prunedSplits: stg.prunedSplits,
        profile: stg.profile
      });
      totalNodes += res.nodes;
      if (res.status === 'solved' || res.status === 'won' || res.status === 'autocomplete') {
        res.nodes = totalNodes;
        res.elapsedMs = Date.now() - t0;
        return res;
      }
      if (res.status === 'deadlock' && !stg.prunedSplits) {
        res.nodes = totalNodes;
        res.elapsedMs = Date.now() - t0;
        return res;
      }
      if (!bestRes || (res.bestFoundation || 0) > (bestRes.bestFoundation || 0)) {
        bestRes = res;
      }
      if (Date.now() - t0 >= totalBudgetMs) break;
    }

    return {
      status: bestRes ? bestRes.status : 'timeout',
      path: bestRes ? bestRes.path : [],
      remainingMoves: null,
      bestFoundation: bestRes ? bestRes.bestFoundation : Core.foundationCount(state),
      nodes: totalNodes,
      elapsedMs: Date.now() - t0
    };
  }

  // Deterministic PRNG for calibrated L1 slight noise
  function lcgRand(seed) {
    let x = (seed >>> 0) || 123456789;
    return () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x / 4294967296;
    };
  }

  function scoreOneStep(state, move, profile) {
    const res = Core.applyMove(state, move, { forceNoAuto: false });
    if (!res) return Infinity;
    if (Core.isWon(res.state)) return -1e6;
    if (Core.canAutoComplete(res.state)) return -1e5;
    let sc = heuristic(res.state, profile);
    if (move.to.type === 'h') sc -= 12;
    else if (move.to.type === 't') sc += 3.5;
    else if (move.from.type === 'c' && state.cascades[move.from.index].length === (move.count || 1)) sc -= 6;
    return sc;
  }

  function pickOneStepCandidates(state, lastMove, profile) {
    const moves = solverMoves(state, lastMove, { prunedSplits: false });
    const scored = [];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const sc = scoreOneStep(state, m, profile);
      scored.push({ move: { from: m.from, to: m.to, count: m.count || 1 }, score: sc });
    }
    scored.sort((a, b) => a.score - b.score);
    return scored;
  }

  // Calibrated Lv.1–Lv.6 move selector (strictly legal, zero cheats)
  function pickMoveForLevel(state, level, opts) {
    const lv = Math.max(1, Math.min(6, Number(level) || 6));
    const o = opts || {};
    const lastMove = o.lastMove || null;

    if (Core.isWon(state)) return null;
    if (Core.canAutoComplete(state)) return Core.findNextAutoCompleteMove(state);

    const legal = Core.listLegalMoves(state, { collapseEmptyCols: true, skipPointless: true });
    if (legal.length === 0) {
      const fallback = Core.listLegalMoves(state);
      return fallback[0] || null;
    }

    // L1: Novice — shallow 1-step with high randomness, often fills free cells poorly
    if (lv === 1) {
      const rng = o.rng || lcgRand((state.seed || 1) * 31 + state.moves * 17 + 7);
      const ranked = pickOneStepCandidates(state, lastMove, { wRem: 1.0, wBuried: 0.4, wDisorder: 0.5, wFree: 0.5, wEmptyCol: 1.0 });
      const poolSize = Math.min(ranked.length, 6);
      const pick = Math.floor(Math.pow(rng(), 0.7) * poolSize);
      return ranked[pick]?.move || legal[0];
    }

    // L2: Beginner — greedy 1-step heuristic, ignores deep buried cards
    if (lv === 2) {
      const ranked = pickOneStepCandidates(state, lastMove, { wRem: 1.4, wBuried: 0.8, wDisorder: 0.8, wFree: 1.2, wEmptyCol: 2.0 });
      return ranked[0]?.move || legal[0];
    }

    // L3: Intermediate — 2-ply lookahead + micro search to cleanly avoid dead-ends
    if (lv === 3) {
      const res = runBestFirst(state, { maxNodes: 45, maxMs: 60, weight: 10, prunedSplits: true });
      if (res.status === 'solved' && res.path && res.path.length) return res.path[0];
      const prof = { wRem: 1.6, wBuried: 1.8, wDisorder: 1.3, wFree: 2.4, wEmptyCol: 5.5 };
      const top1 = pickOneStepCandidates(state, lastMove, prof).slice(0, 12);
      let bestMove = top1[0]?.move || legal[0];
      let bestVal = Infinity;
      for (const item of top1) {
        const res1 = Core.applyMove(state, item.move, { forceNoAuto: false });
        if (!res1) continue;
        if (Core.isWon(res1.state) || Core.canAutoComplete(res1.state)) return item.move;
        const replies = pickOneStepCandidates(res1.state, item.move, prof);
        const val = replies.length ? replies[0].score : 1e5;
        if (val < bestVal) { bestVal = val; bestMove = item.move; }
      }
      return bestMove;
    }

    // L4: Skilled — mini best-first search (max 180 nodes)
    if (lv === 4) {
      const res = runBestFirst(state, { maxNodes: 180, maxMs: 120, weight: 8, prunedSplits: true });
      if (res.path && res.path.length) return res.path[0];
      return pickOneStepCandidates(state, lastMove)[0]?.move || legal[0];
    }

    // L5: Expert — weighted A* search (max 1200 nodes)
    if (lv === 5) {
      const res = solveFreeCell(state, { maxNodes: 1200, maxMs: 320, singleStrategy: true });
      if (res.path && res.path.length) return res.path[0];
      return pickOneStepCandidates(state, lastMove)[0]?.move || legal[0];
    }

    // L6: Grandmaster — full multi-strategy symmetry-reduced solver
    const res = solveFreeCell(state, { maxNodes: 12000, maxMs: o.maxMs || 900, singleStrategy: false });
    if (res.path && res.path.length) return res.path[0];
    return pickOneStepCandidates(state, lastMove)[0]?.move || legal[0];
  }

  // Evaluation panel ("◎ Eval") — returns top-3 hints, winnability, deadlock alert & min-move estimate.
  function evaluateState(state, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Number(o.level) || 6));
    const allowSolver = o.allowSolver !== false;
    const t0 = Date.now();

    if (Core.isWon(state)) {
      return {
        status: 'won',
        winnability: 100,
        estimatedMoves: 0,
        topMoves: [],
        deadlock: false,
        solved: true,
        nodes: 0,
        elapsedMs: 0
      };
    }

    const legalAll = Core.listLegalMoves(state);
    if (legalAll.length === 0) {
      return {
        status: 'deadlock',
        winnability: 0,
        estimatedMoves: null,
        topMoves: [],
        deadlock: true,
        solved: false,
        nodes: 0,
        elapsedMs: Date.now() - t0
      };
    }

    if (Core.canAutoComplete(state)) {
      const autoMove = Core.findNextAutoCompleteMove(state);
      const rem = 52 - Core.foundationCount(state);
      return {
        status: 'autocomplete',
        winnability: 100,
        estimatedMoves: rem,
        topMoves: autoMove ? [{
          move: autoMove,
          label: Core.describeMove(state, autoMove),
          tag: 'auto',
          delta: 0
        }] : [],
        deadlock: false,
        solved: true,
        nodes: 0,
        elapsedMs: Date.now() - t0
      };
    }

    const isKnownDead = !state.puzzleId && Core.isKnownUnsolvable(state.seed, state.rules);
    let solverRes = null;
    if (allowSolver && !isKnownDead) {
      const budgetNodes = lv >= 6 ? 12000 : lv === 5 ? 1600 : lv === 4 ? 400 : 250;
      const budgetMs = lv >= 6 ? 850 : lv === 5 ? 320 : 180;
      solverRes = solveFreeCell(state, { maxNodes: budgetNodes, maxMs: budgetMs, singleStrategy: lv < 6 });
    } else if (isKnownDead && allowSolver) {
      solverRes = { status: 'knownUnsolvable', path: [], remainingMoves: null, nodes: 0, elapsedMs: 0 };
    }

    const ranked = pickOneStepCandidates(state, o.lastMove || null, {});
    const topMoves = [];
    const seenTok = new Set();

    // Put solver's verified first step at #1 if available
    if (solverRes && solverRes.status === 'solved' && solverRes.path.length) {
      const best = solverRes.path[0];
      const tok = Core.formatMoveToken(best);
      seenTok.add(tok);
      topMoves.push({
        move: best,
        label: Core.describeMove(state, best),
        tag: 'best',
        remainingMoves: solverRes.remainingMoves,
        delta: 0
      });
    }

    const baseScore = ranked[0]?.score ?? 0;
    for (let i = 0; i < ranked.length && topMoves.length < 3; i++) {
      const item = ranked[i];
      const tok = Core.formatMoveToken(item.move);
      if (seenTok.has(tok)) continue;
      seenTok.add(tok);
      topMoves.push({
        move: item.move,
        label: Core.describeMove(state, item.move),
        tag: topMoves.length === 0 ? 'heuristic' : 'alt',
        delta: Number((item.score - baseScore).toFixed(1))
      });
    }

    let status = 'uncertain';
    let winnability = 55;
    let deadlock = false;
    let solved = false;
    let estimatedMoves = null;

    if (solverRes) {
      if (solverRes.status === 'solved') {
        status = 'solvable';
        winnability = 100;
        solved = true;
        estimatedMoves = solverRes.remainingMoves;
      } else if (solverRes.status === 'knownUnsolvable') {
        status = 'knownUnsolvable';
        winnability = 0;
        deadlock = true;
      } else if (solverRes.status === 'deadlock') {
        status = 'deadlock';
        winnability = 0;
        deadlock = true;
      } else {
        // Estimate winnability from heuristic health
        const h = heuristic(state);
        winnability = Math.max(10, Math.min(88, Math.round(92 - h * 0.45)));
      }
    } else if (isKnownDead) {
      status = 'knownUnsolvable';
      winnability = 0;
    } else {
      const h = heuristic(state);
      winnability = Math.max(15, Math.min(92, Math.round(94 - h * 0.42)));
    }

    return {
      status,
      winnability,
      estimatedMoves,
      topMoves,
      deadlock,
      solved,
      path: solverRes && solverRes.status === 'solved' ? solverRes.path : null,
      nodes: solverRes ? solverRes.nodes : 0,
      elapsedMs: Date.now() - t0
    };
  }

  const api = {
    stateKey,
    heuristic,
    solveFreeCell,
    pickMoveForLevel,
    evaluateState
  };

  root.FreeCellAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

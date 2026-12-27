// Gate 6: Real Headless Microsoft Edge CDP Dual-Viewport E2E Verification
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'freecell-edge-'));
const debugPort = 9322 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Network.enable');
  try { await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }); } catch { /* ignore */ }
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];

  function watchErrors(client, label) {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
        errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
      }
    });
  }

  // ---- 1. Desktop 1280x800 dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(800);

  const dInfo = await desk.client.eval(`(() => {
    const tableRect = document.querySelector('.pane-table').getBoundingClientRect();
    const topbarRect = document.querySelector('.topbar').getBoundingClientRect();
    const col0 = document.getElementById('col0');
    const col0Rect = col0.getBoundingClientRect();
    const fc0 = document.getElementById('t0');
    const evalTag = document.getElementById('evalStatusTag');
    const hitChecks = [0, 3, 7].map(c => {
      const cards = document.querySelectorAll('#col' + c + ' .ccard');
      const last = cards[cards.length - 1];
      const r = last.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * 0.78);
      return { col: c, ok: !!hit && (hit === last || last.contains(hit)) };
    });
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      cardSvgs: document.querySelectorAll('#cascadesGrid svg.pcard-svg').length,
      colCount: document.querySelectorAll('#cascadesGrid .cascade-col').length,
      freeCells: document.querySelectorAll('#freeCellsGroup .freecell-slot').length,
      tableTop: Math.round(tableRect.top),
      topbarTop: Math.round(topbarRect.top),
      tableRight: Math.round(tableRect.right),
      topbarLeft: Math.round(topbarRect.left),
      tableHeight: Math.round(tableRect.height),
      cardW: Math.round(col0Rect.width),
      colPtrEvents: getComputedStyle(col0).pointerEvents,
      emptySlotPtrEvents: getComputedStyle(fc0).pointerEvents,
      emptySlotZ: getComputedStyle(fc0).zIndex,
      cardPtrEvents: getComputedStyle(col0.querySelector('.ccard')).pointerEvents,
      hitChecks,
      evalTagName: evalTag?.tagName,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.getAttribute('href'),
      cap: document.getElementById('hudCap')?.textContent,
      seed: window.FreeCellApp?.getState()?.seed,
      langInHeader: Boolean(document.querySelector('header #language')),
      langInHelp: Boolean(document.querySelector('#helpDialog #language')),
      helpFirstDialog: document.querySelector('dialog')?.id === 'helpDialog',
      swatchesCount: document.querySelectorAll('#helpShellSwatches .shell-swatch').length
    };
  })()`);
  assert.equal(dInfo.langInHeader, false, 'R100: #language must not stay in header!');
  assert.equal(dInfo.langInHelp, true, 'R100: #language must live inside #helpDialog!');
  assert.equal(dInfo.helpFirstDialog, true, 'R168: #helpDialog must be first <dialog>!');
  assert.equal(dInfo.swatchesCount, 6, 'R163: 6 eye-care swatches required!');
  const darkTone = await desk.client.eval(`(() => {
    document.getElementById('helpDialog').showModal();
    document.querySelector('#helpShellSwatches [data-swatch="pineDark"]').click();
    const tone = document.documentElement.dataset.themeTone;
    document.querySelector('#helpShellSwatches [data-swatch="warm"]').click();
    document.getElementById('helpDialog').close();
    return tone;
  })()`);
  assert.equal(darkTone, 'dark', 'R163: pineDark must set data-theme-tone=dark!');
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.ok(dInfo.overflow <= 0, `Desktop horizontal overflow: ${dInfo.overflow}px`);
  assert.equal(dInfo.hasSide, true, 'Desktop dual-pane missing!');
  assert.equal(dInfo.mobileTabsHidden, true, 'Mobile tabs must be hidden on desktop!');
  assert.ok(Math.abs(dInfo.tableTop - dInfo.topbarTop) <= 2, `Left table top (${dInfo.tableTop}) must align with right topbar (${dInfo.topbarTop})`);
  assert.ok(dInfo.tableRight <= dInfo.topbarLeft + 2, `Left table right (${dInfo.tableRight}) must sit left of topbar (${dInfo.topbarLeft})`);
  assert.ok(dInfo.tableHeight >= 760, `Left table should fill viewport height (got ${dInfo.tableHeight})`);
  assert.ok(dInfo.cardW >= 90, `Desktop cards should scale generously (got ${dInfo.cardW}px)`);
  assert.equal(dInfo.colPtrEvents, 'none', 'Outer cascade column must use pointer-events: none');
  assert.equal(dInfo.emptySlotPtrEvents, 'none', 'Empty free-cell slot must use pointer-events: none');
  assert.equal(dInfo.emptySlotZ, '0', 'Empty free-cell slot must stay at z-index: 0');
  assert.equal(dInfo.cardPtrEvents, 'auto', 'Card buttons must use pointer-events: auto');
  assert.ok(dInfo.hitChecks.every(h => h.ok), `Lower-half hit-test failed: ${JSON.stringify(dInfo.hitChecks)}`);
  assert.equal(dInfo.evalTagName, 'BUTTON', '#evalStatusTag must be a real <button>, not a <span>');
  assert.equal(dInfo.cardSvgs, 52, 'Initial FreeCell cascades must render all 52 cards');
  assert.equal(dInfo.colCount, 8);
  assert.equal(dInfo.freeCells, 4);
  assert.equal(dInfo.cap, '5', '4 empty free cells + 0 empty cols -> Supermove cap = 5');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');

  // Verify real drag-and-drop from bottom card of col0 onto empty free cell #t0 works with pointer-events: none
  const dragPts = await desk.client.eval(`(() => {
    const cards = document.querySelectorAll('#col0 .ccard');
    const last = cards[cards.length - 1].getBoundingClientRect();
    const fc0 = document.getElementById('t0').getBoundingClientRect();
    return {
      sx: last.left + last.width / 2, sy: last.top + last.height * 0.72,
      ex: fc0.left + fc0.width / 2, ey: fc0.top + fc0.height / 2
    };
  })()`);
  await desk.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragPts.sx, y: dragPts.sy, button: 'left', clickCount: 1 });
  await desk.client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (dragPts.sx + dragPts.ex) / 2, y: (dragPts.sy + dragPts.ey) / 2, button: 'left', buttons: 1 });
  await desk.client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragPts.ex, y: dragPts.ey, button: 'left', buttons: 1 });
  await desk.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragPts.ex, y: dragPts.ey, button: 'left', clickCount: 1 });
  await wait(200);
  const fcHit = await desk.client.eval(`(() => {
    const st = window.FreeCellApp.getState();
    const btn = document.querySelector('#t0 .kcard-btn');
    if (!btn) return { moved: false };
    const r = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * 0.72);
    return { moved: st.moves === 1 && st.freeCells[0] !== -1, hitOk: !!hit && (hit === btn || btn.contains(hit)) };
  })()`);
  assert.equal(fcHit.moved, true, 'Drag-and-drop to pointer-events:none free cell must succeed');
  assert.equal(fcHit.hitOk, true, 'Free-cell card lower half must pass elementFromPoint hit-test');
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.FreeCellApp.getState().moves`), 0);

  // Enable Eval ("◎ 評估"), test #evalStatusTag real button toggle off/on, verify L6 solver solves MS #1
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(500);
  const evalOn1 = await desk.client.eval(`({
    status: window.FreeCellApp.getEval()?.status,
    est: window.FreeCellApp.getEval()?.estimatedMoves,
    btns: document.querySelectorAll('#evalBody .eval-move-item').length,
    hasStep: !!document.querySelector('#evalBody .eval-actions button'),
    tagPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    tagText: document.getElementById('evalStatusTag').textContent
  })`);
  assert.equal(evalOn1.status, 'solvable', 'MS #1 must be marked solvable by L6 eval');
  assert.ok(evalOn1.est > 0 && evalOn1.btns >= 1 && evalOn1.hasStep);
  assert.equal(evalOn1.tagPressed, 'true');
  assert.equal(evalOn1.tagText, '分析中');

  // Click #evalStatusTag pill itself to turn eval OFF
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(200);
  const evalOff = await desk.client.eval(`({
    btnPressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'),
    tagPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    tagText: document.getElementById('evalStatusTag').textContent,
    hasEmptyPrompt: !!document.querySelector('#evalBody .eval-empty'),
    evalObj: window.FreeCellApp.getEval()
  })`);
  assert.equal(evalOff.btnPressed, 'false');
  assert.equal(evalOff.tagPressed, 'false');
  assert.equal(evalOff.tagText, '未開啟');
  assert.equal(evalOff.hasEmptyPrompt, true, 'Turning off eval via #evalStatusTag must restore off prompt');
  assert.equal(evalOff.evalObj, null);

  // Click #evalStatusTag pill itself to turn eval back ON
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(500);
  const evalInfo = await desk.client.eval(`({
    status: window.FreeCellApp.getEval()?.status,
    est: window.FreeCellApp.getEval()?.estimatedMoves,
    tagPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed')
  })`);
  assert.equal(evalInfo.status, 'solvable', 'Re-enabling eval via #evalStatusTag must run solver');
  assert.equal(evalInfo.tagPressed, 'true');

  // Execute top recommended move, then test undo -> forward symmetry
  await desk.client.eval(`document.querySelector('#evalBody .eval-move-item').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`window.FreeCellApp.getState().moves`), 1);
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.FreeCellApp.getState().moves`), 0);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.FreeCellApp.getState().moves`), 1);

  // Share Dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(250);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly in Share dialog');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Check #11982 displays classic unsolvable banner
  await desk.client.eval(`window.FreeCellApp.loadDeal(11982)`);
  await wait(250);
  const uBanner = await desk.client.eval(`({ hidden: document.getElementById('statusBanner').hidden, txt: document.getElementById('statusBanner').textContent })`);
  assert.equal(uBanner.hidden, false, '#11982 must show unsolvable banner');
  assert.match(uBanner.txt, /無解/);

  // Load pz10-grand-finale -> Auto Complete wins 52/52!
  await desk.client.eval(`window.FreeCellApp.loadPuzzle('pz10-grand-finale')`);
  await wait(250);
  assert.equal(await desk.client.eval(`!document.getElementById('autoCompleteBtn').hidden`), true);
  await desk.client.eval(`document.getElementById('autoCompleteBtn').click()`);
  let wonState = null;
  for (let i = 0; i < 40; i++) {
    await wait(200);
    wonState = await desk.client.eval(`window.FreeCellApp.getState()`);
    if (wonState?.won) break;
  }
  assert.equal(wonState.won, true, 'Auto Complete must finish pz10-grand-finale');
  assert.equal(wonState.foundations[0] + wonState.foundations[1] + wonState.foundations[2] + wonState.foundations[3], 52);
  assert.equal(await desk.client.eval(`!document.getElementById('roundResult').hidden`), true);

  // Dismiss Victory overlay via × close button and verify it stays dismissed across re-render
  assert.ok(await desk.client.eval(`!!document.getElementById('resultDismissBtn')`), 'Victory overlay × close button missing');
  await desk.client.eval(`document.getElementById('resultDismissBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, 'Victory overlay must close when × is clicked');
  await desk.client.eval(`document.getElementById('sideTabRecord').click()`);
  await wait(100);
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, 'Dismissed victory overlay must stay hidden after re-render');

  // Record Export -> Paste Import roundtrip via #ioDialog
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^FREECELL-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(250);
  assert.equal(await desk.client.eval(`window.FreeCellApp.getState().won`), true);

  // Test deep-link #daily=20261225&r=c3.b.a0
  const dl = await openTab(url + '?lang=zh-TW#daily=20261225&r=c3.b.a0');
  watchErrors(dl.client, 'deeplink');
  await wait(500);
  const dlState = await dl.client.eval(`window.FreeCellApp.getState()`);
  assert.equal(dlState.dailyKey, '20261225');
  assert.equal(dlState.rules.freeCells, 3);
  assert.equal(dlState.rules.variant, 'bakers');
  assert.equal(dlState.rules.safeAuto, false);

  // ---- 2. Mobile 390x844 full-viewport 8 columns + 3 tabs + 0px horizontal overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);

  const mInfo = await mob.client.eval(`({
    overflowTable: document.documentElement.scrollWidth - window.innerWidth,
    colCount: document.querySelectorAll('#cascadesGrid .cascade-col').length,
    colWidths: [...document.querySelectorAll('#cascadesGrid .cascade-col')].map(el => Math.round(el.getBoundingClientRect().width)),
    tabCount: document.querySelectorAll('.mobile-tabs .tab-btn').length
  })`);
  assert.equal(mInfo.colCount, 8);
  assert.equal(mInfo.tabCount, 3);
  assert.ok(mInfo.overflowTable <= 0, `Mobile table overflow: ${mInfo.overflowTable}px`);
  assert.ok(mInfo.colWidths.every(w => w >= 40), `Mobile columns too narrow: ${mInfo.colWidths.join(',')}`);

  // Switch Record -> Eval -> Table preserving state
  await mob.client.eval(`document.getElementById('tabRecord').click()`);
  await wait(150);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile record tab overflow');
  await mob.client.eval(`document.getElementById('tabEval').click()`);
  await wait(150);
  const mobEvalCheck = await mob.client.eval(`(() => {
    const tag = document.getElementById('evalStatusTag');
    const r = tag.getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, h: Math.round(r.height), isBtn: tag.tagName === 'BUTTON' };
  })()`);
  assert.ok(mobEvalCheck.overflow <= 0, 'Mobile eval tab overflow');
  assert.equal(mobEvalCheck.isBtn, true);
  assert.ok(mobEvalCheck.h >= 44, `Mobile #evalStatusTag tap target too short: ${mobEvalCheck.h}px`);
  await mob.client.eval(`document.getElementById('tabTable').click()`);
  await wait(150);
  assert.equal(await mob.client.eval(`document.querySelectorAll('#cascadesGrid svg.pcard-svg').length`), 52);

  // Verify standalone offline.html via file://
  const offUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offUrl);
  watchErrors(off.client, 'offline');
  await wait(500);
  assert.equal(await off.client.eval(`document.querySelectorAll('#cascadesGrid svg.pcard-svg').length`), 52);
  assert.equal(await off.client.eval(`document.getElementById('evalStatusTag')?.tagName`), 'BUTTON');
  assert.equal(await off.client.eval(`!!document.getElementById('resultDismissBtn')`), true);
  assert.equal(await off.client.eval(`document.getElementById('moreAppsLink')?.getAttribute('href')`), 'https://peterkuo.github.io/webApps/');

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=${dInfo.overflow}px (top=${dInfo.tableTop}/${dInfo.topbarTop}, h=${dInfo.tableHeight}, cardW=${dInfo.cardW}px, hitTest=OK, dragDrop=OK), evalToggleBtn=OK, dismissX=OK, mobile(390x844)=${mInfo.overflowTable}px (8cols=${mInfo.colWidths[0]}px, 3tabs), #11982=banner, eval-MS1=${evalInfo.est}m, auto-complete=52/52, qr-svg=${qrCheck.w}x${qrCheck.h}, undo/fwd/io/deeplink=OK, offline-file=OK, errors=0`);
  desk.client.close(); dl.client.close(); mob.client.close(); off.client.close();
} catch (err) {
  console.error('FAIL e2e-edge:', err?.stack || err);
  process.exitCode = 1;
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}

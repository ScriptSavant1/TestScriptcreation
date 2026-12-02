#!/usr/bin/env node
// Workload Modeller: the test types and the page layout, as a user — every check says what it proves.
//   node serve.js "" 3994 ; node walk.js http://localhost:3994/converter/workload-modeller
'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../cdp-recorder/recorder/node_modules/playwright-core'));
const URL = process.argv[2] || 'http://localhost:3994/converter/workload-modeller';
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 300) : '')); } };

async function page(b, w, h, team) {
  const p = await b.newPage({ viewport: { width: w, height: h } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  if (team) await p.route('**/wm/config/workload-settings.json', async (r) => { const res = await r.fetch(); const j = await res.json(); team(j); r.fulfill({ response: res, body: JSON.stringify(j) }); });
  await p.goto(URL); await p.evaluate(() => { try { localStorage.clear(); } catch (e) { /* none */ } }); await p.reload(); await p.waitForTimeout(500);
  p.errs = errs; return p;
}
const vis = (p, s) => p.locator(s).first().isVisible();
// the scripts table as people see it: laid out as a table, one row per script, each row under the headings and in sight
// (the test-type cards once shared its class name and turned it into a grid: the row lay under the headings)
const tableInfo = (p) => p.evaluate(() => { const tb = document.querySelector('#tv table'); if (!tb) return { table: false };
  const head = tb.tHead.rows[0].getBoundingClientRect(), rows = [...tb.querySelectorAll('tbody tr[data-id]')].filter((r) => !r.hidden).map((r) => r.getBoundingClientRect());
  return { display: getComputedStyle(tb).display, rows: rows.length, groups: state.groups.length, under: rows.every((r, i) => r.top >= head.bottom - 1 && r.height > 20 && (!i || r.top >= rows[i - 1].bottom - 1)) }; });
const tableOk = async (p) => { const x = await tableInfo(p); return x.display === 'table' && x.rows === x.groups && x.rows > 0 && x.under; };
// the steps (The test · Scripts · Load generators · Result); 0 = the start
const step = async (p, n) => { await p.evaluate((n) => WM.step(n), n); await p.waitForTimeout(60); };
const plan = (p) => p.evaluate(() => ({ peak: last.peakVusers, vusers: last.totals.vusers, holds: (last.actions || []).filter((a) => a.type === 'hold').map((a) => a.dur), sc: state.scenario }));

(async () => {
  const b = await chromium.launch({ channel: 'msedge' });
  let p = await page(b, 1600, 900);
  ok('a first visit opens on the start: no steps, the band', await vis(p, '#wm-start') && await vis(p, '.wm-band') && !(await vis(p, '#wm-steps')));
  await step(p, 1);
  // ── the cards ──
  const cards = await p.evaluate(() => [...document.querySelectorAll('#test-types .wm-choice')].map((x) => { const r = x.getBoundingClientRect(); return { k: x.dataset.tt, w: Math.round(r.width), top: Math.round(r.top), svg: !!x.querySelector('svg.wm-tt-shape path'), line: !!x.querySelector('.wm-tt-100') }; }));
  ok('five cards in one row, the same width', cards.length === 5 && cards.every((c) => c.top === cards[0].top && Math.abs(c.w - cards[0].w) <= 1), cards);
  ok('each card draws its load, with the 100% line', cards.every((c) => c.svg && c.line));
  ok('Load is chosen at first, full load 60 min (team)', (await plan(p)).sc.testType === 'load' && (await p.inputValue('#sc-steady')) === '60');
  // ── About this test ──
  const NAMES = { load: 'Load test', soak: 'Soak test (endurance)', stress: 'Stress test', capacity: 'Capacity test (breakpoint)', spike: 'Spike test' };
  for (const k of Object.keys(NAMES)) {
    await p.click('[data-tt=' + k + ']'); await p.waitForTimeout(80);
    const a = await p.evaluate(() => ({ h: (document.querySelector('#tt-about-h') || {}).textContent, dts: [...document.querySelectorAll('.wm-about-facts dt')].map((x) => x.textContent).join('|'), dd: [...document.querySelectorAll('.wm-about-facts dd')].every((x) => x.textContent.length > 20), svg: !!document.querySelector('.wm-about-fig path.wm-about-line') }));
    ok(k + ': About names it and has Why · Load · How long · What to look at · When', a.h === NAMES[k] && a.dts === 'Why|Load|How long|What to look at|When' && a.dd && a.svg, a);
  }
  // ── stress: the team's standard, held ──
  await p.click('[data-tt=stress]'); let r = await plan(p);
  ok('Stress starts at the team standard: 150% held 120 min', JSON.stringify(r.sc.levels) === '[150]' && r.sc.stepHoldMin === 120 && r.holds.length === 1 && r.holds[0] === 7200 && r.peak === Math.ceil(r.vusers * 1.5), r);
  ok('… the About text says so', /Your team:\s*150% of the peak for 2 hours/.test(await p.locator('#tt-about').innerText()));
  ok('… fields: how it rises, level, hold at 150% (no full-load box)', await vis(p, '#f-shape') && await vis(p, '#f-level') && (await p.locator('#hold-label').innerText()) === 'Hold at 150%' && !(await vis(p, '#f-steady')) && !(await vis(p, '#f-levels')));
  ok('… the TPS tile shows the level too', /about [\d.]+ at the held 150%/.test(await p.locator('#tiles').innerText()));
  ok('… the summary names the held level', /at the held level, 150% of the target/.test(await p.locator('#summary').innerText()));
  ok('… LRE: one start, one 2-hour hold', /Run for 02:00:00\s+—\s+150% of the target/.test(await p.locator('#lre').textContent()));
  await p.fill('#sc-level', '175'); await p.dispatchEvent('#sc-level', 'input'); r = await plan(p);
  ok('a level typed: 175% → its Vusers and label', r.peak === Math.ceil(r.vusers * 1.75) && (await p.locator('#hold-label').innerText()) === 'Hold at 175%', r);
  await p.fill('#sc-hold', '90'); await p.dispatchEvent('#sc-hold', 'input'); r = await plan(p);
  ok('… and a hold typed: 90 min', r.holds[0] === 5400);
  await p.click('[data-shape=steps]'); r = await plan(p);
  ok('In steps: the tool\'s steps 50 … 150%, each 10 min', r.sc.levels === null && r.holds.length === 5 && r.holds.every((x) => x === 600) && await vis(p, '#f-levels') && !(await vis(p, '#f-level')) && (await p.locator('#hold-label').innerText()) === 'Hold at each step', r);
  ok('… the buttons say which one', (await p.getAttribute('[data-shape=steps]', 'aria-pressed')) === 'true' && (await p.getAttribute('[data-shape=hold]', 'aria-pressed')) === 'false');
  await p.click('[data-shape=hold]'); r = await plan(p);
  ok('back to held: the team standard again', JSON.stringify(r.sc.levels) === '[150]' && r.sc.stepHoldMin === 120);
  // ── the other types ──
  await p.click('[data-tt=capacity]'); r = await plan(p);
  ok('Capacity: its steps and hold in Simple view, no stress fields', await vis(p, '#f-levels') && await vis(p, '#f-hold') && !(await vis(p, '#f-shape')) && r.sc.stepHoldMin === null && r.holds.length === 6, r);
  await p.click('[data-tt=spike]');
  ok('Spike: Hold normal load', (await p.locator('#hold-label').innerText()) === 'Hold normal load' && !(await vis(p, '#f-levels')));
  await p.click('[data-tt=soak]'); r = await plan(p);
  ok('Soak: 480 min full load, no step fields', r.sc.steadyMin === 480 && await vis(p, '#f-steady') && !(await vis(p, '#f-hold')) && r.sc.stepHoldMin === null);
  await p.click('[data-tt=stress]'); await p.selectOption('#sc-workload', 'basic-group');
  ok('Stress on a basic schedule: the full-load box is back, with why', await vis(p, '#f-steady') && /Real-world schedule/.test(await p.locator('#steady-help').innerText()));
  await p.selectOption('#sc-workload', 'real-world');
  // ── spike: normal load → burst ──
  await p.click('[data-tt=spike]'); r = await plan(p);
  ok('Spike: Normal load 50% → Burst to 200% (team), peak = 2 × the Vusers', await vis(p, '#f-spike') && (await p.inputValue('#sc-spike-base')) === '50' && (await p.inputValue('#sc-spike-peak')) === '200' && r.peak === r.vusers * 2, r);
  await p.fill('#sc-spike-base', '70'); await p.fill('#sc-spike-peak', '300'); r = await plan(p);
  ok('… 70% → 300%: the plan follows', r.sc.spikeBase === 70 && r.sc.spikePeak === 300 && r.peak === Math.ceil(r.vusers * 3) && /spike \(\d+ Vusers\)/.test(await p.locator('#lre').textContent()), r.sc);
  ok('… the notes and the drawing follow', /Normal load \(70%\), a jump to 300%/.test(await p.locator('#tt-about').innerText()));
  await p.fill('#sc-spike-peak', '60'); r = await plan(p);
  ok('… a burst below normal load is said and not used', await vis(p, '#spike-err') && /above normal load/.test(await p.locator('#spike-err').innerText()) && r.sc.spikePeak === 300 && (await p.getAttribute('#sc-spike-peak', 'aria-invalid')) !== null);
  await p.fill('#sc-spike-peak', '250'); ok('… fixed: the message goes', !(await vis(p, '#spike-err')) && (await plan(p)).sc.spikePeak === 250);
  await p.click('[data-tt=load]'); r = await plan(p);
  ok('another test: the spike levels are not kept', r.sc.spikeBase === null && r.sc.spikePeak === null && !(await vis(p, '#f-spike')));
  await p.click('[data-tt=spike]'); ok('back to spike: the team levels again', (await p.inputValue('#sc-spike-peak')) === '200');
  await p.click('[data-tt=load]');
  // ── script cards: what a field means is said once ──
  await p.click('#btn-example'); await step(p, 2); await p.click('#btn-unfold-all').catch(() => {}); await p.evaluate(() => state.groups.forEach((g) => foldCard(g, false))); await p.waitForTimeout(150);
  const helps = () => p.evaluate(() => [...document.querySelectorAll('#scripts .wm-script')].map((c) => ({ help: c.classList.contains('wm-help-card'), shown: [...c.querySelectorAll('small.wm-gh')].filter((x) => x.offsetParent).length, all: c.querySelectorAll('small.wm-gh').length, own: [...c.querySelectorAll('.wm-f > small:not(.wm-gh)')].filter((x) => x.offsetParent).length })));
  let hs = await helps();
  ok('three cards open: the first explains its fields, the others do not repeat it', hs.length === 3 && hs[0].help && hs[0].shown > 3 && hs.slice(1).every((x) => !x.help && x.shown === 0 && x.all > 3), hs);
  ok('… what is about each script still shows in every card', hs.every((x) => x.own >= 2), hs);
  await p.locator('#scripts .wm-script').nth(2).locator('[data-k=thinkPerIter]').focus();
  ok('… a field of another card shows its help while it has the focus', await p.evaluate(() => { const s = document.activeElement.closest('.wm-f').querySelector('small.wm-gh'); return !!(s && s.offsetParent); }));
  await p.evaluate(() => { document.activeElement.blur(); foldCard(state.groups[0], true); }); await p.waitForTimeout(100); hs = await helps();
  ok('the first card folded: the next open card explains', hs[1].help && hs[1].shown > 3 && hs[2].shown === 0, hs);
  await p.click('#sview [data-v=table]'); await p.waitForTimeout(150);
  ok('Table: a real table, every script a row of its own under the headings', await tableOk(p), await tableInfo(p));
  await p.evaluate(() => { const b = document.querySelector('#tv [data-open]'); if (b) b.click(); }); await p.waitForTimeout(150);
  ok('a row\'s full card opens in a pop-up', await p.evaluate(() => document.getElementById('card-dlg').open));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.click('#sview [data-v=cards]'); await p.click('#btn-reset-all'); await p.waitForTimeout(150); await step(p, 1); await p.click('[data-tt=stress]');
  // ── hide / show the notes, remembered ──
  await p.click('#tt-about [data-about="0"]');
  ok('Hide: one line instead of the notes', !(await vis(p, '.wm-about')) && /What is a stress test/.test(await p.locator('#tt-about').innerText()));
  await p.reload(); await p.waitForTimeout(400); await step(p, 1);
  ok('… remembered after a reload', !(await vis(p, '.wm-about')) && await vis(p, '.wm-about-show'));
  await p.click('.wm-about-show'); ok('… and shown again', await vis(p, '.wm-about'));
  // ── reset puts the test back ──
  await p.click('[data-tt=stress]'); await p.click('[data-clear=test]'); r = await plan(p);
  ok('Reset: Load, 60 min, nothing held', r.sc.testType === 'load' && r.sc.steadyMin === 60 && r.sc.levels === null && r.sc.stepHoldMin === null, r.sc);
  // ── the start and the steps ──
  await p.click('#btn-reset-all'); await p.waitForTimeout(150);
  ok('Start over: the start — the band, drop your scripts, an example, the test first; no steps, no outputs', await vis(p, '.wm-band') && await vis(p, '#start-drop') && await vis(p, '#start-example') && await vis(p, '#start-test') && !(await vis(p, '#wm-steps')) && !(await vis(p, '#btn-xlsx')));
  await p.click('#start-test'); await p.waitForTimeout(100);
  ok('Set up the test first: step 1, the test types, no band', (await p.evaluate(() => WM.current())) === 1 && await vis(p, '#test-types') && !(await vis(p, '.wm-band')) && (await p.getAttribute('#wm-steps [data-step="1"]', 'aria-current')) === 'step');
  await step(p, 0); await p.click('#start-example'); await p.waitForTimeout(200);
  ok('Load an example from the start: The test first, its three scripts counted on Scripts', (await p.evaluate(() => WM.current())) === 1 && (await p.evaluate(() => state.groups.length)) === 3 && await vis(p, '[data-fold=test]') && !(await vis(p, '#scripts-card')) && (await p.locator('#st-next-t').innerText()) === 'Next: Scripts');
  await p.click('#st-next'); ok('… Next: Scripts', (await p.evaluate(() => WM.current())) === 2 && await vis(p, '#scripts-card'));
  ok('… the plan in one line in the title row, with the step counts', /Vusers/.test(await p.locator('#wm-sum').innerText()) && (await p.locator('#st-n2').innerText()) === '3');
  await p.click('#wm-sum'); await p.waitForTimeout(100);
  ok('a click on the plan opens Result: the result, checks and details, no inputs', (await p.evaluate(() => WM.current())) === 4 && await vis(p, '#tiles') && await vis(p, '#checks') && !(await vis(p, '#scripts-card')));
  // fold buttons where a step has more than one section; none where a section is alone
  const chev = (k) => p.locator('[data-fold="' + k + '"] > .ds-card-head > .wm-chev').isVisible();
  ok('Result: Result, Checks and Details can each be folded', await chev('result') && await chev('checks') && await chev('details'));
  await p.click('[data-fold="details"] > .ds-card-head > .wm-chev'); await p.waitForTimeout(100);
  ok('… Details folded: its body hidden, its header stays', await p.evaluate(() => document.querySelector('[data-fold="details"]').classList.contains('is-folded')) && !(await vis(p, '#setup')) && await vis(p, '[data-fold="details"] h2'));
  await p.click('[data-fold="result"] > .ds-card-head h2'); await p.waitForTimeout(100);
  ok('… Result folded by its title: the figures stay in its one line', /Vusers/.test(await p.locator('#sum-result').innerText()) && await vis(p, '#sum-result') && !(await vis(p, '#tiles')));
  await p.reload(); await p.waitForTimeout(500); await step(p, 0); await p.click('#start-example'); await p.waitForTimeout(200); await step(p, 4);
  ok('… remembered after a reload', await p.evaluate(() => ['result', 'details'].every((k) => document.querySelector('[data-fold="' + k + '"]').classList.contains('is-folded')) && !document.querySelector('[data-fold="checks"]').classList.contains('is-folded')));
  await p.click('[data-fold="result"] > .ds-card-head > .wm-chev'); await p.click('[data-fold="details"] > .ds-card-head > .wm-chev'); await p.waitForTimeout(100);
  ok('… and opened again', await vis(p, '#tiles') && await vis(p, '#setup'));
  await step(p, 1); ok('The test in Simple: alone on its step, no fold button', !(await chev('test')));
  await p.click('#v-detail'); await p.waitForTimeout(100);
  ok('The test in Detailed: The test and Fine tuning can each be folded', await chev('test') && await chev('tune'));
  await p.click('[data-fold="tune"] > .ds-card-head > .wm-chev'); await p.waitForTimeout(100); ok('… Fine tuning folded', !(await vis(p, '#sc-headroom')));
  await p.click('[data-fold="tune"] > .ds-card-head > .wm-chev'); await p.click('#v-simple'); await p.waitForTimeout(100);
  await step(p, 2); ok('Scripts and Load generators: alone on their step, no fold button', !(await chev('scripts')) && (await step(p, 3), !(await chev('lg'))));
  await step(p, 4);
  await p.click('#st-back'); ok('Back: Load generators, the machines this plan needs beside the pools', (await p.evaluate(() => WM.current())) === 3 && await vis(p, '#pools') && /LG1/.test(await p.locator('#lg-need').innerText()));
  await p.click('#st-next'); ok('Next: Result again', (await p.evaluate(() => WM.current())) === 4);
  await step(p, 2);
  // More: the tools of many scripts, each in its own pop-up
  await p.click('#btn-more');
  ok('More: Overwrite, Paste, Fill in with Excel, Defaults, What each box means, Add by hand, Clear all', await p.evaluate(() => [...document.querySelectorAll('#wm-more button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).join('|')) === 'Overwrite all scripts|Paste from Excel|Fill in with Excel|Defaults for every script…|What each box means|Add a script by hand|Clear all scripts', await p.evaluate(() => [...document.querySelectorAll('#wm-more button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).join('|')));
  await p.keyboard.press('Escape'); ok('… Esc closes it', !(await vis(p, '#wm-more')));
  await p.click('#btn-more'); await p.mouse.click(5, 300); ok('… a click outside closes it', !(await vis(p, '#wm-more')));
  await p.click('#btn-more'); await p.click('#btn-bulk');
  ok('Overwrite: a pop-up over the page', await vis(p, '#bulk') && await p.evaluate(() => getComputedStyle(document.getElementById('bulk')).position === 'fixed'));
  await p.mouse.click(5, 300); ok('… a click outside closes it', !(await vis(p, '#bulk')));
  await p.click('#btn-more'); await p.click('#btn-common');
  ok('Defaults for every script: its pop-up, its fields', await vis(p, '#common-pop') && await vis(p, '#c-rt'));
  await p.keyboard.press('Escape'); ok('… Esc closes it', !(await vis(p, '#common-pop')));
  await p.click('#btn-more'); await p.click('#btn-notes');
  ok('What each box means: its pop-up, the notes shown', await vis(p, '#notes-pop') && await p.evaluate(() => document.getElementById('script-notes').open) && /One iteration/.test(await p.locator('#notes-pop').innerText()));
  await p.click('#notes-pop [data-popclose] >> nth=0'); ok('… closed', !(await vis(p, '#notes-pop')));
  await p.click('#btn-more'); await p.click('#btn-add-m'); ok('Add a script by hand: a fourth script', (await p.evaluate(() => state.groups.length)) === 4);
  await p.click('#btn-more'); await p.click('#wm-more [data-clear=scripts]'); await p.waitForTimeout(100);
  ok('Clear all scripts, with Undo', (await p.evaluate(() => state.groups.length)) === 0 && await vis(p, '#toast-undo'));
  await p.click('#toast-undo'); await p.waitForTimeout(100); ok('… Undo brings them back', (await p.evaluate(() => state.groups.length)) === 4);
  ok('no page errors', !p.errs.length, p.errs);
  await p.close();

  // ── what an earlier visit remembered: every step still shows its own sections, no column bar, strip or fold ──
  {
    const har = require('fs').readFileSync(path.resolve(__dirname, '../../../collection-examples/petstore.octoperf.com.har'), 'utf8');
    const PREFS = { 'Table view': { 'wm-sview': 'table' }, 'results hidden': { 'wm-layout': 'res-hidden' }, 'inputs hidden': { 'wm-layout': 'in-hidden' },
      'sections folded': { 'wm-folds': JSON.stringify({ test: true, scripts: true, lg: true, tune: true, result: true, checks: true, details: true }) }, 'Detailed, notes closed': { 'wm-view': 'detail', 'wm-notes': 'closed', 'wm-about': 'hidden' } };
    const OWN = { 1: ['test'], 2: ['scripts'], 3: ['lg'], 4: ['result', 'checks', 'details'] };
    for (const [name, pre] of Object.entries(PREFS)) {
      const q = await page(b, 1835, 870);
      await q.evaluate((pre) => Object.entries(pre).forEach(([k, v]) => localStorage.setItem(k, v)), pre); await q.reload(); await q.waitForTimeout(500);
      await q.evaluate((h) => WorkloadModeller.addScripts([new File([h], 'petstore.octoperf.com.har')]), har); await q.waitForTimeout(1200);
      const first = await q.evaluate(() => WM.current());
      await q.evaluate(() => { const i = document.querySelector('[data-k=targetTps]'); i.value = '10'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await q.waitForTimeout(200);
      const bad = [];
      for (const n of [1, 2, 3, 4]) {
        await step(q, n); await q.waitForTimeout(150);
        const s = await q.evaluate(() => { const v = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent); return { cards: v('[data-fold]').map((e) => e.dataset.fold).filter((k) => k !== 'tune'), folded: v('[data-fold="test"].is-folded, [data-fold="scripts"].is-folded, [data-fold="lg"].is-folded').length, rfold: v('#results-col > [data-fold].is-folded').length, chrome: v('.wm-colbar, .wm-rail, [data-all]').length, cls: document.querySelector('.wm-page').className, side: document.documentElement.scrollWidth - innerWidth }; });
        const rWant = n === 4 && name === 'sections folded' ? 3 : 0;   // Result, Checks, Details keep the fold the user left
        if (s.cards.join() !== OWN[n].join() || s.folded || s.rfold !== rWant || s.chrome || s.cls !== 'wm-page' || s.side > 0) bad.push({ step: n, ...s });
      }
      ok('remembered ' + name + ': opens on The test after the upload, every step shows only its own sections, a section alone on its step never folded, no column bar', first === 1 && !bad.length, { first, bad });
      ok('remembered ' + name + ': no "results folded" message', !/folded to the strip/.test(await q.evaluate(() => document.body.innerText)));
      ok('remembered ' + name + ': no page errors', !q.errs.length, q.errs);
      await q.close();
    }
  }

  // ── the team settings file decides ──
  p = await page(b, 1600, 900, (j) => { j.testTypes.load.fullLoadMin = 90; j.testTypes.stress = { shape: 'steps' }; });
  ok('team file: load starts at 90 min', (await p.inputValue('#sc-steady')) === '90');
  await step(p, 1); await p.click('[data-tt=stress]'); r = await plan(p);
  ok('team file: stress in steps', r.sc.levels === null && r.holds.length === 5 && /in steps up to 150%/.test(await p.locator('#tt-about').innerText()), r);
  await p.close();
  p = await page(b, 1600, 900, (j) => { j.testTypes.stress = { shape: 'wave', levelPct: 99 }; });
  await step(p, 3);
  ok('team file: wrong stress values keep the built-in ones and are named', /testTypes\.stress\.levelPct.*testTypes\.stress\.shape|testTypes\.stress\.shape.*levelPct/s.test(await p.locator('#settings-note').innerText()) || /2 values in the settings file/.test(await p.locator('#settings-note').innerText()), await p.locator('#settings-note').innerText());
  await step(p, 1); await p.click('[data-tt=stress]'); r = await plan(p);
  ok('… stress still 150% for 120 min', JSON.stringify(r.sc.levels) === '[150]' && r.sc.stepHoldMin === 120);
  await p.close();

  // ── every width: one row of cards, nothing sideways ──
  for (const [w, h] of [[1366, 768], [1920, 1080], [2560, 1300], [1000, 800], [400, 860]]) {
    p = await page(b, w, h); await step(p, 1); await p.click('[data-tt=stress]');
    const m = await p.evaluate(() => ({ side: document.documentElement.scrollWidth - innerWidth, rows: new Set([...document.querySelectorAll('#test-types .wm-choice')].map((x) => Math.round(x.getBoundingClientRect().top))).size, cut: [...document.querySelectorAll('#test-types b, .wm-about-facts dd, #f-shape button')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent) }));
    ok(w + ' px: no sideways scroll, the cards on ' + (w < 521 ? 'two rows' : 'one row') + ', no text cut', m.side <= 0 && m.rows === (w < 521 ? 2 : 1) && !m.cut.length, m);
    await p.close();
  }
  {
    // Plan the load from another tool (WorkloadModeller.addScripts) while Table view is the remembered choice
    const q = await page(b, 1912, 900);
    await q.evaluate(() => localStorage.setItem('wm-sview', 'table')); await q.reload(); await q.waitForTimeout(500);
    const har = require('fs').readFileSync(path.resolve(__dirname, '../../../collection-examples/petstore.octoperf.com.har'), 'utf8');
    await q.evaluate((t) => WorkloadModeller.addScripts([new File([t], 'petstore.octoperf.com.har')]), har); await q.waitForTimeout(1500);
    ok('Plan the load onto an empty page: The test first', (await q.evaluate(() => WM.current())) === 1); await step(q, 2);
    ok('Plan the load into Table view: the script is a row people can see', await tableOk(q), await tableInfo(q));
    await q.click('#sview [data-v=cards]'); await q.waitForTimeout(150); await q.click('#sview [data-v=table]'); await q.waitForTimeout(150);
    ok('… and after switching to cards and back', await tableOk(q), await tableInfo(q));
    await step(q, 4);
    const empty = await q.evaluate(() => ['#res-notes', '#phbar', '#phases'].filter((s) => { const e = document.querySelector(s); return e && e.offsetParent && !e.children.length; }));
    ok('no plan yet: no empty notes, phase bar or phase table under Result', !empty.length, empty);
    await step(q, 2);
    const tgt = q.locator('#tv [data-k=targetTps]').first(); await tgt.focus();
    ok('the Target that still needs a value shows the keyboard focus', await tgt.evaluate((e) => getComputedStyle(e).boxShadow.includes('3px')));
    ok('no page errors (hand-off)', !q.errs.length, q.errs);
    await q.close();
  }
  {
    // the table has the whole width of its step: nothing folds, nothing sideways; a row's full card is a pop-up
    const q = await page(b, 1920, 1000);
    await step(q, 1); await q.click('#btn-example'); await q.waitForTimeout(200);
    const har = require('fs').readFileSync(path.resolve(__dirname, '../../../collection-examples/petstore.octoperf.com.har'), 'utf8');
    await q.evaluate((t) => WorkloadModeller.addScripts([new File([t], 'petstore.octoperf.com.har')]), har); await q.waitForTimeout(1200);
    ok('Plan the load: the Scripts step', (await q.evaluate(() => WM.current())) === 2);
    await q.click('#sview [data-v=table]'); await q.waitForTimeout(300);
    const s = await q.evaluate(() => { const tv = document.getElementById('tv'); return { side: tv.scrollWidth - tv.clientWidth, folded: document.querySelector('.wm-page').classList.contains('res-hidden'), w: Math.round(tv.getBoundingClientRect().width), page: Math.round(document.querySelector('.wm-page').getBoundingClientRect().width) }; });
    ok('1920 px Table: the whole width of the step, nothing sideways, nothing folded', !s.folded && s.side <= 2 && s.w >= s.page - 60 && !(await q.isVisible('#tv-more')), s);
    ok('… a real table, rows under the headings', await tableOk(q), await tableInfo(q));
    await q.click('#tv tr[data-id] [data-open] >> nth=1'); await q.waitForTimeout(300);
    const d = await q.evaluate(() => ({ open: document.getElementById('card-dlg').open, title: document.getElementById('card-dlg-t').textContent, pos: document.getElementById('card-dlg-pos').textContent, fields: [...document.querySelectorAll('#card-dlg-b [data-k]')].filter((x) => x.offsetParent).map((x) => x.dataset.k), focus: document.activeElement.closest('#card-dlg') !== null }));
    ok('the full card in a pop-up: its name, place, every field, the focus inside', d.open && d.title === (await q.evaluate(() => state.groups[1].name)) && d.pos === '2 of 4' && ['method', 'txPerIter', 'thinkPerIter', 'rtAvg', 'pacing.mode', 'thinkMode', 'protocol'].every((k) => d.fields.includes(k)) && d.focus, d);
    await q.fill('#card-dlg-b [data-k=rtAvg]', '0.9'); await q.waitForTimeout(150);
    ok('… a change there goes through the same path (state, the plan)', await q.evaluate(() => state.groups[1].rtAvg === 0.9 && !!document.querySelector('#plan-' + state.groups[1].id).textContent));
    await q.selectOption('#card-dlg-b [data-k="pacing.mode"]', 'fixed'); await q.waitForTimeout(150);
    ok('… a choice that adds fields: they show, the focus stays in the pop-up', await q.isVisible('#card-dlg-b [data-k="pacing.fixed"]') && await q.evaluate(() => document.activeElement.closest('#card-dlg') !== null));
    await q.click('#card-dlg [data-card-go="1"]'); await q.waitForTimeout(150);
    ok('… next: the next script', (await q.locator('#card-dlg-pos').innerText()) === '3 of 4' && (await q.locator('#card-dlg-t').innerText()) === (await q.evaluate(() => state.groups[2].name)));
    await q.keyboard.press('Escape'); await q.waitForTimeout(150);
    ok('… Esc closes it, the focus back on the row', !(await q.evaluate(() => document.getElementById('card-dlg').open)) && await q.evaluate(() => !!document.activeElement.closest('#tv tr[data-id]')));
    await q.click('#tv tr[data-id] [data-open] >> nth=0'); await q.mouse.click(5, 990); await q.waitForTimeout(150);
    ok('… a click outside closes it', !(await q.evaluate(() => document.getElementById('card-dlg').open)));
    ok('no page errors (table, pop-up)', !q.errs.length, q.errs);
    await q.close();
        // a laptop: the compact table — nothing behind a sideways scroll, every choice readable, the rare field in the row's card
    for (const [w, h] of [[1366, 768], [1536, 700]]) {
      const c = await page(b, w, h);
      await step(c, 1); await c.click('#btn-example'); await c.evaluate((t) => WorkloadModeller.addScripts([new File([t], 'petstore.octoperf.com.har')]), har); await c.waitForTimeout(1200);
      await c.click('#sview [data-v=table]'); await c.waitForTimeout(400);
      const m = await c.evaluate(() => { const tv = document.getElementById('tv'); const cut = []; const cx = document.createElement('canvas').getContext('2d');
        document.querySelectorAll('#tv tr[data-id] select').forEach((s) => { if (!s.offsetParent) return; cx.font = getComputedStyle(s).font; const cs = getComputedStyle(s), room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); [...s.options].forEach((o) => { if (cx.measureText(o.text).width > room + 1) cut.push(o.text); }); });
        // a long script name may scroll in its box (as in the wide table), shown whole on hover; every number shows whole
        document.querySelectorAll('#tv tr[data-id] input').forEach((i) => { if (!i.offsetParent || i.scrollWidth <= i.clientWidth + 1) return; if (i.dataset.k === 'name' && i.title.startsWith(i.value)) return; cut.push('box ' + i.dataset.k + ' ' + i.value); });
        return { side: tv.scrollWidth - tv.clientWidth, cut: [...new Set(cut)] }; });
      ok(w + ' px Table: nothing behind a sideways scroll', m.side <= 2, m);
      await c.waitForTimeout(700);   // the results fold with an animation
      ok(w + ' px: no "More columns to the right" hint once the table fits', !(await c.isVisible('#tv-more')));
      ok(w + ' px Table: every list choice and number readable in full', !m.cut.length, m);
      ok(w + ' px Table: still a real table, rows under the headings', await tableOk(c), await tableInfo(c));
      await c.click('#tv tr[data-id] [data-open] >> nth=0'); await c.waitForTimeout(300);
      ok(w + ' px: Think time at replay is in the row\'s full card (the pop-up)', await c.evaluate(() => [...document.querySelectorAll('#card-dlg [data-k=thinkMode]')].some((e) => e.offsetParent)));
      await c.keyboard.press('Escape');
      ok(w + ' px: no page errors', !c.errs.length, c.errs);
      await c.close();
    }
    const n = await page(b, 3840, 1900);
    await step(n, 1); await n.click('#btn-example'); await step(n, 2); await n.click('#sview [data-v=table]'); await n.waitForTimeout(300);
    ok('3840 px: the table fits, nothing folds', !(await n.evaluate(() => document.querySelector('.wm-page').classList.contains('res-hidden'))) && await tableOk(n));
    await n.close();
  }
  await b.close();
  console.log(`${pass} of ${pass + fail} checks passed`); process.exit(fail ? 1 : 0);
})();

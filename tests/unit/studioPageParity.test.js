'use strict';

/**
 * Script Studio redesign (src/web/public/Studio.html) — guards that the new page runs the SAME
 * scripts as the classic page (VuGen-Script-Studio.html) and keeps every element the Studio
 * scripts look up. studio-ui.js / studio-app.js find their elements by id (getElementById) and a
 * few classes (.phase, .fmt-btn, .code-tab …); a missing one would silently break a feature.
 */

const fs = require('fs');
const path = require('path');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8').replace(/\r\n/g, '\n');
const classic = read('VuGen-Script-Studio.html');
const page = read('Studio.html');
const scripts = (html) => [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).filter((src) => src !== 'portal/frame-guard.js');

describe('Script Studio redesign — same scripts as the classic page', () => {
  test('Studio.html loads the classic scripts unchanged, in the same order, then its layout script', () => {
    const engine = scripts(classic);
    expect(scripts(page).slice(0, engine.length)).toEqual(engine);
    expect(scripts(page).slice(engine.length)).toEqual(['portal/track.js', 'portal/drop-anywhere.js', 'portal/record-live.js', 'portal/studio-txn.js', 'portal/request-details.js', 'portal/find-value.js', 'portal/plan-load.js', 'portal/studio-page.js', 'portal/studio-workspace.js', 'portal/studio-testdata.js', 'portal/studio-corr.js', 'portal/studio-editor.js', 'portal/studio-history.js']);
  });

  test('the classic stylesheet is still loaded (it styles what the scripts draw), then the new one', () => {
    const sheets = [...page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]).filter((src) => src !== 'portal/frame-guard.js');
    // the portal design system (portal/ds.css) comes first, before the page's own sheets
    expect(sheets).toEqual(['portal/ds.css', 'portal/brand.css', 'VuGen-Script-Studio.css', 'portal/request-details.css', 'portal/find-value.css', 'portal/studio.css', 'portal/record-live.css']);
  });
});

describe('Script Studio redesign — every element the scripts use exists', () => {
  const ui = read('studio-ui.js') + read('studio-app.js');
  const ids = [...new Set([...ui.matchAll(/getElementById\(\s*["']([\w-]+)["']\s*\)/g)].map((m) => m[1]))]
    // built from a slot number at run time ("dz" + slot + "-name") — checked below
    .filter((id) => !/^(dz|pstep)$/.test(id));
  // ids the scripts create themselves inside rendered HTML (not part of the page)
  const created = new Set([...ui.matchAll(/id=\\?["']([\w-]+)\\?["']/g)].map((m) => m[1]));

  test.each(ids.filter((id) => !created.has(id)))('#%s', (id) => {
    if (classic.includes('id="' + id + '"')) expect(page).toContain('id="' + id + '"');
  });

  test.each(['dz1', 'dz2', 'dz1-title', 'dz1-sub', 'dz1-name', 'dz1-clear', 'dz2-title', 'dz2-sub', 'dz2-name', 'dz2-clear', 'pstep-1', 'pstep-2', 'pstep-3'])(
    'slot / step element #%s', (id) => { expect(page).toContain('id="' + id + '"'); });

  test('every id in the classic page is in the new page (except the dropped header badges)', () => {
    const dropped = new Set(['har-count-badge']); // never read by any script
    const missing = [...classic.matchAll(/id="([\w-]+)"/g)].map((m) => m[1]).filter((id) => !dropped.has(id) && !page.includes('id="' + id + '"'));
    expect(missing).toEqual([]);
  });

  // The classic set-up screen's domain list and its Start over button are gone: the workspace's Domains panel calls the
  // same engine functions (studioToggleAllDomains for All on / All off) and draws its own list and search; the start
  // screen is one click away (Open another), and nothing restarts when a choice changes.
  // toggleCorrPanel: the list is a section of its own now, opened by its bar (studio-corr.js section)
  const REPLACED = new Set(['studioToggleAllDomains(true)', 'studioToggleAllDomains(false)', 'studioRenderDomains(this.value)', 'goBack()', 'toggleCorrPanel()']);
  test('every onclick / onchange / oninput handler of the classic page is still wired', () => {
    const handlers = (html) => new Set([...html.matchAll(/on(?:click|change|input|drop|dragover|dragleave)="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, ' ').trim()));
    const mine = handlers(page);
    expect([...handlers(classic)].filter((h) => !mine.has(h) && !REPLACED.has(h))).toEqual([]);
    const ws = fs.readFileSync(path.join(PUB, 'portal/studio-workspace.js'), 'utf-8');
    ['studioToggleAllDomains(true)', 'studioToggleAllDomains(false)'].forEach((h) => expect(ws).toContain(h));
  });

  test('help and instruction text of the classic page is kept', () => {
    const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
    const mine = plain(page);
    [
      'Should I include Img / CSS / JS / Font?',
      'Leave them out',
      'are not downloaded from the HTML, so they are only downloaded if they are in the script.',
      'Known analytics/ads domains are always left out here unless you untick',
      'Shows up to 20 candidates',
      'Paste the server response body',
      'Open the second recording',   // was 'For diff-based correlation' (plain words, 2026-11-27)
    ].forEach((t) => expect(mine).toContain(t));
  });

  // The Recorder tool is part of Script Studio: its "How to record your journey" guide lives on Studio's start screen
  test('the How to record guide moved from the Recorder page is on the start screen, with both ways and the bookmarks', () => {
    const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');
    const mine = plain(page);
    [
      'How to record your journey',
      'Set up once on this computer',
      'Or start it yourself',
      'Install the transaction bookmarks',
      'Bookmarklets only work on real websites.',
      'Required: enable "Allow to generate HAR with Sensitive Data" before recording',
      'Keep the Developer Tools (F12) open for the entire recording session. Closing it loses all recorded data.',
    ].forEach((t) => expect(mine).toContain(t));
    ['id="cdp-dl"', 'id="tab-cdp"', 'id="tab-classic"', 'id="how-cdp"', 'id="how-classic"', "new Image().src='https://START-'", "new Image().src='https://END-'"].forEach((t) => expect(page).toContain(t));
    expect(page).not.toMatch(/Select mode/);
  });

  test('old Recorder addresses and links lead to Script Studio', () => {
    const server = fs.readFileSync(path.resolve(__dirname, '../../src/web/server.js'), 'utf-8');
    expect(server).toMatch(/app\.get\(\["\/recorder", "\/converter\/recorder"\][^]*?res\.redirect\(301, req\.path\.replace\(\/recorder\$\/, "studio"\)\)/);
    const shell = fs.readFileSync(path.join(PUB, 'portal/shell.js'), 'utf-8');
    expect(shell).toContain('const ALIAS = { record: "studio" };');
    expect(shell).toContain('"#/record": "#/studio"');
    expect(fs.existsSync(path.join(PUB, 'Recorder.html'))).toBe(false);
  });
});

// The workspace in four steps (portal/studio-page.js): each step is a view of the same workspace, and the old tabs
// open their step, so every caller that opened a tab (the engine, Ready to download, request details) still works.
describe('Script Studio — the four steps', () => {
  const js = read('portal/studio-page.js');
  test('the step line has Requests, Correlate, Test data and Download, with Next / Back', () => {
    [1, 2, 3, 4].forEach((n) => expect(page).toContain('data-step="' + n + '"'));
    ['id="ss-steps"', 'id="ss-step-next"', 'id="ss-step-back"', 'id="ss-done"', 'id="ss-done-dl"', 'id="ss-done-list"'].forEach((id) => expect(page).toContain(id));
  });
  test('the tabs are kept (the engine and the harness use them) and each one opens its step', () => {
    ['ss-tab-script', 'ss-t-script', 'ss-t-corr', 'ss-t-data'].forEach((id) => expect(page).toContain('id="' + id + '"'));
    expect(js).toContain('var TAB_STEP = { script: 1, corr: 2, data: 3 }');
    expect(js).toContain('function tab(name) { step(TAB_STEP[name] || 1); }');
    expect(js).toContain('if (slot === 1) { step(1, true); S.scriptName = ""; nameShow(); if (window.SSE) SSE.close(); if (window.SSC) SSC.reset(); if (window.SSH) SSH.reset(); }');
    // step 1 settings: the script name and the think time
    ['id="ss-name-btn"', 'id="ss-sc-name"', 'id="ss-think"', 'id="ss-think-sec"'].forEach((id) => expect(page).toContain(id));
  });
  test('two rows above the panels: title, counts, Undo, Redo, Download; steps, format, think time, filters', () => {
    const top = page.slice(page.indexOf('id="ss-filebar"'), page.indexOf('id="ss-cols"'));
    ['id="ss-name-btn"', 'id="ss-from"', 'id="ss-k-in"', 'id="ss-k-all"', 'id="ss-k-tx"', 'id="ss-auth"', 'id="ss-open-another"', 'id="ss-state"', 'id="ss-notices"', 'id="ss-undo"', 'id="ss-redo"', 'id="ss-wm"', 'id="ss-dl"', 'id="ss-dl-more"', 'id="ss-steps"', 'id="ss-fmt"', 'id="ss-think-pop"', 'id="ss-fbar"', 'id="ss-types"', 'data-leave="ads"', 'data-leave="options"', 'id="ss-bg-btn"', 'id="ss-res-pop"'].forEach((x) => expect(top).toContain(x));
  });
  test('the start page: the band every tool has, two ways, two links; Find in this file', () => {
    ['id="ss-code-q"', 'class="ds-band ds-band-panel ss-band"', 'id="ss-rec-btn"', 'id="dz1"', 'id="ss-how-btn"', 'id="ss-guide-btn"'].forEach((x) => expect(page).toContain(x));
    expect(page).not.toMatch(/id="ss-hero"|data-fold="(rec|open|how|guide)"/);
  });
  test('a click on a request opens its window; its tick is for a new transaction (owner, 2026-11-25: keep both)', () => {
    const ws = read('portal/studio-workspace.js');
    expect(js).toContain('SS.inScript = function (e) { return !e.filtered && (typeof shouldIncludeEntry !== "function" || shouldIncludeEntry(e, S.bgDecisions) || SS.setup(e)); };');
    expect(ws).toContain('if (!cb.disabled && (e.target === cb || W.sel.size || W.picking)) tick(id, e.target === cb ? cb.checked : !W.sel.has(id), e.shiftKey);\n    else openDet(id);');
    expect(page).not.toMatch(/id="ss-tab-req"|id="ss-t-req"/);
  });
});

// Step 2 (portal/studio-corr.js): the table only drives the engine — a tick is advisorAccept, Skip advisorSkip, the name
// advisorSetName, Add to the script advisorApplyAndRegen — so the script is what the cards give; the cards stay (Cards view).
describe('Script Studio — the Correlate table', () => {
  const js = read('portal/studio-corr.js');
  test('the table, its tools and the Cards view are on the page', () => {
    ['ss-corr', 'ss-cr-table', 'ss-cr-body', 'ss-cr-apply', 'ss-cr-high', 'ss-cr-clear', 'ss-cr-manual', 'ss-cr-cant', 'ss-cr-cant-m', 'ss-cr-view', 'adv-panel', 'adv-cards'].forEach((id) => expect(page).toContain('id="' + id + '"'));
  });
  test('every change goes through the engine functions the cards use', () => {
    ['advisorAccept(', 'advisorSkip(', 'advisorSetName(', 'advisorApplyAndRegen()', 'advisorShowUses(', 'openAdvisorModal()', 'openPasteCorrelate()', 'SSW.openFind()', 'advisorRemoveFromScript(', 'advisorRestoreToScript(', 'advisorSuggestMore('].forEach((f) => expect(js).toContain(f));
    expect(js).not.toMatch(/S\.correlations\s*=|\.status\s*=[^=]|_applied\s*=[^=]/);
  });
});

// Add manual correlation is the editor's add screen (portal/studio-editor.js): the value goes in through the engine —
// advisorAddManual (uses found the engine's way), the exact extractor as _edit, advisorApplyOne (this value only)
describe('Script Studio — Add manual correlation', () => {
  const corr = read('portal/studio-corr.js'), ed = read('portal/studio-editor.js');
  test('the table button opens the add screen of the editor; the classic dialog stays for the Cards view', () => {
    expect(corr).toContain('if (window.SSE && SSE.add) SSE.add(); else if (typeof openAdvisorModal === "function") openAdvisorModal();');
    expect(page).toContain('id="adv-modal-overlay"');
  });
  test('several values: kept in Values to add, all added at once through the same engine calls, one regeneration', () => {
    ['function keep()', 'tray.push(k)', 'var all = tray.slice(), k = current(); if (k) all.push(k);', '"Add all " + n + " to the script"', 'Leave without adding?'].forEach((f) => expect(ed).toContain(f));
    expect((ed.match(/regenerateFromAdvisor\(\{ quiet: true \}\)/g) || []).length).toBeGreaterThan(0);
  });
  test('Edit a correlation in the script: taken out while it changes, saved back or put back as it was', () => {
    ['function startEdit(c)', 'advisorRemoveFromScript(c.id)', 'advisorApplyOne(c)', 'advisorRestoreToScript(c.id, gone)', 'Save to the script', '"Discard"'].forEach((f) => expect(ed).toContain(f));
    expect(ed).toContain('closest("#corr-list .corr-item")');   // Correlation details: a click opens the editor
    expect(read('portal/studio-corr.js')).toContain('show: showOnly');
  });
  test('the add screen uses the engine functions', () => {
    ['advisorAddManual(', 'advisorApplyOne(made)', '_advFindUsages(', 'regenerateFromAdvisor({ quiet: true })', 'made._edit = {'].forEach((f) => expect(ed).toContain(f));
    expect(ed).not.toMatch(/S\.correlations\s*=|S\.advisorCandidates\s*=/);
    expect(read('studio-ui.js')).toContain('  advisorApplyOne(cand);');   // Paste & Detect: the same function
  });
});

// A list's options are in the editor: the engine functions the cards use, nothing written to the engine state by the page
describe('Script Studio — list options in the editor', () => {
  const ed = read('portal/studio-editor.js'), corr = read('portal/studio-corr.js');
  test('every value / one at random, the loop anchor and the missing paths go through the engine', () => {
    ['advisorSetListPick(c.id, pk, nv)', 'advisorSetListPick(c0.id, "nth", nv)', 'advisorAddList(', 'advisorFillArrayPaths(', 'advisorSetArrayAnchor(', 'renderAdvisorPanel()'].forEach((f) => expect(ed).toContain(f));
    expect(ed).not.toMatch(/_pick\s*=[^=]|countVar\s*=[^=]|\.extractorType\s*=[^=]/);   // reads (===) are fine
  });
  test('Options on a list row opens the editor', () => {
    expect(corr).toContain('if (b) { if (window.SSE) SSE.open(b.getAttribute("data-opts")); }');
  });
});

// Fit to the window: steps 2, 3 and 4 use the whole width beside the sidebar (no cap, not centred); step 4 shows the
// script files with their code, read from the engine's S.scripts only (nothing written to the engine)
describe('Script Studio — steps fit the window', () => {
  const css = read('portal/studio.css'), page = read('portal/studio-page.js'), html = read('Studio.html');
  test('no width cap on Correlate, Test data or Download', () => {
    expect(css).not.toMatch(/#ss-t-(corr|data) \{[^}]*max-width: 1500px/);
    expect(css).not.toMatch(/\.ss-done-card \{[^}]*max-width/);
    expect(css).toContain('body.ss-step-wide #ss-t-corr > .ss-sec.is-open { flex: 1 1 0;');
  });
  test('Correlate: the named sections (In the script kept hidden), one open; everything of before is in them', () => {
    const corr = html.slice(html.indexOf('id="ss-t-corr"'), html.indexOf('id="ss-t-data"'));
    const at = ['data-sec="values"', 'data-sec="script"', 'data-sec="second"'].map((x) => corr.indexOf(x));
    expect(at.every((x) => x > 0) && at[0] < at[1] && at[1] < at[2]).toBe(true);
    const inside = (from, to, ids) => ids.forEach((id) => { const i = corr.indexOf('id="' + id + '"'); expect([id, i > from && i < to]).toEqual([id, true]); });
    inside(at[0], at[1], ['ss-sec-n1', 'ss-sec-w2', 'ss-cr-manual', 'ss-cr-cant', 'ss-cr-view', 'ss-cr-tools', 'ss-cr-table', 'ss-cr-foot', 'ss-cr-apply', 'adv-panel', 'adv-cards', 'adv-btn-regen']);
    inside(at[1], at[2], ['ss-sec-n2', 'corr-list', 'corr-toggle-icon']);
    // round 3: the values in the script are the table's filter — that section stays in the page (the engine draws its list) but hidden
    expect(corr).toContain('class="corr-panel ss-sec ss-sec-gone" id="corr-panel" data-sec="script"');
    inside(at[2], corr.length, ['ss-sec-n3', 'mode-badge', 'dz2', 'dz2-clear']);
    expect((corr.match(/class="ss-sec-b"/g) || []).length).toBe(3);
    expect((corr.match(/aria-expanded="true" aria-controls="ss-cr-wrap"/g) || []).length).toBe(1);
  });
  test('step 4: the counts, the script, the files table (each file opens in a window), every old id kept', () => {
    ['ss-done-list', 'ss-done-fh', 'ss-done-files', 'ss-done-dl', 'ss-done-ftabs', 'ss-done-pre', 'ss-done-copy'].forEach((id) => expect(html).toContain('id="' + id + '"'));
    const fn = page.slice(page.indexOf('function doneFiles()'), page.indexOf('$("#ss-done-copy").addEventListener("click"'));
    expect(fn).toContain('S.scripts[doneKey]');
    expect(fn).not.toMatch(/S\.\w+\s*=[^=]/);
  });
  test('step 4 says each fact once: one Download and one Workload Modeller (the footer), the format only in the settings pop-up', () => {
    expect(css).toMatch(/body\.ss-step-4 :is\(#ss-filebar \.ss-split, #ss-wm\) \{ display: none; \}/);   // only on step 4: steps 1 to 3 keep the bar's Download
    expect(css.match(/\.ss-split[^{]*\{ display: none/g)).toHaveLength(1);   // that rule is the only one that hides it
    expect(html).not.toContain('id="ss-done-fmt"');
    expect(html).toContain('id="ss-done-sum"');
    expect(html.split('id="ss-dl"').length - 1).toBe(1);   // the bar's button stays in the page (the footer's one clicks it)
    expect(page).toContain('none added yet');   // the Correlations tile; what still waits is the warning above it
  });
  test('quieter pages: defaults as plain text, one control group in the bar, a short Correlate list without filters', () => {
    const td = read('portal/studio-testdata.js'), corr = read('portal/studio-corr.js');
    expect(td).toContain('" is-set"');                                   // a changed choice keeps its full look
    expect(css).toMatch(/\.ss-td tbody tr:not\(:hover\):not\(:focus-within\) \.ss-sel:not\(\.is-set\)/);
    expect(css).toContain('@media (hover: hover) and (pointer: fine)');   // touch screens keep the full controls
    expect(html).toContain('id="ss-td-one"');                             // the one-row note on the Test data step itself
    const grp = html.slice(html.indexOf('class="ss-grp"'), html.indexOf('class="ss-split"'));
    ['ss-open-another', 'ss-hx', 'ss-wm'].forEach((id) => expect(grp).toContain('id="' + id + '"'));
    expect(corr).toContain('var FEW = 6;');
    // sign-in and JWT / DPoP signing are in the step row, not hidden in the format and think time pop-up
    const pop = html.slice(html.indexOf('id="ss-think-pop"'), html.indexOf('class="ss-grp"'));
    const tools = html.slice(html.indexOf('id="ss-tools"'), html.indexOf('id="ss-signin-ask"'));
    ['ss-signin-type', 'ss-lre-w'].forEach((id) => { expect(pop).not.toContain('id="' + id + '"'); expect(tools).toContain('id="' + id + '"'); });
    expect(page).toContain('w.hidden = S.format === "devweb" || !signingUsed();');
    expect(css).toMatch(/\.ss-corr-tools\.ss-cr-few :is\(\.ss-cr-q, #ss-cr-type, #ss-cr-conf, #ss-cr-high\)/);
  });
});

// Plan the load in Workload Modeller: the same ZIP as Download ZIP, built with a collector (nothing downloaded) and
// handed over by the shared helper; without a collector dlZip downloads, as always
describe('Script Studio — Plan the load', () => {
  const app = read('studio-app.js'), page = read('portal/studio-page.js'), html = read('Studio.html');
  test('dlZip(fmt, opts): a collector gets the ZIPs; the download is the default', () => {
    expect(app).toContain('async function dlZip(fmt, opts) {');
    expect(app).toContain('if (opts && Array.isArray(opts.collect)) { opts.collect.push({ name, blob }); return; }');
    expect(app.split('deliver(blob, nm + ".zip");').length - 1).toBe(2);
  });
  test('the buttons, only inside the portal, through portal/plan-load.js', () => {
    ['ss-wm', 'ss-done-wm'].forEach((id) => expect(html).toContain('id="' + id + '"'));
    expect(page).toContain('dlZip(S.format, { collect: files })');
    expect(page).toContain('PerfxPlanLoad.send(');
    expect(page).toContain('var canPlan = !!(window.PerfxPlanLoad && PerfxPlanLoad.available());');
  });
});

// the review (regression-tests/tools/audit/review.js) findings fixed: every step button is named, a long notice is
// cut instead of widening the page, and step 1's resize bars take the keyboard
describe('Script Studio — review fixes', () => {
  const html = read('Studio.html'), css = read('portal/studio.css'), ws = read('portal/studio-workspace.js');
  test('step buttons named; notices cannot widen the page; step 1 bars are keyboard separators', () => {
    ['Requests', 'Correlate', 'Test data', 'Download'].forEach((n, i) => expect(html).toContain('data-step="' + (i + 1) + '" aria-label="Step ' + (i + 1) + ': ' + n + '" aria-describedby="ss-st-' + (i + 1) + '"'));
    expect(css).toContain('.ss-notices { display: grid; grid-template-columns: minmax(0, 1fr);');
    expect(html.match(/class="ss-rs"[^>]*role="separator"[^>]*tabindex="0"/g).length).toBe(2);
    expect(ws).toContain('rs.addEventListener("keydown"');
  });
});

// The calmer look (owner's choice, 2026-11-27): the same controls, placed where they act, quieter. The engine state is
// never written by these parts; the real buttons are moved, never copied (their handlers and menus go with them).
describe('Script Studio — calmer look', () => {
  const html = read('Studio.html'), css = read('portal/studio.css'), ws = read('portal/studio-workspace.js'), corr = read('portal/studio-corr.js'), ed = read('portal/studio-editor.js'), pg = read('portal/studio-page.js');
  const between = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  test('Filters sit in the Requests header; their pop-up is outside every panel (a panel clips) and placed under the button', () => {
    expect(between(html, 'id="ss-p-req"', 'id="ss-reqs"')).toContain('id="ss-filters-btn"');
    const pop = html.indexOf('id="ss-fbar"');
    expect(pop).toBeGreaterThan(-1);
    expect(pop).toBeLessThan(html.indexOf('id="ss-cols"'));
    expect(html).toMatch(/class="ss-pp ss-pp-wide ss-fbar ss-pp-fixed" id="ss-fbar"/);
    expect(pg).toContain('function placeFixed(p, b)');
    expect(css).toContain('.ss-pp.ss-pp-fixed { position: fixed;');
    expect(html.match(/id="ss-filters-btn"/g)).toHaveLength(1);
  });
  test('Domains: All on / All off under the search, same ids; New transaction keeps its name when only its icon shows', () => {
    expect(between(html, 'class="ss-dom-all"', '</div>')).toMatch(/id="ss-dom-on"[\s\S]*id="ss-dom-off"/);
    expect(html).toContain('id="ss-new-txn" aria-label="New transaction"');
  });
  test('a transaction header: its "n left out" is its own button; the separate line stays only where there is no header', () => {
    expect(ws).toContain('data-act="out" aria-expanded="');
    expect(ws).toContain('if (outs.length && !openOut && !head) { rows.push({ k: "o"');
    expect(ws).toContain('W.openOut[gi] = !W.openOut[gi]; renderReqs();');
    expect(ws).toContain('e.target.closest("button") && box.contains(e.target)) return;');
  });
  test('one main button: Download outlined (step 4 has its own), the start page\'s Back, Add parameter and a transaction\'s Start too', () => {
    expect(css).toMatch(/#ss-dl, #ss-dl-more \{ background: var\(--ds-accent-soft\)/);
    expect(html).toContain('class="ds-btn ds-btn-sm ss-btn-accent" type="button" id="ss-resume-go"');
    expect(html).toContain('class="ds-btn ds-btn-sm ss-btn-accent" type="button" id="ss-td-add"');
    expect(read('portal/record-live.js')).toContain('class="ds-btn ss-btn-accent" type="button" id="lv-tx-start"');
    expect(css).toContain('body.ss-step-2:has(#ss-cr-apply:not(:disabled)) #ss-step-next');
  });
  test('Correlate with nothing found / everything reviewed: the real buttons move into one message and back — never copied', () => {
    expect(corr).toContain('function none(mode)');
    expect(corr).toContain('["ss-cr-manual", "ss-cr-cant", "ss-cr-more"].forEach(function (id) { row.appendChild(document.getElementById(id)); });');
    expect(corr).toContain('row.appendChild($("#ss-cr-test")); row.appendChild($("#ss-cr-more"));');
    expect(corr).toContain('hact.insertBefore($("#ss-cr-manual"), seg); hact.insertBefore($("#ss-cr-cant"), seg); $("#ss-cr-n").after($("#ss-cr-more")); $("#ss-cr-more").after($("#ss-cr-test"));');
    expect(between(corr, 'function none(mode)', '\n  }\n')).not.toMatch(/advisor\w+\(|S\.\w+\s*=/);
  });
  test('round 2: Cards view retired, the menu folds on a laptop, the note in points, plain words', () => {
    expect(html).toContain('id="ss-cr-view" role="group" aria-label="View" hidden>');
    expect(corr).toContain('var v = "table";');
    expect(read('portal/shell.js')).toContain('autoFold: (on) => autoFold(!!on)');
    expect(pg).toContain('window.parent.PerfxShell.autoFold(v === "ws")');
    expect(pg).toContain('SS.showNote = function ()');
    expect(read('studio-ui.js')).toContain('function _corrNoteLine(esc)');
    expect(read('portal/record-live.js')).toContain("$('lv-in').hidden = !sess.url;");
    expect(html).not.toMatch(/Add Custom Correlation|Detect &amp; Generate|pattern mode\)/);
  });
  test('the editor: no row of greyed choices; the right side says what to do; headings in the text font', () => {
    expect(ed).toContain('if (b.disabled && b.getAttribute("aria-pressed") !== "true") b.hidden = true;');
    expect(ed).toContain('id="ss-ed-pick"');
    expect(css).toContain('.ss-ed-head h2, .ss-ed-rh #ss-ed-rt { font-family: inherit; }');
  });
  test('the mode in plain words, the same on both pages', () => {
    expect(html).toContain('<span class="ss-pill" id="mode-badge">One recording</span>');
    const ui = read('studio-ui.js');
    expect(ui).toContain("'Two recordings compared'");
    expect(ui).not.toContain('HAR — heuristic');
  });
});

// Round 3 (owner, 2026-11-27): today's design kept — the two top rows aligned, small tidy-ups; every function as before.
describe('Script Studio — round 3: aligned', () => {
  const html = read('Studio.html'), css = read('portal/studio.css'), ws = read('portal/studio-workspace.js'), corr = read('portal/studio-corr.js'), pg = read('portal/studio-page.js');
  const between = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  test('row 1: the settings button (format + think time) beside Undo / Redo, then what comes next; row 2: the steps and Back / Next', () => {
    const fb = between(html, 'id="ss-filebar"', 'id="ss-tools"');
    ['id="ss-undo"', 'id="ss-redo"', 'id="ss-set"', 'id="ss-think-btn"', 'id="ss-think-pop"', 'id="ss-fmt"', 'id="ss-open-another"', 'id="ss-hx"', 'id="ss-wm"', 'id="ss-dl"'].reduce((at, x) => { const i = fb.indexOf(x); expect([x, i > at]).toEqual([x, true]); return i; }, -1);
    const tools = between(html, 'id="ss-tools"', '</div>\n');
    expect(tools).not.toContain('id="ss-fmt"');
    expect(pg).toContain('var sf = $("#ss-set-fmt"); if (sf) sf.textContent');
    expect(css).toContain('#ss-tools > #ss-step-back:not([hidden]), #ss-tools > #ss-step-back[hidden] + #ss-step-next { margin-left: auto; }');
  });
  test('Domains: a parameter renamed in place through the engine\'s own rename (checks, Undo, regeneration)', () => {
    expect(ws).toContain('if (rn) { renameInPlace(rn); return; }');
    expect(ws).toContain('openHostRename(key);');
    expect(ws).toContain('confirmHostRename(useDefault);');
  });
  test('request pop-up: Copy URL / Copy as cURL in the title bar, through the same copy', () => {
    const bar = between(html, '<div class="ss-det-bar">', '</div>');
    ['id="ss-det-leave"', 'data-copy="url"', 'data-copy="curl"', 'id="ss-det-mask"', 'id="ss-det-dock"', 'id="ss-det-prev"', 'id="ss-det-x"'].reduce((at, x) => { const i = bar.indexOf(x); expect([x, i > at]).toEqual([x, true]); return i; }, -1);
    expect(ws).toContain('function copyReq(kind)');
  });
  test('Correlate: every way to the In the script section shows the table\'s filter', () => {
    expect(corr).toContain('if (name === "script") { showOnly("script");');
  });
  test('Test data: Add parameter beside the Excel buttons', () => {
    const h = between(html, '<div class="ss-td-h">', '</div>');
    expect(h.indexOf('id="ss-td-add"')).toBeGreaterThan(h.indexOf('ss-grow'));
    expect(h.indexOf('id="ss-td-add"')).toBeLessThan(h.indexOf('id="ss-td-xl-down"'));
  });
});

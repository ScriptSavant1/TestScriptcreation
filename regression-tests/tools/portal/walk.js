#!/usr/bin/env node
// Home and Help, as a user: the tool grid, the picture's outputs, the workflow, Documentation, Quick Start's six paths,
// "In this section" and the FAQ topics — every check says what it proves.
//   node walk.js [portal URL]          (default http://localhost:3999/converter/)
'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../cdp-recorder/recorder/node_modules/playwright-core'));
const URL = process.argv[2] || 'http://localhost:3999/converter/';
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 300) : '')); } };

(async () => {
  const b = await chromium.launch({ channel: 'msedge' });
  for (const [w, h] of [[1920, 1080], [1366, 768], [1000, 800], [420, 900]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } }), errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL); await p.evaluate(() => { try { localStorage.clear(); } catch (e) { /* none */ } }); await p.reload(); await p.waitForTimeout(600);
    const W = w + ' px: ';
    // ── Home ──
    // the Home page (v7): four task cards, every tool one click away
    const grid = await p.evaluate(() => [...document.querySelectorAll('#portal-home .hm-card')].map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width)]; }));
    const rows = [...new Set(grid.map((g) => g[0]))].length, widths = [...new Set(grid.map((g) => g[1]))];
    const want = w >= 1500 ? 1 : w >= 800 ? 2 : 4;   // four across, two by two, one under the other (the page width beside the sidebar)
    ok(W + 'four cards, ' + want + ' rows, every card the same width', grid.length === 4 && rows === want && widths.length === 1, { rows, widths });
    ok(W + 'no picture, no workflow list, no help tiles any more', await p.evaluate(() => !document.querySelector('.hm-map, .hm-step-list, .hm-help-tiles, .hm-private')));
    const heads = await p.evaluate(() => [...document.querySelectorAll('#portal-home h1, #portal-home h2')].map((x) => x.textContent.trim()));
    ok(W + 'the question and the four cards', heads.join(' | ') === 'What would you like to do? | Create a script | Convert a file | Plan the load | Analyse results', heads);
    for (const [go, name] of [['studio', 'Script Studio'], ['explore', 'HAR Explorer'], ['postman', 'Postman / Bruno converter'], ['jmeter', 'JMeter converter'], ['workload', 'Workload Modeller'], ['results', 'Results Analyser']]) {
      await p.click('#portal-home [data-go="' + go + '"]'); await p.waitForTimeout(500);
      ok(W + go + ' opens ' + name, (await p.textContent('#tb-name')).trim() === name, (await p.textContent('#tb-name')).trim());
      await p.goto(URL); await p.waitForTimeout(400);
    }
    for (const [card, name] of [['studio', 'Script Studio'], ['postman', 'Postman / Bruno converter'], ['workload', 'Workload Modeller'], ['results', 'Results Analyser']]) {
      await p.click('#portal-home .hm-card[data-card="' + card + '"] h2'); await p.waitForTimeout(500);
      ok(W + 'a click on the ' + card + ' card (its heading) opens ' + name, (await p.textContent('#tb-name')).trim() === name, (await p.textContent('#tb-name')).trim());
      await p.goto(URL); await p.waitForTimeout(400);
    }
    await p.click('#portal-home .hm-foot [data-help="hacc-overview"]'); await p.waitForTimeout(500);
    ok(W + 'Documentation opens the tool guides (Overview), Quick Start its own card', (await p.evaluate(() => (document.querySelector('#portal-help .help-acc-item.cur') || {}).id)) === 'hacc-overview');
    await p.goto(URL); await p.waitForTimeout(400);
    await p.click('#portal-home .hm-hero [data-help="hacc-quickstart"]'); await p.waitForTimeout(500);
    ok(W + 'the quick start link opens the Quick Start', (await p.evaluate(() => (document.querySelector('#portal-help .help-acc-item.cur') || {}).id)) === 'hacc-quickstart');
    // ── Help: Quick Start ──
    await p.evaluate(() => haccJump('hacc-quickstart')); await p.waitForTimeout(300);
    const paths = await p.evaluate(() => [...document.querySelectorAll('#hacc-quickstart .help-path')].map((x) => { const r = x.getBoundingClientRect(); return [x.querySelector('.help-path-title').textContent.trim().slice(0, 6), Math.round(r.top)]; }));
    ok(W + 'Quick Start: six paths, A to F', paths.map((x) => x[0]).join(',') === 'Path A,Path B,Path C,Path D,Path E,Path F' && /Six paths/.test(await p.textContent('#hacc-quickstart .help-acc-sub')), paths);
    if (w >= 1366) ok(W + 'three paths to a row', [...new Set(paths.map((x) => x[1]))].length === 2);
    // ── Help: In this section ──
    await p.evaluate(() => haccJump('hacc-explorer')); await p.waitForTimeout(400);
    const ins = await p.evaluate(() => { const n = document.querySelector('#hacc-explorer .help-insec'); return n ? { shown: !!n.getClientRects().length, items: [...n.querySelectorAll('button')].map((x) => x.textContent), heads: [...document.querySelectorAll('#hacc-explorer .help-acc-inner > .help-h3')].map((x) => x.textContent.trim()) } : null; });
    ok(W + 'In this section lists every heading of the section', ins && ins.items.join('|') === ins.heads.join('|') && ins.items.length >= 3, ins);
    ok(W + (w >= 1900 ? 'shown beside the text' : 'not shown (the section is too narrow)'), ins && ins.shown === (w >= 1900));
    if (w >= 1900) {
      const box = await p.evaluate(() => { const n = document.querySelector('#hacc-explorer .help-insec').getBoundingClientRect(), t = [...document.querySelectorAll('#hacc-explorer .help-p')].map((x) => x.getBoundingClientRect().right); return { navLeft: n.left, textRight: Math.max(...t), right: n.right, inner: document.querySelector('#hacc-explorer .help-acc-inner').getBoundingClientRect().right }; });
      ok(W + '… beside the text, never over it, inside the section', box.navLeft > box.textRight + 16 && box.right <= box.inner, box);
      const k = 1; await p.click(`#hacc-explorer .help-insec button >> nth=${k}`); await p.waitForTimeout(900);
      const at = await p.evaluate((k) => { const hd = document.querySelectorAll('#hacc-explorer .help-acc-inner > .help-h3')[k].getBoundingClientRect().top; const n = document.querySelector('#hacc-explorer .help-insec'); return { hd: Math.round(hd), cur: (n.querySelector('[aria-current]') || {}).textContent, want: document.querySelectorAll('#hacc-explorer .help-acc-inner > .help-h3')[k].textContent.trim(), navTop: Math.round(n.getBoundingClientRect().top) }; }, k);
      ok(W + 'a click goes to that heading and marks it', at.hd > 60 && at.hd < 260 && at.cur === at.want, at);
      ok(W + '… and the list stays in view', at.navTop > 60 && at.navTop < 260, at);
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(300);
      const end = await p.evaluate(() => { const n = document.querySelector('#hacc-explorer .help-insec'), r = n.getBoundingClientRect(), s = document.querySelector('#hacc-explorer').getBoundingClientRect(); return { navBottom: r.bottom, secBottom: s.bottom, vis: getComputedStyle(n).visibility }; });
      ok(W + 'at the end of the section the list stops inside it', end.vis === 'hidden' || end.navBottom <= end.secBottom + 1, end);
    }
    // ── Help: the home (a map of every topic) and the pages of Script Studio ──
    await p.evaluate(() => haccJump('hacc-quickstart')); await p.waitForTimeout(200);
    await p.click('#portal-help .help-crumb-home'); await p.waitForTimeout(300);
    const hm = await p.evaluate(() => ({ home: document.getElementById('portal-help').classList.contains('help-home'), cards: [...document.querySelectorAll('#help-map .help-map-card')].filter((x) => x.getClientRects().length).length, secs: [...document.querySelectorAll('#portal-help .help-acc-item')].filter((x) => x.getClientRects().length).length, groups: [...document.querySelectorAll('#help-map .help-map-h')].map((x) => x.firstChild.textContent.trim()).join('|') }));
    ok(W + 'Help home: a card for every topic, in three groups, no section open', hm.home && hm.cards === 16 && hm.secs === 0 && hm.groups === 'Start here|The tools|Reference', hm);
    const sbHome = await p.evaluate(() => [...document.querySelectorAll('#sb-help-nav .help-side-group')].filter((g) => getComputedStyle(g).display !== 'none').length);
    ok(W + 'Help home: the sidebar lists only All topics (the cards are the list)', sbHome === 1, sbHome);
    if (w >= 1000) {
      await p.evaluate(() => haccJump('hacc-capabilities')); await p.waitForTimeout(700);
      await p.click('#sb-help-nav [data-id=hacc-capabilities]'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150);
      const afterKey = await p.evaluate(() => document.activeElement.dataset.id || document.activeElement.textContent.trim());
      ok(W + 'sidebar: Down arrow after a click moves to the next link', afterKey === 'hacc-signing', afterKey);
      await p.evaluate(() => helpHome()); await p.waitForTimeout(300);
    }
    await p.click('#help-map .help-map-card[data-id="hacc-studio"]'); await p.waitForTimeout(400);
    const st = await p.evaluate(() => ({ cur: (document.querySelector('#portal-help .help-acc-item.cur') || {}).id, tabs: [...document.querySelectorAll('#hacc-studio .help-tabs button')].map((x) => x.textContent), pages: [...document.querySelectorAll('#hacc-studio .help-page')].filter((x) => x.getClientRects().length).map((x) => x.dataset.page), now: (document.querySelector('#hacc-studio .help-tabs [aria-current]') || {}).textContent }));
    ok(W + 'a card opens its guide: Script Studio has seven pages, one shown, the first marked', st.cur === 'hacc-studio' && st.tabs.length === 7 && st.pages.join() === 'overview' && st.now === 'The workspace', st);
    await p.click('#hacc-studio .help-page.cur .help-pn-next'); await p.waitForTimeout(250);
    ok(W + 'Next: goes to the next page and marks it', (await p.evaluate(() => [...document.querySelectorAll('#hacc-studio .help-page')].filter((x) => x.getClientRects().length).map((x) => x.dataset.page).join())) === 'record' && (await p.textContent('#hacc-studio .help-tabs [aria-current]')) === 'Record or open');
    await p.click('#hacc-studio .help-tabs button[data-page="correlate"]'); await p.waitForTimeout(250);
    ok(W + 'a page in the list opens it', (await p.evaluate(() => [...document.querySelectorAll('#hacc-studio .help-page')].filter((x) => x.getClientRects().length).map((x) => x.dataset.page).join())) === 'correlate');
    await p.fill('#portal-help input[type=search]', 'DPoP'); await p.waitForTimeout(500);
    ok(W + 'searching shows every page of a match and hides the list of pages', (await p.evaluate(() => [...document.querySelectorAll('#hacc-studio .help-page')].filter((x) => x.getClientRects().length).length)) === 7 && !(await p.isVisible('#hacc-studio .help-tabs')));
    await p.fill('#portal-help input[type=search]', ''); await p.waitForTimeout(400);
    ok(W + 'clearing the search returns to the page being read', (await p.evaluate(() => [...document.querySelectorAll('#hacc-studio .help-page')].filter((x) => x.getClientRects().length).length)) === 1);
    await p.evaluate(() => haccJump('hacc-quickstart')); await p.waitForTimeout(250);
    await p.click('#hacc-quickstart .help-path-go[data-go-tool="studio"]'); await p.waitForTimeout(500);
    ok(W + 'a Quick Start path button opens its tool', (await p.textContent('#tb-name')).trim() === 'Script Studio');
    await p.evaluate(() => PerfxShell.go('help', { instant: true })); await p.waitForTimeout(400);
    ok(W + 'Help opened again shows the home, with a way back to the last guide', (await p.evaluate(() => document.getElementById('portal-help').classList.contains('help-home') && !!document.querySelector('#help-map .help-map-go'))));
    await p.evaluate(() => haccJump('hacc-privacy')); await p.waitForTimeout(300);
    const few = await p.evaluate(() => ({ heads: document.querySelectorAll('#hacc-privacy .help-acc-inner > .help-h3').length, nav: !!document.querySelector('#hacc-privacy .help-insec') }));
    ok(W + 'a section with fewer than three headings has no list', few.heads >= 3 || !few.nav, few);
    // ── Help: the FAQ topics ──
    await p.evaluate(() => haccJump('hacc-faq')); await p.waitForTimeout(300);
    const vis = () => p.evaluate(() => [...document.querySelectorAll('#hacc-faq .help-faq-item')].filter((x) => x.getClientRects().length).length);
    const chips = await p.evaluate(() => [...document.querySelectorAll('.help-faq-topics button')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    const sum = chips.slice(1).reduce((a, c) => a + +c.split(' ').pop(), 0);
    ok(W + 'FAQ topics: All 19, the topics add up to 19', chips[0] === 'All 19' && sum === 19 && (await vis()) === 19, chips);
    await p.click('.help-faq-topics [data-topic=recording]'); await p.waitForTimeout(150);
    ok(W + 'Recording: only its 5 questions', (await vis()) === 5 && (await p.getAttribute('.help-faq-topics [data-topic=recording]', 'aria-pressed')) === 'true');
    await p.fill('#portal-help input[type=search], #help-search', 'DPoP'); await p.waitForTimeout(500);
    ok(W + 'while searching the topics step aside and every match shows', !(await p.isVisible('.help-faq-topics')) && (await p.evaluate(() => [...document.querySelectorAll('#hacc-faq .help-faq-item')].filter((x) => x.getClientRects().length && /DPoP/.test(x.textContent)).length)) >= 1);
    await p.fill('#portal-help input[type=search], #help-search', ''); await p.waitForTimeout(400); await p.evaluate(() => haccJump('hacc-faq')); await p.waitForTimeout(200);
    await p.click('.help-faq-topics [data-topic=""]'); await p.waitForTimeout(150);
    ok(W + 'All: every question again', (await vis()) === 19);
    await p.focus('.help-faq-topics [data-topic=security]'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    ok(W + 'the keyboard chooses a topic', (await vis()) === 5);
    ok(W + 'no sideways scroll', (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
    ok(W + 'no page errors', !errs.length, errs);
    await p.close();
  }
  await b.close();
  console.log(`${pass} of ${pass + fail} checks passed`); process.exit(fail ? 1 : 0);
})();

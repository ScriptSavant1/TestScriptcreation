'use strict';

/**
 * The Workload Modeller in four steps (workload-modeller/web/steps.js): the page keeps every element its code uses,
 * the toolbar's tools are in the More menu (moved, so their handlers stay), the script pop-up is inside the container
 * whose handlers its fields need, and the step code loads last.
 */
const fs = require('fs');
const path = require('path');

const W = path.join(__dirname, '../../workload-modeller/web/');
const html = fs.readFileSync(W + 'index.html', 'utf8');
const code = ['app.js', 'excel.js', 'page.js', 'steps.js'].map((f) => fs.readFileSync(W + f, 'utf8')).join('\n');
const count = (id) => (html.match(new RegExp('id="' + id + '"', 'g')) || []).length;
const slice = (startId) => { const i = html.indexOf('id="' + startId + '"'); return html.slice(i, html.indexOf('</div></span>', i)); };

describe('Workload Modeller page in four steps', () => {
  test('every element the code asks for by id is on the page, once', () => {
    const ids = new Set();
    for (const m of code.matchAll(/\$\("#([A-Za-z][\w-]*)"\)/g)) ids.add(m[1]);
    for (const m of code.matchAll(/getElementById\("([A-Za-z][\w-]*)"\)/g)) ids.add(m[1]);
    // drawn by the code itself (the setup table's parts, the transactions window)
    const made = new Set([...code.matchAll(/id="([A-Za-z][\w-]*)"/g), ...code.matchAll(/\.id = "([A-Za-z][\w-]*)"/g)].map((m) => m[1]));
    const missing = [...ids].filter((id) => !made.has(id) && count(id) !== 1);
    expect(missing).toEqual([]);
    expect(ids.size).toBeGreaterThan(60);
  });
  test('the sections of the four steps, the start, the steps and the plan in one line', () => {
    ['test', 'tune', 'scripts', 'lg', 'result', 'checks', 'details'].forEach((k) => expect(html).toContain('data-fold="' + k + '"'));
    ['wm-start', 'start-drop', 'start-example', 'start-test', 'wm-steps', 'st-back', 'st-next', 'wm-sum', 'lg-need'].forEach((id) => expect(count(id)).toBe(1));
    [1, 2, 3, 4].forEach((n) => expect(html).toContain('data-step="' + n + '"'));
  });
  test('More holds the tools of many scripts — the same buttons, moved', () => {
    const menu = slice('wm-more');
    ['btn-bulk', 'btn-paste', 'btn-xl-tpl', 'btn-common', 'btn-notes', 'btn-add-m'].forEach((id) => expect(menu).toContain('id="' + id + '"'));
    expect(menu).toContain('data-clear="scripts"');
    expect(menu.match(/role="menuitem"/g)).toHaveLength(7);
    // their handlers in page.js are bound by id: one element each
    ['btn-bulk', 'btn-paste', 'btn-xl-tpl', 'btn-fill', 'in-fill', 'btn-add'].forEach((id) => expect(count(id)).toBe(1));
  });
  test('pop-ups: Overwrite, Paste, Defaults, What each box means; the script pop-up inside #scripts-list', () => {
    ['bulk', 'paste', 'common-pop', 'notes-pop'].forEach((id) => expect(html).toMatch(new RegExp('id="' + id + '" role="dialog" aria-modal="true"')));
    const list = html.indexOf('id="scripts-list"'), dlg = html.indexOf('id="card-dlg"'), lg = html.indexOf('data-fold="lg"');
    expect(list).toBeGreaterThan(-1); expect(dlg).toBeGreaterThan(list); expect(dlg).toBeLessThan(lg);
    expect(html.indexOf('id="common"')).toBeGreaterThan(html.indexOf('id="common-pop"'));
    expect(html.indexOf('id="script-notes"')).toBeGreaterThan(html.indexOf('id="notes-pop"'));
  });
  test('steps.js loads last and changes no figure: it only wraps calc', () => {
    expect(html.indexOf('wm/steps.js')).toBeGreaterThan(html.indexOf('wm/page.js'));
    const steps = fs.readFileSync(W + 'steps.js', 'utf8');
    expect(steps).toContain('calc = function () { const out = calc0.apply(this, arguments); stepsUi(last); return out; };');
    // never writes the plan's state (an assignment to state.scenario / groups / pools / common or one of their fields)
    const writes = steps.split('\n').filter((l) => /state\.(scenario|groups|pools|common)(\.[\w$]+|\[[^\]]+\])*\s*(=(?!=)|\+=|-=)/.test(l));
    expect(writes).toEqual([]);
  });
});

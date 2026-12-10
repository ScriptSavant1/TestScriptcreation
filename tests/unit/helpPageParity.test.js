'use strict';

/**
 * Help & guides (src/web/views/partials/help.ejs) — guards the structure the portal relies on:
 * the sections the tools' "How it works" buttons and the Home page jump to, every jump target,
 * the Help functions, and the search / contents additions. Content parity (every word) is checked
 * by the Help capture in the redesign notes; this test catches a lost section or broken jump.
 */
const fs = require('fs');
const path = require('path');

const VIEWS = path.resolve(__dirname, '../../src/web/views');
const read = (f) => fs.readFileSync(path.join(VIEWS, f), 'utf-8').replace(/\r\n/g, '\n');
const index = read('index.ejs');
const help = read('partials/help.ejs');
const home = read('partials/home.ejs');
const shellJs = fs.readFileSync(path.resolve(__dirname, '../../src/web/public/portal/shell.js'), 'utf-8');

const SECTIONS = ['hacc-quickstart', 'hacc-overview', 'hacc-formats', 'hacc-converter', 'hacc-jmeter', 'hacc-studio', 'hacc-explorer',
  'hacc-workload', 'hacc-analyser', 'hacc-devtools', 'hacc-capabilities', 'hacc-signing', 'hacc-privacy', 'hacc-glossary', 'hacc-new', 'hacc-faq'];

describe('Help — sections and jumps', () => {
  test('index.ejs includes the Help partial once and no longer has its own copy', () => {
    expect(index.match(/include\('partials\/help'\)/g)).toHaveLength(1);
    expect(index).not.toContain('id="hacc-quickstart"');
  });
  test.each(SECTIONS)('section #%s exists with a header that toggles it', (id) => {
    expect(help).toContain(`id="${id}" class="help-acc-item`);
    expect(help).toContain(`haccToggle('${id}')`);
  });
  test('every haccJump target in Help, Home and the shell exists', () => {
    const targets = new Set([...help.matchAll(/haccJump\('([\w-]+)'\)/g), ...home.matchAll(/data-help="([\w-]+)"/g), ...shellJs.matchAll(/help: "([\w-]+)"/g)].map((m) => m[1]));
    expect(targets.size).toBeGreaterThan(10);
    [...targets].forEach((t) => expect(SECTIONS).toContain(t));
  });
  test('the Help functions are still defined', () => {
    ['function haccToggle', 'function haccJump', 'function hTocToggle', 'function hTocSetCur', 'function hTocClose', 'function hfaqToggle']
      .forEach((f) => expect(help).toContain(f));
  });
  test('every section has a name for the "On this page" label', () => {
    SECTIONS.filter((s) => s !== 'hacc-formats' || help.includes("'hacc-formats'")).forEach((s) => expect(help).toContain(`'${s}':`));
  });
  test('search and no-result message are on the page; the section list lives in the portal sidebar', () => {
    ['id="help-q"', 'id="help-noresult"', 'id="help-expand-all"', 'id="help-collapse-all"'].forEach((x) => expect(help).toContain(x));
    expect(read('partials/shell.ejs')).toContain('id="sb-help-nav"');
    expect(index).toContain('portal/help.js');
  });
  test('the Privacy & Security section title matches its contents entry', () => {
    expect(help).toContain('<div class="help-acc-title">Privacy &amp; Security</div>');
    expect(help).toMatch(/haccJump\('hacc-privacy'\)"><span class="htoc-link-icon"><svg[^]*?<\/svg><\/span>Privacy &amp; Security</);
    expect(help).not.toContain('Technology &amp; Privacy');
  });
  test('the sections follow the contents order, under the same group headings', () => {
    const order = [...help.matchAll(/<div id="(hacc-[\w-]+)" class="help-acc-item/g)].map((m) => m[1]);
    const menu = [...new Set([...help.matchAll(/class="htoc-link" onclick="haccJump\('([\w-]+)'\)/g)].map((m) => m[1]))];
    expect(order).toEqual(menu);
    const groups = [...help.matchAll(/<h2 class="help-group-h">([^<]+)<\/h2>/g)].map((m) => m[1]);
    expect(groups).toEqual([...help.matchAll(/<div class="htoc-group-label">([^<]+)<\/div>/g)].map((m) => m[1]));
  });
  test('every section has a line icon (no emoji) in its header and in the contents', () => {
    expect(help.match(/<div class="help-acc-icon" style="--c-tool:[^"]+"><svg /g)).toHaveLength(SECTIONS.length);
    expect(help.match(/<span class="htoc-link-icon"><svg /g)).toHaveLength(SECTIONS.length);
  });
  test('no Help text still points to the old top navigation or tabs', () => {
    expect(help).not.toMatch(/in the nav<|top navigation|from the navigation|Recorder<\/strong> tab/);
  });
});

describe('Help — the home, the pages of Script Studio, Quick Start buttons', () => {
  const helpJs = fs.readFileSync(path.resolve(__dirname, '../../src/web/public/portal/help.js'), 'utf-8');
  const studio = help.slice(help.indexOf('id="hacc-studio"'), help.indexOf('id="hacc-explorer"') > 0 ? help.indexOf('id="hacc-explorer"') : undefined);
  test('the home map has its container, built by help.js from the sections (no copy of their text)', () => {
    expect(help).toContain('id="help-map"');
    ['function buildMap', 'function showHome', 'window.helpHome', 'All topics', 'Continue reading'].forEach((x) => expect(helpJs).toContain(x));
  });
  test('Script Studio is seven pages, in the order of the workspace, each with a name and text', () => {
    const pages = [...studio.matchAll(/<div class="help-page" data-page="(\w+)" data-title="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    expect(pages).toEqual([['overview', 'The workspace'], ['record', 'Record or open'], ['requests', 'Requests'], ['correlate', 'Correlate'],
      ['testdata', 'Test data'], ['download', 'Download'], ['names', 'Names and servers']]);
    const opens = (studio.match(/<div class="help-page" /g) || []).length;
    expect(opens).toBe(7);
  });
  test('no Studio text was dropped when it was split into pages: every heading is still there', () => {
    ['What is a HAR file?', 'Step-by-step (Start recording — CDP Recorder)', 'How Start recording finds the CDP Recorder', 'What is correlation and why does it matter?',
      'Correlation Advisor', 'Dynamic values of a request', 'Find a value', 'Paste &amp; Detect', 'Extractor types — how they are chosen', 'Test data',
      'Request Filters', 'Static assets — should I include them?', 'Server names — running against another environment', 'How the generated VuGen script is laid out']
      .forEach((h) => expect(studio).toContain('>' + h + '</h3>'));
  });
  test('each Quick Start path ends in a button that opens its tool', () => {
    expect([...help.matchAll(/class="help-path-go" data-go-tool="(\w+)"/g)].map((m) => m[1])).toEqual(['postman', 'jmeter', 'studio', 'studio', 'results', 'workload']);
    expect(helpJs).toContain('PerfxShell.go(b.dataset.goTool)');
  });
});

#!/usr/bin/env node
'use strict';
// Developer tools, clicked through as a user: menu group, icon rail, each tool and mode, Copy, the wrong paste, files,
// privacy (nothing kept in the browser, nothing sent), themes, Home, quick search, widths.
//   node walk.js [portalUrl=http://localhost:3999/converter/]
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require(path.resolve(__dirname, '../../../cdp-recorder/recorder/node_modules/playwright-core'));
const BASE = process.argv[2] || 'http://localhost:3999/converter/';

let passed = 0, total = 0;
function ok(name, cond, extra) { total++; if (cond) passed++; else console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 300) : '')); }

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  // what the page copies is recorded in the page: the machine's clipboard is neither read nor written
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__clip = t; return Promise.resolve(); } } }); });
  const p = await ctx.newPage();
  const errs = [], sent = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED/.test(m.text())) errs.push(m.text()); });
  p.on('request', (r) => sent.push({ url: r.url(), method: r.method(), body: r.postData() || '' }));
  await p.goto(BASE); await p.waitForLoadState('networkidle');

  const vis = (s) => p.isVisible(s);
  const top = () => p.evaluate(() => document.getElementById('tb-crumb').textContent + ' / ' + document.getElementById('tb-name').textContent);
  let f;
  const frame = async () => { f = await (await p.waitForSelector('#iframe-devtools')).contentFrame(); await f.waitForFunction(() => !!window.DevTools); return f; };
  const txt = (s) => f.evaluate((x) => { const e = document.querySelector(x); return e ? e.innerText : null; }, s);
  const settle = () => p.waitForTimeout(300);
  const clip = () => f.evaluate(() => window.__clip || '');
  const paste = async (v) => { await f.fill('#dt-in', v); await settle(); };
  const mode = async (m) => { await f.click(`#dt-modes [data-mode="${m}"]`); await settle(); };
  const go = async (name) => { await p.click(`.sb-item[data-page="dev-${name}"]`); await frame(); await f.waitForFunction((n) => DevTools.current() === n, name); await settle(); };

  // ── menu ──
  ok('the group is closed at first', (await vis('#sb-dev-head')) && !(await vis('.sb-item[data-page="dev-json"]')));
  const navOver = () => p.evaluate(() => { const n = document.querySelector('.sb-nav'); return n.scrollHeight - n.clientHeight; });
  ok('closed, the menu fits a 1366 x 768 laptop', (await navOver()) <= 0, await navOver());
  await p.click('#sb-dev-head');
  ok('open: five tools', (await p.$$eval('.sb-dev-item', (l) => l.filter((e) => e.offsetParent).map((e) => e.querySelector('.sb-label').textContent))).join('|') === 'JWT decoder|JSON formatter|XML formatter|URL encoder|Base64');
  await p.reload(); await p.waitForLoadState('networkidle');
  ok('open is remembered', await vis('.sb-item[data-page="dev-json"]'));
  await p.click('#sb-dev-head'); await p.reload(); await p.waitForLoadState('networkidle');
  ok('closed is remembered', !(await vis('.sb-item[data-page="dev-json"]')));

  // ── Home ──
  ok('Home: the strip has five buttons', (await p.$$eval('.hm-dev [data-go]', (l) => l.length)) === 5);
  await p.click('.hm-dev [data-go="dev-xml"]'); await frame(); await settle();
  ok('Home button opens that tool', (await top()) === 'Developer tools / XML formatter' && (await f.evaluate(() => DevTools.current())) === 'xml', await top());
  ok('its menu row is shown and marked', await p.evaluate(() => document.querySelector('.sb-item[data-page="dev-xml"]').getAttribute('aria-current') === 'page' && !!document.querySelector('.sb-item[data-page="dev-xml"]').offsetParent));

  // ── JWT ──
  await go('jwt');
  ok('JWT: empty, Copy off', /Paste a token/.test(await txt('#dt-out')) && await f.isDisabled('#dt-copy'));
  await f.click('#dt-sample'); await settle();
  let out = await txt('#dt-out');
  ok('JWT sample: times, header, payload, signature not checked', /Expires in (59 minutes|1 hour)/.test(out) && /Issued/.test(out) && /"kid": "demo-key"/.test(out) && /"sub": "user-104"/.test(out) && /Not checked/.test(out) && /correlate it/.test(out), out);
  ok('JWT status', (await txt('#dt-status')) === 'Readable JWT');
  await f.click('#dt-copy');
  ok('Copy payload', (await txt('#dt-copy')) === 'Copied' && /"scope": "orders.read"/.test(await clip()));
  await paste('abc');
  ok('not a JWT: said why', /Not a readable JWT/.test(await txt('#dt-out')) && await f.isDisabled('#dt-copy'));

  // ── JSON ──
  await go('json');
  await paste('{"id":12345678901234567890,"a":[1,2]}');
  ok('JSON format keeps a long number', /"id": 12345678901234567890,/.test(await txt('#dt-out')));
  await mode('minify');
  ok('JSON minify', (await txt('#dt-out .dt-code')) === '{"id":12345678901234567890,"a":[1,2]}');
  await f.click('#dt-sample'); await settle(); await mode('format');
  await f.click('#dt-copy');
  ok('Copy JSON', /\n    "access_token": "9f3c1e7a52b8",/.test(await clip()));
  await mode('path');
  out = await txt('#dt-out');
  ok('path tester: value and both extractors', /1 match/.test(out) && /9f3c1e7a52b8/.test(out) && /web_reg_save_param_json\("ParamName=access_token",/.test(out) && /new load\.JsonPathExtractor\("access_token", "\$\.access_token"\)/.test(out), out);
  ok('the VuGen code starts at the margin', /^web_reg_save_param_json/.test(await f.evaluate(() => document.querySelectorAll('#dt-out .dt-block pre')[0].textContent)));
  ok('both script formats are named in full', /VuGen Web HTTP\/HTML \(Action\.c\)/.test(out) && /DevWeb \(main\.js\)/.test(out));
  ok('no main Copy where each block has its own', !(await f.isVisible('#dt-copy')) && (await f.$$('[data-copy]')).length === 2);
  await f.click('[data-copy="1"]');
  ok('Copy of the DevWeb block', (await clip()) === 'new load.JsonPathExtractor("access_token", "$.access_token")');
  await f.fill('#dt-path', '$.items[1].sku'); await settle();
  ok('another path', /MS-118/.test(await txt('#dt-out')) && /ParamName=sku/.test(await txt('#dt-out')) && await f.evaluate(() => document.activeElement.id === 'dt-path'));
  await f.fill('#dt-path', '$.nothing'); await settle();
  ok('no match is said', /No match/.test(await txt('#dt-out')));
  await f.fill('#dt-path', '$..sku'); await settle();
  ok('a path the tester does not follow is said', /does not follow/.test(await txt('#dt-out')) && /JsonPathExtractor\("sku"/.test(await txt('#dt-out')));
  await mode('body');
  out = await txt('#dt-out');
  ok('request body for both formats', /"BodyBinary=\{\\"orderId\\":\\"A-10442\\"/.test(out) && /body: \{\n    "orderId": "A-10442",/.test(out), out.slice(0, 200));
  await mode('format');
  await paste('{\n  "a": 1,\n}');
  ok('a mistake: line and column', /Not valid JSON\. Line 3, column 1/.test(await txt('#dt-out')) && (await txt('#dt-status')) === 'Mistake on line 3' && await f.isDisabled('#dt-copy'));
  ok('the status dot of a mistake is red', await f.evaluate(() => { const e = document.getElementById('dt-status'), d = document.createElement('i'); d.style.color = 'var(--ds-bad)'; document.body.appendChild(d); const red = getComputedStyle(d).color; d.remove(); return getComputedStyle(e, '::before').backgroundColor === red; }));

  // the wrong kind of text
  await paste('<a><b>1</b></a>');
  ok('XML in the JSON tool is offered to the XML tool', /This looks like XML/.test(await txt('#dt-out')));
  await f.click('[data-act="other"]'); await settle(); await p.waitForTimeout(400);
  ok('opened there with the text; menu and title follow', (await f.evaluate(() => DevTools.current())) === 'xml' && (await f.inputValue('#dt-in')) === '<a><b>1</b></a>' && (await top()) === 'Developer tools / XML formatter', await top());

  // ── XML ──
  ok('XML format', (await txt('#dt-out .dt-code')) === '<a>\n    <b>1</b>\n</a>');
  await f.click('#dt-sample'); await settle(); await mode('path');
  out = await txt('#dt-out');
  ok('XPath finds the value in a document with a namespace', /1 match/.test(out) && /A-10442/.test(out), out);
  ok('XPath extractors: local-name() for VuGen, plain for DevWeb', /local-name\(\)='order'/.test(out) && /new load\.XpathExtractor\("id", "\/order\/id"\)/.test(out));
  await f.fill('#dt-path', '//item/@sku'); await settle();
  ok('several matches: the first is saved', /2 matches, the first is saved/.test(await txt('#dt-out')) && /KB-201/.test(await txt('#dt-out')));
  await f.fill('#dt-path', '///'); await settle();
  ok('a bad XPath is said', /Not an XPath/.test(await txt('#dt-out')));
  await mode('minify');
  ok('XML minify', /^<\?xml[^\n]*<order[^\n]*<\/order>$/.test(await txt('#dt-out .dt-code')));
  await mode('format'); await paste('<a><b></a>');
  ok('XML not well-formed', /Not well-formed XML/.test(await txt('#dt-out')) && await f.isDisabled('#dt-copy'));

  // ── URL ──
  await go('url');
  await f.click('#dt-sample'); await settle();
  ok('URL decode', /^https:\/\/shop\.example\.com\/search\?q=wireless%20mouse&page=2$/.test(await txt('#dt-out .dt-code')));
  await mode('encode'); await paste('a b&é');
  ok('URL encode', (await txt('#dt-out .dt-code')) === 'a%20b%26%C3%A9');
  await mode('query'); await f.click('#dt-sample'); await settle();
  ok('query table', (await f.$$eval('#dt-out tbody tr', (l) => l.map((r) => r.innerText.replace(/\t/g, '=')))).join('|') === 'q=wireless mouse|page=2|sort=price|csrf=9f3c1e7a52b8');
  await f.click('#dt-copy');
  ok('Copy table', /^q\twireless mouse\npage\t2/.test(await clip()));
  await mode('decode'); await paste('100% sure');
  ok('a bad % is said', /Cannot be decoded/.test(await txt('#dt-out')));

  // ── Base64 ──
  await go('b64');
  await f.click('#dt-sample'); await settle();
  ok('Base64 decode', (await txt('#dt-out .dt-code')) === 'Performance test of the order journey');
  ok('URL-safe is offered for encode only', !(await f.isVisible('#dt-safe')));
  await mode('encode'); await paste('>>>???');
  ok('encode', (await txt('#dt-out .dt-code')) === 'Pj4+Pz8/');
  await f.check('#dt-safe'); await settle();
  ok('URL-safe', (await txt('#dt-out .dt-code')) === 'Pj4-Pz8_');
  await mode('decode');
  const secret = 'not-a-real-password';
  await paste('Authorization: Basic ' + Buffer.from('loaduser:' + secret).toString('base64'));
  ok('Basic header: password hidden', /loaduser/.test(await txt('#dt-out')) && !(await txt('#dt-out')).includes(secret));
  await f.click('[data-act="password"]');
  ok('Show password', (await txt('#dt-out')).includes(secret));
  await f.click('#dt-copy');
  ok('Copy takes the user name only', (await clip()) === 'loaduser');

  // served over plain http a browser has no clipboard API: the old way is used
  await f.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); document.execCommand = () => { window.__clip = document.activeElement.value; return true; }; });
  await f.click('#dt-copy'); await settle();
  ok('Copy without the clipboard API', (await clip()) === 'loaduser' && /Copied/.test(await txt('#dt-copy')));

  // each tool keeps what was in it; Clear
  await go('jwt');
  ok('the JWT tool still holds its text', (await f.inputValue('#dt-in')) === 'abc');
  await f.click('#dt-clear'); await settle();
  ok('Clear', (await f.inputValue('#dt-in')) === '' && await f.isDisabled('#dt-clear'));

  // files and large input
  const big = path.join(os.tmpdir(), 'devtools-walk-big.json');
  fs.writeFileSync(big, JSON.stringify(new Array(6000).fill({ key: 'value-0123456789', n: 1 })));
  await go('json'); await mode('format');
  await f.setInputFiles('#dt-file', big); await p.waitForTimeout(1500);
  ok('a file is opened; large result is cut with Show all', /characters are shown/.test(await txt('#dt-out')) && (await f.$('[data-act="full"]')) !== null);
  await f.click('#dt-copy');
  ok('Copy takes everything', (await clip()).length > 300000);
  await f.click('[data-act="full"]'); await p.waitForTimeout(800);
  ok('Show all', !(await f.$('[data-act="full"]')));
  fs.unlinkSync(big);

  // ── privacy ──
  await paste('{"marker":"zzz-private-zzz"}');
  const kept = await f.evaluate(() => JSON.stringify([Object.assign({}, localStorage), Object.assign({}, sessionStorage), document.cookie]));
  ok('nothing pasted is kept in the browser', !/zzz-private|not-a-real-password/.test(kept), kept);
  ok('nothing pasted is sent', !sent.some((r) => /zzz-private|not-a-real-password/.test(r.url + r.body)) && !sent.some((r) => r.method === 'POST'), sent.filter((r) => r.method === 'POST'));
  ok('no request leaves this server', sent.every((r) => r.url.startsWith(new URL(BASE).origin) || /^(data|blob|about):|localhost:8787/.test(r.url)), sent.filter((r) => !r.url.startsWith(new URL(BASE).origin)).map((r) => r.url));

  // ── theme, quick search, other tools ──
  const theme = () => f.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const before = await theme(); await p.click('#tb-theme'); await settle();
  ok('the page follows the theme switch', (await theme()) !== before);
  await p.click('#tb-theme'); await settle();
  await p.click('.sb-item[data-page="home"]'); await p.waitForTimeout(500);
  await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.keyboard.type('url encoder'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(800);
  ok('quick search finds a tool', (await top()) === 'Developer tools / URL encoder', await top());
  ok('How it works leads to its Help', await vis('#tb-help'));
  await p.click('#tb-help'); await p.waitForTimeout(800);
  ok('Help section', await vis('#hacc-devtools'));

  await p.evaluate(() => PerfxShell.go('dev-url', { instant: true })); await settle(); await frame(); await f.click('#dt-in'); await p.keyboard.press('Control+k'); await settle();
  ok('Ctrl+K from inside a tool opens the quick search', await p.evaluate(() => { const e = document.querySelector('.pal-scrim'); return !!e && !e.closest('[hidden]'); }));
  await p.keyboard.press('Escape'); await settle();

  // ── icon rail ──
  await p.click('.sb-item[data-page="home"]'); await p.waitForTimeout(400);
  await p.click('.sb-collapse'); await p.waitForTimeout(400);
  ok('folded: one icon, no list', (await vis('#sb-dev-rail')) && !(await vis('.sb-item[data-page="dev-jwt"]')));
  await p.click('#sb-dev-rail'); await settle();
  ok('the icon opens the five', (await p.$$eval('.sb-dev-item', (l) => l.filter((e) => e.offsetParent && e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().bottom <= innerHeight).length)) === 5);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Escape'); await settle();
  ok('Esc closes it and returns to the icon', !(await vis('.sb-item[data-page="dev-jwt"]')) && await p.evaluate(() => document.activeElement.id === 'sb-dev-rail'));
  await p.click('#sb-dev-rail'); await p.mouse.click(700, 400); await settle();
  ok('a click outside closes it', !(await vis('.sb-item[data-page="dev-jwt"]')));
  await p.click('#sb-dev-rail'); await p.click('.sb-item[data-page="dev-b64"]'); await p.waitForTimeout(700);
  ok('choosing opens the tool and closes the list', (await top()) === 'Developer tools / Base64' && !(await vis('.sb-item[data-page="dev-jwt"]')));
  await p.click('.sb-collapse'); await p.waitForTimeout(400);

  // ── other pages are untouched, and the tool opened on its own address ──
  await p.click('.sb-item[data-page="studio"]'); await p.waitForTimeout(900);
  ok('leaving: another tool opens as before', (await top()) === 'Create scripts / Script Studio' && !(await vis('#portal-devtools')));
  await p.evaluate(() => sessionStorage.setItem('perfx-open', 'devtools')); await p.reload(); await p.waitForTimeout(1500);
  ok('a Developer tools page opened on its own lands in the portal', (await top()) === 'Developer tools / JWT decoder', await top());

  // ── widths ──
  for (const [w, h] of [[390, 800], [900, 700], [1366, 768], [2560, 1300]]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(500);
    await frame();
    await f.evaluate(() => DevTools.open('json', '{"a":"' + 'x'.repeat(500) + '"}')); await settle();
    const o = await f.evaluate(() => ({ side: document.documentElement.scrollWidth - innerWidth, out: document.getElementById('dt-out').getBoundingClientRect().height }));
    ok(`${w} px: no sideways scroll, the result is in sight`, o.side <= 0 && o.out > 150, o);
  }
  ok('no page errors', !errs.length, errs);

  await browser.close();
  console.log(`${passed} of ${total} checks passed`);
  process.exitCode = passed === total ? 0 : 1;
})().catch((e) => { console.log('STOPPED: ' + e.message); console.log(`${passed} of ${total} checks passed`); process.exit(1); });

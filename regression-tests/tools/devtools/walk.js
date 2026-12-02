#!/usr/bin/env node
'use strict';
// Developer tools, clicked through as a user: menu group, icon rail, each tool and mode, Copy, the wrong paste, files,
// privacy (nothing kept in the browser, nothing sent), themes, Home, quick search, widths.
//   node walk.js [portalUrl=http://localhost:3999/converter/]
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../cdp-recorder/recorder/node_modules/playwright-core'));
const BASE = process.argv[2] || 'http://localhost:3999/converter/';

const asFile = (name, text) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });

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
  const path_ = () => f.inputValue('#dt-path');
  const code = () => f.evaluate(() => { const e = document.querySelector('#dt-out [data-code]'); return e ? e.textContent : ''; });
  const fmt = async (x) => { await f.click('[data-fmt="' + x + '"]'); await settle(); };
  const pressed = (s) => f.evaluate((x) => [...document.querySelectorAll(x + '[aria-pressed="true"]')].map((b) => b.textContent).join(), s);
  // a real mouse click in the middle of a piece of the text in the box
  const clickText = async (what, from) => {
    const at = await f.evaluate(([w, fr]) => {
      const ta = document.getElementById('dt-in'), v = ta.value, i = v.indexOf(w, fr ? v.indexOf(fr) : 0) + Math.floor(w.length / 2);
      const c = getComputedStyle(ta), d = document.createElement('div');
      ['font', 'padding', 'boxSizing', 'lineHeight', 'overflowWrap'].forEach((k) => { d.style[k] = c[k]; });
      Object.assign(d.style, { position: 'fixed', left: '0', top: '0', whiteSpace: 'pre-wrap', width: ta.clientWidth + 'px', visibility: 'hidden' });
      d.textContent = v; document.body.appendChild(d);
      const range = document.createRange(); range.setStart(d.firstChild, i); range.setEnd(d.firstChild, i + 1);
      const r = range.getBoundingClientRect(), box = ta.getBoundingClientRect(); d.remove();
      return { x: r.left + r.width / 4, y: r.top + r.height / 2 - ta.scrollTop };
    }, [what, from]);
    await f.click('#dt-in', { position: at }); await settle();
  };
  const marked = () => txt('#dt-back mark');
  ok('path tester starts empty and says to click', (await path_()) === '' && /Click a name or a value on the left/.test(await txt('#dt-out')) && await f.isDisabled('#dt-copy'));
  await clickText('9f3c1e7a52b8');
  out = await txt('#dt-out');
  ok('click a value: its path, value and code', (await path_()) === '$.access_token' && /1 match/.test(out) && /9f3c1e7a52b8/.test(out) && /^web_reg_save_param_json\("ParamName=access_token",/.test(await code()), [await path_(), out]);
  ok('what was clicked is marked', (await marked()) === '"9f3c1e7a52b8"', await marked());
  ok('the box keeps the focus and nothing is selected', await f.evaluate(() => { const e = document.activeElement; return e.id === 'dt-in' && e.selectionStart === e.selectionEnd; }));
  ok('one format shown, named in full on the switch', (await pressed('[data-fmt]')) === 'VuGen Web HTTP/HTML' && !/JsonPathExtractor/.test(await txt('#dt-out')) && (await f.$$('#dt-out [data-code]')).length === 1);
  await f.click('#dt-copy');
  ok('Copy code, VuGen', (await txt('#dt-copy')) === 'Copied' && (await clip()) === (await code()));
  await fmt('devweb');
  ok('DevWeb', (await code()) === 'new load.JsonPathExtractor("access_token", "$.access_token")' && !/web_reg_save/.test(await txt('#dt-out')) && (await txt('#dt-copy')) === 'Copy code' && await f.evaluate(() => document.activeElement.getAttribute('data-fmt') === 'devweb'));
  await f.click('#dt-copy');
  ok('Copy code, DevWeb', (await clip()) === 'new load.JsonPathExtractor("access_token", "$.access_token")');
  await fmt('web');

  await f.evaluate(() => { const t = document.getElementById('dt-in'); t.setSelectionRange(0, 12); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  ok('selecting text in the box leaves the path', (await path_()) === '$.access_token');
  await clickText('MS-118');
  ok('inside a list: this one', (await path_()) === '$.items[1].sku' && (await pressed('[data-take]')) === 'This one' && /All in the list \(2\)/.test(await txt('#dt-out')));
  await f.click('[data-take="all"]'); await settle();
  out = await txt('#dt-out');
  ok('all in the list: every value, SelectAll', (await path_()) === '$.items[*].sku' && /2 matches, all are saved/.test(out) && /KB-201\nMS-118/.test(out) && /"SelectAll=Yes",/.test(await code()) && /\{sku_1\} … \{sku_2\}/.test(out) && /\{sku_count\}/.test(out), out);
  await fmt('devweb');
  ok('all, DevWeb', (await code()) === 'new load.JsonPathExtractor("sku", "$.items[*].sku", true)' && /response\.extractors\.sku\[0\] … \[1\]/.test(await txt('#dt-out')));
  await fmt('web');
  await f.click('[data-take="one"]'); await settle();
  ok('back to this one', (await path_()) === '$.items[1].sku' && !/SelectAll/.test(await code()));

  await clickText('"items"');
  ok('a list of objects: which field', (await path_()) === '' && /The list items holds 2 items/.test(await txt('#dt-out')) && (await f.$$eval('[data-field]', (l) => l.map((b) => b.textContent).join())) === 'sku,qty,price' && await f.isDisabled('#dt-copy'));
  await f.click('[data-field="0"]'); await settle();
  ok('a field: all of them', (await path_()) === '$.items[*].sku' && (await pressed('[data-field]')) === 'sku' && (await pressed('[data-take]')) === 'All in the list (2)');
  await f.click('[data-field="2"]'); await settle();
  ok('another field can be chosen', (await path_()) === '$.items[*].price' && /24\.5\n12/.test(await txt('#dt-out')));
  await f.click('[data-take="one"]'); await settle();
  ok('the first only', (await path_()) === '$.items[0].price' && (await pressed('[data-take]')) === 'The first');
  await clickText('"customer"');
  ok('an object: its path', (await path_()) === '$.customer' && /"region":"EU"/.test(await txt('#dt-out')));

  await f.fill('#dt-path', '$.items[1].sku'); await settle();
  ok('a typed path; the mark goes', /MS-118/.test(await txt('#dt-out')) && /ParamName=sku/.test(await code()) && (await marked()) === null && await f.evaluate(() => document.activeElement.id === 'dt-path'));
  await f.fill('#dt-path', '$.items[*].sku'); await settle();
  ok('a typed [*] takes all', /2 matches, all are saved/.test(await txt('#dt-out')) && /SelectAll/.test(await code()));
  await f.fill('#dt-path', '$.nothing'); await settle();
  ok('no match is said', /No match/.test(await txt('#dt-out')));
  await f.fill('#dt-path', '$..sku'); await settle();
  ok('a path the tester does not follow is said', /does not follow/.test(await txt('#dt-out')) && /ParamName=sku/.test(await code()));

  // typing in the box works as before; a file with Windows line ends is clicked where it shows
  await clickText('A-10442'); await f.press('#dt-in', 'End'); await f.type('#dt-in', ' '); await settle();
  ok('typing after a click edits the text and drops the mark', (await marked()) === null && /\$\.orderId/.test(await path_()));
  const crlf = '\ufeff{\r\n  "a": 1,\r\n  "b": 2,\r\n  "c": {\r\n    "tags": ["x", "y"]\r\n  }\r\n}\r\n';
  await f.setInputFiles('#dt-file', asFile('crlf.json', crlf)); await settle(); await settle();
  await clickText('"tags"');
  ok('a file with CRLF and a byte order mark: the click lands; plain list takes all', (await path_()) === '$.c.tags[*]' && (await marked()) === '"tags"' && /x\ny/.test(await txt('#dt-out')), [await path_(), await marked(), await txt('#dt-out')]);
  await fmt('devweb'); await go('url'); await go('json');
  ok('path, mark and format stay when you come back', (await path_()) === '$.c.tags[*]' && (await marked()) === '"tags"' && (await pressed('[data-fmt]')) === 'DevWeb');

  await mode('body');
  ok('request body, DevWeb only', /^body: \{/.test(await code()) && !/BodyBinary/.test(await txt('#dt-out')));
  ok('the mark is only for the path tester', (await marked()) === null);
  await fmt('web'); await f.click('#dt-sample'); await settle();
  ok('request body, VuGen only', /^"BodyBinary=\{\\"orderId\\":\\"A-10442\\"/.test(await code()) && !/body: \{/.test(await txt('#dt-out')) && (await txt('#dt-copy')) === 'Copy code');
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
  ok('XPath, VuGen: local-name()', /local-name\(\)='order'/.test(await code()));
  await fmt('devweb');
  ok('XPath, DevWeb: plain names', (await code()) === 'new load.XpathExtractor("id", "/order/id")');
  await fmt('web');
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
  const big = asFile('big.json', JSON.stringify(new Array(6000).fill({ key: 'value-0123456789', n: 1 })));
  await go('json'); await mode('format');
  await f.setInputFiles('#dt-file', big); await p.waitForTimeout(1500);
  ok('a file is opened; large result is cut with Show all', /characters are shown/.test(await txt('#dt-out')) && (await f.$('[data-act="full"]')) !== null);
  await f.click('#dt-copy');
  ok('Copy takes everything', (await clip()).length > 300000);
  await f.click('[data-act="full"]'); await p.waitForTimeout(800);
  ok('Show all', !(await f.$('[data-act="full"]')));

  // ── privacy ──
  await paste('{"marker":"zzz-private-zzz"}');
  const kept = await f.evaluate(() => JSON.stringify([Object.assign({}, localStorage), Object.assign({}, sessionStorage), document.cookie]));
  ok('the format chosen is kept', await f.evaluate(() => localStorage.getItem('perfx-dev-fmt') === 'web'));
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

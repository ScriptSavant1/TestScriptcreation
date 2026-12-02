#!/usr/bin/env node
'use strict';
/**
 * The fixed-base table of lre-utils.js (ECDSA P-256, used for every DPoP key and proof).
 *
 *   node scripts/lre-comb-table.js            prints the table as the lines that go into lre-utils.js
 *   node scripts/lre-comb-table.js --check    checks that the table inside lre-utils.js is this one (exit 1 if not)
 *
 * The table is a comb with 6 rows of 43 columns: entry m (1 to 63) is the sum of 2^(43*j) * G for every bit j set in m,
 * written as the 32 bytes of x and the 32 bytes of y (x first) in base64 without padding, 86 characters a point. The points come from Node's own crypto (ECDH on
 * P-256), not from the library, so the table is computed by something other than the code that uses it.
 * Change COLUMNS / ROWS only together with the code in lre-utils.js (_COMB_ROWS, _COMB_COLS) and its tests.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROWS = 6;
const COLUMNS = 43;

/** The entries as base64 text, 86 characters each. */
function table() {
  const out = [];
  for (let m = 1; m < 1 << ROWS; m++) {
    let k = 0n;
    for (let j = 0; j < ROWS; j++) if ((m >> j) & 1) k += 1n << BigInt(j * COLUMNS);
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(k.toString(16).padStart(64, '0'), 'hex'));
    const pub = ecdh.getPublicKey();                       // 04 || x || y
    out.push(pub.subarray(1).toString('base64').replace(/=+$/, ''));
  }
  return out;
}

function asSource(t) {
  return t.map((h, i) => '  "' + h + '"' + (i < t.length - 1 ? ',' : '')).join('\n');
}

if (require.main === module) {
  const t = table();
  if (process.argv.includes('--check')) {
    const file = path.resolve(__dirname, '../lre-utils.js');
    const text = fs.readFileSync(file, 'utf8').split('\r\n').join('\n');
    const ok = text.includes(asSource(t));
    console.log(ok ? 'lre-utils.js holds the table (' + t.length + ' entries)' : 'lre-utils.js does NOT hold this table');
    process.exit(ok ? 0 : 1);
  }
  console.log(asSource(t));
}

module.exports = { table, asSource, ROWS, COLUMNS };

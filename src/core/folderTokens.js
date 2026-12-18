'use strict';

/**
 * Multi-script conversion (one script for each top-level folder of a Postman / Bruno collection, one for each thread group of a
 * JMeter plan): a folder whose requests send a token that a token request of ANOTHER
 * folder gets would be refused at run time, because each script runs on its own (BUG-205). Such a script gets its own copy of the token
 * request, just before the first request that needs the token, with the requests the token request itself needs values from.
 *
 * A token request is one that sends grant_type. Only one that a script can run by itself is copied: client_credentials, else password.
 * A refresh_token, authorization_code or device request needs a user's sign-in first, so it is never copied. Other values that cross
 * folders are left as they are (they are reported as before).
 */

const CorrelationDetector = require('../analyzers/correlationDetector');

const sent = (r) => JSON.stringify([r.url, r.body]);
const isTokenRequest = (r) => /grant_type/.test(sent(r));
const grantOf = (r) => { const m = /grant_type(?:=|"\s*,\s*"value"\s*:\s*")(client_credentials|password)\b/.exec(sent(r)); return m ? m[1] : ''; };

/**
 * @param {Array}  all        every request, in the order of the collection
 * @param {Array}  folder     the requests of one folder, in their order
 * @param {Object} collection for the sign-in set on the collection
 * @param {Object} [values]   the environment's values: with the collection's variables, what need not be fetched for the token request
 * @returns {{ requests: Array, borrowed: Array, variables: string[] }} the folder's script; borrowed = the requests taken from other folders
 */
function withTokenRequests(all, folder, collection, values) {
  const detector = new CorrelationDetector();
  // a JMeter request keeps its extractors (JSON, regex, boundary ...) beside its scripts: they make values too
  const extracted = (r) => (r.extractors || []).map((e) => e && e.extractor && e.extractor.name).filter(Boolean);
  const made = new Map(all.map((r, i) => [r, new Set(detector.detectProducedValues(r, i).map((p) => p.name).concat(extracted(r)))]));
  const registry = new Map();
  for (const names of made.values()) for (const n of names) registry.set(n, []);
  const auth = (collection && collection.auth) || null;
  const uses = (r) => [...new Set(detector.detectConsumedValues(r, all.indexOf(r), registry, auth).map((c) => c.name))];

  const given = new Set(Object.keys(values || {}).filter((k) => String(values[k] ?? '') !== ''));
  for (const v of (collection && collection.variable) || []) if (v && String(v.value ?? '') !== '') given.add(v.key);

  const own = new Set(folder);
  const ownMakes = new Set();
  for (const r of folder) for (const n of made.get(r) || []) ownMakes.add(n);

  const requests = [], borrowed = [], variables = [], have = new Set(), taken = new Set();
  // the producer nearest before the request that needs the value (what a run of the whole collection would use), else the first one
  const producer = (name, user, tokenOnly) => {
    let list = all.filter((r) => r !== user && !own.has(r) && made.get(r).has(name) && (isTokenRequest(r) ? !!grantOf(r) : !tokenOnly));
    if (list.some((r) => grantOf(r) === 'client_credentials')) list = list.filter((r) => grantOf(r) !== 'password');
    const before = list.filter((r) => all.indexOf(r) < all.indexOf(user));
    return before.length ? before[before.length - 1] : list[0] || null;
  };
  const bring = (name, user, tokenOnly) => {
    if (have.has(name) || ownMakes.has(name)) return;
    const p = producer(name, user, tokenOnly);
    if (!p || taken.has(p)) return;
    taken.add(p);
    for (const n of uses(p)) if (!given.has(n)) bring(n, p, false);
    requests.push(p);
    borrowed.push(p);
    variables.push(name);
    for (const n of made.get(p)) have.add(n);
  };
  for (const r of folder) {
    for (const n of uses(r)) bring(n, r, true);
    requests.push(r);
    for (const n of made.get(r) || []) have.add(n);
  }
  return { requests, borrowed, variables };
}

module.exports = { withTokenRequests };

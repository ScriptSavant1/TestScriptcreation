// Run a JWT script and a DPoP script on the real VuGen engine with a chosen copy of lre-utils.js, and check on the wire what the
// library really sent: every client assertion and every DPoP proof is verified with Node's own crypto, so the same command before and
// after a change to the library shows whether anything differs.
//   node lrebaseline.js <jwtScriptDir> <dpopScriptDir> <outDir> [--lib=<lre-utils.js>] [--iters=2] [--har=<file>]
// <jwtScriptDir>  a VuGen script folder whose key is already in default.cfg (withkeys.js puts engines/keys/key.pem there)
// <dpopScriptDir> a VuGen script folder that sends DPoP headers (a Script Studio ZIP, unpacked); --har = the recording the proxy replays
// Needs engines/keys/key.pub.pem (the public half of the key put into the JWT script). Nothing here is kept in git except this tool.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const args = process.argv.slice(2);
const [JWT, DPOP, OUT] = args.filter((a) => !a.startsWith('--')).map((p) => path.resolve(p));
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v === undefined ? true : v]; }));
if (!JWT || !DPOP || !OUT) { console.error('usage: node lrebaseline.js <jwtScriptDir> <dpopScriptDir> <outDir> [--lib=<file>] [--iters=2] [--har=<file>]'); process.exit(2); }
const ITERS = String(opt.iters || 2);
const PUB = fs.readFileSync(path.join(__dirname, 'keys', 'key.pub.pem'), 'utf8');
const LIB = opt.lib ? path.resolve(opt.lib) : path.resolve(__dirname, '../../../lre-utils.js');
const libHash = crypto.createHash('sha256').update(fs.readFileSync(LIB)).digest('hex');

function copyWithLib(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) if (fs.statSync(path.join(src, f)).isFile()) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  fs.copyFileSync(LIB, path.join(dst, 'lre-utils.dat'));   // the shipped name; runvugen makes lre-utils.js from it
  fs.copyFileSync(LIB, path.join(dst, 'lre-utils.js'));
}
function run(srcDir, name, extra) {
  const script = path.join(OUT, name + '-script'), out = path.join(OUT, name);
  copyWithLib(srcDir, script);
  execFileSync(process.execPath, [path.join(__dirname, 'runvugen.js'), script, out, '--iters=' + ITERS].concat(extra || []), { stdio: 'ignore' });
  const summary = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
  const wire = fs.readFileSync(path.join(out, 'wire.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { summary, wire };
}
const seg = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

fs.mkdirSync(OUT, { recursive: true });
const result = { lib: LIB.split(path.sep).slice(-1)[0], libSha256: libHash, iterations: +ITERS };

// JWT
{
  const { summary, wire } = run(JWT, 'jwt');
  const tokens = wire.map((r) => /client_assertion=([^&]+)/.exec(r.body || '')).filter(Boolean).map((m) => decodeURIComponent(m[1]));
  const check = (t) => {
    const [h, p, s] = t.split('.');
    const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end();
    return v.verify({ key: PUB, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url'));
  };
  result.jwt = {
    engineExit: summary.mdrvExit, iterationsDone: summary.iterationsDone, requests: summary.requests,
    engineErrors: summary.errors.length, compileError: summary.compile,
    assertionsSent: tokens.length, assertionsVerified: tokens.filter(check).length,
    headerText: tokens[0] ? Buffer.from(tokens[0].split('.')[0], 'base64url').toString() : null,
    payloadKeys: tokens[0] ? Object.keys(seg(tokens[0].split('.')[1])) : null,
    distinctAssertions: new Set(tokens).size,        // 1 = the same assertion is reused by every iteration (the 9-minute rule)
    distinctJti: new Set(tokens.map((t) => seg(t.split('.')[1]).jti)).size,
  };
}

// DPoP
{
  const { summary, wire } = run(DPOP, 'dpop', opt.har ? ['--har=' + path.resolve(opt.har)] : []);
  const proofs = wire.filter((r) => r.dpop);
  const jtis = wire.map((r) => (r.headers.find((h) => h[0].toLowerCase() === 'dpop') || [])[1]).filter(Boolean).map((p) => seg(p.split('.')[1]).jti);
  result.dpop = {
    engineExit: summary.mdrvExit, iterationsDone: summary.iterationsDone, requests: summary.requests,
    engineErrors: summary.errors.length, compileError: summary.compile,
    proofsSent: proofs.length,
    proofsBad: proofs.filter((r) => r.dpop.error || !r.dpop.sig || !r.dpop.htm || !r.dpop.htu || !r.dpop.athOk).length,
    distinctJti: new Set(jtis).size,
    distinctKeys: new Set(proofs.map((r) => r.dpop.jkt)).size,   // 1 = one key for the whole Vuser; as many as iterations = a new key every iteration
    withAth: proofs.filter((r) => r.dpop.ath).length,
  };
}
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
const ok = result.jwt.assertionsSent > 0 && result.jwt.assertionsVerified === result.jwt.assertionsSent && result.dpop.proofsSent > 0 && result.dpop.proofsBad === 0
  && !result.jwt.compileError && !result.dpop.compileError;
process.exit(ok ? 0 : 1);

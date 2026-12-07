/* lre-utils.js  —  DPoP (ES256) + JWT (PS256) for VuGen Web HTTP/HTML
 * BigInteger and EC math embedded from jsrsasign (Tom Wu / Kenji Urushima).
 * No external dependencies required. Load via SOURCES File=lre-utils.js
 * Every web_js_run Code= must call initDpopKey() before generateDpopProof().
 */

/* BigInteger core */
var dbits;

function BigInteger(e, d, f) {
  if (e != null) {
    if ("number" == typeof e) {
      this.fromNumber(e, d, f);
    } else {
      if (d == null && "string" != typeof e) {
        this.fromString(e, 256);
      } else {
        this.fromString(e, d);
      }
    }
  }
}

function nbi() {
  return new BigInteger(null);
}

function am3(f, q, r, e, o, a) {
  var k = q & 16383,
    p = q >> 14;
  while (--a >= 0) {
    var d = this[f] & 16383;
    var g = this[f++] >> 14;
    var b = p * d + g * k;
    d = k * d + ((b & 16383) << 14) + r[e] + o;
    o = (d >> 28) + (b >> 14) + p * g;
    r[e++] = d & 268435455;
  }
  return o;
}
BigInteger.prototype.am = am3;
dbits = 28;
BigInteger.prototype.DB = dbits;
BigInteger.prototype.DM = (1 << dbits) - 1;
BigInteger.prototype.DV = 1 << dbits;
var BI_FP = 52;
BigInteger.prototype.FV = Math.pow(2, BI_FP);
BigInteger.prototype.F1 = BI_FP - dbits;
BigInteger.prototype.F2 = 2 * dbits - BI_FP;

var BI_RC = new Array();
var rr, vv;
rr = "0".charCodeAt(0);
for (vv = 0; vv <= 9; ++vv) {
  BI_RC[rr++] = vv;
}
rr = "a".charCodeAt(0);
for (vv = 10; vv < 36; ++vv) {
  BI_RC[rr++] = vv;
}
rr = "A".charCodeAt(0);
for (vv = 10; vv < 36; ++vv) {
  BI_RC[rr++] = vv;
}

function intAt(b, a) {
  var d = BI_RC[b.charCodeAt(a)];
  return d == null ? -1 : d;
}
function bnpCopyTo(b) {
  for (var a = this.t - 1; a >= 0; --a) {
    b[a] = this[a];
  }
  b.t = this.t;
  b.s = this.s;
}
function bnpFromInt(a) {
  this.t = 1;
  this.s = a < 0 ? -1 : 0;
  if (a > 0) {
    this[0] = a;
  } else {
    if (a < -1) {
      this[0] = a + this.DV;
    } else {
      this.t = 0;
    }
  }
}
function nbv(a) {
  var b = nbi();
  b.fromInt(a);
  return b;
}
function bnpFromString(h, c) {
  var e;
  if (c == 16) {
    e = 4;
  } else {
    if (c == 8) {
      e = 3;
    } else {
      if (c == 256) {
        e = 8;
      } else {
        if (c == 2) {
          e = 1;
        } else {
          if (c == 32) {
            e = 5;
          } else {
            if (c == 4) {
              e = 2;
            } else {
              this.fromRadix(h, c);
              return;
            }
          }
        }
      }
    }
  }
  this.t = 0;
  this.s = 0;
  var g = h.length,
    d = false,
    f = 0;
  while (--g >= 0) {
    var a = e == 8 ? h[g] & 255 : intAt(h, g);
    if (a < 0) {
      if (h.charAt(g) == "-") {
        d = true;
      }
      continue;
    }
    d = false;
    if (f == 0) {
      this[this.t++] = a;
    } else {
      if (f + e > this.DB) {
        this[this.t - 1] |= (a & ((1 << (this.DB - f)) - 1)) << f;
        this[this.t++] = a >> (this.DB - f);
      } else {
        this[this.t - 1] |= a << f;
      }
    }
    f += e;
    if (f >= this.DB) {
      f -= this.DB;
    }
  }
  if (e == 8 && (h[0] & 128) != 0) {
    this.s = -1;
    if (f > 0) {
      this[this.t - 1] |= ((1 << (this.DB - f)) - 1) << f;
    }
  }
  this.clamp();
  if (d) {
    BigInteger.ZERO.subTo(this, this);
  }
}
function bnpClamp() {
  var a = this.s & this.DM;
  while (this.t > 0 && this[this.t - 1] == a) {
    --this.t;
  }
}

function bnNegate() {
  var a = nbi();
  BigInteger.ZERO.subTo(this, a);
  return a;
}
function bnAbs() {
  return this.s < 0 ? this.negate() : this;
}
function bnCompareTo(b) {
  var d = this.s - b.s;
  if (d != 0) {
    return d;
  }
  var c = this.t;
  d = c - b.t;
  if (d != 0) {
    return this.s < 0 ? -d : d;
  }
  while (--c >= 0) {
    if ((d = this[c] - b[c]) != 0) {
      return d;
    }
  }
  return 0;
}
function nbits(a) {
  var c = 1,
    b;
  if ((b = a >>> 16) != 0) {
    a = b;
    c += 16;
  }
  if ((b = a >> 8) != 0) {
    a = b;
    c += 8;
  }
  if ((b = a >> 4) != 0) {
    a = b;
    c += 4;
  }
  if ((b = a >> 2) != 0) {
    a = b;
    c += 2;
  }
  if ((b = a >> 1) != 0) {
    a = b;
    c += 1;
  }
  return c;
}
function bnBitLength() {
  if (this.t <= 0) {
    return 0;
  }
  return this.DB * (this.t - 1) + nbits(this[this.t - 1] ^ (this.s & this.DM));
}
function bnpDLShiftTo(c, b) {
  var a;
  for (a = this.t - 1; a >= 0; --a) {
    b[a + c] = this[a];
  }
  for (a = c - 1; a >= 0; --a) {
    b[a] = 0;
  }
  b.t = this.t + c;
  b.s = this.s;
}
function bnpDRShiftTo(c, b) {
  for (var a = c; a < this.t; ++a) {
    b[a - c] = this[a];
  }
  b.t = Math.max(this.t - c, 0);
  b.s = this.s;
}
function bnpLShiftTo(j, e) {
  var b = j % this.DB;
  var a = this.DB - b;
  var g = (1 << a) - 1;
  var f = Math.floor(j / this.DB),
    h = (this.s << b) & this.DM,
    d;
  for (d = this.t - 1; d >= 0; --d) {
    e[d + f + 1] = (this[d] >> a) | h;
    h = (this[d] & g) << b;
  }
  for (d = f - 1; d >= 0; --d) {
    e[d] = 0;
  }
  e[f] = h;
  e.t = this.t + f + 1;
  e.s = this.s;
  e.clamp();
}
function bnpRShiftTo(g, d) {
  d.s = this.s;
  var e = Math.floor(g / this.DB);
  if (e >= this.t) {
    d.t = 0;
    return;
  }
  var b = g % this.DB;
  var a = this.DB - b;
  var f = (1 << b) - 1;
  d[0] = this[e] >> b;
  for (var c = e + 1; c < this.t; ++c) {
    d[c - e - 1] |= (this[c] & f) << a;
    d[c - e] = this[c] >> b;
  }
  if (b > 0) {
    d[this.t - e - 1] |= (this.s & f) << a;
  }
  d.t = this.t - e;
  d.clamp();
}
function bnpSubTo(d, f) {
  var e = 0,
    g = 0,
    b = Math.min(d.t, this.t);
  while (e < b) {
    g += this[e] - d[e];
    f[e++] = g & this.DM;
    g >>= this.DB;
  }
  if (d.t < this.t) {
    g -= d.s;
    while (e < this.t) {
      g += this[e];
      f[e++] = g & this.DM;
      g >>= this.DB;
    }
    g += this.s;
  } else {
    g += this.s;
    while (e < d.t) {
      g -= d[e];
      f[e++] = g & this.DM;
      g >>= this.DB;
    }
    g -= d.s;
  }
  f.s = g < 0 ? -1 : 0;
  if (g < -1) {
    f[e++] = this.DV + g;
  } else {
    if (g > 0) {
      f[e++] = g;
    }
  }
  f.t = e;
  f.clamp();
}
function bnpMultiplyTo(c, e) {
  var b = this.abs(),
    f = c.abs();
  var d = b.t;
  e.t = d + f.t;
  while (--d >= 0) {
    e[d] = 0;
  }
  for (d = 0; d < f.t; ++d) {
    e[d + b.t] = b.am(0, f[d], e, d, 0, b.t);
  }
  e.s = 0;
  e.clamp();
  if (this.s != c.s) {
    BigInteger.ZERO.subTo(e, e);
  }
}
function bnpSquareTo(d) {
  var a = this.abs();
  var b = (d.t = 2 * a.t);
  while (--b >= 0) {
    d[b] = 0;
  }
  for (b = 0; b < a.t - 1; ++b) {
    var e = a.am(b, a[b], d, 2 * b, 0, 1);
    if (
      (d[b + a.t] += a.am(b + 1, 2 * a[b], d, 2 * b + 1, e, a.t - b - 1)) >=
      a.DV
    ) {
      d[b + a.t] -= a.DV;
      d[b + a.t + 1] = 1;
    }
  }
  if (d.t > 0) {
    d[d.t - 1] += a.am(b, a[b], d, 2 * b, 0, 1);
  }
  d.s = 0;
  d.clamp();
}
function bnpDivRemTo(n, h, g) {
  var w = n.abs();
  if (w.t <= 0) {
    return;
  }
  var k = this.abs();
  if (k.t < w.t) {
    if (h != null) {
      h.fromInt(0);
    }
    if (g != null) {
      this.copyTo(g);
    }
    return;
  }
  if (g == null) {
    g = nbi();
  }
  var d = nbi(),
    a = this.s,
    l = n.s;
  var v = this.DB - nbits(w[w.t - 1]);
  if (v > 0) {
    w.lShiftTo(v, d);
    k.lShiftTo(v, g);
  } else {
    w.copyTo(d);
    k.copyTo(g);
  }
  var p = d.t;
  var b = d[p - 1];
  if (b == 0) {
    return;
  }
  var o = b * (1 << this.F1) + (p > 1 ? d[p - 2] >> this.F2 : 0);
  var A = this.FV / o,
    z = (1 << this.F1) / o,
    x = 1 << this.F2;
  var u = g.t,
    s = u - p,
    f = h == null ? nbi() : h;
  d.dlShiftTo(s, f);
  if (g.compareTo(f) >= 0) {
    g[g.t++] = 1;
    g.subTo(f, g);
  }
  BigInteger.ONE.dlShiftTo(p, f);
  f.subTo(d, d);
  while (d.t < p) {
    d[d.t++] = 0;
  }
  while (--s >= 0) {
    var c = g[--u] == b ? this.DM : Math.floor(g[u] * A + (g[u - 1] + x) * z);
    if ((g[u] += d.am(0, c, g, s, 0, p)) < c) {
      d.dlShiftTo(s, f);
      g.subTo(f, g);
      while (g[u] < --c) {
        g.subTo(f, g);
      }
    }
  }
  if (h != null) {
    g.drShiftTo(p, h);
    if (a != l) {
      BigInteger.ZERO.subTo(h, h);
    }
  }
  g.t = p;
  g.clamp();
  if (v > 0) {
    g.rShiftTo(v, g);
  }
  if (a < 0) {
    BigInteger.ZERO.subTo(g, g);
  }
}
function bnMod(b) {
  var c = nbi();
  this.abs().divRemTo(b, null, c);
  if (this.s < 0 && c.compareTo(BigInteger.ZERO) > 0) {
    b.subTo(c, c);
  }
  return c;
}
function Classic(a) {
  this.m = a;
}
function cConvert(a) {
  if (a.s < 0 || a.compareTo(this.m) >= 0) {
    return a.mod(this.m);
  } else {
    return a;
  }
}
function cRevert(a) {
  return a;
}
function cReduce(a) {
  a.divRemTo(this.m, null, a);
}
function cMulTo(a, c, b) {
  a.multiplyTo(c, b);
  this.reduce(b);
}
function cSqrTo(a, b) {
  a.squareTo(b);
  this.reduce(b);
}
Classic.prototype.convert = cConvert;
Classic.prototype.revert = cRevert;
Classic.prototype.reduce = cReduce;
Classic.prototype.mulTo = cMulTo;
Classic.prototype.sqrTo = cSqrTo;
function bnpInvDigit() {
  if (this.t < 1) {
    return 0;
  }
  var a = this[0];
  if ((a & 1) == 0) {
    return 0;
  }
  var b = a & 3;
  b = (b * (2 - (a & 15) * b)) & 15;
  b = (b * (2 - (a & 255) * b)) & 255;
  b = (b * (2 - (((a & 65535) * b) & 65535))) & 65535;
  b = (b * (2 - ((a * b) % this.DV))) % this.DV;
  return b > 0 ? this.DV - b : -b;
}
function Montgomery(a) {
  this.m = a;
  this.mp = a.invDigit();
  this.mpl = this.mp & 32767;
  this.mph = this.mp >> 15;
  this.um = (1 << (a.DB - 15)) - 1;
  this.mt2 = 2 * a.t;
}
function montConvert(a) {
  var b = nbi();
  a.abs().dlShiftTo(this.m.t, b);
  b.divRemTo(this.m, null, b);
  if (a.s < 0 && b.compareTo(BigInteger.ZERO) > 0) {
    this.m.subTo(b, b);
  }
  return b;
}
function montRevert(a) {
  var b = nbi();
  a.copyTo(b);
  this.reduce(b);
  return b;
}
function montReduce(a) {
  while (a.t <= this.mt2) {
    a[a.t++] = 0;
  }
  for (var c = 0; c < this.m.t; ++c) {
    var b = a[c] & 32767;
    var d =
      (b * this.mpl +
        (((b * this.mph + (a[c] >> 15) * this.mpl) & this.um) << 15)) &
      a.DM;
    b = c + this.m.t;
    a[b] += this.m.am(0, d, a, c, 0, this.m.t);
    while (a[b] >= a.DV) {
      a[b] -= a.DV;
      a[++b]++;
    }
  }
  a.clamp();
  a.drShiftTo(this.m.t, a);
  if (a.compareTo(this.m) >= 0) {
    a.subTo(this.m, a);
  }
}
function montSqrTo(a, b) {
  a.squareTo(b);
  this.reduce(b);
}
function montMulTo(a, c, b) {
  a.multiplyTo(c, b);
  this.reduce(b);
}
Montgomery.prototype.convert = montConvert;
Montgomery.prototype.revert = montRevert;
Montgomery.prototype.reduce = montReduce;
Montgomery.prototype.mulTo = montMulTo;
Montgomery.prototype.sqrTo = montSqrTo;
function bnpIsEven() {
  return (this.t > 0 ? this[0] & 1 : this.s) == 0;
}

BigInteger.prototype.copyTo = bnpCopyTo;
BigInteger.prototype.fromInt = bnpFromInt;
BigInteger.prototype.fromString = bnpFromString;
BigInteger.prototype.clamp = bnpClamp;
BigInteger.prototype.dlShiftTo = bnpDLShiftTo;
BigInteger.prototype.drShiftTo = bnpDRShiftTo;
BigInteger.prototype.lShiftTo = bnpLShiftTo;
BigInteger.prototype.rShiftTo = bnpRShiftTo;
BigInteger.prototype.subTo = bnpSubTo;
BigInteger.prototype.multiplyTo = bnpMultiplyTo;
BigInteger.prototype.squareTo = bnpSquareTo;
BigInteger.prototype.divRemTo = bnpDivRemTo;
BigInteger.prototype.invDigit = bnpInvDigit;
BigInteger.prototype.isEven = bnpIsEven;

BigInteger.prototype.negate = bnNegate;
BigInteger.prototype.abs = bnAbs;
BigInteger.prototype.compareTo = bnCompareTo;
BigInteger.prototype.bitLength = bnBitLength;
BigInteger.prototype.mod = bnMod;

BigInteger.ZERO = nbv(0);
BigInteger.ONE = nbv(1);

/* BigInteger extended methods */
function bnClone() {
  var a = nbi();
  this.copyTo(a);
  return a;
}

function bnpChunkSize(a) {
  return Math.floor((Math.LN2 * this.DB) / Math.log(a));
}
function bnSigNum() {
  if (this.s < 0) {
    return -1;
  } else {
    if (this.t <= 0 || (this.t == 1 && this[0] <= 0)) {
      return 0;
    } else {
      return 1;
    }
  }
}

function bnpFromRadix(m, h) {
  this.fromInt(0);
  if (h == null) {
    h = 10;
  }
  var f = this.chunkSize(h);
  var g = Math.pow(h, f),
    e = false,
    a = 0,
    l = 0;
  for (var c = 0; c < m.length; ++c) {
    var k = intAt(m, c);
    if (k < 0) {
      if (m.charAt(c) == "-" && this.signum() == 0) {
        e = true;
      }
      continue;
    }
    l = h * l + k;
    if (++a >= f) {
      this.dMultiply(g);
      this.dAddOffset(l, 0);
      a = 0;
      l = 0;
    }
  }
  if (a > 0) {
    this.dMultiply(Math.pow(h, a));
    this.dAddOffset(l, 0);
  }
  if (e) {
    BigInteger.ZERO.subTo(this, this);
  }
}

function bnToByteArray() {
  var b = this.t,
    c = new Array();
  c[0] = this.s;
  var e = this.DB - ((b * this.DB) % 8),
    f,
    a = 0;
  if (b-- > 0) {
    if (e < this.DB && (f = this[b] >> e) != (this.s & this.DM) >> e) {
      c[a++] = f | (this.s << (this.DB - e));
    }
    while (b >= 0) {
      if (e < 8) {
        f = (this[b] & ((1 << e) - 1)) << (8 - e);
        f |= this[--b] >> (e += this.DB - 8);
      } else {
        f = (this[b] >> (e -= 8)) & 255;
        if (e <= 0) {
          e += this.DB;
          --b;
        }
      }
      if ((f & 128) != 0) {
        f |= -256;
      }
      if (a == 0 && (this.s & 128) != (f & 128)) {
        ++a;
      }
      if (a > 0 || f != this.s) {
        c[a++] = f;
      }
    }
  }
  return c;
}
function bnEquals(b) {
  return this.compareTo(b) == 0;
}

function bnShiftLeft(b) {
  var a = nbi();
  if (b < 0) {
    this.rShiftTo(-b, a);
  } else {
    this.lShiftTo(b, a);
  }
  return a;
}
function bnShiftRight(b) {
  var a = nbi();
  if (b < 0) {
    this.lShiftTo(-b, a);
  } else {
    this.rShiftTo(b, a);
  }
  return a;
}

function bnTestBit(b) {
  var a = Math.floor(b / this.DB);
  if (a >= this.t) {
    return this.s != 0;
  }
  return (this[a] & (1 << (b % this.DB))) != 0;
}

function bnpAddTo(d, f) {
  var e = 0,
    g = 0,
    b = Math.min(d.t, this.t);
  while (e < b) {
    g += this[e] + d[e];
    f[e++] = g & this.DM;
    g >>= this.DB;
  }
  if (d.t < this.t) {
    g += d.s;
    while (e < this.t) {
      g += this[e];
      f[e++] = g & this.DM;
      g >>= this.DB;
    }
    g += this.s;
  } else {
    g += this.s;
    while (e < d.t) {
      g += d[e];
      f[e++] = g & this.DM;
      g >>= this.DB;
    }
    g += d.s;
  }
  f.s = g < 0 ? -1 : 0;
  if (g > 0) {
    f[e++] = g;
  } else {
    if (g < -1) {
      f[e++] = this.DV + g;
    }
  }
  f.t = e;
  f.clamp();
}
function bnAdd(b) {
  var c = nbi();
  this.addTo(b, c);
  return c;
}
function bnSubtract(b) {
  var c = nbi();
  this.subTo(b, c);
  return c;
}
function bnMultiply(b) {
  var c = nbi();
  this.multiplyTo(b, c);
  return c;
}
function bnSquare() {
  var a = nbi();
  this.squareTo(a);
  return a;
}

function bnpDMultiply(a) {
  this[this.t] = this.am(0, a - 1, this, 0, 0, this.t);
  ++this.t;
  this.clamp();
}
function bnpDAddOffset(b, a) {
  if (b == 0) {
    return;
  }
  while (this.t <= a) {
    this[this.t++] = 0;
  }
  this[a] += b;
  while (this[a] >= this.DV) {
    this[a] -= this.DV;
    if (++a >= this.t) {
      this[this.t++] = 0;
    }
    ++this[a];
  }
}

function bnModPow(q, f) {
  var o = q.bitLength(),
    h,
    b = nbv(1),
    v;
  if (o <= 0) {
    return b;
  } else {
    if (o < 18) {
      h = 1;
    } else {
      if (o < 48) {
        h = 3;
      } else {
        if (o < 144) {
          h = 4;
        } else {
          if (o < 768) {
            h = 5;
          } else {
            h = 6;
          }
        }
      }
    }
  }
  if (o < 8) {
    v = new Classic(f);
  } else {
    if (f.isEven()) {
      throw new Error("modPow: the modulus is even, so this is not a key");
    } else {
      v = new Montgomery(f);
    }
  }
  var p = new Array(),
    d = 3,
    s = h - 1,
    a = (1 << h) - 1;
  p[1] = v.convert(this);
  if (h > 1) {
    var A = nbi();
    v.sqrTo(p[1], A);
    while (d <= a) {
      p[d] = nbi();
      v.mulTo(A, p[d - 2], p[d]);
      d += 2;
    }
  }
  var l = q.t - 1,
    x,
    u = true,
    c = nbi(),
    y;
  o = nbits(q[l]) - 1;
  while (l >= 0) {
    if (o >= s) {
      x = (q[l] >> (o - s)) & a;
    } else {
      x = (q[l] & ((1 << (o + 1)) - 1)) << (s - o);
      if (l > 0) {
        x |= q[l - 1] >> (this.DB + o - s);
      }
    }
    d = h;
    while ((x & 1) == 0) {
      x >>= 1;
      --d;
    }
    if ((o -= d) < 0) {
      o += this.DB;
      --l;
    }
    if (u) {
      p[x].copyTo(b);
      u = false;
    } else {
      while (d > 1) {
        v.sqrTo(b, c);
        v.sqrTo(c, b);
        d -= 2;
      }
      if (d > 0) {
        v.sqrTo(b, c);
      } else {
        y = b;
        b = c;
        c = y;
      }
      v.mulTo(c, p[x], b);
    }
    while (l >= 0 && (q[l] & (1 << o)) == 0) {
      v.sqrTo(b, c);
      y = b;
      b = c;
      c = y;
      if (--o < 0) {
        o = this.DB - 1;
        --l;
      }
    }
  }
  return v.revert(b);
}

function bnModInverse(f) {
  var j = f.isEven();
  if ((this.isEven() && j) || f.signum() == 0) {
    return BigInteger.ZERO;
  }
  var i = f.clone(),
    h = this.clone();
  var g = nbv(1),
    e = nbv(0),
    l = nbv(0),
    k = nbv(1);
  while (i.signum() != 0) {
    while (i.isEven()) {
      i.rShiftTo(1, i);
      if (j) {
        if (!g.isEven() || !e.isEven()) {
          g.addTo(this, g);
          e.subTo(f, e);
        }
        g.rShiftTo(1, g);
      } else {
        if (!e.isEven()) {
          e.subTo(f, e);
        }
      }
      e.rShiftTo(1, e);
    }
    while (h.isEven()) {
      h.rShiftTo(1, h);
      if (j) {
        if (!l.isEven() || !k.isEven()) {
          l.addTo(this, l);
          k.subTo(f, k);
        }
        l.rShiftTo(1, l);
      } else {
        if (!k.isEven()) {
          k.subTo(f, k);
        }
      }
      k.rShiftTo(1, k);
    }
    if (i.compareTo(h) >= 0) {
      i.subTo(h, i);
      if (j) {
        g.subTo(l, g);
      }
      e.subTo(k, e);
    } else {
      h.subTo(i, h);
      if (j) {
        l.subTo(g, l);
      }
      k.subTo(e, k);
    }
  }
  if (h.compareTo(BigInteger.ONE) != 0) {
    return BigInteger.ZERO;
  }
  if (k.compareTo(f) >= 0) {
    return k.subtract(f);
  }
  if (k.signum() < 0) {
    k.addTo(f, k);
  } else {
    return k;
  }
  if (k.signum() < 0) {
    return k.add(f);
  } else {
    return k;
  }
}

BigInteger.prototype.chunkSize = bnpChunkSize;

BigInteger.prototype.fromRadix = bnpFromRadix;

BigInteger.prototype.addTo = bnpAddTo;
BigInteger.prototype.dMultiply = bnpDMultiply;
BigInteger.prototype.dAddOffset = bnpDAddOffset;

BigInteger.prototype.clone = bnClone;

BigInteger.prototype.signum = bnSigNum;
BigInteger.prototype.toByteArray = bnToByteArray;
BigInteger.prototype.equals = bnEquals;

BigInteger.prototype.shiftLeft = bnShiftLeft;
BigInteger.prototype.shiftRight = bnShiftRight;

BigInteger.prototype.testBit = bnTestBit;

BigInteger.prototype.add = bnAdd;
BigInteger.prototype.subtract = bnSubtract;
BigInteger.prototype.multiply = bnMultiply;

BigInteger.prototype.modPow = bnModPow;
BigInteger.prototype.modInverse = bnModInverse;

BigInteger.prototype.square = bnSquare;

/* EC field / point / curve */
function ECFieldElementFp(b, a) {
  this.x = a;
  this.q = b;
}
function feFpEquals(a) {
  if (a == this) {
    return true;
  }
  return this.q.equals(a.q) && this.x.equals(a.x);
}
function feFpToBigInteger() {
  return this.x;
}
function feFpNegate() {
  return new ECFieldElementFp(this.q, this.x.negate().mod(this.q));
}
function feFpAdd(a) {
  return new ECFieldElementFp(this.q, this.x.add(a.toBigInteger()).mod(this.q));
}
function feFpSubtract(a) {
  return new ECFieldElementFp(
    this.q,
    this.x.subtract(a.toBigInteger()).mod(this.q)
  );
}
function feFpMultiply(a) {
  return new ECFieldElementFp(
    this.q,
    this.x.multiply(a.toBigInteger()).mod(this.q)
  );
}
function feFpSquare() {
  return new ECFieldElementFp(this.q, this.x.square().mod(this.q));
}
function feFpDivide(a) {
  return new ECFieldElementFp(
    this.q,
    this.x.multiply(a.toBigInteger().modInverse(this.q)).mod(this.q)
  );
}
ECFieldElementFp.prototype.equals = feFpEquals;
ECFieldElementFp.prototype.toBigInteger = feFpToBigInteger;
ECFieldElementFp.prototype.negate = feFpNegate;
ECFieldElementFp.prototype.add = feFpAdd;
ECFieldElementFp.prototype.subtract = feFpSubtract;
ECFieldElementFp.prototype.multiply = feFpMultiply;
ECFieldElementFp.prototype.square = feFpSquare;
ECFieldElementFp.prototype.divide = feFpDivide;

function ECPointFp(c, a, d, b) {
  this.curve = c;
  this.x = a;
  this.y = d;
  if (b == null) {
    this.z = BigInteger.ONE;
  } else {
    this.z = b;
  }
  this.zinv = null;
}
function pointFpGetX() {
  if (this.zinv == null) {
    this.zinv = this.z.modInverse(this.curve.q);
  }
  return this.curve.fromBigInteger(
    this.x.toBigInteger().multiply(this.zinv).mod(this.curve.q)
  );
}
function pointFpGetY() {
  if (this.zinv == null) {
    this.zinv = this.z.modInverse(this.curve.q);
  }
  return this.curve.fromBigInteger(
    this.y.toBigInteger().multiply(this.zinv).mod(this.curve.q)
  );
}

function pointFpIsInfinity() {
  if (this.x == null && this.y == null) {
    return true;
  }
  return (
    this.z.equals(BigInteger.ZERO) &&
    !this.y.toBigInteger().equals(BigInteger.ZERO)
  );
}
function pointFpNegate() {
  return new ECPointFp(this.curve, this.x, this.y.negate(), this.z);
}
function pointFpAdd(l) {
  if (this.isInfinity()) {
    return l;
  }
  if (l.isInfinity()) {
    return this;
  }
  var p = l.y
    .toBigInteger()
    .multiply(this.z)
    .subtract(this.y.toBigInteger().multiply(l.z))
    .mod(this.curve.q);
  var o = l.x
    .toBigInteger()
    .multiply(this.z)
    .subtract(this.x.toBigInteger().multiply(l.z))
    .mod(this.curve.q);
  if (BigInteger.ZERO.equals(o)) {
    if (BigInteger.ZERO.equals(p)) {
      return this.twice();
    }
    return this.curve.getInfinity();
  }
  var j = new BigInteger("3");
  var e = this.x.toBigInteger();
  var n = this.y.toBigInteger();
  var c = l.x.toBigInteger();
  var k = l.y.toBigInteger();
  var m = o.square();
  var i = m.multiply(o);
  var d = e.multiply(m);
  var g = p.square().multiply(this.z);
  var a = g
    .subtract(d.shiftLeft(1))
    .multiply(l.z)
    .subtract(i)
    .multiply(o)
    .mod(this.curve.q);
  var h = d
    .multiply(j)
    .multiply(p)
    .subtract(n.multiply(i))
    .subtract(g.multiply(p))
    .multiply(l.z)
    .add(p.multiply(i))
    .mod(this.curve.q);
  var f = i.multiply(this.z).multiply(l.z).mod(this.curve.q);
  return new ECPointFp(
    this.curve,
    this.curve.fromBigInteger(a),
    this.curve.fromBigInteger(h),
    f
  );
}
function pointFpTwice() {
  if (this.isInfinity()) {
    return this;
  }
  if (this.y.toBigInteger().signum() == 0) {
    return this.curve.getInfinity();
  }
  var g = new BigInteger("3");
  var c = this.x.toBigInteger();
  var h = this.y.toBigInteger();
  var e = h.multiply(this.z);
  var j = e.multiply(h).mod(this.curve.q);
  var i = this.curve.a.toBigInteger();
  var k = c.square().multiply(g);
  if (!BigInteger.ZERO.equals(i)) {
    k = k.add(this.z.square().multiply(i));
  }
  k = k.mod(this.curve.q);
  var b = k
    .square()
    .subtract(c.shiftLeft(3).multiply(j))
    .shiftLeft(1)
    .multiply(e)
    .mod(this.curve.q);
  var f = k
    .multiply(g)
    .multiply(c)
    .subtract(j.shiftLeft(1))
    .shiftLeft(2)
    .multiply(j)
    .subtract(k.square().multiply(k))
    .mod(this.curve.q);
  var d = e.square().multiply(e).shiftLeft(3).mod(this.curve.q);
  return new ECPointFp(
    this.curve,
    this.curve.fromBigInteger(b),
    this.curve.fromBigInteger(f),
    d
  );
}

ECPointFp.prototype.getX = pointFpGetX;
ECPointFp.prototype.getY = pointFpGetY;

ECPointFp.prototype.isInfinity = pointFpIsInfinity;
ECPointFp.prototype.negate = pointFpNegate;
ECPointFp.prototype.add = pointFpAdd;
ECPointFp.prototype.twice = pointFpTwice;

function ECCurveFp(e, d, c) {
  this.q = e;
  this.a = this.fromBigInteger(d);
  this.b = this.fromBigInteger(c);
  this.infinity = new ECPointFp(this, null, null);
}

function curveFpGetInfinity() {
  return this.infinity;
}
function curveFpFromBigInteger(a) {
  return new ECFieldElementFp(this.q, a);
}

ECCurveFp.prototype.getInfinity = curveFpGetInfinity;
ECCurveFp.prototype.fromBigInteger = curveFpFromBigInteger;

ECPointFp.prototype.add2D = function (c) {
  if (this.isInfinity()) {
    return c;
  }
  if (c.isInfinity()) {
    return this;
  }
  if (this.x.equals(c.x)) {
    if (this.y.equals(c.y)) {
      return this.twice();
    }
    return this.curve.getInfinity();
  }
  var g = c.x.subtract(this.x);
  var e = c.y.subtract(this.y);
  var a = e.divide(g);
  var d = a.square().subtract(this.x).subtract(c.x);
  var f = a.multiply(this.x.subtract(d)).subtract(this.y);
  return new ECPointFp(this.curve, d, f);
};
ECPointFp.prototype.twice2D = function () {
  if (this.isInfinity()) {
    return this;
  }
  if (this.y.toBigInteger().signum() == 0) {
    return this.curve.getInfinity();
  }
  var b = this.curve.fromBigInteger(BigInteger.valueOf(2));
  var e = this.curve.fromBigInteger(BigInteger.valueOf(3));
  var a = this.x
    .square()
    .multiply(e)
    .add(this.curve.a)
    .divide(this.y.multiply(b));
  var c = a.square().subtract(this.x.multiply(b));
  var d = a.multiply(this.x.subtract(c)).subtract(this.y);
  return new ECPointFp(this.curve, c, d);
};

/* =========================================================
   SHA-256  (FIPS 180-4)
   ========================================================= */
var _sha256K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];
function _sha256(data) {
  var H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19
  ];
  var msg = [];
  for (var i = 0; i < data.length; i++) msg.push(data[i] & 0xff);
  var origLen = msg.length;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  /* 8-byte big-endian bit-length */
  var bHigh = Math.floor(origLen / 0x20000000) >>> 0;
  var bLow = (origLen * 8) >>> 0;
  msg.push(
    (bHigh >>> 24) & 0xff,
    (bHigh >>> 16) & 0xff,
    (bHigh >>> 8) & 0xff,
    bHigh & 0xff,
    (bLow >>> 24) & 0xff,
    (bLow >>> 16) & 0xff,
    (bLow >>> 8) & 0xff,
    bLow & 0xff
  );
  function rotr(x, n) {
    return ((x >>> n) | (x << (32 - n))) >>> 0;
  }
  for (var block = 0; block < msg.length; block += 64) {
    var W = [];
    for (var t = 0; t < 16; t++)
      W[t] =
        (msg[block + t * 4] << 24) |
        (msg[block + t * 4 + 1] << 16) |
        (msg[block + t * 4 + 2] << 8) |
        msg[block + t * 4 + 3];
    for (var t = 16; t < 64; t++) {
      var s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      var s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    var a = H[0],
      b = H[1],
      c = H[2],
      d = H[3],
      e = H[4],
      f = H[5],
      g = H[6],
      h = H[7];
    for (var t = 0; t < 64; t++) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var ch = (e & f) ^ (~e & g);
      var temp1 = (h + S1 + ch + _sha256K[t] + W[t]) >>> 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  var out = [];
  for (var i = 0; i < 8; i++) {
    out.push(
      (H[i] >>> 24) & 0xff,
      (H[i] >>> 16) & 0xff,
      (H[i] >>> 8) & 0xff,
      H[i] & 0xff
    );
  }
  return out;
}

/* =========================================================
   HMAC-SHA256
   ========================================================= */
function _hmacSha256(keyBytes, dataBytes) {
  var k = keyBytes.slice();
  if (k.length > 64) {
    k = _sha256(k);
  }
  while (k.length < 64) k.push(0);
  var ipad = [],
    opad = [];
  for (var i = 0; i < 64; i++) {
    ipad.push(k[i] ^ 0x36);
    opad.push(k[i] ^ 0x5c);
  }
  return _sha256(opad.concat(_sha256(ipad.concat(dataBytes))));
}

/* =========================================================
   Base64 / Base64url
   ========================================================= */
var _B64CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function _b64Encode(bytes) {
  var s = "",
    i = 0,
    n = bytes.length;
  while (i < n) {
    var b0 = bytes[i++] & 0xff;
    var b1 = i < n ? bytes[i++] & 0xff : -1;
    var b2 = i < n ? bytes[i++] & 0xff : -1;
    s += _B64CHARS[b0 >> 2];
    s += _B64CHARS[((b0 & 3) << 4) | (b1 >= 0 ? b1 >> 4 : 0)];
    s += b1 >= 0 ? _B64CHARS[((b1 & 0xf) << 2) | (b2 >= 0 ? b2 >> 6 : 0)] : "=";
    s += b2 >= 0 ? _B64CHARS[b2 & 0x3f] : "=";
  }
  return s;
}
function _b64uEncode(bytes) {
  return _b64Encode(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}
function _b64uDecode(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  s = s.replace(/[^A-Za-z0-9+\/=]/g, "");
  var lookup = {},
    i;
  for (i = 0; i < 64; i++) lookup[_B64CHARS[i]] = i;
  var out = [];
  for (i = 0; i < s.length; i += 4) {
    var c0 = lookup[s[i]],
      c1 = lookup[s[i + 1]],
      c2 = lookup[s[i + 2]],
      c3 = lookup[s[i + 3]];
    out.push((c0 << 2) | (c1 >> 4));
    if (s[i + 2] !== "=") out.push(((c1 & 0xf) << 4) | (c2 >> 2));
    if (s[i + 3] !== "=") out.push(((c2 & 3) << 6) | c3);
  }
  return out;
}
function _bytesToHex(bytes) {
  var h = "";
  for (var i = 0; i < bytes.length; i++)
    h += ("0" + (bytes[i] & 0xff).toString(16)).slice(-2);
  return h;
}

/* true when the characters of s (each 0 to 255, one for each byte) are well-formed UTF-8 */
function _isUtf8Bytes(s) {
  var i = 0,
    n = s.length,
    c,
    c1,
    extra,
    k;
  while (i < n) {
    c = s.charCodeAt(i++);
    if (c < 0x80) continue;
    if (c >= 0xc2 && c <= 0xdf) extra = 1;
    else if (c >= 0xe0 && c <= 0xef) extra = 2;
    else if (c >= 0xf0 && c <= 0xf4) extra = 3;
    else return false;
    if (i + extra > n) return false;
    c1 = s.charCodeAt(i);
    if (c === 0xe0 && c1 < 0xa0) return false; /* too long a form */
    if (c === 0xed && c1 > 0x9f) return false; /* a surrogate */
    if (c === 0xf0 && c1 < 0x90) return false; /* too long a form */
    if (c === 0xf4 && c1 > 0x8f) return false; /* above U+10FFFF */
    for (k = 0; k < extra; k++) {
      c1 = s.charCodeAt(i + k);
      if (c1 < 0x80 || c1 > 0xbf) return false;
    }
    i += extra;
  }
  return true;
}

/* Text to UTF-8 bytes. VuGen's engine hands the script's text over as one character for each byte (the script's encoding is
   ANSI), so UTF-8 text from a parameter or from the C source is ALREADY bytes: a string of characters 0 to 255 that is
   well-formed UTF-8 is kept as it is (it was encoded twice before: "u-umlaut" came out as C3 83 C2 BC). Any other string is
   encoded here: a surrogate pair is one 4-byte character, a surrogate with no partner is U+FFFD. */
function _strToBytes(s) {
  var b = [],
    wide = false,
    high = false,
    i,
    c,
    d;
  for (i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    if (c > 255) {
      wide = true;
      break;
    }
    if (c > 127) high = true;
  }
  if (high && !wide && _isUtf8Bytes(s)) {
    for (i = 0; i < s.length; i++) b.push(s.charCodeAt(i));
    return b;
  }
  for (i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 128) {
      b.push(c);
    } else if (c < 2048) {
      b.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c < 65536) {
      b.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      b.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return b;
}
function _b64uJson(obj) {
  return _b64uEncode(_strToBytes(JSON.stringify(obj)));
}

/* =========================================================
   UUID v4
   ========================================================= */
function _uuidv4() {
  var b = [];
  for (var i = 0; i < 16; i++) b.push(Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  var h = _bytesToHex(b);
  return (
    h.substr(0, 8) +
    "-" +
    h.substr(8, 4) +
    "-" +
    h.substr(12, 4) +
    "-" +
    h.substr(16, 4) +
    "-" +
    h.substr(20)
  );
}

/* =========================================================
   HTML entity decode  (for PEM keys with &amp; etc.)
   ========================================================= */
function _decodeHtmlEntities(s) {
  if (!s) return s;
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, function (_, n) {
      return String.fromCharCode(parseInt(n, 10));
    })
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, n) {
      return String.fromCharCode(parseInt(n, 16));
    });
}

/* =========================================================
   BigInteger helpers for EC
   ========================================================= */
BigInteger.valueOf = function (a) {
  return nbv(a);
};
BigInteger.prototype.toByteArrayUnsigned = function () {
  var a = this.toByteArray();
  while (a.length > 1 && a[0] === 0) a.shift();
  return a;
};

/* =========================================================
   Fix multiply2D: original calls projective twice() then affine add2D  (bug).
   Override to use twice2D throughout so all operations stay affine.
   ========================================================= */
ECPointFp.prototype.multiply2D = function (b) {
  if (this.isInfinity()) return this;
  if (b.signum() == 0) return this.curve.getInfinity();
  var g = b;
  var f = g.multiply(new BigInteger("3"));
  var l = this.negate();
  var d = this;
  for (var c = f.bitLength() - 2; c > 0; --c) {
    d = d.twice2D();
    var a = f.testBit(c);
    var j = g.testBit(c);
    if (a != j) {
      d = d.add2D(a ? this : l);
    }
  }
  return d;
};

/* =========================================================
   P-256 curve constants (lazy-init)
   ========================================================= */
var _p256 = null;
function _getP256() {
  if (_p256) return _p256;
  var p = new BigInteger(
    "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
    16
  );
  var a = new BigInteger(
    "ffffffff00000001000000000000000000000000fffffffffffffffffffffffc",
    16
  );
  var b = new BigInteger(
    "5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
    16
  );
  var n = new BigInteger(
    "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
    16
  );
  var Gx = new BigInteger(
    "6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296",
    16
  );
  var Gy = new BigInteger(
    "4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
    16
  );
  var curve = new ECCurveFp(p, a, b);
  var G = new ECPointFp(
    curve,
    curve.fromBigInteger(Gx),
    curve.fromBigInteger(Gy)
  );
  _p256 = { curve: curve, G: G, n: n, hLen: 32 };
  return _p256;
}

/* =========================================================
   Fixed-base table for k*G (every DPoP key and every ECDSA signature)
   A comb of 6 rows and 43 columns: entry m (1 to 63) is the sum of 2^(43*j) * G over the bits j set in m, as the
   32 bytes of x then the 32 bytes of y in base64 without padding (86 characters). k*G then takes 43 doublings and at most 43 additions instead of about 256
   doublings with a modular inversion at every step: 70 to 85 ms instead of 650 to 720 ms in VuGen's engine.
   The table comes from scripts/lre-comb-table.js (made with Node's own crypto); `node scripts/lre-comb-table.js --check`
   and tests/unit/lreUtilsEcdsaTable.test.js prove it. An entry is turned into a point only when it is first needed.
   A scalar with more than 258 bits, or any failure in this path, uses the old multiply2D.
   ========================================================= */
var _COMB_ROWS = 6;
var _COMB_COLS = 43;
var _COMB_B64 = [
  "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"
];
var _combCache = {};
/* base64 text to bytes (the table entries: 86 characters, 64 bytes) */
function _combBytes(s) {
  var out = [],
    acc = 0,
    bits = 0,
    i;
  for (i = 0; i < s.length; i++) {
    acc = (acc << 6) | _B64CHARS.indexOf(s.charAt(i));
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 255);
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}
function _combPoint(m) {
  var pt = _combCache[m];
  if (pt) return pt;
  var b = _combBytes(_COMB_B64[m - 1]);
  var c = _getP256().curve;
  pt = new ECPointFp(
    c,
    c.fromBigInteger(_ubiFromBytes(b.slice(0, 32))),
    c.fromBigInteger(_ubiFromBytes(b.slice(32)))
  );
  _combCache[m] = pt;
  return pt;
}
function _mulG(k) {
  if (_COMB_B64 && k.signum() >= 0 && k.bitLength() <= _COMB_ROWS * _COMB_COLS) {
    try {
      var R = null;
      for (var i = _COMB_COLS - 1; i >= 0; i--) {
        if (R) R = R.twice();
        var m = 0;
        for (var j = 0; j < _COMB_ROWS; j++) {
          if (k.testBit(j * _COMB_COLS + i)) m |= 1 << j;
        }
        if (m) R = R ? R.add(_combPoint(m)) : _combPoint(m);
      }
      return R ? R : _getP256().curve.getInfinity();
    } catch (ignored) {
      /* fall through to the generic multiplication */
    }
  }
  return _getP256().G.multiply2D(k);
}

/* helper: unsigned byte array → positive BigInteger (prepend 0x00 if MSB set) */
function _ubiFromBytes(bytes) {
  var arr = bytes.slice();
  if (arr.length === 0 || arr[0] >= 0x80) arr.unshift(0);
  return new BigInteger(arr, 256);
}

/* =========================================================
   RFC 6979 deterministic k  (for ECDSA)
   ========================================================= */
function _rfc6979k(privBytes, hashBytes, n) {
  var blen = 32;
  var V = [];
  for (var i = 0; i < blen; i++) V.push(0x01);
  var K = [];
  for (var i = 0; i < blen; i++) K.push(0x00);
  var xBytes = privBytes.slice();
  while (xBytes.length < blen) xBytes.unshift(0);
  xBytes = xBytes.slice(-blen);
  /* step d */
  K = _hmacSha256(K, V.concat([0x00]).concat(xBytes).concat(hashBytes));
  V = _hmacSha256(K, V);
  /* step f */
  K = _hmacSha256(K, V.concat([0x01]).concat(xBytes).concat(hashBytes));
  V = _hmacSha256(K, V);
  for (;;) {
    V = _hmacSha256(K, V);
    var T = V.slice();
    var k = _ubiFromBytes(T);
    if (k.compareTo(BigInteger.ONE) >= 0 && k.compareTo(n) < 0) return k;
    K = _hmacSha256(K, V.concat([0x00]));
    V = _hmacSha256(K, V);
  }
}

/* =========================================================
   ECDSA ES256  (P-256 + SHA-256)
   ========================================================= */
function _ecdsaSign(privBytes, msgBytes) {
  var p256 = _getP256();
  var n = p256.n;
  var hash = _sha256(msgBytes);
  var d = _ubiFromBytes(privBytes.slice());
  var k = _rfc6979k(privBytes, hash, n);
  /* R = k*G */
  var R = _mulG(k);
  var r = R.getX().toBigInteger().mod(n);
  /* s = k^-1 * (h + r*d) mod n */
  var h = _ubiFromBytes(hash.slice());
  var kinv = k.modInverse(n);
  var s = kinv.multiply(h.add(r.multiply(d))).mod(n);
  /* low-S normalisation */
  var halfN = n.shiftRight(1);
  if (s.compareTo(halfN) > 0) s = n.subtract(s);
  /* encode as 32-byte big-endian r || s */
  function pad32(bi) {
    var a = bi.toByteArrayUnsigned();
    while (a.length < 32) a.unshift(0);
    return a.slice(-32);
  }
  return pad32(r).concat(pad32(s));
}

/* =========================================================
   DER encoding helpers
   ========================================================= */

/* =========================================================
   RSA key parser  (DER, PKCS#8 and PKCS#1)
   PKCS#8: SEQUENCE { INTEGER(0), SEQUENCE(algo), OCTET-STRING { PKCS#1 } }
   PKCS#1: SEQUENCE { INTEGER(0), INTEGER(n), INTEGER(e), INTEGER(d), ... }
   Returns {n, e, d, modLen, crt}; crt = {p, q, dp, dq, qi} when the key carries them and they agree with n and d, else null
   ========================================================= */
function _tlvLen(buf, pos) {
  var first = buf[pos];
  if (first < 0x80) return { len: first, nextPos: pos + 1 };
  var nb = first & 0x7f,
    len = 0;
  for (var i = 0; i < nb; i++) len = (len << 8) | buf[pos + 1 + i];
  return { len: len, nextPos: pos + 1 + nb };
}
function _parseRsaKey(der) {
  var pos = 0;
  function skip() {
    var tag = der[pos++];
    var r = _tlvLen(der, pos);
    pos = r.nextPos + r.len;
  }
  function readIntBytes() {
    if (der[pos] !== 0x02)
      throw new Error(
        "RSA parse: expected INTEGER tag at pos " +
          pos +
          " got 0x" +
          der[pos].toString(16)
      );
    pos++;
    var r = _tlvLen(der, pos);
    pos = r.nextPos;
    var bytes = der.slice(pos, pos + r.len);
    pos += r.len;
    return bytes;
  }
  function readBI() {
    return new BigInteger(readIntBytes(), 256);
  }
  /* outer SEQUENCE header */
  if (der[pos++] !== 0x30)
    throw new Error("RSA parse: expected outer SEQUENCE");
  var outerLen = _tlvLen(der, pos);
  pos = outerLen.nextPos;
  /* version INTEGER (0 for both PKCS#1 and PKCS#8) */
  readIntBytes();
  /* detect format: PKCS#8 has algorithmIdentifier SEQUENCE next, PKCS#1 has INTEGER(n) */
  if (der[pos] === 0x30) {
    /* PKCS#8: skip algorithmIdentifier SEQUENCE */
    skip();
    /* OCTET STRING encapsulating PKCS#1 */
    if (der[pos++] !== 0x04)
      throw new Error("RSA parse: expected OCTET STRING");
    var osLen = _tlvLen(der, pos);
    pos = osLen.nextPos;
    /* inner PKCS#1 SEQUENCE */
    if (der[pos++] !== 0x30)
      throw new Error("RSA parse: expected inner SEQUENCE");
    var innerLen = _tlvLen(der, pos);
    pos = innerLen.nextPos;
    /* inner version */
    readIntBytes();
  }
  /* now at: n, e, d, ... */
  var n = readBI();
  var e = readBI();
  var d = readBI();
  /* The prime factors and the CRT values follow in a PKCS#1 key (p, q, dp, dq, qInv). They make the signature about 3.6 times
     faster. They are used only when every one of them agrees with n and d; a key without them, or with ones that do not
     agree (a multi-prime key, a damaged key), simply signs the plain way. */
  var crt = null;
  try {
    var p = readBI(),
      q = readBI(),
      dp = readBI(),
      dq = readBI(),
      qi = readBI();
    if (
      p.signum() > 0 &&
      q.signum() > 0 &&
      p.multiply(q).equals(n) &&
      dp.equals(d.mod(p.subtract(BigInteger.ONE))) &&
      dq.equals(d.mod(q.subtract(BigInteger.ONE))) &&
      qi.multiply(q).mod(p).equals(BigInteger.ONE)
    ) {
      crt = { p: p, q: q, dp: dp, dq: dq, qi: qi };
    }
  } catch (ignored) {
    crt = null;
  }
  return { n: n, e: e, d: d, modLen: Math.ceil(n.bitLength() / 8), crt: crt };
}

/* =========================================================
   RSA private operation: m^d mod n, by CRT when the key has the factors.
   The CRT result is checked (s^e mod n must give m back, a few multiplications
   with the small public exponent); if it does not, or there is no CRT data,
   the plain m^d mod n is used. So a bad value can never be signed.
   ========================================================= */
function _rsaPrivate(m, n, d, crt, e) {
  if (crt && e) {
    try {
      var s1 = m.mod(crt.p).modPow(crt.dp, crt.p);
      var s2 = m.mod(crt.q).modPow(crt.dq, crt.q);
      var h = crt.qi.multiply(s1.subtract(s2)).mod(crt.p);
      var s = s2.add(h.multiply(crt.q));
      if (s.modPow(e, n).equals(m)) return s;
    } catch (ignored) {
      /* any trouble in the CRT way: sign the plain way */
    }
  }
  return m.modPow(d, n);
}

/* =========================================================
   MGF1 with SHA-256
   ========================================================= */
function _mgf1(seed, len) {
  var out = [];
  for (var c = 0; out.length < len; c++) {
    var cnt = [0, 0, 0, (c & 0xff) | (((c >> 8) & 0xff) << 0)];
    /* big-endian 4-byte counter */
    cnt = [(c >>> 24) & 0xff, (c >>> 16) & 0xff, (c >>> 8) & 0xff, c & 0xff];
    out = out.concat(_sha256(seed.concat(cnt)));
  }
  return out.slice(0, len);
}

/* =========================================================
   RSA-PSS Sign  (PS256 = SHA-256 hash, SHA-256 MGF1, saltLen=32)
   ========================================================= */
function _rsaPssSign(msgBytes, n, d, crt, e) {
  var hLen = 32,
    sLen = 32;
  var modBits = n.bitLength();
  var emLen = Math.ceil((modBits - 1) / 8);
  /* PSS encoding */
  var mHash = _sha256(msgBytes);
  var salt = [];
  for (var i = 0; i < sLen; i++) salt.push(Math.floor(Math.random() * 256));
  /* M' = 0x00*8 || mHash || salt */
  var mPrime = [0, 0, 0, 0, 0, 0, 0, 0].concat(mHash).concat(salt);
  var H = _sha256(mPrime);
  /* DB = PS || 0x01 || salt;  PS = emLen - hLen - sLen - 2 zeros */
  var psLen = emLen - hLen - sLen - 2;
  var DB = [];
  for (var i = 0; i < psLen; i++) DB.push(0);
  DB.push(0x01);
  DB = DB.concat(salt);
  var dbMask = _mgf1(H, emLen - hLen - 1);
  var maskedDB = [];
  for (var i = 0; i < DB.length; i++) maskedDB.push(DB[i] ^ dbMask[i]);
  /* zero out top (8*emLen - (modBits-1)) bits of maskedDB[0] */
  var topBits = 8 * emLen - (modBits - 1);
  maskedDB[0] &= 0xff >> topBits;
  var EM = maskedDB.concat(H).concat([0xbc]);
  /* RSA private key operation */
  var m = new BigInteger(EM, 256);
  var s = _rsaPrivate(m, n, d, crt, e);
  /* I2OSP: pad to modLen bytes */
  var sigBytes = s.toByteArray();
  while (sigBytes.length > 0 && sigBytes[0] === 0) sigBytes.shift();
  var modLen = Math.ceil(modBits / 8);
  while (sigBytes.length < modLen) sigBytes.unshift(0);
  return sigBytes;
}

/* =========================================================
   DPoP key state
   ========================================================= */
var _dpopPriv = null; /* byte array, 32 bytes */
var _dpopPubJwk = null; /* {kty,crv,x,y} */

function _generateDpopKeyPair() {
  var p256 = _getP256();
  /* random private key: 32 random bytes, ensure 1 <= d < n */
  var dBytes;
  for (;;) {
    dBytes = [];
    for (var i = 0; i < 32; i++) dBytes.push(Math.floor(Math.random() * 256));
    dBytes[0] &= 0x7f; /* clear high bit to keep < 2^255 */
    var d = new BigInteger(dBytes, 256);
    if (d.compareTo(BigInteger.ONE) >= 0 && d.compareTo(p256.n) < 0) break;
  }
  /* public key Q = d * G */
  var Q = _mulG(new BigInteger(dBytes, 256));
  function pad32(bi) {
    var a = bi.toByteArrayUnsigned();
    while (a.length < 32) a.unshift(0);
    return a.slice(-32);
  }
  var xBytes = pad32(Q.getX().toBigInteger());
  var yBytes = pad32(Q.getY().toBigInteger());
  var jwk = {
    kty: "EC",
    crv: "P-256",
    x: _b64uEncode(xBytes),
    y: _b64uEncode(yBytes)
  };
  _dpopPriv = dBytes;
  _dpopPubJwk = jwk;
  return { priv: dBytes, pub: jwk };
}

/* =========================================================
   initDpopKey  —  call at start of every web_js_run Code=
   jwkParam: base64url-encoded JWK string (optional)
   If omitted or empty, a fresh ephemeral key is generated.
   ========================================================= */
function initDpopKey(jwkParam) {
  try {
    if (jwkParam && jwkParam.length > 0) {
      var jwk = JSON.parse(String(jwkParam));
      if (jwk && jwk.kty === "EC" && jwk.crv === "P-256" && jwk.d) {
        _dpopPriv = _b64uDecode(jwk.d);
        _dpopPubJwk = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
        return "ok:loaded";
      }
    }
    _generateDpopKeyPair();
    return "ok:generated";
  } catch (e) {
    _generateDpopKeyPair();
    return "ok:fallback:" + e.message;
  }
}

/* =========================================================
   generateDpopProof  —  RFC 9449
   htu: target URI  (string)
   htm: HTTP method (string, e.g. "POST")
   accessToken: current bearer access_token (string, optional)
   ========================================================= */
function generateDpopProof(htu, htm, accessToken) {
  if (!_dpopPriv)
    throw new Error("DPoP key not initialised — call initDpopKey() first");
  var header = { typ: "dpop+jwt", alg: "ES256", jwk: _dpopPubJwk };
  var payload = {
    jti: _uuidv4(),
    iat: Math.floor(Date.now() / 1000),
    htu: String(htu),
    htm: String(htm).toUpperCase()
  };
  if (accessToken && accessToken.length > 0) {
    payload.ath = _b64uEncode(_sha256(_strToBytes(String(accessToken))));
  }
  var sigInput = _b64uJson(header) + "." + _b64uJson(payload);
  var sig = _ecdsaSign(_dpopPriv, _strToBytes(sigInput));
  return sigInput + "." + _b64uEncode(sig);
}

/* =========================================================
   generateDpopProofs  —  batch, takes JSON string
   specsJson: '[{"htu":"...","htm":"...","accessToken":"...","paramName":"..."},...]'
   Stores each proof in LR.setParam(paramName, proof)
   ========================================================= */
function generateDpopProofs(specsJson) {
  var specs = JSON.parse(String(specsJson));
  var results = {};
  for (var i = 0; i < specs.length; i++) {
    var s = specs[i];
    var proof = generateDpopProof(s.htu, s.htm, s.accessToken || "");
    if (s.paramName) LR.setParam(s.paramName, proof);
    results[s.paramName || i] = proof;
  }
  return JSON.stringify(results);
}

/* =========================================================
   generatePkce  —  RFC 7636 PKCE code_verifier + code_challenge
   Generates a 43-char base64url code_verifier using Math.random (sufficient
   for load-test isolation; not for production secret material).
   Computes code_challenge = BASE64URL(SHA-256(ASCII(code_verifier))) using
   the built-in _sha256() above — no external crypto dependency.
   Stores both values via LR.setParam so VuGen body/URL substitution works.
   Call once at the start of each Action() iteration before any request.
   ========================================================= */
function generatePkce() {
  var chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  var vBytes = [];
  /* RFC 7636: a code_verifier has 43 to 128 characters; 43 of the 66 unreserved characters is the shortest, with 256 bits or more of choice */
  for (var i = 0; i < 43; i++) vBytes.push(Math.floor(Math.random() * 256));
  var verifier = vBytes
    .map(function (b) {
      return chars[b % chars.length];
    })
    .join("");
  /* SHA-256 of ASCII bytes of verifier string */
  var vAscii = [];
  for (var i = 0; i < verifier.length; i++)
    vAscii.push(verifier.charCodeAt(i) & 0xff);
  var hash = _sha256(vAscii);
  /* Base64url-encode the 32-byte hash (no padding) */
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var b64 = "";
  for (var i = 0; i < hash.length; i += 3) {
    var b0 = hash[i],
      b1 = i + 1 < hash.length ? hash[i + 1] : 0,
      b2 = i + 2 < hash.length ? hash[i + 2] : 0;
    b64 += B64[(b0 >> 2) & 63] + B64[((b0 << 4) | (b1 >> 4)) & 63];
    b64 += i + 1 < hash.length ? B64[((b1 << 2) | (b2 >> 6)) & 63] : "=";
    b64 += i + 2 < hash.length ? B64[b2 & 63] : "=";
  }
  var challenge = b64
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  LR.setParam("pkce_verifier", verifier);
  LR.setParam("pkce_challenge", challenge);
  return verifier;
}

/* =========================================================
   RSA key cache — keyed by the exact raw secret string.
   Parsing a PEM secret (HTML-entity decode, base64 -> DER, DER TLV walk,
   BigInteger construction for n/d) is pure CPU work that only depends on
   the secret text. refreshJWT() already limits createJWT() to once per
   ~9-minute token refresh, but createJWTFromMap() (per-request JWTs, see
   refreshJWT doc below) has no such gate and may run once per request —
   re-parsing the same unchanging secret every time is wasted work over a
   multi-hour load test. Keying by the raw string (rather than assuming a
   single fixed secret) keeps this correct even if a script signs with
   more than one distinct secret in the same process.
   ========================================================= */
var _rsaKeyCache = {};
function _getRsaKey(secret) {
  var raw = String(secret || "");
  if (Object.prototype.hasOwnProperty.call(_rsaKeyCache, raw)) {
    return _rsaKeyCache[raw];
  }
  /* PEM -> DER */
  var pem = _decodeHtmlEntities(raw);
  /* Literal "\n"/"\r" (backslash + letter) must go too: default.cfg's
     [CommandArguments] stores a multi-line PEM on one line that way, and
     lr_get_attrib_string() returns it unchanged. Backslash is not a base64
     character, so stripping these can never remove real key data. */
  pem = pem.replace(/-----[^-]+-----/g, "").replace(/\\[rn]/g, "").replace(/\s+/g, "");
  /* standard base64: _b64uDecode handles + and / correctly (only converts - and _) */
  var der = _b64uDecode(pem);
  /* parse RSA key */
  var key = _parseRsaKey(der);
  _rsaKeyCache[raw] = key;
  return key;
}

/* =========================================================
   createJWT  —  PS256 (RSA-PSS / SHA-256)
   signingKid:  key ID string
   secret:      PEM-encoded RSA private key (PKCS#8 or PKCS#1)
                May contain HTML entities (e.g. &#10; for newlines)
   ========================================================= */
function createJWT(clientId, aud, scope, signingKid, secret) {
  var key = _getRsaKey(secret);
  /* build JWT header + payload */
  var now = Math.floor(Date.now() / 1000);
  var header = { alg: "PS256", typ: "JWT", kid: String(signingKid) };
  var payload = {
    iss: String(clientId),
    sub: String(clientId),
    aud: String(aud),
    scope: String(scope),
    iat: now,
    exp: now + 300,
    jti: _uuidv4()
  };
  var sigInput = _b64uJson(header) + "." + _b64uJson(payload);
  var sig = _rsaPssSign(_strToBytes(sigInput), key.n, key.d, key.crt, key.e);
  return sigInput + "." + _b64uEncode(sig);
}

/* =========================================================
   createJWTFromMap  -  PS256 (RSA-PSS / SHA-256) with arbitrary claims
   claimsJson:  JSON string produced by JSON.stringify({...}) in the
                Code= expression. All values must already be resolved
                (use LR.getParam() calls before JSON.stringify).
                May include _expOffset (seconds until exp; default 300).
                May include _typ / _alg (header overrides; default
                "JWT" / "PS256") — leading underscore keeps them out of
                the copied-into-payload loop below, same convention as
                _expOffset, so a real claim literally named "typ"/"alg"
                is never shadowed by these header-only markers.
   signingKid:  key ID string
   secret:      PEM-encoded RSA private key (PKCS#8 or PKCS#1)
   ========================================================= */
function createJWTFromMap(claimsJson, signingKid, secret) {
  var claims = JSON.parse(claimsJson);
  var expOffset = claims._expOffset !== undefined ? parseInt(String(claims._expOffset), 10) : 300;
  var typ = claims._typ !== undefined ? claims._typ : "JWT";
  var alg = claims._alg !== undefined ? claims._alg : "PS256";
  var key = _getRsaKey(secret);
  /* build JWT header + payload */
  var now = Math.floor(Date.now() / 1000);
  var header = { alg: alg, typ: typ, kid: String(signingKid) };
  var payload = { iat: now, exp: now + expOffset, jti: _uuidv4() };
  /* copy all provided claims (skip private markers) */
  for (var k in claims) {
    if (Object.prototype.hasOwnProperty.call(claims, k) && k !== "_expOffset" && k !== "_typ" && k !== "_alg") {
      payload[k] = claims[k];
    }
  }
  var sigInput = _b64uJson(header) + "." + _b64uJson(payload);
  var sig = _rsaPssSign(_strToBytes(sigInput), key.n, key.d, key.crt, key.e);
  return sigInput + "." + _b64uEncode(sig);
}

/* When to sign the primary JWT again, in ms from now: 30 s before its own exp (half its life when that is a minute or less),
   never later than nine minutes. */
function _jwtRenewMs(life) {
  var s = life > 60 ? life - 30 : Math.floor(life / 2);
  return Math.min(s, 540) * 1000;
}

/* ============================================================
    refreshJWT  -  call once at the top of every Action()
    Reads the cached JWT; returns it unchanged if still valid.
    When the token has expired (or was never set) it calls
    createJWT(), stores the new expiry via LR.setParam(), and
    returns the fresh token.

    tokenParam: name of the LR parameter where the token lives
                (must match ResultParam= in the vuser_init call
                and in this web_js_run call -- e.g. '_jwt_token')

    Usage in Action.c (one call replaces the previous two):

      web_js_run(
        "Code=refreshJWT(LR.getParam('client_id'),LR.getParam('token_url'),"
            "LR.getParam('scope'),LR.getParam('signing_kid'),"
            "LR.getParam('private_key'),'_jwt_token');",
        "ResultParam=_jwt_token",
        LAST);
============================================================ */
function refreshJWT(clientId, aud, scope, signingKid, secret, tokenParam) {
  var param = tokenParam || "_jwt_token";
  var expiresAt = parseInt(LR.getParam("_jwt_expires_at") || "0");
  if (Date.now() < expiresAt) return LR.getParam(param);
  var token = createJWT(clientId, aud, scope, signingKid, secret);
  LR.setParam("_jwt_expires_at", String(Date.now() + _jwtRenewMs(300)));
  return token;
}

/* ============================================================
    refreshJWTFromMap  -  same caching contract as refreshJWT, for the
    primary JWT when it carries non-standard claims (extraClaims /
    literalClaims) or a non-default typ/alg that createJWT()'s fixed
    5-param signature cannot express. See createJWTFromMap for claimsJson.

    Usage in Action.c:

      web_js_run(
        "Code=refreshJWTFromMap(JSON.stringify({...}),"
            "LR.getParam('signing_kid'),LR.getParam('private_key'),"
            "'_jwt_token');",
        "ResultParam=_jwt_token",
        LAST);
============================================================ */
function refreshJWTFromMap(claimsJson, signingKid, secret, tokenParam) {
  var param = tokenParam || "_jwt_token";
  var expiresAt = parseInt(LR.getParam("_jwt_expires_at") || "0");
  if (Date.now() < expiresAt) return LR.getParam(param);
  var token = createJWTFromMap(claimsJson, signingKid, secret);
  var off = parseInt(String(JSON.parse(claimsJson)._expOffset), 10);
  LR.setParam("_jwt_expires_at", String(Date.now() + _jwtRenewMs(isNaN(off) ? 300 : off)));
  return token;
}

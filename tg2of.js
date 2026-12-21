/* TradingGym V2 — Order Flow: καθαρή μηχανή υπολογισμών (χωρίς DOM, χωρίς δίκτυο).
   Δέχεται ΜΟΝΟ πραγματικά γεγονότα Binance Futures (diff depth, snapshot, aggTrade, forceOrder) και κρατά κυλιόμενο ιστορικό.
   Κανόνες ακρίβειας:
   · Order book: snapshot + διαφορικές ενημερώσεις με έλεγχο ακολουθίας (U/u/pu) κατά την επίσημη διαδικασία Binance· σε κενό → επανασυγχρονισμός.
   · Συναλλαγές: αποκλεισμός διπλών με το id «a» του aggTrade· κενό στα ids καταγράφεται ως κενό, δεν συμπληρώνεται με εκτίμηση.
   · Ό,τι δεν είναι γνωστό μένει άγνωστο (NaN / σημαία), ποτέ 0. Καμία επινόηση ιστορικού βάθους.
   · Τρία διαφορετικά είδη δεδομένων δεν αναμιγνύονται: εκτελεσμένες συναλλαγές (trades), εκκρεμείς εντολές (book), εκτιμήσεις (notes).
   Δεν συνδέεται με triggers, signals, Radar, Φόρτωμα ή μοντέλα. Δεν γράφει στην αποθήκη. */
(function (root) {
"use strict";
const fin = Number.isFinite;

/* ---------- βοηθητικά ---------- */
// «στρογγυλό» βήμα (1, 2, 2.5, 5 × 10^n) κοντά στο x
function nice(x) {
  if (!(x > 0)) return NaN;
  const e = Math.pow(10, Math.floor(Math.log10(x))), m = x / e;
  const k = m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.75 ? 2.5 : m < 7.5 ? 5 : 10;
  return +(k * e).toPrecision(12);
}
// δείκτης κάδου τιμής: ακέραιος, σταθερός για δεδομένο βήμα (με ανοχή σε δεκαδικά σφάλματα)
const binOf = (p, step) => Math.floor(p / step + 1e-9);
function quantile(sorted, q) {
  const n = sorted.length; if (!n) return NaN;
  const i = (n - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const median = a => quantile(a.slice().sort((x, y) => x - y), 0.5);

/* ---------- 1. Τοπικό order book ---------- */
/* Καταστάσεις: "init" (περιμένει snapshot, κρατά τις ενημερώσεις σε αναμονή) → "await" (snapshot ήρθε, περιμένει την πρώτη έγκυρη ενημέρωση)
   → "live" (συνεχής ακολουθία) → "gap" (έσπασε η ακολουθία: χρειάζεται νέο snapshot). */
class Book {
  constructor() { this.b = new Map(); this.a = new Map(); this.reset("init") }
  reset(why) {
    this.b.clear(); this.a.clear();
    this.state = "init"; this.lastU = null; this.snapId = null; this.buf = [];
    this.known = null;            // {lo, hi}: εύρος τιμών όπου το βιβλίο είναι ΠΛΗΡΩΣ γνωστό (από snapshot σε συνεχή ακολουθία)
    this.stats = this.stats || { snapshots: 0, applied: 0, dropped: 0, gaps: 0, stale: 0, buffered: 0 };
    this.why = why || null; this.liveSince = null; this.lastT = null;
    this.log = [];                // πρόσφατες εφαρμοσμένες ενημερώσεις (για συγχώνευση συμπληρωματικού snapshot)
    this.pend = null;             // επέκταση γνωστού εύρους που ισχύει μόλις η ροή φτάσει το id του συμπληρωματικού snapshot
  }
  needSnapshot() { return this.state === "init" || this.state === "gap" }
  _set(side, p, q) { const m = side === "b" ? this.b : this.a; if (q > 0) m.set(p, q); else m.delete(p) }
  _apply(ev) {
    for (const x of ev.b) this._set("b", +x[0], +x[1]);
    for (const x of ev.a) this._set("a", +x[0], +x[1]);
    this.lastU = ev.u; this.lastT = ev.T || ev.E || null; this.stats.applied++;
    this.log.push(ev); if (this.log.length > 400) this.log.shift();
    if (this.pend && this.lastU >= this.pend.id) { const k0 = this.known, k = this.pend; this.known = k0 ? { lo: Math.min(k0.lo, k.lo), hi: Math.max(k0.hi, k.hi) } : { lo: k.lo, hi: k.hi }; this.pend = null }
  }
  /* Διαφορική ενημέρωση {U,u,pu,b,a,E,T}. Επιστρέφει "ok" | "buffer" | "drop" | "gap" | "stale". */
  onDiff(ev) {
    if (this.state === "init" || this.state === "gap") {
      this.buf.push(ev); this.stats.buffered++;
      if (this.buf.length > 4000) this.buf.shift();
      return "buffer";
    }
    if (this.state === "await") {
      if (ev.u < this.snapId) { this.stats.dropped++; return "drop" }            // παλαιότερη από το snapshot
      if (ev.U <= this.snapId && ev.u >= this.snapId) { this._apply(ev); this.state = "live"; this.liveSince = ev.T || ev.E || Date.now(); return "ok" }
      // η πρώτη ενημέρωση ξεκινά ΜΕΤΑ το snapshot: κάτι χάθηκε ανάμεσα → το snapshot δεν χρησιμοποιείται
      this.stats.stale++; this.state = "gap"; this.why = "snapshot παλαιότερο από τη ροή"; this.buf = [ev]; return "stale";
    }
    // live: κάθε ενημέρωση πρέπει να συνεχίζει ακριβώς την προηγούμενη (pu === προηγούμενο u)
    if (ev.pu !== this.lastU) {
      this.stats.gaps++; this.state = "gap"; this.why = "κενό ακολουθίας (pu≠u)"; this.buf = [ev]; this.liveSince = null;
      return "gap";
    }
    this._apply(ev); return "ok";
  }
  /* Snapshot REST {lastUpdateId, bids, asks}. keepOutside: σε ΣΥΝΕΧΗ ακολουθία (top-up) κρατά τα ήδη γνωστά επίπεδα εκτός εύρους του νέου snapshot. */
  onSnapshot(s, opt) {
    const keep = !!(opt && opt.keepOutside) && this.state === "live";
    const bids = s.bids.map(x => [+x[0], +x[1]]), asks = s.asks.map(x => [+x[0], +x[1]]);
    if (!bids.length || !asks.length) return "empty";
    const lo = Math.min(...bids.map(x => x[0])), hi = Math.max(...asks.map(x => x[0]));
    if (keep) {
      /* Συμπληρωματικό snapshot σε ΣΥΝΕΧΗ ακολουθία (για να μεγαλώσει το πλήρως γνωστό εύρος όταν η τιμή απομακρύνεται).
         Το βιβλίο εκτός του νέου εύρους μένει όπως είναι (το παρακολουθούμε αδιάκοπα). Εντός εύρους μπαίνουν οι τιμές του snapshot (κατάσταση στο id S)
         και ξαναεφαρμόζονται οι ενημερώσεις με u > S που έχουμε ήδη δει (οι ποσότητες είναι απόλυτες, άρα η επανάληψη είναι ασφαλής).
         Αν το S είναι παλαιότερο από όσα καλύπτει το πρόσφατο αρχείο ενημερώσεων, το snapshot ΔΕΝ χρησιμοποιείται. */
      const S = s.lastUpdateId;
      if (S < this.lastU && !(this.log.length && this.log[0].U <= S + 1)) return "older";
      for (const p of [...this.b.keys()]) if (p >= lo && p <= hi) this.b.delete(p);
      for (const p of [...this.a.keys()]) if (p >= lo && p <= hi) this.a.delete(p);
      for (const x of bids) if (x[1] > 0) this.b.set(x[0], x[1]);
      for (const x of asks) if (x[1] > 0) this.a.set(x[0], x[1]);
      for (const e of this.log) if (e.u > S) { for (const x of e.b) this._set("b", +x[0], +x[1]); for (const x of e.a) this._set("a", +x[0], +x[1]) }
      this.stats.snapshots++; this.stats.topups = (this.stats.topups || 0) + 1;
      if (this.lastU >= S) { const k0 = this.known; this.known = k0 ? { lo: Math.min(k0.lo, lo), hi: Math.max(k0.hi, hi) } : { lo, hi } }
      else this.pend = { id: S, lo, hi };                         // η ροή δεν έφτασε ακόμη το S: το εύρος θεωρείται γνωστό μόλις το φτάσει
      return "topup";
    } else {
      const buf = this.buf; this.b.clear(); this.a.clear(); this.buf = buf; this.known = { lo, hi };
    }
    for (const x of bids) if (x[1] > 0) this.b.set(x[0], x[1]);
    for (const x of asks) if (x[1] > 0) this.a.set(x[0], x[1]);
    this.snapId = s.lastUpdateId; this.stats.snapshots++; this.why = null;
    // εφαρμογή όσων κρατήθηκαν σε αναμονή
    const buf = this.buf.filter(e => e.u >= s.lastUpdateId); this.buf = []; this.state = "await"; this.lastU = null;
    for (const e of buf) { const r = this.onDiff(e); if (r === "stale" || r === "gap") return r }
    return this.state;
  }
  best() {
    let bb = -Infinity, ba = Infinity;
    for (const p of this.b.keys()) if (p > bb) bb = p;
    for (const p of this.a.keys()) if (p < ba) ba = p;
    return { bid: fin(bb) ? bb : NaN, ask: fin(ba) ? ba : NaN };
  }
  /* Ορατή ρευστότητα ανά κάδο τιμής (σε μονάδες του asset) για το παράθυρο [base, base+rows). */
  bins(step, base, rows, out) {
    out = out || new Float32Array(rows); out.fill(0);
    for (const [p, q] of this.b) { const i = binOf(p, step) - base; if (i >= 0 && i < rows) out[i] += q }
    for (const [p, q] of this.a) { const i = binOf(p, step) - base; if (i >= 0 && i < rows) out[i] += q }
    return out;
  }
}

/* ---------- 2. Συναλλαγές (aggTrade) ---------- */
/* Κυκλική αποθήκη: χρόνος, τιμή, ποσότητα, πλευρά επιθετικού (+1 αγοραστής χτυπά ask, −1 πωλητής χτυπά bid). */
class Trades {
  constructor(cap) {
    this.cap = cap || 400000; this.t = new Float64Array(this.cap); this.p = new Float64Array(this.cap);
    this.q = new Float32Array(this.cap); this.s = new Int8Array(this.cap);
    this.n = 0; this.head = 0; this.lastA = null; this.dups = 0; this.gaps = []; this.missing = 0; this.firstT = null;
  }
  /* {a, p, q, T, m}: m=true → ο αγοραστής είναι maker → επιθετικός ήταν ο ΠΩΛΗΤΗΣ. Επιστρέφει "ok" | "dup". */
  add(ev) {
    const a = +ev.a;
    if (this.lastA !== null) {
      if (a <= this.lastA) { this.dups++; return "dup" }
      if (a > this.lastA + 1) { const miss = a - this.lastA - 1; this.missing += miss; this.gaps.push({ t: +ev.T, from: this.lastA + 1, to: a - 1, n: miss }); if (this.gaps.length > 200) this.gaps.shift() }
    }
    this.lastA = a;
    const i = this.head; this.t[i] = +ev.T; this.p[i] = +ev.p; this.q[i] = +ev.q; this.s[i] = ev.m ? -1 : 1;
    this.head = (i + 1) % this.cap; if (this.n < this.cap) this.n++;
    if (this.firstT === null) this.firstT = +ev.T;
    return "ok";
  }
  /* Νέα σύνδεση: το επόμενο id δεν συγκρίνεται για κενό με το παλιό (το κενό σύνδεσης καταγράφεται χωριστά από τον οδηγό). */
  resume() { this._resumed = true }
  idx(k) { return (this.head - this.n + k + this.cap * 2) % this.cap }       // k-οστή παλαιότερη
  /* διάσχιση συναλλαγών με t ∈ [t0, t1) — δυαδική αναζήτηση αρχής (οι χρόνοι είναι αύξοντες) */
  each(t0, t1, f) {
    let lo = 0, hi = this.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.t[this.idx(m)] < t0) lo = m + 1; else hi = m }
    for (let k = lo; k < this.n; k++) { const i = this.idx(k); if (this.t[i] >= t1) break; f(this.t[i], this.p[i], this.q[i], this.s[i]) }
  }
  oldest() { return this.n ? this.t[this.idx(0)] : null }
}

/* ---------- 3. Footprint ---------- */
/* Κερί διάρκειας tfMs: ανά επίπεδο τιμής (βήμα step) → [όγκος πωλητών στο bid, όγκος αγοραστών στο ask]. */
function footprint(trades, t0, tfMs, step, tEnd) {
  const out = [], byT = new Map();
  trades.each(t0, tEnd || Infinity, (t, p, q, s) => {
    const k = Math.floor(t / tfMs) * tfMs; let c = byT.get(k);
    if (!c) { c = { t: k, o: p, h: p, l: p, c: p, buy: 0, sell: 0, lv: new Map() }; byT.set(k, c); out.push(c) }
    if (p > c.h) c.h = p; if (p < c.l) c.l = p; c.c = p;
    const b = binOf(p, step); let L = c.lv.get(b); if (!L) { L = [0, 0]; c.lv.set(b, L) }
    if (s > 0) { L[1] += q; c.buy += q } else { L[0] += q; c.sell += q }
  });
  for (const c of out) finishCandle(c, step);
  return out;
}
/* Κριτήρια imbalance (τεκμηριωμένα, ρυθμιζόμενα): διαγώνια σύγκριση — αγοραστές στο επίπεδο i έναντι πωλητών στο επίπεδο i−1 (και αντίστροφα).
   Imbalance όταν ο λόγος ≥ ratio (προεπιλογή 3:1) ΚΑΙ ο ισχυρός όγκος ≥ minShare του μέσου όγκου επιπέδου του κεριού. Stacked: ≥ stack συνεχόμενα επίπεδα ίδιας πλευράς. */
function finishCandle(c, step, opt) {
  const o = Object.assign({ ratio: 3, minShare: 1, stack: 3 }, opt || {});
  c.vol = c.buy + c.sell; c.delta = c.buy - c.sell;
  const keys = [...c.lv.keys()].sort((x, y) => x - y); c.rows = keys.map(b => ({ b, p: +(b * step).toPrecision(12), sell: c.lv.get(b)[0], buy: c.lv.get(b)[1] }));
  let poc = null; for (const r of c.rows) { r.vol = r.buy + r.sell; if (!poc || r.vol > poc.vol) poc = r }
  c.poc = poc ? poc.p : NaN; c.pocVol = poc ? poc.vol : 0;
  const avg = c.rows.length ? c.vol / c.rows.length : 0, byB = new Map(c.rows.map(r => [r.b, r]));
  for (const r of c.rows) {
    const dn = byB.get(r.b - 1), up = byB.get(r.b + 1);
    const sBelow = dn ? dn.sell : 0, bAbove = up ? up.buy : 0;
    // αγοραστική ανισορροπία στο r: buy(r) έναντι sell(r−1)· πωλητική: sell(r) έναντι buy(r+1). Σύγκριση με 0 μόνο αν υπάρχει το γειτονικό επίπεδο στο εύρος του κεριού.
    r.imb = 0;
    if (r.buy >= o.minShare * avg && dn && r.buy >= o.ratio * Math.max(sBelow, 1e-12) && r.buy > 0) r.imb = 1;
    if (r.sell >= o.minShare * avg && up && r.sell >= o.ratio * Math.max(bAbove, 1e-12) && r.sell > 0) r.imb = r.imb === 1 ? 0 : -1;   // και οι δύο ταυτόχρονα → καμία
  }
  c.stacks = [];
  for (let i = 0; i < c.rows.length;) {
    const s = c.rows[i].imb; if (!s) { i++; continue }
    let j = i; while (j + 1 < c.rows.length && c.rows[j + 1].imb === s && c.rows[j + 1].b === c.rows[j].b + 1) j++;
    if (j - i + 1 >= o.stack) c.stacks.push({ side: s, from: c.rows[i].p, to: c.rows[j].p, n: j - i + 1 });
    i = j + 1;
  }
  delete c.lv; return c;
}

/* ---------- 4. Volume Profile από εκτελεσμένες συναλλαγές ---------- */
function profile(trades, t0, t1, step, vaShare) {
  const m = new Map(); let tot = 0;
  trades.each(t0, t1, (t, p, q, s) => { const b = binOf(p, step); let L = m.get(b); if (!L) { L = [0, 0]; m.set(b, L) } if (s > 0) L[1] += q; else L[0] += q; tot += q });
  if (!m.size) return null;
  const rows = [...m.entries()].sort((x, y) => x[0] - y[0]).map(([b, L]) => ({ b, p: +(b * step).toPrecision(12), sell: L[0], buy: L[1], vol: L[0] + L[1] }));
  let pi = 0; for (let i = 1; i < rows.length; i++) if (rows[i].vol > rows[pi].vol) pi = i;
  // Value Area: επέκταση από το POC προς την πλευρά με τον μεγαλύτερο όγκο, μέχρι το ποσοστό vaShare (προεπιλογή 70%)
  let lo = pi, hi = pi, acc = rows[pi].vol; const target = tot * (vaShare || 0.7);
  while (acc < target && (lo > 0 || hi < rows.length - 1)) {
    const up = hi < rows.length - 1 ? rows[hi + 1].vol : -1, dn = lo > 0 ? rows[lo - 1].vol : -1;
    if (up >= dn) { hi++; acc += rows[hi].vol } else { lo--; acc += rows[lo].vol }
  }
  return { rows, total: tot, poc: rows[pi].p, vah: +(rows[hi].p + step).toPrecision(12), val: rows[lo].p, vaVol: acc, step, t0, t1 };
}

/* ---------- 5. Delta / CVD ---------- */
/* Κάδοι χρόνου bucketMs: delta (αγοραστές − πωλητές), όγκος, και σωρευτικό CVD από το t0 (ρητό σημείο έναρξης). */
function cvd(trades, t0, t1, bucketMs) {
  const n = Math.max(0, Math.ceil((t1 - t0) / bucketMs)), d = new Float64Array(n), v = new Float64Array(n), px = new Float64Array(n).fill(NaN);
  trades.each(t0, t1, (t, p, q, s) => { const i = Math.floor((t - t0) / bucketMs); if (i >= 0 && i < n) { d[i] += s * q; v[i] += q; px[i] = p } });
  const c = new Float64Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc += d[i]; c[i] = acc }
  return { t0, bucketMs, n, delta: d, vol: v, cvd: c, close: px };
}
/* Απόκλιση τιμής–CVD: σύγκριση διαδοχικών τοπικών άκρων της τιμής (pivot με k κάδους εκατέρωθεν).
   Πτωτική απόκλιση: υψηλότερο υψηλό τιμής με χαμηλότερο CVD στο ίδιο σημείο. Ανοδική: χαμηλότερο χαμηλό τιμής με υψηλότερο CVD. Είναι ΠΑΡΑΤΗΡΗΣΗ, όχι πρόβλεψη. */
function divergences(series, k, minMovePct) {
  const { close, cvd: c, n, t0, bucketMs } = series, out = []; k = k || 3;
  const px = Array.from(close); for (let i = 1; i < n; i++) if (!fin(px[i])) px[i] = px[i - 1];   // κάδος χωρίς συναλλαγή: ίδια τιμή με πριν (δεν είναι εκτίμηση όγκου)
  const piv = (i, sgn) => { if (!fin(px[i])) return false; for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (j < 0 || j >= n || !fin(px[j])) return false; if (sgn > 0 ? px[j] > px[i] : px[j] < px[i]) return false } return true };
  let lastH = null, lastL = null;
  for (let i = k; i < n - k; i++) {
    if (piv(i, 1)) { if (lastH !== null && px[i] > px[lastH] * (1 + (minMovePct || 0) / 100) && c[i] < c[lastH]) out.push({ kind: "bear", t: t0 + i * bucketMs, from: t0 + lastH * bucketMs, p0: px[lastH], p1: px[i], c0: c[lastH], c1: c[i] }); lastH = i }
    if (piv(i, -1)) { if (lastL !== null && px[i] < px[lastL] * (1 - (minMovePct || 0) / 100) && c[i] > c[lastL]) out.push({ kind: "bull", t: t0 + i * bucketMs, from: t0 + lastL * bucketMs, p0: px[lastL], p1: px[i], c0: c[lastL], c1: c[i] }); lastL = i }
  }
  return out;
}

/* ---------- 6. Trade bubbles ---------- */
/* Συγκέντρωση επιθετικών εκτελέσεων ίδιας πλευράς ανά (κάδο χρόνου, κάδο τιμής)· μέγεθος = αξία σε USDT. Φίλτρο ελάχιστης αξίας. */
function bubbles(trades, t0, t1, bucketMs, step, minUsd) {
  const m = new Map();
  trades.each(t0, t1, (t, p, q, s) => {
    const key = Math.floor(t / bucketMs) + ":" + binOf(p, step) + ":" + s; let b = m.get(key);
    if (!b) { b = { t: Math.floor(t / bucketMs) * bucketMs + bucketMs / 2, p: 0, q: 0, usd: 0, side: s, n: 0 }; m.set(key, b) }
    b.q += q; b.usd += q * p; b.p += q * p; b.n++;
  });
  const out = []; for (const b of m.values()) { if (b.usd >= (minUsd || 0)) { b.p = b.p / b.q; out.push(b) } }
  return out.sort((x, y) => x.t - y.t);
}

/* ---------- 7. Absorption / Exhaustion (πιθανές ερμηνείες με μετρήσιμα κριτήρια) ---------- */
/* Παράθυρα διάρκειας winMs. Για καθένα: δ = καθαρός επιθετικός όγκος (αγοραστές − πωλητές), Δp = μεταβολή τιμής (τελευταία − πρώτη συναλλαγή).
   Αναφορά: τα προηγούμενα refN παράθυρα ΜΕ συναλλαγές (χρειάζονται τουλάχιστον minRef).
   ΑΠΟΡΡΟΦΗΣΗ (πιθανή): |δ| ≥ εκατοστημόριο qHi των προηγούμενων |δ|, και η τιμή ΔΕΝ ακολούθησε:
       κίνηση προς την πλευρά του επιθετικού ≤ absMove × (τυπική κίνηση για τόσο όγκο) — όπου τυπική κίνηση = διάμεσος(|Δp|/|δ|) των παραθύρων αναφοράς × |δ|.
   ΕΞΑΝΤΛΗΣΗ (πιθανή): νέο άκρο τιμής των τελευταίων extN παραθύρων προς μία κατεύθυνση, ενώ ο επιθετικός όγκος ΤΗΣ ΙΔΙΑΣ κατεύθυνσης στο παράθυρο
       ≤ exhShare × μέσος αντίστοιχος όγκος των προηγούμενων pushN παραθύρων που έκαναν επίσης νέο άκρο προς την ίδια κατεύθυνση (χρειάζονται ≥2).
   Κάθε εύρημα φέρει τους αριθμούς του. Δεν είναι σήμα και δεν προβλέπει. */
function absorptionExhaustion(trades, t0, t1, opt) {
  const o = Object.assign({ winMs: 15000, refN: 120, minRef: 40, qHi: 0.9, absMove: 0.25, extN: 40, pushN: 6, exhShare: 0.4 }, opt || {});
  const n = Math.max(0, Math.floor((t1 - t0) / o.winMs)), W = [];
  for (let i = 0; i < n; i++) W.push({ t: t0 + i * o.winMs, buy: 0, sell: 0, first: NaN, last: NaN, hi: -Infinity, lo: Infinity, n: 0 });
  trades.each(t0, t0 + n * o.winMs, (t, p, q, s) => { const w = W[Math.floor((t - t0) / o.winMs)]; if (!w) return; if (s > 0) w.buy += q; else w.sell += q; if (!w.n) w.first = p; w.last = p; if (p > w.hi) w.hi = p; if (p < w.lo) w.lo = p; w.n++ });
  const out = [];
  for (let i = 0; i < n; i++) {
    const w = W[i]; if (!w.n) continue;
    const d = w.buy - w.sell, dp = w.last - w.first, ref = [];
    for (let j = i - 1; j >= 0 && ref.length < o.refN; j--) if (W[j].n) ref.push(W[j]);
    if (ref.length >= o.minRef) {
      const absD = ref.map(r => Math.abs(r.buy - r.sell)).sort((x, y) => x - y), thr = quantile(absD, o.qHi);
      const ratios = ref.filter(r => Math.abs(r.buy - r.sell) > 0).map(r => Math.abs(r.last - r.first) / Math.abs(r.buy - r.sell));
      const typ = ratios.length >= o.minRef / 2 ? median(ratios) * Math.abs(d) : NaN;
      if (Math.abs(d) >= thr && thr > 0 && fin(typ) && typ > 0) {
        const along = Math.sign(d) * dp;                       // κίνηση προς την πλευρά του επιθετικού (αρνητική = πήγε αντίθετα)
        if (along <= o.absMove * typ) out.push({ kind: "absorption", t: w.t, t1: w.t + o.winMs, side: Math.sign(d), delta: d, thr, dp, typ, along, lo: w.lo, hi: w.hi, vol: w.buy + w.sell, refN: ref.length });
      }
    }
    // εξάντληση
    if (i >= o.extN) {
      let pHi = -Infinity, pLo = Infinity; for (let j = i - o.extN; j < i; j++) if (W[j].n) { if (W[j].hi > pHi) pHi = W[j].hi; if (W[j].lo < pLo) pLo = W[j].lo }
      for (const dir of [1, -1]) {
        const made = dir > 0 ? w.hi > pHi : w.lo < pLo; if (!made || !fin(pHi) || !fin(pLo)) continue;
        const prev = [];                                         // προηγούμενα παράθυρα που έκαναν νέο άκρο (ως προς τα δικά τους προηγούμενα extN) προς την ίδια κατεύθυνση
        for (let j = i - 1; j >= o.extN && prev.length < o.pushN && j >= i - o.extN; j--) {
          if (!W[j].n) continue; let h = -Infinity, l = Infinity; for (let m = j - o.extN; m < j; m++) if (m >= 0 && W[m].n) { if (W[m].hi > h) h = W[m].hi; if (W[m].lo < l) l = W[m].lo }
          if (dir > 0 ? W[j].hi > h : W[j].lo < l) prev.push(dir > 0 ? W[j].buy : W[j].sell);
        }
        if (prev.length >= 2) { const avg = prev.reduce((s, x) => s + x, 0) / prev.length, cur = dir > 0 ? w.buy : w.sell; if (avg > 0 && cur <= o.exhShare * avg) out.push({ kind: "exhaustion", t: w.t, t1: w.t + o.winMs, side: dir, vol: cur, avgPrev: avg, share: cur / avg, pushes: prev.length, price: dir > 0 ? w.hi : w.lo }) }
      }
    }
  }
  return { list: out, windows: n, opt: o };
}

/* ---------- 8. Ιστορικό βάθους (heatmap) ---------- */
/* Στήλη ανά colMs: Float32 ανά κάδο τιμής = ορατή ποσότητα στο βιβλίο τη στιγμή της λήψης. Κάθε στήλη κρατά τη δική της βάση (κάδο της 1ης γραμμής),
   το γνωστό εύρος {klo,khi} και σημαία κατάστασης. Στήλη χωρίς έγκυρο βιβλίο ΔΕΝ γράφεται με μηδενικά: γράφεται ως κενό (ok=0, data=null). */
class Heat {
  constructor(o) {
    this.colMs = o.colMs; this.rows = o.rows; this.step = o.step; this.cap = o.cap;       // cap = πλήθος στηλών (π.χ. 2 ώρες / colMs)
    this.data = new Float32Array(this.cap * this.rows); this.base = new Int32Array(this.cap); this.t = new Float64Array(this.cap);
    this.ok = new Uint8Array(this.cap); this.klo = new Float64Array(this.cap); this.khi = new Float64Array(this.cap); this.mid = new Float64Array(this.cap);
    this.n = 0; this.head = 0; this.max = 0;
  }
  idx(k) { return (this.head - this.n + k + this.cap * 2) % this.cap }
  /* t = αρχή στήλης (πολλαπλάσιο του colMs). book=null ή μη live → στήλη-κενό. */
  push(t, book) {
    const i = this.head, live = !!(book && book.state === "live");
    this.t[i] = t; this.ok[i] = live ? 1 : 0;
    const off = i * this.rows;
    if (live) {
      const { bid, ask } = book.best(), mid = (bid + ask) / 2;
      if (!fin(mid)) { this.ok[i] = 0; this.data.fill(NaN, off, off + this.rows) }
      else {
        const base = binOf(mid, this.step) - (this.rows >> 1); this.base[i] = base; this.mid[i] = mid;
        book.bins(this.step, base, this.rows, this.data.subarray(off, off + this.rows));
        this.klo[i] = book.known ? book.known.lo : NaN; this.khi[i] = book.known ? book.known.hi : NaN;
      }
    } else this.data.fill(NaN, off, off + this.rows);
    this.head = (i + 1) % this.cap; if (this.n < this.cap) this.n++;
  }
  col(k) { const i = this.idx(k), off = i * this.rows; return { t: this.t[i], ok: this.ok[i] === 1, base: this.base[i], mid: this.mid[i], klo: this.klo[i], khi: this.khi[i], q: this.data.subarray(off, off + this.rows) } }
  /* τιμή στη στήλη k για κάδο b· NaN = άγνωστο (κενό ή εκτός παραθύρου) */
  at(k, b) { const i = this.idx(k); if (!this.ok[i]) return NaN; const r = b - this.base[i]; if (r < 0 || r >= this.rows) return NaN; return this.data[i * this.rows + r] }
  /* Καθαρή μεταβολή ρευστότητας ανά κάδο μεταξύ δύο διαδοχικών έγκυρων στηλών, αφού αφαιρεθεί ο όγκος που ΕΚΤΕΛΕΣΤΗΚΕ στον κάδο στο διάστημα.
     > 0: προστέθηκαν εντολές· < 0: αποσύρθηκαν (ακύρωση ή τροποποίηση). Είναι καθαρό αποτέλεσμα ανά στήλη· ΔΕΝ αποδεικνύει πρόθεση (όχι «spoofing»). */
  change(k, trades) {
    if (k < 1) return null; const A = this.col(k - 1), B = this.col(k); if (!A.ok || !B.ok) return null;
    const ex = new Map(); if (trades) trades.each(A.t + this.colMs, B.t + this.colMs, (t, p, q) => { const b = binOf(p, this.step); ex.set(b, (ex.get(b) || 0) + q) });
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const b = B.base + r, prev = this.at(k - 1, b); if (!fin(prev)) continue;
      const net = B.q[r] - prev, traded = ex.get(b) || 0;
      // μείωση: το μέρος που εξηγείται από εκτελέσεις δεν είναι απόσυρση
      const adj = net < 0 ? Math.min(0, net + traded) : net;
      if (adj !== 0) out.push({ b, p: +(b * this.step).toPrecision(12), net, traded, adj });
    }
    return out;
  }
}

/* ---------- 9. Ρευστοποιήσεις (forceOrder) ---------- */
/* Η ροή του Binance στέλνει το πολύ ΜΙΑ ρευστοποίηση ανά σύμβολο ανά ~1″ (στιγμιότυπο): είναι μερικό δείγμα, όχι το σύνολο. */
class Liqs {
  constructor(cap) { this.cap = cap || 5000; this.list = [] }
  add(o) {   // o = payload.o : {s, S, q, p, ap, z, T}
    const side = o.S === "SELL" ? -1 : 1;     // SELL = ρευστοποίηση long· BUY = ρευστοποίηση short
    const px = +(o.ap || o.p), q = +(o.z || o.q), t = +o.T;
    if (!fin(px) || !fin(q) || !fin(t)) return false;
    if (this.list.some(x => x.t === t && x.p === px && x.q === q && x.side === side)) return false;
    this.list.push({ t, p: px, q, usd: px * q, side }); if (this.list.length > this.cap) this.list.shift(); return true;
  }
}

/* ---------- 10. Συνεδρία ενός asset ---------- */
/* Συγκεντρώνει τα παραπάνω για ΕΝΑ σύμβολο. Κάθε γεγονός φέρει το σύμβολό του και απορρίπτεται αν δεν είναι το σωστό (καμία ανάμειξη assets). */
class Session {
  constructor(sym, o) {
    o = o || {}; this.sym = sym; this.hours = o.hours || 2; this.colMs = o.colMs || 2000; this.rows = o.rows || 400;
    this.step = o.step || null;        // βήμα κάδου heatmap· ορίζεται από την πρώτη γνωστή τιμή αν δεν δοθεί
    this.book = new Book(); this.trades = new Trades(o.tradeCap || 400000); this.liqs = new Liqs(); this.heat = null;
    this.gaps = [];                    // {from, to|null, kind: "depth"|"trades"|"all", why}
    this.started = null; this.lastCol = null; this.rejected = 0; this.events = { depth: 0, trade: 0, liq: 0 };
  }
  _ok(s) { if (s !== this.sym) { this.rejected++; return false } return true }
  openGap(kind, t, why) { const g = this.gaps.find(x => x.kind === kind && x.to === null); if (g) return g; const n = { from: t, to: null, kind, why: why || "" }; this.gaps.push(n); if (this.gaps.length > 300) this.gaps.shift(); return n }
  closeGap(kind, t) { for (const g of this.gaps) if (g.kind === kind && g.to === null) g.to = t }
  onDepth(ev, now) {
    if (!this._ok(ev.s)) return "reject"; this.events.depth++;
    const was = this.book.state, r = this.book.onDiff(ev);
    if ((r === "gap" || r === "stale") && was === "live") this.openGap("depth", ev.T || now, this.book.why);
    if (this.book.state === "live" && was !== "live") this.closeGap("depth", ev.T || now);
    return r;
  }
  onSnapshot(s, sym, opt, now) {
    if (!this._ok(sym)) return "reject";
    const r = this.book.onSnapshot(s, opt);
    if (this.book.state === "live") this.closeGap("depth", now || Date.now());   // οι ενημερώσεις που περίμεναν εφαρμόστηκαν: το κενό κλείνει εδώ
    return r;
  }
  onTrade(ev) {
    if (!this._ok(ev.s)) return "reject"; this.events.trade++;
    const before = this.trades.gaps.length, r = this.trades.add(ev);
    if (this.trades.gaps.length > before) { const g = this.trades.gaps[this.trades.gaps.length - 1]; this.gaps.push({ from: g.t, to: g.t, kind: "trades", why: `λείπουν ${g.n} συναλλαγές (ids ${g.from}–${g.to})` }) }
    if (this.started === null) this.started = +ev.T;
    if (this.step === null && fin(+ev.p)) this.setStep(nice(+ev.p * 1e-4));
    return r;
  }
  onLiq(payload) { const o = payload && payload.o; if (!o || !this._ok(o.s)) return "reject"; this.events.liq++; return this.liqs.add(o) ? "ok" : "dup" }
  setStep(step) { if (!(step > 0)) return; this.step = step; this.heat = new Heat({ colMs: this.colMs, rows: this.rows, step, cap: Math.ceil(this.hours * 36e5 / this.colMs) }); this.lastCol = null }
  /* Κλήση με ρολόι: γράφει όσες στήλες heatmap έχουν κλείσει. Αν πέρασε χρόνος χωρίς κλήσεις (π.χ. σελίδα στο παρασκήνιο), οι ενδιάμεσες στήλες γράφονται ως ΚΕΝΑ. */
  tick(now) {
    if (!this.heat) return 0;
    const cur = Math.floor(now / this.colMs) * this.colMs; if (this.lastCol === null) { this.lastCol = cur; return 0 }
    let n = 0;
    while (this.lastCol < cur) {
      // Η στήλη [t, t+colMs) παίρνει το βιβλίο της στιγμής που γράφεται. Ανεκτή καθυστέρηση: έως ένα βήμα μετά το κλείσιμό της.
      // Μεγαλύτερη καθυστέρηση (η σελίδα «κόλλησε» ή ήταν στο παρασκήνιο): δεν ξέρουμε το βιβλίο εκείνης της στιγμής → ΚΕΝΟ, και καταγράφεται ως κενό «stall».
      const t = this.lastCol, late = cur - t > 2 * this.colMs;
      if (late) this.openGap("stall", t, "η σελίδα δεν έτρεχε (καθυστέρηση ή παρασκήνιο)"); else this.closeGap("stall", t);
      this.heat.push(t, late ? null : this.book); this.lastCol += this.colMs; n++;
      if (n > this.heat.cap) { this.lastCol = cur; break }
    }
    return n;
  }
  /* Χάθηκε μόνο η ροή βάθους (οι συναλλαγές συνεχίζουν): κενό «depth» και νέο snapshot όταν επανέλθει. */
  depthLost(t, why) { this.openGap("depth", t, why); this.book.state = "gap"; this.book.why = why; this.book.buf = []; this.book.liveSince = null }
  /* Ολική διακοπή (αποσύνδεση/παρασκήνιο): κλείνει το βιβλίο και σημειώνει κενό σε όλα. */
  interrupt(t, why) { this.openGap("all", t, why); if (this.book.state === "live" || this.book.state === "await") { this.book.state = "gap"; this.book.why = why; this.book.buf = [] } }
  resume(t) { this.closeGap("all", t); this.trades.lastA = null }      // μετά από διακοπή τα ids δεν συγκρίνονται με πριν: το κενό έχει ήδη σημειωθεί ως «all»
  coverage(now) {
    const first = this.trades.oldest();
    // ένωση επικαλυπτόμενων κενών (π.χ. παρασκήνιο + στήλες που δεν γράφτηκαν): ο χρόνος δεν μετριέται δύο φορές
    const iv = this.gaps.filter(g => g.kind !== "trades").map(g => [g.from, g.to === null ? now : g.to]).sort((a, b) => a[0] - b[0]), M = [];
    for (const x of iv) { const l = M[M.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else M.push([x[0], x[1]]) }
    let gapMs = 0; for (const x of M) gapMs += x[1] - x[0];
    return { since: this.started, oldestTrade: first, gapMs, gapN: M.length, gaps: this.gaps.length, heatCols: this.heat ? this.heat.n : 0, heatOk: this.heat ? this.heat.ok.reduce((s, x) => s + x, 0) : 0 };
  }
}

const API = { nice, binOf, quantile, median, Book, Trades, Heat, Liqs, Session, footprint, finishCandle, profile, cvd, divergences, bubbles, absorptionExhaustion };
if (typeof module !== "undefined" && module.exports) module.exports = API; else root.TG2OF = API;
})(typeof window !== "undefined" ? window : globalThis);

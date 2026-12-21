/* TradingGym V2 — πυρήνας υπολογισμών (καθαρές συναρτήσεις, χωρίς DOM).
   Μία πηγή αλήθειας για: δομή αγοράς, OI, delta, volume profile, επίπεδα, συνεδρίες, ροή, ανάγνωση.
   ΔΕΝ χρησιμοποιείται από την Classic και ΔΕΝ αλλάζει κανέναν υπάρχοντα αλγόριθμο/στρατηγική.
   Κανόνες: μόνο κλεισμένα κεριά για δομή/swings (χωρίς look-ahead) · ελλιπή δεδομένα = NaN, ποτέ 0. */
(function (root) {
"use strict";
const fin = Number.isFinite, sum = a => a.reduce((s, x) => s + x, 0), mean = a => a.length ? sum(a) / a.length : NaN;
const M1 = 6e4, M5 = 3e5, M15 = 9e5, H1 = 36e5, H4 = 144e5, D1 = 864e5;

/* ---------- κεριά ---------- */
// Binance kline → αντικείμενο · delta = 2·takerBuyQuote − quoteVolume (σε USDT)
function kl(r) { const qv = +r[7], tb = +r[10]; return { t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], qv, d: 2 * tb - qv, ct: +r[6] } }
// ακεραιότητα σειράς: ταξινόμηση, διπλές εγγραφές, κενά
function clean(arr, step) {
  const m = new Map(); let dups = 0; for (const b of arr) { if (m.has(b.t)) dups++; m.set(b.t, b) }
  const a = [...m.values()].sort((x, y) => x.t - y.t); let gaps = 0;
  for (let i = 1; i < a.length; i++) { const g = Math.round((a[i].t - a[i - 1].t) / step) - 1; if (g > 0) gaps += g }
  return { a, dups, gaps };
}
const closed = (a, now) => a.filter(b => b.ct < now);
function atr(b, n = 14) { if (b.length < n + 1) return NaN; const tr = []; for (let i = 1; i < b.length; i++) tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c))); return mean(tr.slice(-n)) }

/* ---------- ζώνες ώρας / συνεδρίες (ίδιοι ορισμοί με την Classic) ---------- */
function tzOff(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 6e4;
}
function localToUtc(tz, y, m, d, hh, mm) { const g = Date.UTC(y, m, d, hh, mm); return g - tzOff(tz, g) * 6e4 }
function sessionDefs(dayStartUtc) {
  const t = new Date(dayStartUtc), y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  return [
    { k: "asia", n: "Asia", full: "Τόκιο 09:00–15:00", a: localToUtc("Asia/Tokyo", y, m, d, 9, 0), b: localToUtc("Asia/Tokyo", y, m, d, 15, 0) },
    { k: "london", n: "London", full: "Λονδίνο 08:00–16:30", a: localToUtc("Europe/London", y, m, d, 8, 0), b: localToUtc("Europe/London", y, m, d, 16, 30) },
    { k: "ny", n: "New York", full: "Ν. Υόρκη 09:30–16:00", a: localToUtc("America/New_York", y, m, d, 9, 30), b: localToUtc("America/New_York", y, m, d, 16, 0) }];
}
function sessions(m5, now) {
  const day = Math.floor(now / D1) * D1;
  return sessionDefs(day).map(s => { const z = m5.filter(b => b.t >= s.a && b.t < Math.min(s.b, now)); const st = now >= s.a, done = now >= s.b;
    return { ...s, started: st, done, live: st && !done, hi: z.length ? Math.max(...z.map(b => b.h)) : NaN, lo: z.length ? Math.min(...z.map(b => b.l)) : NaN, n5: z.length } });
}

/* ---------- swings & δομή (μόνο κλεισμένα κεριά) ---------- */
function swings(b, k) {
  const H = [], L = [];
  for (let i = k; i < b.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (b[j].h > b[i].h || (j > i && b[j].h === b[i].h)) hi = false; if (b[j].l < b[i].l || (j > i && b[j].l === b[i].l)) lo = false }
    const conf = b[i + k].ct;   // επιβεβαιώνεται όταν κλείσει το k-οστό κερί μετά
    if (hi) H.push({ i, t: b[i].t, p: b[i].h, conf }); if (lo) L.push({ i, t: b[i].t, p: b[i].l, conf });
  }
  return { H, L };
}
// Δομή: διαδοχικά BOS από κλεισίματα πέρα από το τελευταίο ΕΠΙΒΕΒΑΙΩΜΕΝΟ swing.
// 1ο BOS αντίθετα στην τάση = CHoCH (πιθανή αλλαγή) · 2ο στην ίδια κατεύθυνση = επιβεβαιωμένη αλλαγή.
function structure(b, k, rangeBars) {
  if (b.length < 4 * k + 10) return { ok: false, why: "ανεπαρκή κεριά (" + b.length + ")" };
  const { H, L } = swings(b, k); if (H.length < 2 || L.length < 2) return { ok: false, why: "λίγα swings" };
  let trend = 0, pend = 0, ev = [], sh = null, sl = null, hi = 0, li = 0, brokeH = null, brokeL = null;
  for (let j = 0; j < b.length; j++) {
    while (hi < H.length && H[hi].i + k < j) { sh = H[hi++]; brokeH = null }
    while (li < L.length && L[li].i + k < j) { sl = L[li++]; brokeL = null }
    const c = b[j].c;
    for (const [lv, dir] of [[sh, 1], [sl, -1]]) {
      if (!lv || (dir > 0 ? brokeH === lv : brokeL === lv)) continue;
      if (dir > 0 ? c > lv.p : c < lv.p) {
        if (dir > 0) brokeH = lv; else brokeL = lv;
        let type;
        if (trend === dir) { type = "BOS"; pend = 0 }
        else if (trend === 0) { type = "BOS"; trend = dir; pend = 0 }
        else if (pend === dir) { type = "CONF"; trend = dir; pend = 0 }   // 2ο σπάσιμο: επιβεβαιωμένη αλλαγή
        else { type = "CHOCH"; pend = dir }
        ev.push({ type, dir, p: lv.p, t: b[j].ct, j });
      }
    }
  }
  const lastH = H.slice(-2), lastL = L.slice(-2), last = b[b.length - 1];
  const hl = lastH[1].p > lastH[0].p ? "HH" : "LH", ll = lastL[1].p > lastL[0].p ? "HL" : "LL";
  const lastEv = ev[ev.length - 1] || null, since = lastEv ? b.length - 1 - lastEv.j : Infinity;
  let code, lab;
  if (pend) { code = "choch"; lab = "Πιθανή αλλαγή" }
  else if (lastEv && lastEv.type === "CONF" && since <= 6 * k) { code = "conf"; lab = "Επιβεβ. αλλαγή" }
  else if (!trend || since > (rangeBars || 40)) { code = "range"; lab = "Range" }
  else if (trend > 0) { const corr = hl === "LH" || last.c < (lastH[1].p + lastL[1].p) / 2 && last.c < lastH[1].p; code = corr ? "corr" : "up"; lab = corr ? "Διόρθωση" : "Ανοδική" }
  else { const corr = ll === "HL" || last.c > (lastH[1].p + lastL[1].p) / 2 && last.c > lastL[1].p; code = corr ? "corr" : "dn"; lab = corr ? "Ανάκαμψη" : "Καθοδική" }
  const dirNow = pend || trend;
  const inv = dirNow > 0 ? lastL[1] : dirNow < 0 ? lastH[1] : null;
  const lastSw = lastH[1].i > lastL[1].i ? { k: hl, p: lastH[1].p, t: lastH[1].t } : { k: ll, p: lastL[1].p, t: lastL[1].t };
  const bos = [...ev].reverse().find(e => e.type !== "CHOCH") || null, choch = pend ? [...ev].reverse().find(e => e.type === "CHOCH") : null;
  return { ok: true, code, lab, trend, pend, dir: dirNow, sub: `${hl} · ${ll}`, hl, ll, bos, choch, lastEv, inv: inv ? { p: inv.p, side: dirNow > 0 ? "<" : ">" } : null, lastSw, H, L, ev, n: b.length };
}

/* ---------- Volume profile (ΠΡΟΣΕΓΓΙΣΗ από κεριά 1′: όγκος μοιρασμένος ομοιόμορφα στο εύρος) ---------- */
function profile(b, step) {
  if (!b.length || !(step > 0)) return null;
  const V = new Map(); let tot = 0;
  for (const x of b) { const a = Math.floor(x.l / step), z = Math.floor(x.h / step), n = z - a + 1; for (let i = a; i <= z; i++) V.set(i, (V.get(i) || 0) + x.v / n); tot += x.v }
  let poc = null; for (const [i, v] of V) if (poc === null || v > V.get(poc)) poc = i;
  let lo = poc, hi = poc, acc = V.get(poc);
  while (acc < 0.7 * tot) { const u = V.get(hi + 1) || 0, d = V.get(lo - 1) || 0; if (!u && !d) break; if (u >= d) { hi++; acc += u } else { lo--; acc += d } }
  // HVN/LVN μέσα στο value area (τοπικά μέγιστα/ελάχιστα)
  const keys = [...V.keys()].sort((x, y) => x - y), hvn = [], lvn = [];
  for (let q = 2; q < keys.length - 2; q++) { const i = keys[q], v = V.get(i), nb = [-2, -1, 1, 2].map(o => V.get(i + o) || 0); if (i < lo || i > hi) continue; if (v > Math.max(...nb) && i !== poc) hvn.push([i, v]); if (v < Math.min(...nb)) lvn.push([i, v]) }
  return { poc: (poc + 0.5) * step, vah: (hi + 1) * step, val: lo * step, hvn: hvn.sort((x, y) => y[1] - x[1]).slice(0, 2).map(x => (x[0] + 0.5) * step), lvn: lvn.sort((x, y) => x[1] - y[1]).slice(0, 2).map(x => (x[0] + 0.5) * step), step, tot, n: b.length, bins: keys.map(i => [(i + 0.5) * step, V.get(i)]) };   // bins: μόνο για σχεδίαση του ιστογράμματος (δεν αλλάζει κανέναν υπολογισμό)
}
const vpStep = p => { const raw = p * 0.0004, e = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / e; return (m < 2 ? 1 : m < 5 ? 2 : 5) * e };

/* ---------- OI ---------- */
// openInterestHist: sumOpenInterest = ποσότητα (νομίσματα) — αυτήν χρησιμοποιούμε, όχι την αξία σε $
function oiMap(hist) { const m = new Map(); for (const r of hist) m.set(+r.timestamp, +r.sumOpenInterest); return m }

/* ---------- Ροή: κοινά, κλεισμένα, χρονικά ευθυγραμμισμένα παράθυρα ---------- */
function flowEnd(m5c, oim) { // κοινό τέλος = νεότερο όριο 5′ που έχει ΚΑΙ κλεισμένο κερί ΚΑΙ OI
  const lastK = m5c.length ? m5c[m5c.length - 1].t + M5 : 0, ts = [...oim.keys()].sort((a, b) => a - b), lastO = ts[ts.length - 1] || 0;
  let e = Math.min(lastK, lastO); e = Math.floor(e / M5) * M5; return e;
}
function windowStats(m5c, oim, end, mins, spot5) {
  const st = end - mins * M1, z = m5c.filter(b => b.t >= st && b.t < end), need = mins / 5, full = z.length === need;
  const o0 = oim.get(st), o1 = oim.get(end);
  const r = { mins, st, end, n: z.length, need, full,
    pr: full ? (z[z.length - 1].c / z[0].o - 1) * 100 : NaN, d: full ? sum(z.map(b => b.d)) : NaN, qv: full ? sum(z.map(b => b.qv)) : NaN,
    doi: fin(o0) && fin(o1) ? (o1 / o0 - 1) * 100 : NaN, hi: z.length ? Math.max(...z.map(b => b.h)) : NaN, lo: z.length ? Math.min(...z.map(b => b.l)) : NaN };
  if (spot5) { const s = spot5.filter(b => b.t >= st && b.t < end); r.sd = s.length === need ? sum(s.map(b => b.d)) : NaN }
  return r;
}
function flowTable(m5c, oim, spot5) {
  const end = flowEnd(m5c, oim); if (!end) return null;
  return { end, rows: [240, 120, 60, 30, 15, 5].map(m => ({ k: m >= 60 ? m / 60 + "H" : m + "m", ...windowStats(m5c, oim, end, m, spot5) })) };
}
function oi5(m5c, oim, end, n) { // τελευταία n κλεισμένα 5λεπτα: ΔOI (ποσότητα), delta, μεταβολή τιμής
  const out = []; for (let i = n; i >= 1; i--) { const a = end - i * M5, b = m5c.find(x => x.t === a), o0 = oim.get(a), o1 = oim.get(a + M5);
    out.push({ t: a, doi: fin(o0) && fin(o1) ? (o1 / o0 - 1) * 100 : NaN, d: b ? b.d : NaN, pr: b ? (b.c / b.o - 1) * 100 : NaN, ok: !!b && fin(o0) && fin(o1) }) }
  return out;
}
function oiBaseline(m5c, oim, end, n) { const a = oi5(m5c, oim, end, n).map(r => Math.abs(r.doi)).filter(fin); return a.length >= 12 ? mean(a) : NaN }

/* ---------- Επίπεδα ---------- */
function equalHL(b, tol, now, minGap) {
  // Ίσα υψηλά/χαμηλά: ≥2 επιβεβαιωμένα swings 15′ σε απόσταση ≤ tol, ≥ minGap μεταξύ τους, ΧΩΡΙΣ κερί να περάσει το επίπεδο ανάμεσα.
  // swept = κάποιο κερί μετά το 2ο άγγιγμα πέρασε πέρα από το επίπεδο (κρατάμε μόνο ενεργά ή πρόσφατα σαρωμένα <8ω)
  const { H, L } = swings(b, 3), out = [];
  for (const [arr, kind] of [[H.filter(x => x.conf < now), "eqh"], [L.filter(x => x.conf < now), "eql"]]) {
    const up = kind === "eqh", used = new Set();
    for (let i = arr.length - 1; i >= 0; i--) { if (used.has(i)) continue; const g = [i];
      for (let j = i - 1; j >= 0; j--) { if (used.has(j) || Math.abs(arr[j].p - arr[i].p) > tol || arr[g[g.length - 1]].t - arr[j].t < minGap) continue;
        const lvl = up ? Math.max(arr[i].p, arr[j].p) : Math.min(arr[i].p, arr[j].p), mid = b.slice(arr[j].i + 1, arr[i].i);
        if (mid.some(c => up ? c.h > lvl + tol * 0.5 : c.l < lvl - tol * 0.5)) break; g.push(j) }
      if (g.length < 2) continue; g.forEach(x => used.add(x));
      const ext = up ? Math.max(...g.map(x => arr[x].p)) : Math.min(...g.map(x => arr[x].p)), lastI = Math.max(...g.map(x => arr[x].i));
      const br = b.slice(lastI + 1).find(c => up ? c.h > ext + tol * 0.25 : c.l < ext - tol * 0.25);
      if (br && now - br.ct > 8 * 36e5) continue;
      out.push({ p: ext, kind, n: g.length, since: arr[g[0]].conf, swept: br ? br.ct : null });
    }
  }
  return out;
}
function supplyDemand(b15, A15, now) { // κανόνας: βάση (κερί εύρους ≤0,6 ATR) + ώθηση ≥1,5 ATR στα επόμενα 3 κεριά · ζώνη = εύρος βάσης · ενεργή αν δεν δοκιμάστηκε
  const z = []; if (!fin(A15)) return z;
  for (let i = 1; i < b15.length - 4; i++) { const x = b15[i]; if (x.h - x.l > 0.6 * A15) continue;
    const nx = b15.slice(i + 1, i + 4), up = Math.max(...nx.map(c => c.h)) - x.h, dn = x.l - Math.min(...nx.map(c => c.l)), mv = nx[nx.length - 1].c - x.c;
    let dir = 0; if (mv >= 1.5 * A15 && up >= 1.5 * A15) dir = 1; else if (-mv >= 1.5 * A15 && dn >= 1.5 * A15) dir = -1; if (!dir) continue;
    const after = b15.slice(i + 4), tested = after.some(c => dir > 0 ? c.l <= x.h : c.h >= x.l), broken = after.some(c => dir > 0 ? c.c < x.l : c.c > x.h);
    z.push({ dir, lo: x.l, hi: x.h, t: x.t, tested, broken, imp: Math.abs(mv) / A15 });
  }
  return z.filter(q => !q.broken).slice(-6);
}
function walls(depth, last, maxPct) {
  if (!depth || !depth.bids) return [];
  const all = [...depth.bids.map(([p, q]) => ({ p: +p, q: +q, s: "b" })), ...depth.asks.map(([p, q]) => ({ p: +p, q: +q, s: "a" }))].filter(x => Math.abs(x.p / last - 1) * 100 <= maxPct);
  if (all.length < 20) return []; const qs = all.map(x => x.q).sort((a, b) => a - b), med = qs[qs.length >> 1];
  return all.filter(x => x.q >= 6 * med).sort((a, b) => b.q - a.q).slice(0, 4).map(x => ({ ...x, x: x.q / med }));
}
// Ιστορικό αντίδρασης: sweep (φιτίλι πέρα + κλείσιμο πίσω), acceptance (2 συνεχόμενα κλεισίματα 15′ πέρα), αντιδράσεις (άγγιγμα ±0,1 ATR και απομάκρυνση ≥0,5 ATR σε 1ω)
function levelHistory(p, side, b5, b15, A, since) {
  const s5 = b5.filter(b => b.t >= since), s15 = b15.filter(b => b.t >= since);
  let sweep = null, acc = null, react = 0, lastR = -Infinity;
  const th = 0.05 * A; for (const b of s5) { if (side > 0 ? (b.h > p + th && b.c < p) : (b.l < p - th && b.c > p)) sweep = { t: b.ct, x: side > 0 ? b.h : b.l } }
  for (let i = 1; i < s15.length; i++) { const a = s15[i - 1], b = s15[i]; if (side > 0 ? (a.c > p && b.c > p) : (a.c < p && b.c < p)) acc = { t: b.ct } }
  for (let i = 0; i < s15.length - 4; i++) { const b = s15[i]; if (b.t - lastR < H1) continue;
    if (Math.abs((side > 0 ? b.h : b.l) - p) <= 0.1 * A) { const nx = s15.slice(i + 1, i + 5), away = side > 0 ? p - Math.min(...nx.map(c => c.l)) : Math.max(...nx.map(c => c.h)) - p; if (away >= 0.5 * A) { react++; lastR = b.t } } }
  return { sweep, acc, react };
}
function buildLevels(X) {
  const { last, A, now } = X, L = [], add = (p, lab, kind, w, extra) => { if (fin(p)) L.push({ p, lab, kind, w, ...extra }) };
  if (X.pd) { add(X.pd.h, "PDH", "tech", 3); add(X.pd.l, "PDL", "tech", 3) }
  if (X.pw) { add(X.pw.h, "PWH", "tech", 3); add(X.pw.l, "PWL", "tech", 3) }
  for (const s of X.ses || []) if (s.started && s.n5 >= 3) { add(s.hi, s.n + " H", "tech", 1.5); add(s.lo, s.n + " L", "tech", 1.5) }
  if (X.vpY) { add(X.vpY.vah, "VAH χθες", "vp", 2); add(X.vpY.poc, "POC χθες", "vp", 2.5); add(X.vpY.val, "VAL χθες", "vp", 2) }
  if (X.vpT && X.vpT.n >= 60) { add(X.vpT.poc, "POC σήμερα", "vp", 1.5); X.vpT.hvn.forEach(p => add(p, "HVN", "vp", 1)); X.vpT.lvn.forEach(p => add(p, "LVN", "vp", .5)) }
  for (const e of X.eq || []) add(e.p, e.kind === "eqh" ? "Equal Highs" : "Equal Lows", "liq", 2 + Math.min(1, (e.n - 2) * .5), { n: e.n });
  for (const sw of (X.sw1h || [])) add(sw.p, sw.k === "H" ? "Swing high 1H" : "Swing low 1H", "tech", 1);
  for (const z of X.sd || []) if (!z.tested) add((z.lo + z.hi) / 2, z.dir > 0 ? "Demand (μη δοκιμ.)" : "Supply (μη δοκιμ.)", "tech", 1.5, { zone: [z.lo, z.hi] });
  for (const w of X.walls || []) add(w.p, w.s === "b" ? "Τοίχος αγορών" : "Τοίχος πωλήσεων", "book", 1, { q: w.q, x: w.x });
  // συγχώνευση κοντινών (≤0,12 ATR) — μόνο πραγματική σύγκλιση· οι τοίχοι μένουν χωριστά (δυναμικοί)
  // ΚΑΝΟΝΑΣ: κάθε επίπεδο κρατά τη ΔΙΚΗ του τιμή αναφοράς (π.χ. POC χθες = η τιμή του προφίλ, ποτέ μέσος όρος). Όταν συγκλίνουν πολλά,
  // η ομάδα παίρνει την τιμή του σημαντικότερου επιπέδου της (m.p = τιμή του labs[0]) και η σύγκλιση ονομάζεται χωριστά (m.conv = {lo,hi}).
  const PRI = l => /PDH|PDL|PWH|PWL/.test(l) ? 0 : /POC|VAH|VAL/.test(l) ? 1 : /Equal/.test(l) ? 2 : /Asia|London|New York/.test(l) ? 3 : /Demand|Supply/.test(l) ? 4 : 5;
  const S = L.filter(x => x.kind !== "book").sort((a, b) => a.p - b.p), M = [];
  for (const x of S) { const y = M.find(z => Math.abs(z.c - x.p) <= 0.12 * A); if (y) { y.src.push({ lab: x.lab, p: x.p, w: x.w }); y.w += x.w; y.kinds.add(x.kind); y.c = y.src.reduce((u, v) => u + v.p, 0) / y.src.length; if (x.zone && !y.zone) y.zone = x.zone; if (x.n && !y.n) y.n = x.n } else M.push({ c: x.p, src: [{ lab: x.lab, p: x.p, w: x.w }], w: x.w, kinds: new Set([x.kind]), zone: x.zone, n: x.n }) }
  for (const m of M) { m.src.sort((a, b) => PRI(a.lab) - PRI(b.lab) || b.w - a.w || Math.abs(a.p - m.c) - Math.abs(b.p - m.c)); m.p = m.src[0].p; m.labs = [...new Set(m.src.map(q => q.lab))];
    const lo = Math.min(...m.src.map(q => q.p)), hi = Math.max(...m.src.map(q => q.p)); m.conv = m.src.length > 1 && hi > lo ? { lo, hi, n: m.src.length } : null }
  for (const w of L.filter(x => x.kind === "book")) M.push({ p: w.p, c: w.p, src: [{ lab: w.lab, p: w.p, w: w.w }], labs: [w.lab], w: w.w, kinds: new Set(["book"]), q: w.q, x: w.x, conv: null });
  const since = now - 3 * D1, since24 = now - D1;
  for (const m of M) { const side = m.p > last ? 1 : -1; m.side = side; m.dist = (m.p - last) / A; m.pct = (m.p / last - 1) * 100;
    m.kind = m.kinds.has("liq") ? "liq" : m.kinds.has("vp") ? "vp" : m.kinds.has("book") ? "book" : "tech";
    if (m.kind !== "book") { const h = levelHistory(m.p, side, X.b5, X.b15, A, since), h24 = levelHistory(m.p, side, X.b5, X.b15, A, since24); m.react = h.react; m.sweep = h24.sweep; m.acc = h24.acc } else { m.react = 0 }
    m.score = m.w + Math.min(3, m.react || 0) * 0.75 + (m.kinds.size > 1 ? 0.5 : 0) }
  return M;
}
function topLevels(M, last, A, n) {
  const near = M.filter(m => Math.abs(m.dist) <= 4);
  const up = near.filter(m => m.p > last).sort((a, b) => b.score - a.score || a.p - b.p).slice(0, n).sort((a, b) => b.p - a.p);
  const dn = near.filter(m => m.p <= last).sort((a, b) => b.score - a.score || b.p - a.p).slice(0, n).sort((a, b) => b.p - a.p);
  return { up, dn };
}

/* ---------- Κατάσταση αγοράς ---------- */
function marketState(X) {
  const { b15, A, last, vpY } = X, out = [];
  const r2 = b => { const z = b; return z.length ? Math.max(...z.map(x => x.h)) - Math.min(...z.map(x => x.l)) : NaN };
  const cur = r2(b15.slice(-8)), hist = []; for (let i = b15.length - 8 - 8; i >= Math.max(0, b15.length - 8 - 192); i -= 8) hist.push(r2(b15.slice(i, i + 8)));
  const avg = mean(hist.filter(fin)), ratio = cur / avg;
  const s1 = X.st && X.st["1H"], s4 = X.st && X.st["4H"];
  let regime = "Ranging"; if (s1 && s1.ok && (s1.code === "up" || s1.code === "dn")) regime = "Trending";
  if (s1 && s1.ok && s1.pend || s4 && s4.ok && s4.pend) regime = "Potential reversal";
  out.push({ t: regime, c: regime === "Potential reversal" ? "w" : "a" });
  if (fin(ratio)) { if (ratio < 0.6) out.push({ t: "Compression", c: "w", d: `εύρος 2ω = ${ratio.toFixed(2)}× μέσου` }); else if (ratio > 1.5) out.push({ t: "Expansion", c: "a", d: `εύρος 2ω = ${ratio.toFixed(2)}× μέσου` }) }
  if (vpY) { const inVA = last <= vpY.vah && last >= vpY.val; out.push({ t: inVA ? "Μέσα στο VA χθες" : last > vpY.vah ? "Πάνω από VAH χθες" : "Κάτω από VAL χθες", c: "a" });
    if (inVA && Math.abs(last - vpY.poc) <= 0.2 * A) out.push({ t: "Χωρίς σαφές πλεονέκτημα (στο POC)", c: "w" }) }
  const d24 = X.b5.slice(-288); if (d24.length >= 200) { const hi = Math.max(...d24.map(b => b.h)), lo = Math.min(...d24.map(b => b.l)), pos = (last - lo) / (hi - lo);
    out.push({ t: pos > 0.5 ? "Premium" : "Discount", c: "", d: `εύρος 24ω ${lo.toPrecision(6)}–${hi.toPrecision(6)} · θέση ${(pos * 100).toFixed(0)}%` }) }
  return { chips: out, ratio };
}

/* ---------- Effort vs Result & ανάγνωση ---------- */
function effort(X) {
  const f = X.flow; if (!f) return null; const r1 = f.rows.find(r => r.mins === 60), r15 = f.rows.find(r => r.mins === 15);
  // κανονικοποίηση delta 1ω με το μέσο |delta| 1ω των τελευταίων ~24ω (από κλεισμένα 5′)
  const b = X.b5c, hours = []; for (let e = f.end; e - H1 >= f.end - 24 * H1; e -= H1) { const z = b.filter(x => x.t >= e - H1 && x.t < e); if (z.length === 12) hours.push({ d: sum(z.map(x => x.d)), qv: sum(z.map(x => x.qv)), mv: Math.abs(z[11].c - z[0].o) }) }
  const avgD = mean(hours.map(h => Math.abs(h.d))), avgQ = mean(hours.map(h => h.qv)), avgM = mean(hours.map(h => h.mv));
  if (!r1 || !fin(r1.d) || !(avgD > 0)) return null;
  const agg = Math.max(-1, Math.min(1, r1.d / (2 * avgD))), mv = (r1.pr / 100) * X.last, res = Math.max(-1, Math.min(1, mv / (2 * avgM)));
  return { agg, res, d1: r1.d, pr1: r1.pr, rv: r1.qv / avgQ, z: r1.d / avgD, mvA: mv / X.A, r15, nH: hours.length };
}
function reading(X) {
  const E = X.ev, st = X.st, lv = X.top, A = X.A, out = { m: [], e: [], conf: "", inv: "", title: "Ασαφής εικόνα", short: "Δεν υπάρχει επαρκής ένδειξη.", lead: 0 };
  if (!E) { out.short = "Λείπουν δεδομένα ροής — δεν βγάζουμε συμπέρασμα."; return out }
  const near = (X.levels || []).filter(m => Math.abs(m.dist) <= 0.3 && m.kind !== "book").sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist))[0];
  const htf = st["1D"] && st["4H"] ? `${st["1D"].lab} 1D / ${st["4H"].lab} 4H` : "—";
  out.m.push(`1ω: τιμή ${sg(E.pr1, 2)}%, delta ${usdS(E.d1)} (${E.z.toFixed(1)}× μέσου), σχετικός όγκος ${E.rv.toFixed(2)}×, κίνηση ${E.mvA.toFixed(2)} ATR.`);
  if (E.r15 && fin(E.r15.d)) out.m.push(`15′: τιμή ${sg(E.r15.pr, 2)}%, delta ${usdS(E.r15.d)}${fin(E.r15.doi) ? `, ΔOI ${sg(E.r15.doi, 2)}%` : ""}.`);
  const aggSide = E.agg > 0.25 ? "αγοραστές" : E.agg < -0.25 ? "πωλητές" : "καμία πλευρά καθαρά", resSide = E.res > 0.25 ? "αγοραστές" : E.res < -0.25 ? "πωλητές" : "κανείς καθαρά";
  if (Math.abs(E.agg) >= 0.5 && Math.abs(E.res) < 0.15 && E.rv >= 1.1) {
    out.title = E.agg < 0 ? "Πιθανή απορρόφηση πωλήσεων" : "Πιθανή απορρόφηση αγορών";
    out.short = E.agg < 0 ? "Οι πωλητές πιέζουν, αλλά η τιμή δεν υποχωρεί." : "Οι αγοραστές πιέζουν, αλλά η τιμή δεν ανεβαίνει.";
    out.e.push(`Μεγάλη επιθετικότητα (${E.z.toFixed(1)}× μέσου) χωρίς αποτέλεσμα (${E.mvA.toFixed(2)} ATR) με όγκο ${E.rv.toFixed(2)}×${near ? `, κοντά σε ${near.labs[0]} ${fmt(near.p)}` : ""} — αξιολογείται ως πιθανή απορρόφηση, όχι βεβαιότητα αντιστροφής.`); out.lead = E.agg < 0 ? 1 : -1;
  } else if (Math.abs(E.agg) >= 0.35 && Math.sign(E.agg) === Math.sign(E.res) && Math.abs(E.res) >= 0.3) {
    out.title = E.agg > 0 ? "Οι αγοραστές έχουν αποτέλεσμα" : "Οι πωλητές έχουν αποτέλεσμα"; out.short = "Επιθετικότητα και αποτέλεσμα στην ίδια πλευρά."; out.lead = Math.sign(E.agg);
    out.e.push(`Επιθετικότητα και κίνηση ευθυγραμμισμένες (${aggSide}).`);
  } else if (Math.abs(E.res) >= 0.35 && Math.sign(E.agg) !== Math.sign(E.res) && Math.abs(E.agg) >= 0.2) {
    out.title = "Κίνηση κόντρα στην πίεση"; out.short = `Η τιμή κινείται προς τους ${resSide}, ενώ επιτίθενται οι ${aggSide}.`; out.lead = Math.sign(E.res);
    out.e.push("Η τιμή πηγαίνει αντίθετα από το delta — συχνά κλείσιμο θέσεων ή παθητικές εντολές· θέλει προσοχή.");
  } else { out.e.push("Επιθετικότητα και αποτέλεσμα χωρίς καθαρό μήνυμα — η εικόνα παραμένει ασαφής.") }
  out.e.unshift(`Γενική τάση: ${htf}. Ενδοημερήσια: ${st["1H"] ? st["1H"].lab : "—"} 1H, ${st["15m"] ? st["15m"].lab : "—"} 15m. Επιθετικότητα: ${aggSide}. Αποτέλεσμα: ${resSide}.`);
  const up = lv && lv.up.length ? lv.up[lv.up.length - 1] : null, dn = lv && lv.dn.length ? lv.dn[0] : null;
  if (up || dn) out.e.push(`Επόμενα επίπεδα: ${up ? `πάνω ${up.labs[0]} ${fmt(up.p)}` : ""}${up && dn ? " · " : ""}${dn ? `κάτω ${dn.labs[0]} ${fmt(dn.p)}` : ""}.`);
  // Επιβεβαίωση/ακύρωση αφορούν ΡΗΤΑ μια υπόθεση: ανοδική (lead>0), καθοδική (lead<0) ή καμία (ουδέτερη εικόνα → δύο χωριστές προϋποθέσεις).
  const cUp = up ? `κλείσιμο 15m πάνω από ${up.labs[0]} ${fmt(up.p)} με ΔOI > 0 και θετικό delta` : "", cDn = dn ? `κλείσιμο 15m κάτω από ${dn.labs[0]} ${fmt(dn.p)} με ΔOI > 0 και αρνητικό delta` : "";
  const xUp = up ? `κλείσιμο 15m πάνω από ${up.labs[0]} ${fmt(up.p)} με θετικό delta` : "", xDn = dn ? `κλείσιμο 15m κάτω από ${dn.labs[0]} ${fmt(dn.p)} με αρνητικό delta` : "";
  if (out.lead > 0) { out.hyp = "ανοδική"; out.conf = cUp; out.inv = xDn }
  else if (out.lead < 0) { out.hyp = "καθοδική"; out.conf = cDn; out.inv = xUp }
  else { out.hyp = "καμία"; out.conf = ""; out.inv = ""; out.neutral = { bull: cUp, bear: cDn } }
  return out;
}
let FMT = v => String(v); const fmt = v => FMT(v);
const sg = (v, d) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d);
const usdS = v => { const a = Math.abs(v), s = v > 0 ? "+" : v < 0 ? "−" : ""; return s + (a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(1) + "M" : (a / 1e3).toFixed(0) + "K") };

/* ---------- Τι άλλαξε (γεγονότα με πραγματική ώρα & τιμή, χωρίς επανάληψη) ---------- */
function changes(X) {
  const ev = [], since = X.now - 8 * H1;
  for (const tf of ["1H", "15m"]) { const s = X.st[tf]; if (!s || !s.ok) continue;
    for (const e of s.ev.filter(e => e.t >= since)) ev.push({ k: `${tf}-${e.type}-${e.t}`, t: e.t, p: e.p, c: e.dir > 0 ? "up" : "dn",
      x: `${e.type === "CHOCH" ? "Πιθανό CHoCH" : e.type === "CONF" ? "Επιβεβαιωμένη αλλαγή δομής" : "BOS"} ${tf} ${e.dir > 0 ? "↑ πάνω από" : "↓ κάτω από"} ${fmt(e.p)}` }) }
  for (const m of (X.levels || []).filter(m => m.kind !== "book" && m.labs.some(l => /PDH|PDL|PWH|PWL|POC|VAH|VAL|Equal|Asia|London|New York/.test(l)))) {
    if (m.sweep && m.sweep.t >= since) ev.push({ k: `sw-${m.labs[0]}-${m.sweep.t}`, t: m.sweep.t, p: m.p, c: "vi", x: `Sweep ${m.labs[0]} ${fmt(m.p)} → επιστροφή (φιτίλι ${fmt(m.sweep.x)})` });
    if (m.acc && m.acc.t >= since) ev.push({ k: `ac-${m.labs[0]}-${m.acc.t}`, t: m.acc.t, p: m.p, c: m.side > 0 ? "up" : "dn", x: `Αποδοχή ${m.side > 0 ? "πάνω" : "κάτω"} από ${m.labs[0]} ${fmt(m.p)} (2 κλεισίματα 15m)` });
  }
  if (X.oiRows && fin(X.oiBase)) for (const r of X.oiRows) if (r.ok && !r.prov && Math.abs(r.doi) > 2.5 * X.oiBase && r.t >= since) ev.push({ k: `oi-${r.t}`, t: r.t + M5, c: r.doi > 0 ? "wa" : "dn", x: `OI ${sg(r.doi, 2)}% σε 5′ — ασυνήθιστο (${(Math.abs(r.doi) / X.oiBase).toFixed(1)}× μέσου)` });
  // αλλαγή κατεύθυνσης delta 15′ (από κλεισμένα 15′): πρόσημο τρέχοντος vs άθροισμα 4 προηγούμενων, μόνο αν το προηγούμενο ήταν καθαρό
  const b = X.b15c.slice(-33), avg = mean(b.map(x => Math.abs(x.d)));
  for (let i = 4; i < b.length; i++) { const prev = sum(b.slice(i - 4, i).map(x => x.d)); if (b[i].t < since) continue;
    if (Math.sign(b[i].d) !== Math.sign(prev) && Math.abs(prev) > 2 * avg && Math.abs(b[i].d) > 0.8 * avg) ev.push({ k: `dl-${b[i].t}`, t: b[i].ct, c: b[i].d > 0 ? "up" : "dn", x: `Delta 15′ γύρισε ${b[i].d > 0 ? "θετικό" : "αρνητικό"} (${usdS(b[i].d)}) μετά από 1ω ${prev > 0 ? "αγορών" : "πωλήσεων"}` }) }
  const m = new Map(); for (const e of ev) m.set(e.k, e);
  return [...m.values()].sort((a, b) => b.t - a.t).slice(0, 6);
}

/* ---------- Τι παρακολουθώ ---------- */
function watch(X) {
  const lv = X.top, A = X.A; if (!lv) return null;
  const up = [...lv.up].sort((a, b) => a.p - b.p), dn = [...lv.dn].sort((a, b) => b.p - a.p);
  const u1 = up[0], u2 = up[1], d1 = dn[0], d2 = dn[1], L = m => m ? `${m.labs[0]} ${fmt(m.p)}` : "—";
  return { bull: { need: u1 ? `ανάκτηση ${L(u1)}` : "—", conf: "κλείσιμο 15m πάνω + ΔOI > 0 + θετικό delta", next: L(u2), inv: d1 ? `κλείσιμο 15m κάτω από ${L(d1)}` : "—" },
           bear: { need: d1 ? `αποδοχή κάτω από ${L(d1)}` : "—", conf: "2 κλεισίματα 15m κάτω + ΔOI > 0 + αρνητικό delta", next: L(d2), inv: u1 ? `κλείσιμο 15m πάνω από ${L(u1)}` : "—" } };
}


/* ---------- Συναρμολόγηση: raw δεδομένα → πλήρης εικόνα (ίδια συνάρτηση σε browser & έλεγχο) ---------- */
function assemble(R, now) {
  const H = {}, ser = (k, step) => { if (!R[k]) return []; const c = clean(R[k].map(kl), step); H[k] = { n: c.a.length, dups: c.dups, gaps: c.gaps, last: c.a.length ? c.a[c.a.length - 1].t : null }; return c.a };
  const b1 = ser("m1", M1), b5 = ser("m5", M5), b15 = ser("m15", M15), b1h = ser("h1", H1), b4 = ser("h4", H4), bd = ser("d1", D1), s5 = R.s5 ? ser("s5", M5) : null;
  const X = { now, H, b1, b5, b15, b1h, b4, bd, s5 };
  X.b5c = closed(b5, now); X.b15c = closed(b15, now); const b1hc = closed(b1h, now), b4c = closed(b4, now), bdc = closed(bd, now);
  X.last = R.price || (b1.length ? b1[b1.length - 1].c : b5.length ? b5[b5.length - 1].c : NaN);
  X.A = atr(b1hc, 14); X.A15 = atr(X.b15c, 14); X.A4 = atr(b4c, 14); X.AD = atr(bdc, 14);
  const day = Math.floor(now / D1) * D1, yd = bd.find(b => b.t === day - D1); X.pd = yd ? { h: yd.h, l: yd.l, t: yd.t } : null;
  const dow = (new Date(day).getUTCDay() + 6) % 7, wk = day - dow * D1, pw = bd.filter(b => b.t >= wk - 7 * D1 && b.t < wk);
  X.pw = pw.length === 7 ? { h: Math.max(...pw.map(b => b.h)), l: Math.min(...pw.map(b => b.l)) } : null;
  X.st = { "1D": structure(bdc, 2, 30), "4H": structure(b4c, 3, 40), "1H": structure(b1hc, 3, 40), "15m": structure(X.b15c, 3, 40) };
  X.st["1D"].bars = bdc.length;
  const l3 = X.b5c.slice(-3), Am = X.A15 || X.A;
  if (l3.length === 3 && fin(Am)) { const mv = l3[2].c - l3[0].o, d = sum(l3.map(b => b.d)), flat = Math.abs(mv) < 0.25 * Am;
    X.mom = { mv, d, lab: flat ? "Ουδέτερο" : mv > 0 ? (d > 0 ? "Ανοδικό" : "Ανοδικό, delta αρνητικό") : (d < 0 ? "Καθοδικό" : "Καθοδικό, delta θετικό"), c: flat ? "mu" : mv > 0 ? "up" : "dn" } }
  // Το βήμα του προφίλ ορίζεται από τα δεδομένα της ΙΔΙΑΣ ημέρας (κλείσιμο χθες / άνοιγμα σήμερα), όχι από την τρέχουσα τιμή:
  // η ολοκληρωμένη χθεσινή ημέρα δίνει πάντα το ίδιο POC/VAH/VAL, όσο κι αν κινηθεί η αγορά σήμερα.
  const y1 = (R.m1y || []).map(kl).filter(b => b.t >= day - D1 && b.t < day).sort((a, b) => a.t - b.t), t1 = b1.filter(b => b.t >= day);
  const stepY = y1.length ? vpStep(y1[y1.length - 1].c) : NaN, stepT = t1.length ? vpStep(t1[0].o) : NaN;
  X.vpY = y1.length >= 1300 ? profile(y1, stepY) : null; X.vpYn = y1.length; if (X.vpY) X.vpY.day = day - D1;
  X.vpT = t1.length ? profile(t1, stepT) : null;
  X.ses = sessions(b5, now);
  const oim = oiMap(R.oih || []); X.oim = oim;
  // προσωρινά σημεία OI (στιγμιότυπα της εφαρμογής στο όριο 5′) ΜΟΝΟ όπου η πηγή δεν έχει δημοσιεύσει ακόμα
  const hk = [...oim.keys()]; X.oiHistLast = hk.length ? Math.max(...hk) : 0; X.oiProv = new Set();
  // Το ζωντανό OI έχει σταθερή απόκλιση από το ιστορικό της πηγής (μετρημένη: BTC −0,004%, XAU −0,05%).
  // Γι' αυτό το προσωρινό σημείο = επίσημο(προηγ. όριο) × στιγμιότυπο(όριο)/στιγμιότυπο(προηγ. όριο): η απόκλιση απαλείφεται. Χωρίς ζεύγος στιγμιοτύπων δεν βγάζουμε προσωρινό.
  const SN = R.oiSnap || {}; for (const t of Object.keys(SN).map(Number).sort((u, v) => u - v)) { if (oim.has(t) || t <= X.oiHistLast) continue; const p0 = SN[t - M5], base = oim.get(t - M5);
    if (p0 && fin(p0.v) && p0.v > 0 && fin(base) && fin(SN[t].v)) { oim.set(t, base * SN[t].v / p0.v); X.oiProv.add(t) } }
  X.kEnd = X.b5c.length ? X.b5c[X.b5c.length - 1].t + M5 : 0;
  const seen = R.oiSeen && R.oiSeen[X.oiHistLast], seenLo = R.oiSeenLo && R.oiSeenLo[X.oiHistLast]; X.srcLag = seen ? seen - X.oiHistLast : NaN; X.srcLagMin = seen && seenLo ? Math.max(0, seenLo - X.oiHistLast) : NaN;   // πόσο μετά το όριο δημοσίευσε η πηγή το τελευταίο επίσημο σημείο (μόνο αν το είδαμε να έρχεται)
  X.flow = flowTable(X.b5c, oim, s5 ? closed(s5, now) : null);
  if (X.flow) { X.oiRows = oi5(X.b5c, oim, X.flow.end, 48); X.oiBase = oiBaseline(X.b5c, oim, X.flow.end, 48);
    for (const r of X.flow.rows) r.prov = X.oiProv.has(r.st) || X.oiProv.has(r.end); for (const r of X.oiRows) r.prov = X.oiProv.has(r.t) || X.oiProv.has(r.t + M5); X.flow.prov = X.oiProv.has(X.flow.end) }
  X.oiNow = R.oi ? +R.oi.openInterest : NaN; X.oiLastHist = X.flow ? oim.get(X.flow.end) : NaN;
  X.funding = R.prem ? +R.prem.lastFundingRate * 100 : NaN; X.mark = R.prem ? +R.prem.markPrice : NaN;
  X.chg24 = R.t24 ? +R.t24.priceChangePercent : NaN;
  const tol = 0.06 * (X.A || 0); X.eq = tol > 0 ? equalHL(X.b15c.slice(-288), tol, now, 2 * H1) : [];
  X.sd = supplyDemand(X.b15c.slice(-200), X.A15, now);
  X.walls = R.depth && fin(X.last) ? walls(R.depth, X.last, 1.2) : [];
  const sw = swings(b1hc.slice(-120), 3); X.sw1h = [...sw.H.slice(-2).map(x => ({ p: x.p, k: "H" })), ...sw.L.slice(-2).map(x => ({ p: x.p, k: "L" }))];
  if (fin(X.A) && fin(X.last)) { X.levels = buildLevels(X); X.top = topLevels(X.levels, X.last, X.A, 3) }
  X.state = fin(X.A) && fin(X.last) ? marketState(X) : { chips: [] };
  X.ev = effort(X); X.read = reading(X); X.chg = changes(X); X.watch = watch(X);
  try { X.sess = sessionStats(X) } catch (e) { X.sess = null; X.sessErr = e.message }
  return X;
}

/* ---------- Συνεδρίες (PHASE 3C): Asia → London → New York, από πραγματικά κεριά 5′/15′ και OI 5′ ---------- */
function oiNear(oim, t, tolMs) { if (oim.has(t)) return oim.get(t); let best = NaN, bd = Infinity; for (const [k, v] of oim) { const d = Math.abs(k - t); if (d < bd && d <= (tolMs || 0)) { bd = d; best = v } } return best }
function oneSession(X, s, prevRef, now) {
  const end = Math.min(s.b, now), z = X.b5.filter(b => b.t >= s.a && b.t < end);
  if (now < s.a || !z.length) return { ...s, started: false };
  const A = X.A, o = z[0].o, c = z[z.length - 1].c, hi = Math.max(...z.map(b => b.h)), lo = Math.min(...z.map(b => b.l)), done = now >= s.b, need = Math.ceil((end - s.a) / M5);
  const r = { ...s, started: true, done, live: !done, o, c, hi, lo, cnt: z.length, need, ok5: z.length >= need - 1, pr: (c / o - 1) * 100, d: sum(z.map(b => b.d)), qv: sum(z.map(b => b.qv)), range: hi - lo, rangeA: fin(A) ? (hi - lo) / A : NaN, pos: hi > lo ? (c - lo) / (hi - lo) : NaN };
  const sp = (X.s5 || []).filter(b => b.t >= s.a && b.t < end); r.sd = X.s5 && sp.length >= z.length - 1 ? sum(sp.map(b => b.d)) : NaN;
  const o0 = oiNear(X.oim, s.a, 0), o1 = done ? oiNear(X.oim, s.b, 0) : (fin(X.oiNow) ? X.oiNow : NaN); r.doi = fin(o0) && fin(o1) ? (o1 / o0 - 1) * 100 : NaN; r.oiLive = !done;
  // Initial Balance = πρώτη ώρα
  const ib = z.filter(b => b.t < s.a + H1); r.ib = ib.length >= 12 ? { hi: Math.max(...ib.map(b => b.h)), lo: Math.min(...ib.map(b => b.l)) } : null; if (r.ib) { r.ib.rangeA = fin(A) ? (r.ib.hi - r.ib.lo) / A : NaN; r.ib.ext = c > r.ib.hi ? "πάνω από το IB" : c < r.ib.lo ? "κάτω από το IB" : "μέσα στο IB" }
  // συμπεριφορά μετά το άνοιγμα (πρώτα 30′ vs συνέχεια)
  const f = z.slice(0, 6); if (f.length === 6 && fin(A)) { const m = f[5].c - o, later = z.slice(6), back = later.some(b => m > 0 ? b.c < o : b.c > o);
    r.open = Math.abs(m) < 0.25 * A ? "ήσυχο άνοιγμα (κίνηση 30′ < 0,25 ATR)" : back ? `ψεύτικη εκκίνηση ${m > 0 ? "↑" : "↓"} — η τιμή γύρισε πίσω από το άνοιγμα` : later.length ? `ώθηση ${m > 0 ? "↑" : "↓"} από το άνοιγμα που κράτησε` : `ώθηση ${m > 0 ? "↑" : "↓"} στα πρώτα 30′` }
  // sweeps επιπέδων αναφοράς μέσα στη συνεδρία (φιτίλι πέρα ≥0,05 ATR + κλείσιμο πίσω) και σπασίματα που κράτησαν
  const refs = []; if (prevRef && prevRef.started) { refs.push([prevRef.hi, prevRef.n + " H", 1], [prevRef.lo, prevRef.n + " L", -1]) } if (X.pd) refs.push([X.pd.h, "PDH", 1], [X.pd.l, "PDL", -1]);
  r.sweeps = []; r.breaks = []; const th = 0.05 * (A || 0);
  for (const [p, lab, side] of refs) { if (!fin(p)) continue; const sw = z.filter(b => side > 0 ? (b.h > p + th && b.c < p) : (b.l < p - th && b.c > p)).pop();
    if (sw) r.sweeps.push({ lab, p, t: sw.ct, x: side > 0 ? sw.h : sw.l }); else if (side > 0 ? c > p + th : c < p - th) r.breaks.push({ lab, p }) }
  // acceptance / rejection ως προς το Value Area της προηγούμενης ημέρας (κλεισίματα 15′ της συνεδρίας)
  if (X.vpY) { const q = X.b15c.filter(b => b.t >= s.a && b.t < end), ab = q.filter(b => b.c > X.vpY.vah).length, be = q.filter(b => b.c < X.vpY.val).length, l2 = q.slice(-2);
    const wU = z.some(b => b.h > X.vpY.vah) && !(l2.length === 2 && l2.every(b => b.c > X.vpY.vah)), wD = z.some(b => b.l < X.vpY.val) && !(l2.length === 2 && l2.every(b => b.c < X.vpY.val));
    r.va = { n: q.length, above: ab, below: be, inside: q.length - ab - be,
      lab: l2.length === 2 && l2.every(b => b.c > X.vpY.vah) ? "Αποδοχή πάνω από VAH" : l2.length === 2 && l2.every(b => b.c < X.vpY.val) ? "Αποδοχή κάτω από VAL" : wU && c <= X.vpY.vah && ab === 0 ? "Απόρριψη στο VAH" : wD && c >= X.vpY.val && be === 0 ? "Απόρριψη στο VAL" : ab > be && ab > 0 ? "Κυρίως πάνω από το VA" : be > ab ? "Κυρίως κάτω από το VA" : "Μέσα στο VA" } }
  return r;
}
function sessionStats(X) {
  const now = X.now, day = Math.floor(now / D1) * D1, T = sessionDefs(day), Y = sessionDefs(day - D1);
  const y = []; for (let i = 0; i < 3; i++) y.push(oneSession(X, Y[i], i ? y[i - 1] : null, now));
  const t = []; for (let i = 0; i < 3; i++) { const r = oneSession(X, T[i], i ? t[i - 1] : y[2], now); const p = y[i];
    if (r.started && p && p.started && p.done) r.cmp = { range: p.range > 0 ? r.range / p.range : NaN, vol: p.qv > 0 ? r.qv / p.qv : NaN, prevPr: p.pr, partial: !r.done }; t.push(r) }
  // παράδοση: τι παρέδωσε η μία συνεδρία στην επόμενη (μόνο από μετρήσεις)
  const hand = (r) => { if (!r || !r.started) return null; const where = !fin(r.pos) ? "" : r.pos > 0.7 ? "κοντά στα υψηλά της" : r.pos < 0.3 ? "κοντά στα χαμηλά της" : "στη μέση του εύρους της";
    const oi = fin(r.doi) ? (Math.abs(r.doi) < 0.15 ? "OI σταθερό" : r.doi > 0 ? `OI ${sg(r.doi, 2)}% (νέες θέσεις)` : `OI ${sg(r.doi, 2)}% (κλείσιμο θέσεων)`) : "OI —";
    const sw = r.sweeps.length ? ` · sweep ${r.sweeps.map(x => x.lab).join(", ")}` : r.breaks.length ? ` · έσπασε ${r.breaks.map(x => x.lab).join(", ")}` : "";
    return `${r.done ? "Έκλεισε" : "Βρίσκεται"} ${where}, τιμή ${sg(r.pr, 2)}%, ${oi}, delta ${usdS(r.d)}${sw}${r.va ? " · " + r.va.lab : ""}.` };
  return { today: t, yesterday: y, handoff: [{ k: "Asia → London", x: hand(t[0]) }, { k: "London → New York", x: hand(t[1]) }], cur: t.findIndex(r => r.live) };
}
const API = { assemble, sessionStats, oneSession, kl, clean, closed, atr, tzOff, localToUtc, sessionDefs, sessions, swings, structure, profile, vpStep, oiMap, flowEnd, windowStats, flowTable, oi5, oiBaseline, equalHL, supplyDemand, walls, levelHistory, buildLevels, topLevels, marketState, effort, reading, changes, watch, setFmt: f => { FMT = f }, usdS, sg, C: { M1, M5, M15, H1, H4, D1 } };
if (typeof module !== "undefined" && module.exports) module.exports = API; else root.TG2C = API;
})(typeof self !== "undefined" ? self : this);

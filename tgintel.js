// TG Πρόβλεψη · 7η καρτέλα «Intel» (Φάση 1). Προσθετική: ΔΕΝ αλλάζει καμία υπάρχουσα καρτέλα, μοντέλο, ειδοποίηση ή workflow.
// Μόνο ανάγνωση δημόσιων δεδομένων Binance (futures + spot) και του events.json. Όλα τα νέα είναι πειραματικά μέχρι να αξιολογηθούν.
// Κανόνες: δεν φτιάχνονται τεχνητές τιμές· ό,τι λείπει γράφεται «—/δεν διαθέσιμο»· κάθε μέτρηση έχει ηλικία· OI σε ΠΟΣΟΤΗΤΑ (όχι $).
(function () {
"use strict";
const FAPI = "https://fapi.binance.com", SAPI = "https://api.binance.com";
const $ = id => document.getElementById(id), fin = Number.isFinite;
const ASSETS = [["BTCUSDT", "BTC", "BTCUSDT"], ["ETHUSDT", "ETH", "ETHUSDT"], ["SOLUSDT", "SOL", "SOLUSDT"], ["XAUUSDT", "GOLD", null]];
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch (e) { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } } };
const nm = s => s === "XAUUSDT" ? "Χρυσός" : s.replace("USDT", "");
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toLocaleString("el-GR", { minimumFractionDigits: v >= 100 ? 2 : 3, maximumFractionDigits: v >= 100 ? 2 : 3 }) : v.toPrecision(4);
const pc = (v, d = 2) => !fin(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",") + "%";
const nn = (v, d = 2) => !fin(v) ? "—" : (v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",");
const usd = v => !fin(v) ? "—" : (v < 0 ? "−" : v > 0 ? "+" : "") + (Math.abs(v) >= 1e9 ? (Math.abs(v) / 1e9).toFixed(2).replace(".", ",") + " δισ." : Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1).replace(".", ",") + " εκ." : Math.round(Math.abs(v) / 1e3) + " χιλ.") + " $";
const hA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const age = t => { if (!t) return "—"; const s = Math.round((Date.now() - t) / 1e3); return s < 90 ? s + "″" : s < 5400 ? Math.round(s / 60) + "′" : Math.round(s / 3600) + "ω" };
const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const sum = a => a.reduce((s, x) => s + x, 0);
const median = a => { const b = a.filter(fin).slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN };

// ---------------- ώρες συνεδριών με σωστή ζώνη ώρας / θερινή ώρα ----------------
function tzOff(tz, ms) { // λεπτά που προσθέτει η ζώνη στο UTC τη στιγμή ms
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 6e4;
}
function localToUtc(tz, y, m, d, hh, mm) { const g = Date.UTC(y, m, d, hh, mm); return g - tzOff(tz, g) * 6e4 }
function sessions(now) { // συνεδρίες της τρέχουσας ημέρας UTC (ώρες τοπικές κάθε αγοράς)
  const D = new Date(now), y = D.getUTCFullYear(), m = D.getUTCMonth(), d = D.getUTCDate();
  return [
    { k: "asia", n: "Ασία (Τόκιο 09:00–15:00)", a: localToUtc("Asia/Tokyo", y, m, d, 9, 0), b: localToUtc("Asia/Tokyo", y, m, d, 15, 0) },
    { k: "london", n: "Λονδίνο (08:00–16:30)", a: localToUtc("Europe/London", y, m, d, 8, 0), b: localToUtc("Europe/London", y, m, d, 16, 30) },
    { k: "ny", n: "Νέα Υόρκη (09:30–16:00)", a: localToUtc("America/New_York", y, m, d, 9, 30), b: localToUtc("America/New_York", y, m, d, 16, 0) }];
}

// ---------------- κοινή μηχανή δεδομένων (ένα σύνολο κλήσεων για όλες τις κάρτες) ----------------
const E = { sym: ls.get("tg.in.sym", "BTCUSDT"), d: {}, at: {}, err: null, pauseUntil: 0, lastOk: 0, walls: {}, busy: false };
async function j(u) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
  try { const r = await fetch(u, { signal: ctl.signal }); if (r.status === 418 || r.status === 429) { E.pauseUntil = Date.now() + 15 * 6e4; throw new Error("όριο Binance (" + r.status + "), παύση 15′") } if (!r.ok) throw new Error("HTTP " + r.status); return await r.json() } finally { clearTimeout(to) }
}
const K = a => a.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5], q: +x[7], tbq: +x[10], ct: +x[6] }));
async function pull(force) {
  if (E.busy || Date.now() < E.pauseUntil) return; E.busy = true;
  const s = E.sym, sp = ASSETS.find(a => a[0] === s)[2], now = Date.now(), d = E.d[s] = E.d[s] || {}, at = E.at[s] = E.at[s] || {};
  const due = (k, ms) => force || !at[k] || now - at[k] >= ms;
  const get = async (k, ms, u, f) => { if (!due(k, ms)) return; try { d[k] = f(await j(u)); at[k] = Date.now() } catch (e) { d[k + "Err"] = e.message; throw e } };
  try {
    await Promise.all([
      get("t24", 30e3, `${FAPI}/fapi/v1/ticker/24hr?symbol=${s}`, x => x),
      get("m1", 20e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=1m&limit=240`, K),
      get("oi", 20e3, `${FAPI}/fapi/v1/openInterest?symbol=${s}`, x => ({ v: +x.openInterest, t: +x.time })),
      get("prem", 60e3, `${FAPI}/fapi/v1/premiumIndex?symbol=${s}`, x => ({ f: +x.lastFundingRate, mark: +x.markPrice, idx: +x.indexPrice })),
      get("book", 30e3, `${FAPI}/fapi/v1/depth?symbol=${s}&limit=500`, x => ({ b: x.bids.map(z => [+z[0], +z[1]]), a: x.asks.map(z => [+z[0], +z[1]]), t: +x.E || Date.now() })),
      get("m5", 300e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=5m&limit=1000`, K),
      get("h1", 300e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=1h&limit=200`, K),
      get("h4", 600e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=4h&limit=120`, K),
      get("d1", 900e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=1d&limit=20`, K),
      get("w1", 1800e3, `${FAPI}/fapi/v1/klines?symbol=${s}&interval=1w&limit=4`, K),
      get("oih", 300e3, `${FAPI}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=288`, x => x.map(z => ({ t: +z.timestamp, v: +z.sumOpenInterest }))),
      sp ? get("s1", 20e3, `${SAPI}/api/v3/klines?symbol=${sp}&interval=1m&limit=240`, K) : Promise.resolve(),
    ].map(p => p.catch(e => { E.err = e.message })));
    if (!EV.list && !EV.busy) loadEvents();
    if (d.m1) { E.lastOk = Date.now(); if (E.err && /HTTP|όριο|abort/.test(E.err) && Date.now() - (at.m1 || 0) < 30e3) E.err = null }
    trackWalls(s, d.book);
  } finally { E.busy = false }
}
const EV = { list: null, busy: false };
async function loadEvents() { EV.busy = true; try { const r = await fetch("events.json", { cache: "no-cache" }); const x = await r.json(); EV.list = (x.events || []).map(e => ({ ...e, t: Date.parse(e.date) })).filter(e => fin(e.t)); EV.upd = x.updated } catch (e) { EV.list = [] } EV.busy = false }

// τοίχοι βιβλίου: ηλικία, μετακίνηση, εξαφάνιση (ακύρωση πριν φτάσει η τιμή) — μόνο από όσα βλέπει η σελίδα από τη στιγμή που άνοιξε
function trackWalls(s, bk) {
  if (!bk) return; const W = E.walls[s] = E.walls[s] || { live: {}, gone: [] }, now = Date.now(); W.polls = (W.polls || 0) + 1;
  const mid = (bk.b[0][0] + bk.a[0][0]) / 2, all = bk.b.map(x => ["b", x[0], x[0] * x[1]]).concat(bk.a.map(x => ["a", x[0], x[0] * x[1]]));
  const med = median(all.map(x => x[2])), big = all.filter(x => x[2] >= Math.max(med * 8, 0)).sort((x, y) => y[2] - x[2]).slice(0, 12);
  const seen = {};
  for (const [sd, p, v] of big) { const k = sd + p; seen[k] = 1; const w = W.live[k]; if (w) { w.last = now; w.v = v; w.n++; w.vmax = Math.max(w.vmax || v, v) } else W.live[k] = { sd, p, v, first: now, last: now, n: 1, p0: W.polls, vmax: v, xmed: v / med } }
  for (const k in W.live) if (!seen[k]) { const w = W.live[k]; const reached = w.sd === "b" ? bk.b[0][0] <= w.p : bk.a[0][0] >= w.p; if (now - w.last > 45e3) { W.gone.unshift({ ...w, at: now, how: reached ? "εκτελέστηκε/φαγώθηκε" : "ακυρώθηκε πριν φτάσει η τιμή" }); delete W.live[k] } }
  W.gone = W.gone.slice(0, 20); W.mid = mid;
}

// ---------------- υπολογισμοί ----------------
function atr(b, n = 14) { if (!b || b.length < n + 1) return NaN; let s = 0; for (let i = b.length - n; i < b.length; i++) s += Math.max(b[i].h, b[i - 1].c) - Math.min(b[i].l, b[i - 1].c); return s / n }
function swings(b, k) { const H = [], L = []; for (let i = k; i < b.length - k; i++) { let hi = true, lo = true; for (let j = i - k; j <= i + k; j++) { if (b[j].h > b[i].h) hi = false; if (b[j].l < b[i].l) lo = false } if (hi) H.push({ t: b[i].t, p: b[i].h }); if (lo) L.push({ t: b[i].t, p: b[i].l }) } return { H, L } }
function structure(b, k) {
  if (!b || b.length < 30) return { s: "—", c: "mut" }; const { H, L } = swings(b.slice(0, -1), k); if (H.length < 2 || L.length < 2) return { s: "μικτή", c: "wa", H, L };
  const hh = H[H.length - 1].p > H[H.length - 2].p, hl = L[L.length - 1].p > L[L.length - 2].p;
  return { s: hh && hl ? "ανοδική (HH+HL)" : !hh && !hl ? "καθοδική (LH+LL)" : hh ? "μικτή (HH+LL)" : "μικτή (LH+HL)", c: hh && hl ? "up" : !hh && !hl ? "dn" : "wa", dir: hh && hl ? 1 : !hh && !hl ? -1 : 0, H, L };
}
function profile(bars) { // ΠΡΟΣΕΓΓΙΣΗ από κεριά 5′ (όγκος μοιρασμένος ομοιόμορφα στο εύρος κάθε κεριού) — ΟΧΙ πραγματικό volume-at-price
  if (!bars || bars.length < 6) return null; const lo = Math.min(...bars.map(b => b.l)), hi = Math.max(...bars.map(b => b.h)); if (!(hi > lo)) return null;
  const N = 80, st = (hi - lo) / N, vol = new Array(N).fill(0);
  for (const b of bars) { const a = Math.max(0, Math.floor((b.l - lo) / st)), z = Math.min(N - 1, Math.floor((b.h - lo) / st)); const n = z - a + 1; for (let i = a; i <= z; i++) vol[i] += b.v / n }
  let poc = 0; for (let i = 1; i < N; i++) if (vol[i] > vol[poc]) poc = i;
  const tot = sum(vol); let a = poc, z = poc, acc = vol[poc];
  while (acc < 0.7 * tot && (a > 0 || z < N - 1)) { const up = z < N - 1 ? vol[z + 1] : -1, dn = a > 0 ? vol[a - 1] : -1; if (up >= dn) acc += vol[++z]; else acc += vol[--a] }
  const P = i => lo + (i + 0.5) * st, sm = vol.map((v, i) => (vol[i - 1] || v) * .25 + v * .5 + (vol[i + 1] || v) * .25), mx = Math.max(...sm);
  const hvn = [], lvn = []; for (let i = 2; i < N - 2; i++) { if (sm[i] > sm[i - 1] && sm[i] >= sm[i + 1] && sm[i] > .6 * mx && i !== poc) hvn.push(P(i)); if (sm[i] < sm[i - 1] && sm[i] <= sm[i + 1] && sm[i] < .25 * mx && i > a && i < z) lvn.push(P(i)) }
  return { poc: P(poc), vah: lo + (z + 1) * st, val: lo + a * st, hvn: hvn.slice(0, 3), lvn: lvn.slice(0, 3), lo, hi, vol, st };
}
const fdelta = b => 2 * b.tbq - b.q; // επιθετικές αγορές − επιθετικές πωλήσεις (σε $, από τα κεριά)

function compute(s) {
  const d = E.d[s] || {}, at = E.at[s] || {}; if (!d.m1 || !d.m5 || !d.h1) return null;
  const now = Date.now(), m1 = d.m1.filter(b => b.ct < now), m5 = d.m5.filter(b => b.ct < now), h1 = d.h1, last = d.m1[d.m1.length - 1].c;
  const A1 = atr(h1.filter(b => b.ct < now)), A15 = atr(m5.slice(-60), 14) * Math.sqrt(3);
  const dayStart = Math.floor(now / 864e5) * 864e5, today = m5.filter(b => b.t >= dayStart), yday = m5.filter(b => b.t >= dayStart - 864e5 && b.t < dayStart);
  const d1 = d.d1 || [], pd = d1.length >= 2 ? d1[d1.length - 2] : null, w1 = d.w1 || [], pw = w1.length >= 2 ? w1[w1.length - 2] : null;
  const S = sessions(now).map(x => { const z = m5.filter(b => b.t >= x.a && b.t < x.b); return { ...x, hi: z.length ? Math.max(...z.map(b => b.h)) : NaN, lo: z.length ? Math.min(...z.map(b => b.l)) : NaN, live: now >= x.a && now < x.b, done: now >= x.b, started: now >= x.a } });
  const ny = S[2], ibBars = m5.filter(b => b.t >= ny.a && b.t < ny.a + 36e5), IB = ibBars.length >= 12 ? { hi: Math.max(...ibBars.map(b => b.h)), lo: Math.min(...ibBars.map(b => b.l)), n: "NY" } : null;
  const lon = S[1], ibL = m5.filter(b => b.t >= lon.a && b.t < lon.a + 36e5), IBL = ibL.length >= 12 ? { hi: Math.max(...ibL.map(b => b.h)), lo: Math.min(...ibL.map(b => b.l)), n: "Λονδίνο" } : null;
  const vpT = profile(today), vpY = profile(yday);
  const st4 = structure(d.h4, 2), st1 = structure(h1, 3);
  // ---- μάχη αγοραστών/πωλητών ----
  const win = n => { const z = m1.slice(-n); if (!z.length) return null; const buy = sum(z.map(b => b.tbq)), sell = sum(z.map(b => b.q - b.tbq)), dp = (z[z.length - 1].c - z[0].o) / z[0].o * 100; return { n, buy, sell, delta: buy - sell, dp, dpA: (z[z.length - 1].c - z[0].o) / A1 } };
  const swin = n => { if (!d.s1) return null; const z = d.s1.filter(b => b.ct < now).slice(-n); if (!z.length) return null; return { delta: sum(z.map(fdelta)), buy: sum(z.map(b => b.tbq)), sell: sum(z.map(b => b.q - b.tbq)) } };
  const B = { w5: win(5), w15: win(15), w60: win(60), p15: (() => { const z = m1.slice(-30, -15); if (z.length < 15) return null; return { delta: sum(z.map(fdelta)), dp: (z[z.length - 1].c - z[0].o) / z[0].o * 100 } })(), s5: swin(5), s15: swin(15), s60: swin(60) };
  // αποτελεσματικότητα: κίνηση τιμής (σε ATR 1ω) ανά «μονάδα προσπάθειας» = καθαρό delta / διάμεσο |delta| 15′ των τελευταίων 4 ωρών
  const blk15 = []; for (let i = m1.length - 240; i + 15 <= m1.length; i += 15) if (i >= 0) { const z = m1.slice(i, i + 15); blk15.push({ t: z[0].t, delta: sum(z.map(fdelta)), dpA: (z[z.length - 1].c - z[0].o) / A1, buy: sum(z.map(b => b.tbq)), sell: sum(z.map(b => b.q - b.tbq)) }) }
  const unit = median(blk15.map(x => Math.abs(x.delta))) || NaN;
  const eff = z => { if (!z || !fin(unit) || !(unit > 0)) return NaN; const e = z.delta / unit; return Math.abs(e) < 0.3 ? NaN : z.dpA / e }; // >0: η τιμή πάει προς την πλευρά των επιθετικών
  const effNow = eff(blk15.length ? { delta: sum(blk15.slice(-4).map(x => x.delta)), dpA: sum(blk15.slice(-4).map(x => x.dpA)) } : null);
  const effPrev = eff(blk15.length >= 12 ? { delta: sum(blk15.slice(-12, -4).map(x => x.delta)), dpA: sum(blk15.slice(-12, -4).map(x => x.dpA)) } : null);
  // ---- OI (ποσότητα συμβολαίων) ----
  const oih = (d.oih || []).filter(x => fin(x.v)), oiNow = d.oi && d.oi.v;
  const oiAgo = mins => { const t = now - mins * 6e4; let best = null; for (const x of oih) if (x.t <= t) best = x; return best ? best.v : NaN };
  const OI = { now: oiNow, c15: fin(oiNow) ? (oiNow / oiAgo(15) - 1) * 100 : NaN, c60: fin(oiNow) ? (oiNow / oiAgo(60) - 1) * 100 : NaN, c240: fin(oiNow) ? (oiNow / oiAgo(240) - 1) * 100 : NaN, prev15: (oiAgo(15) / oiAgo(30) - 1) * 100, age: d.oi && d.oi.t, histAge: at.oih };
  OI.acc = OI.c15 - OI.prev15;
  const p15 = B.w15 ? B.w15.dp : NaN, p60 = B.w60 ? B.w60.dp : NaN;
  // ---- βιβλίο ----
  let BK = null; if (d.book && d.book.b.length) { const mid = (d.book.b[0][0] + d.book.a[0][0]) / 2, band = .005; const bs = sum(d.book.b.filter(x => x[0] >= mid * (1 - band)).map(x => x[0] * x[1])), as = sum(d.book.a.filter(x => x[0] <= mid * (1 + band)).map(x => x[0] * x[1])); const cov = Math.min(mid - d.book.b[d.book.b.length - 1][0], d.book.a[d.book.a.length - 1][0] - mid) / mid * 100; BK = { mid, imb: bs / (bs + as), bs, as, cov, spr: (d.book.a[0][0] - d.book.b[0][0]) / mid * 1e4 } }
  // ---- συμπίεση / επιτάχυνση ----
  const r60 = m1.slice(-60), rng60 = r60.length ? (Math.max(...r60.map(b => b.h)) - Math.min(...r60.map(b => b.l))) / A1 : NaN;
  const ranges = []; for (let i = 0; i + 12 <= m5.length; i += 12) { const z = m5.slice(i, i + 12); ranges.push((Math.max(...z.map(b => b.h)) - Math.min(...z.map(b => b.l)))) }
  const compPct = fin(rng60) && ranges.length > 20 ? ranges.filter(r => r < rng60 * A1).length / ranges.length : NaN;
  const vol15 = sum(m1.slice(-15).map(b => b.q)), volBase = median(blk15.slice(0, -1).map((x, i) => sum(m1.slice(m1.length - 240 + i * 15, m1.length - 225 + i * 15).map(b => b.q))));
  const VA = fin(volBase) && volBase > 0 ? vol15 / volBase : NaN;
  const PA = B.w15 && B.p15 ? Math.abs(B.w15.dp) / Math.max(1e-6, Math.abs(B.p15.dp)) : NaN;
  return { oiAgo, win, swin, s, now, last, A1, A15, S, IB, IBL, vpT, vpY, pd, pw, st4, st1, B, blk15, unit, effNow, effPrev, OI, p15, p60, BK, rng60, compPct, VA, PA, prem: d.prem, t24: d.t24, m5, h1, today, ages: { m1: at.m1, s1: at.s1, oi: d.oi && d.oi.t, book: at.book, m5: at.m5, oih: at.oih } };
}

// ---------------- Market Transition ----------------
// Αποτελεσματικότητα = κίνηση τιμής (σε ATR 1ω) ανά «μονάδα προσπάθειας» (καθαρό delta / διάμεσο |delta| 15′ των 4 ωρών), με πρόσημο ώστε >0 = η τιμή πάει προς την πλευρά των επιθετικών.
// «Πριν» = 3ωρο→1ωρο πριν, «τώρα» = τελευταία ώρα. Αν το «τώρα» είναι ≤0 η τιμή πήγε ΑΝΤΙΘΕΤΑ — δεν λέμε «x% λιγότερο» (θα έβγαινε >100%).
function effTxt(what, verb, X) {
  const a = X.effPrev, b = X.effNow, u = X.unit;
  const per = v => nn(Math.abs(v), 2) + " ATR";
  if (!(b > 0)) return `Οι ${what === "πωλήσεων" ? "πωλήσεις" : "αγορές"} δεν μετακινούν πια την τιμή προς την πλευρά τους: πριν κάθε μονάδα ${what} (${usd(u).replace("+", "")}) ${verb} την τιμή ${per(a)}, την τελευταία ώρα η τιμή κινήθηκε αντίθετα (${per(b)}).`;
  return `Κάθε μονάδα ${what} (${usd(u).replace("+", "")}) μετακινεί την τιμή ${per(b)} έναντι ${per(a)} πριν — ${Math.round((1 - b / a) * 100)}% λιγότερο.`;
}
function transition(X) {
  const pro = [], con = [], sup = []; const T = X.st4.dir || 0, T1 = X.st1.dir || 0, trend = T !== 0 ? T : T1;
  const m5 = X.m5, lb = m5.slice(-24), prior = m5.slice(-96, -24);
  const lowNew = prior.length ? Math.min(...prior.map(b => b.l)) - Math.min(...lb.map(b => b.l)) : NaN; // >0: νέο χαμηλό
  const highNew = prior.length ? Math.max(...lb.map(b => b.h)) - Math.max(...prior.map(b => b.h)) : NaN;
  const d2 = sum(X.blk15.slice(-8).map(b => b.delta)), dp2 = sum(X.blk15.slice(-8).map(b => b.dpA)), d1 = sum(X.blk15.slice(-4).map(b => b.delta)), dp1 = sum(X.blk15.slice(-4).map(b => b.dpA));
  const big = X.unit > 0 ? Math.abs(d1) / (X.unit * 4) : NaN; // σχετική ένταση της τελευταίας ώρας
  const effDrop = fin(X.effNow) && fin(X.effPrev) && X.effPrev > 0 ? 1 - X.effNow / X.effPrev : NaN;
  let phase = "Ισορροπία / χωρίς καθαρή τάση", code = "range", col = "bl", text = "";
  const S1 = X.st1, h1 = X.h1.filter(b => b.ct < X.now), lastH = h1[h1.length - 1];
  const lastLH = S1.H && S1.H.length ? S1.H[S1.H.length - 1].p : NaN, lastHL = S1.L && S1.L.length ? S1.L[S1.L.length - 1].p : NaN;
  const recent = h1.slice(-6);
  const brokeUp = fin(lastLH) && recent.some(b => b.c > lastLH), brokeDn = fin(lastHL) && recent.some(b => b.c < lastHL);
  // πραγματική ώρα επιβεβαίωσης: κλείσιμο του ΠΡΩΤΟΥ κεριού 1ω μετά το swing που έκλεισε πέρα από αυτό (από τα δεδομένα, ίδια σε κάθε συσκευή)
  const firstClose = (sw, f) => { if (!sw) return null; const b = h1.find(x => x.t > sw.t && f(x.c)); return b ? b.ct + 1 : null };
  const confUpT = brokeUp ? firstClose(S1.H[S1.H.length - 1], c => c > lastLH) : null, confDnT = brokeDn ? firstClose(S1.L[S1.L.length - 1], c => c < lastHL) : null;
  const absorbSell = d1 < 0 && big >= 1.3 && dp1 > -0.15, absorbBuy = d1 > 0 && big >= 1.3 && dp1 < 0.15;
  if (trend < 0) {
    pro.push(`Η δομή είναι καθοδική (4ω: ${X.st4.s} · 1ω: ${X.st1.s}).`);
    if (fin(lowNew) && lowNew > 0.2 * X.A1 && dp2 < -0.3) { phase = "Η πτώση συνεχίζεται"; code = "cont"; col = "dn"; sup.push(`Νέο χαμηλό τις τελευταίες 2 ώρες (κάτω από το προηγούμενο κατά ${nn(lowNew / X.A1, 2)} ATR).`) }
    else { phase = "Η πτωτική τάση παραμένει"; code = "trend"; col = "dn" }
    if (d2 < 0 && dp2 > -0.3) { pro.push(`Οι πωλητές ήταν επιθετικοί τις 2 τελευταίες ώρες (delta ${usd(d2)}), αλλά η τιμή κινήθηκε μόλις ${nn(dp2, 2)} ATR.`); phase = "Οι πωλητές χάνουν αποτελεσματικότητα"; code = "exh"; col = "wa" }
    if (fin(effDrop) && effDrop > 0.5 && d1 < 0) { pro.push(effTxt("πωλήσεων", "έριχνε", X)); if (code !== "cont") { phase = "Οι πωλητές χάνουν αποτελεσματικότητα"; code = "exh"; col = "wa" } }
    if (absorbSell) { pro.push(`Ισχυρές πωλήσεις την τελευταία ώρα (${nn(big, 1)}× του συνηθισμένου) χωρίς πτώση τιμής → πιθανή απορρόφηση.`); phase = "Πιθανή απορρόφηση πωλήσεων"; code = "abs"; col = "wa" }
    if ((code === "exh" || code === "abs") && X.OI.c60 < -0.3 && X.p60 > 0) pro.push(`Το OI πέφτει (${pc(X.OI.c60)}) ενώ η τιμή ανεβαίνει → κλείσιμο shorts.`);
    if ((code === "exh" || code === "abs") && d1 > 0) { pro.push(`Το delta της τελευταίας ώρας γύρισε θετικό (${usd(d1)}).`); phase = "Πιθανή μετάβαση — όχι επιβεβαιωμένη"; code = "trans"; col = "wa" }
    if (brokeUp && lastH && lastH.c > lastLH) { phase = "Επιβεβαιωμένη αλλαγή δομής 1ω (κλείσιμο πάνω από το τελευταίο LH)"; code = "conf"; col = "up"; pro.push(`Κλείσιμο 1ω πάνω από ${px(lastLH)}${confUpT ? ` — επιβεβαίωση στο κλείσιμο του κεριού ${hA(confUpT)}` : ""}.`) }
    else if (brokeUp && lastH && lastH.c < lastLH) { phase = "Αποτυχημένη αντιστροφή — η πτώση ξαναπαίρνει τον έλεγχο"; code = "fail"; col = "dn"; con.push(`Η τιμή είχε κλείσει πάνω από ${px(lastLH)} αλλά γύρισε από κάτω.`) }
    if (code !== "cont" && fin(lowNew) && lowNew > 0.2 * X.A1) sup.push("Έγινε νέο χαμηλό πρόσφατα — η πτώση δεν έχει σταματήσει.");
    if (X.OI.c60 > 0.5 && X.p60 < 0) sup.push(`Πιθανά νέα shorts (OI ${pc(X.OI.c60)} με τιμή ${pc(X.p60)}) — συμβατό, όχι βέβαιο.`);
  } else if (trend > 0) {
    pro.push(`Η δομή είναι ανοδική (4ω: ${X.st4.s} · 1ω: ${X.st1.s}).`);
    if (fin(highNew) && highNew > 0.2 * X.A1 && dp2 > 0.3) { phase = "Η άνοδος συνεχίζεται"; code = "cont"; col = "up"; sup.push(`Νέο υψηλό τις τελευταίες 2 ώρες.`) }
    else { phase = "Η ανοδική τάση παραμένει"; code = "trend"; col = "up" }
    if (d2 > 0 && dp2 < 0.3) { pro.push(`Οι αγοραστές ήταν επιθετικοί (delta ${usd(d2)}), αλλά η τιμή κινήθηκε μόλις ${nn(dp2, 2)} ATR.`); phase = "Οι αγοραστές χάνουν αποτελεσματικότητα"; code = "exh"; col = "wa" }
    if (fin(effDrop) && effDrop > 0.5 && d1 > 0) { pro.push(effTxt("αγορών", "ανέβαζε", X)); if (code !== "cont") { phase = "Οι αγοραστές χάνουν αποτελεσματικότητα"; code = "exh"; col = "wa" } }
    if (absorbBuy) { pro.push(`Ισχυρές αγορές την τελευταία ώρα (${nn(big, 1)}× του συνηθισμένου) χωρίς άνοδο τιμής → πιθανή απορρόφηση/διανομή.`); phase = "Πιθανή απορρόφηση αγορών (διανομή)"; code = "abs"; col = "wa" }
    if ((code === "exh" || code === "abs") && d1 < 0) { pro.push(`Το delta της τελευταίας ώρας γύρισε αρνητικό (${usd(d1)}).`); phase = "Πιθανή μετάβαση — όχι επιβεβαιωμένη"; code = "trans"; col = "wa" }
    if (brokeDn && lastH && lastH.c < lastHL) { phase = "Επιβεβαιωμένη αλλαγή δομής 1ω (κλείσιμο κάτω από το τελευταίο HL)"; code = "conf"; col = "dn"; pro.push(`Κλείσιμο 1ω κάτω από ${px(lastHL)}${confDnT ? ` — επιβεβαίωση στο κλείσιμο του κεριού ${hA(confDnT)}` : ""}.`) }
    else if (brokeDn && lastH && lastH.c > lastHL) { phase = "Αποτυχημένη αντιστροφή — η άνοδος ξαναπαίρνει τον έλεγχο"; code = "fail"; col = "up"; con.push(`Η τιμή είχε κλείσει κάτω από ${px(lastHL)} αλλά γύρισε από πάνω.`) }
    if (code !== "cont" && fin(highNew) && highNew > 0.2 * X.A1) sup.push("Έγινε νέο υψηλό πρόσφατα — η άνοδος δεν έχει σταματήσει.");
    if (X.OI.c60 > 0.5 && X.p60 > 0) sup.push(`Πιθανά νέα longs (OI ${pc(X.OI.c60)} με τιμή ${pc(X.p60)}) — συμβατό, όχι βέβαιο.`);
  } else {
    pro.push(`Η δομή είναι μικτή (4ω: ${X.st4.s} · 1ω: ${X.st1.s}).`);
    if (absorbSell) { phase = "Ισορροπία με απορρόφηση πωλήσεων"; code = "abs"; col = "wa"; pro.push("Επιθετικές πωλήσεις χωρίς πτώση τιμής.") }
    if (absorbBuy) { phase = "Ισορροπία με απορρόφηση αγορών"; code = "abs"; col = "wa"; pro.push("Επιθετικές αγορές χωρίς άνοδο τιμής.") }
  }
  const T_ = { cont: "Η κίνηση συνεχίζεται. Οι έλεγχοι της κάρτας δεν εντόπισαν ένδειξη αλλαγής — αυτό δεν την αποκλείει.", trend: "Η τάση παραμένει. Οι έλεγχοι της κάρτας δεν εντόπισαν εξάντληση — αυτό δεν αποδεικνύει ότι δεν υπάρχει.", exh: "Η τάση παραμένει, αλλά η πλευρά που την οδηγεί χάνει αποτελεσματικότητα. Παρακολουθούμε πιθανή αλλαγή συμπεριφοράς — όχι αντιστροφή ακόμα.", abs: "Η επιθετική πλευρά συναντά παθητικές εντολές που απορροφούν. Αν συνεχιστεί και ακολουθήσει reclaim, μπορεί να ξεκινήσει μετάβαση.", trans: "Συγκεντρώνονται ενδείξεις μετάβασης, αλλά η δομή δεν έχει αλλάξει. Μην το θεωρείς αντιστροφή μέχρι να επιβεβαιωθεί.", conf: "Η δομή 1 ώρας άλλαξε. Η μετάβαση επιβεβαιώθηκε στο 1ω — το 4ω δεν έχει ακόμα.", fail: "Η προσπάθεια αντιστροφής απέτυχε και η αρχική τάση συνεχίζει.", range: "Η αγορά κινείται σε ισορροπία. Οι ευκαιρίες είναι στα άκρα του εύρους." };
  text = T_[code] || "";
  const confT = code === "conf" ? (col === "up" ? confUpT : confDnT) : null;
  // ---- ΜΟΝΟ για την κάρτα A (12/12): διόρθωση μέσα στην τάση, σωστή στήλη, ασυμφωνία μεθόδων δομής ----
  // Τα πεδία phase/code/col/text μένουν ΙΔΙΑ για Radar, Daily Plan, Trade Guardian· η κάρτα A διαβάζει τα aPhase/aCode/aCol/aText.
  const PB = { con: 0.5, phase: 1.0 };   // ATR σε 2ω — ΠΕΙΡΑΜΑΤΙΚΑ όρια, αξιολογούνται
  let aPhase = phase, aCode = code, aCol = col, aText = text; const notes = [];
  // κάθε στοιχείο μπαίνει στη στήλη ανάλογα με την ΥΠΟΘΕΣΗ της φάσης: τάση/συνέχεια/αποτυχημένη αντιστροφή = η τάση συνεχίζει·
  // εξάντληση/απορρόφηση/μετάβαση/αντιστροφή = η τάση αδυνατίζει ή αλλάζει
  const trendHyp = code === "cont" || code === "trend" || code === "fail";
  (trendHyp ? pro : con).push(...sup);   // «νέο υψηλό/χαμηλό», «νέα longs/shorts» στηρίζουν τη συνέχεια της τάσης
  if (trend !== 0) {
    const against = trend > 0 ? d2 < 0 && dp2 <= -PB.con : d2 > 0 && dp2 >= PB.con;   // η αντίθετη πλευρά πιέζει ΜΕ αποτέλεσμα (όχι εξάντληση)
    const isPull = against && Math.abs(dp2) >= PB.phase && (code === "trend" || code === "cont");
    const col2 = trendHyp && !isPull ? con : pro;   // πίεση κόντρα στην τάση: «κατά» της συνέχειας, «υπέρ» διόρθωσης/μετάβασης/αντιστροφής
    if (against) col2.push(`Οι ${trend > 0 ? "πωλητές" : "αγοραστές"} πιέζουν με αποτέλεσμα τις 2 τελευταίες ώρες (delta ${usd(d2)}, τιμή ${dp2 > 0 ? "+" : ""}${nn(dp2, 2)} ATR).`);
    const oiAgainst = trend > 0 ? X.OI.c60 < -0.3 && X.p60 < -0.2 : X.OI.c60 < -0.3 && X.p60 > 0.2;
    if (oiAgainst) col2.push(`${trend > 0 ? "Πιθανό κλείσιμο longs" : "Πιθανό κλείσιμο shorts"} (OI ${pc(X.OI.c60)} με τιμή ${pc(X.p60)}) — συμβατό, όχι βέβαιο.`);
    if (isPull) {
      aPhase = trend > 0 ? "Διόρθωση μέσα σε ανοδική τάση" : "Ανοδική αντίδραση μέσα σε καθοδική τάση"; aCode = "pull"; aCol = "wa";
      aText = `Αντίδραση κόντρα στην τάση με πραγματική πίεση (${nn(Math.abs(dp2), 2)} ATR σε 2ω). Δεν είναι εξάντληση (εκεί η πλευρά της τάσης πιέζει χωρίς αποτέλεσμα) ούτε αντιστροφή (εκεί σπάει η δομή 1ω) — η δομή 1ω δεν έχει σπάσει.` }
    else if (code === "trend" && con.length) aText = "Η τάση παραμένει, αλλά υπάρχουν στοιχεία κατά — δες παρακάτω.";
  }
  // κίνηση χωρίς νέο OI (κάλυψη shorts / κλείσιμο longs) — ΜΟΝΟ περιγραφή στην κάρτα A, όχι σήμα· δεν αλλάζει phase/code/col
  // (η «παγίδα» που ακολουθεί ελέγχθηκε σε 29 ημέρες BTC/ETH/SOL και δεν έδωσε πλεονέκτημα — γι' αυτό καμία πρόβλεψη)
  let cover = null;
  try { const bb = m5.filter(b => b.ct < X.now).slice(-24), A = X.A1;
    if (fin(A) && A > 0 && bb.length >= 6 && X.oiAgo) { let best = null;
      for (let j = 0; j < bb.length; j++) for (let k = 1; k <= 3 && j + k - 1 < bb.length; k++) { const e = j + k - 1, mv = bb[e].c - bb[j].o;
        if (Math.abs(mv) < A || (best && Math.abs(mv) <= Math.abs(best.mv))) continue;
        const o0 = X.oiAgo((X.now - bb[j].t) / 6e4), o1 = X.oiAgo((X.now - bb[e].ct - 1) / 6e4), doi = (o1 / o0 - 1) * 100;
        if (fin(doi) && doi <= 0.15) best = { mv, doi, t: bb[j].t } }
      if (best) { const up = best.mv > 0; cover = { up, t: best.t, atr: Math.abs(best.mv) / A, doi: best.doi };
        const txt = `${up ? "Άνοδος" : "Πτώση"} ${nn(Math.abs(best.mv) / A, 1)} ATR στις ${hA(best.t).slice(0, 5)} χωρίς νέο OI (${pc(best.doi)}) — ${up ? "κάλυψη shorts, όχι νέοι αγοραστές" : "κλείσιμο longs, όχι νέοι πωλητές"}. Περιγραφή, όχι σήμα.`;
        const sameAsHyp = trendHyp && trend !== 0 && (up ? trend > 0 : trend < 0);
        (sameAsHyp ? con : notes).push(txt);
        if (sameAsHyp && code === "cont" && aCode === "cont") aText = `Η κίνηση συνεχίζεται, αλλά ${up ? "η άνοδος" : "η πτώση"} έγινε χωρίς νέο OI (${up ? "κάλυψη shorts" : "κλείσιμο longs"}) — δεν την επιβεβαιώνουν νέες θέσεις.` } } } catch (e) { }
  // ασυμφωνία μεθόδων δομής (swing HH/HL εδώ, BOS στο Multi-Timeframe) — αναφέρεται, οι υπολογισμοί δεν αλλάζουν
  let ms = null;   // κατάσταση δομής 1ω / 4ω από τους ΥΠΑΡΧΟΝΤΕΣ υπολογισμούς του Multi-Timeframe (μόνο ανάγνωση)
  try { const MT = window.TGMTF && window.TGMTF.analyze(X.s); if (MT && MT.ok) { const w = d => d > 0 ? "ανοδική" : d < 0 ? "καθοδική" : "μικτή";
    for (const [lab, sw, m] of [["1ω", X.st1.dir || 0, MT.T["1H"]], ["4ω", X.st4.dir || 0, MT.T["4H"]]]) if (m && m.ok && sw !== m.dir) notes.push(`Ασυμφωνία μεθόδων δομής ${lab}: σειρά swing = ${w(sw)}, τελευταίο BOS = ${w(m.dir)}${m.bos ? ` (${m.bos.d > 0 ? "↑" : "↓"} ${px(m.bos.lvl)}, ${hA(m.bos.t).slice(0, 5)})` : ""}.`);
    ms = mtfStruct(MT) } } catch (e) { }
  // επιβεβαιωμένη αλλαγή 1ω της κάρτας ≠ επιβεβαιωμένη αλλαγή 4ω — μόνο διατύπωση της κάρτας A (code/phase για Radar ίδια)
  if (code === "conf") {
    aPhase = phase.replace("Επιβεβαιωμένη αλλαγή δομής 1ω", "Αλλαγή δομής 1ω");
    const h4 = ms && ms.h4, same = h4 && h4.ok && h4.d === (col === "up" ? 1 : -1);
    aText = `Η δομή 1 ώρας άλλαξε (κλείσιμο 1ω πέρα από το τελευταίο swing). ${h4 && h4.ok ? (h4.st === "conf" && same ? "Το 4ω έχει επίσης επιβεβαιωμένη αλλαγή δομής (2ο BOS) προς την ίδια κατεύθυνση." : h4.st === "mid" && same ? "Στο 4ω: πιθανή αλλαγή 4H — υποστήριξη από μικρότερα timeframes (CHoCH 4ω με συμφωνία 2ω και 1ω, χωρίς 2ο BOS)." : h4.st === "choch" && same ? "Στο 4ω υπάρχει αλλαγή χαρακτήρα προς την ίδια κατεύθυνση, χωρίς ακόμα επιβεβαίωση." : `Το 4ω δεν έχει επιβεβαιώσει (δομή 4ω: ${h4.w}) — μια αλλαγή 1ω μέσα σε αμετάβλητο 4ω είναι συχνά βαθύτερη διόρθωση.`) : "Η δομή 4ω δεν είναι διαθέσιμη."}` }
  return { phase, code, col, text, pro, con, d1, d2, dp1, dp2, effDrop, confT, aPhase, aCode, aCol, aText, notes, ms, cover };
}

// Κατάσταση δομής 1ω / 4ω για την κάρτα A — διαβάζει ΜΟΝΟ τα αποτελέσματα του TGMTF.analyze (BOS / CHoCH), δεν υπολογίζει δομή.
// Ίδιοι κανόνες με το MTF: CHoCH = πρώτο BOS αντίθετης κατεύθυνσης· φρέσκο αν < 8ω (1ω) / 24ω (4ω)·
// επιβεβαίωση 4ω = 2ο BOS στη νέα κατεύθυνση Ή συμφωνία δομής 2ω και 1ω. Χωρίς retest.
function mtfStruct(MT) {
  const RU = (window.TGMTF && window.TGMTF.RULES) || {}, win = { "1H": RU.choch1h || 8 * 36e5, "4H": RU.choch4h || 24 * 36e5 }, now = MT.now || Date.now();
  const w = d => d > 0 ? "ανοδική" : d < 0 ? "καθοδική" : "μικτή", T = MT.T;
  const one = tf => { const m = T[tf]; if (!m || !m.ok) return { ok: false };
    const ch = m.choch && now - m.choch.t < win[tf] ? m.choch : null, nNew = ch ? m.ev.filter(e => e.t >= ch.t && e.d === ch.d).length : 0;
    const mid = tf === "4H" ? T["2H"] && T["2H"].ok && T["2H"].dir === (ch && ch.d) && T["1H"].dir === (ch && ch.d) : false;
    const st = !ch ? "hold" : tf !== "4H" ? "chg" : nNew >= 2 ? "conf" : mid ? "mid" : "choch";   // ίδιοι όροι με το MTF· διαφέρει μόνο η διατύπωση (2ο BOS vs συμφωνία 2ω+1ω)
    return { ok: true, d: m.dir, w: w(m.dir), st, ch, nNew, mid, bos: m.bos } };
  return { h1: one("1H"), h4: one("4H") } }

function structBox(ms) {
  if (!ms) return `<div class="inSm mut" style="margin-top:8px">Δομή 1ω / 4ω: τα δεδομένα του Multi-Timeframe δεν είναι ακόμα διαθέσιμα.</div>`;
  const c = d => d > 0 ? "up" : d < 0 ? "dn" : "mut", ar = d => d > 0 ? "▲" : d < 0 ? "▼" : "•", tm = t => hA(t).slice(0, 5);
  const ev = e => e ? `${e.d > 0 ? "↑" : "↓"} ${px(e.lvl)} · ${tm(e.t)}` : "—";
  const row = (lab, m, tf) => { if (!m.ok) return `<div><span>Δομή ${lab}</span><b class="mut">—</b><span>χωρίς αρκετά κεριά</span></div>`;
    const dirW = m.ch ? (m.ch.d > 0 ? "ανοδική" : "καθοδική") : "";
    const head = m.st === "conf" ? `<b class="${c(m.ch.d)}">${ar(m.ch.d)} Επιβεβαιωμένη αλλαγή δομής 4H → ${dirW}</b>`
      : m.st === "mid" ? `<b class="wa">${ar(m.ch.d)} Πιθανή αλλαγή 4H — υποστήριξη από μικρότερα timeframes (→ ${dirW})</b>`
      : m.st === "chg" ? `<b class="${c(m.ch.d)}">${ar(m.ch.d)} Αλλαγή δομής 1ω → ${dirW}</b>`
      : m.st === "choch" ? `<b class="wa">${ar(m.ch.d)} Αλλαγή χαρακτήρα 4ω → ${dirW} · ανεπιβεβαίωτη</b>`
      : `<b class="${c(m.d)}">${ar(m.d)} ${m.w[0].toUpperCase() + m.w.slice(1)} · χωρίς πρόσφατη αλλαγή</b>`;
    const sub = m.st === "conf" ? `CHoCH ${ev(m.ch)} · 2ο BOS 4ω στη νέα κατεύθυνση`
      : m.st === "mid" ? `CHoCH ${ev(m.ch)} · συμφωνούν 2ω και 1ω · χωρίς 2ο BOS 4ω`
      : m.st === "chg" ? `CHoCH ${ev(m.ch)} · μόνο 1ω — δεν είναι αλλαγή τάσης 4ω`
      : m.st === "choch" ? `CHoCH ${ev(m.ch)} · χρειάζεται 2ο BOS ή συμφωνία 2ω+1ω`
      : `τελευταίο BOS ${ev(m.bos)}`;
    return `<div><span>Δομή ${lab}</span>${head}<span>${sub}</span></div>` };
  const a = ms.h1, b = ms.h4, rel = a.ok && b.ok && a.d && b.d ? (a.d === b.d ? (b.st === "choch" ? `1ω και 4ω δείχνουν ${b.w} τελευταίο BOS, αλλά η αλλαγή 4ω δεν έχει επιβεβαιωθεί.` : `1ω και 4ω συμφωνούν (${b.w}).`) : b.st === "hold" ? `Το 1ω (${a.w}) κινείται κόντρα στο 4ω (${b.w}) — αλλαγή 1ω μέσα σε 4ω που δεν έχει αλλάξει (συχνά διόρθωση).` : `Το 4ω άλλαξε (${b.w}), το 1ω (${a.w}) δεν έχει ακολουθήσει ακόμα.`) : "";
  return `<div class="inSm" style="margin-top:10px"><b>Δομή 1ω / 4ω</b> <span class="mut">(από το Multi-Timeframe, μέθοδος BOS)</span></div><div class="kv">${row("1ω", a, "1H")}${row("4ω", b, "4H")}</div>${rel ? `<div class="inSm" style="margin-top:4px">${rel}</div>` : ""}` }

// ---------------- επίπεδα (Liquidity Map) ----------------
function levels(X) {
  const L = [], dayS = Math.floor(X.now / 864e5) * 864e5, add = (p, lab, kind, w, since) => { if (fin(p)) L.push({ p, lab, kind, w: w || 1, since: since || null }) };
  const CONF = 6 * 3e5; // ένα swing 5′ επιβεβαιώνεται 5 κεριά μετά το κερί του (+ το ίδιο)
  if (X.pd) { add(X.pd.h, "Χθεσινό υψηλό (PDH)", "tech", 3, dayS); add(X.pd.l, "Χθεσινό χαμηλό (PDL)", "tech", 3, dayS) }
  if (X.pw) { add(X.pw.h, "Υψηλό προηγ. εβδομάδας", "tech", 3); add(X.pw.l, "Χαμηλό προηγ. εβδομάδας", "tech", 3) }
  for (const s of X.S) if (s.started) { add(s.hi, `Υψηλό ${s.n.split(" (")[0]}`, "tech", 2, s.a); add(s.lo, `Χαμηλό ${s.n.split(" (")[0]}`, "tech", 2, s.a) }
  for (const ib of [X.IBL, X.IB]) if (ib) { add(ib.hi, `IB ${ib.n} υψηλό`, "tech", 2); add(ib.lo, `IB ${ib.n} χαμηλό`, "tech", 2) }
  if (X.vpY) { add(X.vpY.vah, "Χθεσινό VAH", "vp", 2); add(X.vpY.poc, "Χθεσινό POC", "vp", 2); add(X.vpY.val, "Χθεσινό VAL", "vp", 2) }
  if (X.vpT) { add(X.vpT.vah, "Σημερινό VAH", "vp", 2); add(X.vpT.poc, "Σημερινό POC", "vp", 2); add(X.vpT.val, "Σημερινό VAL", "vp", 2); X.vpT.hvn.forEach(p => add(p, "HVN (σήμερα)", "vp", 1)); X.vpT.lvn.forEach(p => add(p, "LVN (σήμερα)", "vp", 1)) }
  const sw = swings(X.m5.slice(-576), 5), tol = 0.05 * X.A1;
  for (const arr of [[sw.H, "Ίσα υψηλά (πιθανά stops από πάνω)"], [sw.L, "Ίσα χαμηλά (πιθανά stops από κάτω)"]]) { const a = arr[0], used = new Set(); for (let i = 0; i < a.length; i++) { if (used.has(i)) continue; const g = [i]; for (let k = i + 1; k < a.length; k++) if (!used.has(k) && Math.abs(a[i].p - a[k].p) <= tol && a[k].t - a[i].t > 36e5) g.push(k); if (g.length > 1) { g.forEach(x => used.add(x)); const ct = g.map(x => a[x].t + CONF).sort((u, v) => u - v); add(sum(g.map(x => a[x].p)) / g.length, arr[1] + (g.length > 2 ? " ×" + g.length : ""), "liq", 2, ct[1]) } } }
  const lastH = sw.H.slice(-3), lastL = sw.L.slice(-3); lastH.forEach(x => add(x.p, "Swing high 5′", "tech", 1, x.t + CONF)); lastL.forEach(x => add(x.p, "Swing low 5′", "tech", 1, x.t + CONF));
  const W = E.walls[X.s]; if (W) for (const k in W.live) { const w = W.live[k]; if (Date.now() - w.first > 60e3) add(w.p, `Τοίχος ${w.sd === "b" ? "αγορών" : "πωλήσεων"} ${usd(w.v).replace("+", "")} · ${age(w.first)}`, "book", 2, w.first) }
  const up = L.filter(x => x.p > X.last).sort((a, b) => a.p - b.p), dn = L.filter(x => x.p <= X.last).sort((a, b) => b.p - a.p);
  const merge = arr => { const o = []; for (const x of arr) { const y = o.find(z => Math.abs(z.p - x.p) <= 0.08 * X.A1); if (y) { if (!y.labs.includes(x.lab)) y.labs.push(x.lab); y.w += x.w; y.kinds.add(x.kind); if (x.since && (!y.since || x.since < y.since)) y.since = x.since } else o.push({ p: x.p, labs: [x.lab], w: x.w, kinds: new Set([x.kind]), since: x.since }) } return o };
  // V2: δομικά επίπεδα ΧΩΡΙΣ τοίχους (οι τοίχοι είναι δυναμικά — δεν δημιουργούν/βαραίνουν ζώνες setup)
  const S_ = L.filter(x => x.kind !== "book"), sUp = S_.filter(x => x.p > X.last).sort((a, b) => a.p - b.p), sDn = S_.filter(x => x.p <= X.last).sort((a, b) => b.p - a.p);
  return { up: merge(up).slice(0, 7), dn: merge(dn).slice(0, 7), all: merge(L.slice().sort((a, b) => a.p - b.p)),
    sUp: merge(sUp), sDn: merge(sDn), sAll: merge(S_.slice().sort((a, b) => a.p - b.p)), dyn: wallsInfo(X) };
}
// Δυναμικά επίπεδα: τοίχοι order book με βαθμό σταθερότητας (ηλικία · % παρουσίας στις αναγνώσεις · μέγεθος vs διάμεσο)
function wallsInfo(X) {
  const W = E.walls[X.s]; if (!W) return []; const now = Date.now();
  return Object.values(W.live).map(w => { const ageS = (now - w.first) / 1e3, polls = Math.max(1, (W.polls || 1) - (w.p0 || 0) + 1), pres = Math.min(1, w.n / polls);
    const stab = ageS >= 300 && pres >= 0.8 ? "σταθερός" : ageS >= 120 && pres >= 0.6 ? "μέτριος" : "ασταθής";
    return { sd: w.sd, p: w.p, v: w.v, ageS, pres, xmed: w.xmed || null, stab } }).sort((a, b) => Math.abs(a.p - X.last) - Math.abs(b.p - X.last));
}

// ---------------- Radar (πειραματικό) ----------------
function radar(X, LV, TR) {
  const out = [], A = X.A1, now = X.now;
  // υποψήφια επίπεδα: ισχυρά (βάρος ≥3), έως 3 ATR. LONG = στηρίξεις κάτω ή ζώνη που η τιμή είναι ακόμα μέσα· SHORT αντίστοιχα.
  // κάθε επίπεδο ανήκει σε ΜΙΑ πλευρά: χαμηλά/VAL/στηρίξεις → LONG, υψηλά/VAH → SHORT· αν είναι ανάμικτο, κρίνει η θέση της τιμής.
  const side = z => { const lo = z.labs.filter(l => /χαμηλ|Χαμηλ|low|VAL|αγορών/.test(l)).length, hi = z.labs.filter(l => /υψηλ|Υψηλ|high|VAH|πωλήσεων/.test(l)).length; return lo > hi ? 1 : hi > lo ? -1 : z.p <= X.last ? 1 : -1 };
  const pick = dir => { const c = (LV.all || []).filter(z => z.w >= 3 && Math.abs(z.p - X.last) <= 3 * A && side(z) === dir && (dir > 0 ? z.p <= X.last + 0.45 * A : z.p >= X.last - 0.45 * A)).sort((u, v) => Math.abs(u.p - X.last) - Math.abs(v.p - X.last)); return c[0] || null };
  const mk = (z, dir) => {
    if (!z) return null; const zoneA = Math.min(z.p - 0.1 * A, z.p + 0.1 * A), zoneB = Math.max(z.p - 0.1 * A, z.p + 0.1 * A), inv = z.p - dir * 0.45 * A;
    const tgtArr = dir > 0 ? LV.up : LV.dn, t1 = tgtArr.find(q => dir > 0 ? q.p > X.last + 0.3 * A : q.p < X.last - 0.3 * A), t2 = t1 && tgtArr.find(q => dir > 0 ? q.p > t1.p + 0.3 * A : q.p < t1.p - 0.3 * A);
    const dist = (X.last - z.p) * dir, distA = dist / A;                              // από το ΚΕΝΤΡΟ (επίπεδο)
    const edge = dir > 0 ? X.last - zoneB : zoneA - X.last, edgeA = edge / A;          // από το ΠΛΗΣΙΕΣΤΕΡΟ όριο (≤0 = μέσα στη ζώνη)
    const inZone = X.last >= zoneA && X.last <= zoneB;
    const entryNow = X.last, risk = Math.abs(entryNow - inv), rr = t1 ? Math.abs(t1.p - entryNow) / Math.max(risk, 1e-9) : NaN, rrPlan = t1 ? Math.abs(t1.p - z.p) / Math.abs(z.p - inv) : NaN, rrPlan2 = t2 ? Math.abs(t2.p - z.p) / Math.abs(z.p - inv) : NaN;
    let st = "WATCH", why = "";
    if (distA < -0.45) { st = "INVALIDATED"; why = "η τιμή πέρασε το επίπεδο ακύρωσης" }
    else if (inZone || (distA < 0 && distA >= -0.45)) { st = "ΣΤΗ ΖΩΝΗ"; why = distA < 0 && !inZone ? "η τιμή πέρασε το επίπεδο (πιθανό sweep) — αναμονή reclaim" : "αναμονή trigger (sweep + reclaim + αλλαγή delta)" }
    else if (edgeA <= 0.6) { st = "APPROACHING"; why = "η τιμή πλησιάζει — προετοιμασία" }
    else { why = "η ζώνη απέχει — παρακολούθηση" }
    const flow = TR.d1 * dir > 0, absorb = TR.code === "abs";
    if (st === "ΣΤΗ ΖΩΝΗ" && (flow || absorb)) { st = "ARMED"; why = absorb ? "πιθανή απορρόφηση στη ζώνη" : "το delta γύρισε υπέρ της πλευράς" }
    // προειδοποίηση συμφωνίας με το Market Transition (δεν ακυρώνει τη στρατηγική)
    let warn = "";
    if (dir < 0 && (TR.code === "exh" || TR.code === "abs" || TR.code === "trans") && TR.d1 <= 0 && /πωλητ|πωλήσ|μετάβαση/.test(TR.phase)) warn = "Το Market Transition δείχνει ότι οι πωλητές χάνουν αποτελεσματικότητα. Το SHORT σενάριο έχει αυξημένο ρίσκο — δεν ακυρώνεται, αλλά θέλει καθαρό trigger.";
    if (dir > 0 && (TR.code === "exh" || TR.code === "abs" || TR.code === "trans") && TR.d1 >= 0 && /αγοραστ|αγορών|μετάβαση/.test(TR.phase)) warn = "Το Market Transition δείχνει ότι οι αγοραστές χάνουν αποτελεσματικότητα. Το LONG σενάριο έχει αυξημένο ρίσκο — δεν ακυρώνεται, αλλά θέλει καθαρό trigger.";
    if (dir < 0 && TR.code === "conf" && TR.col === "up") warn = "Επιβεβαιωμένη ανοδική αλλαγή δομής 1ω — το SHORT πάει κόντρα στη νέα δομή.";
    if (dir > 0 && TR.code === "conf" && TR.col === "dn") warn = "Επιβεβαιωμένη καθοδική αλλαγή δομής 1ω — το LONG πάει κόντρα στη νέα δομή.";
    return { dir, z, zoneA, zoneB, inv, t1, t2, dist, distA, edge, edgeA, inZone, rr, rrPlan, rrPlan2, st, why, warn, since: z.since, type: dir > 0 ? "Αντίδραση σε στήριξη (sweep & reclaim)" : "Απόρριψη σε αντίσταση (sweep & reclaim)", exp: now + 4 * 36e5 };
  };
  const L = mk(pick(1), 1), S = mk(pick(-1), -1);
  if (L) out.push(L); if (S) out.push(S);
  return out;
}

// ---------------- Radar V2 (10/12, Case #003) ----------------
// Ίδιοι κανόνες ζώνης/ακύρωσης/καταστάσεων με τη V1. Αλλάζει ΜΟΝΟ η επιλογή ζώνης:
//  · μόνο δομικά επίπεδα (οι τοίχοι δείχνονται ως δυναμικά, με σταθερότητα — δεν δημιουργούν ζώνη)
//  · πλευρά από το είδος του επιπέδου· ουδέτερα (POC/HVN κ.λπ.) κρατούν την πλευρά που πήραν πρώτη φορά
//  · LONG και SHORT ανεξάρτητα, «κολλημένα»: η ζώνη αλλάζει μόνο αν ακυρωθεί/εξαφανιστεί >2′ ή αν άλλη ζώνη είναι σαφώς πιο κοντά για ≥2′
//    (ή αμέσως, αν η τιμή είναι ήδη ≤0,6 ATR από τη νέα ζώνη). Τα setups που υπάρχουν ΔΕΝ επηρεάζονται από αλλαγή ζώνης.
//  · σταθερό κλειδί ζώνης (από την τιμή όταν πρωτοεπιλέχθηκε) → σταθερά setup IDs
//  · TP1 έως 2 ATR από τη ζώνη· αν δεν υπάρχει, κρατιέται ο μακρινός με σήμανση «χωρίς κοντινό στόχο»
const RS = {};
function radar2(X, LV, TR) {
  const A = X.A1, now = X.now, R = RS[X.s] = RS[X.s] || { side: [], cur: {}, ch: {} };
  if (!LV.sAll || !fin(A)) return [];
  const loR = /χαμηλ|Χαμηλ|low|VAL|PDL/, hiR = /υψηλ|Υψηλ|high|VAH|PDH/;
  const side = z => { const lo = z.labs.filter(l => loR.test(l)).length, hi = z.labs.filter(l => hiR.test(l)).length; if (lo !== hi) return lo > hi ? 1 : -1;
    let m = R.side.find(q => Math.abs(q.p - z.p) <= 0.1 * A && now - q.t < 4 * 36e5); if (!m) { m = { p: z.p, d: z.p <= X.last ? 1 : -1, t: now }; R.side.push(m); R.side = R.side.slice(-40) } return m.d };
  const ok = (z, dir) => z.w >= 3 && Math.abs(z.p - X.last) <= 3 * A && side(z) === dir && (dir > 0 ? z.p <= X.last + 0.45 * A : z.p >= X.last - 0.45 * A);
  const out = [];
  for (const dir of [1, -1]) {
    const C = LV.sAll.filter(z => ok(z, dir)).sort((u, v) => Math.abs(u.p - X.last) - Math.abs(v.p - X.last)), best = C[0] || null;
    let cur = R.cur[dir];
    if (cur) { const m = LV.sAll.find(z => Math.abs(z.p - cur.p) <= 0.25 * A && z.w >= 3 && side(z) === dir);
      if (m) { cur.z = m; cur.seen = now } 
      const gone = now - cur.seen > 120e3, inval = (X.last - (cur.p - dir * 0.45 * A)) * dir < 0, far = Math.abs(cur.p - X.last) > 3 * A;
      if (inval || gone || far) { cur = null; R.cur[dir] = null } }
    if (best && (!cur || Math.abs(best.p - cur.p) > 0.25 * A)) {
      if (!cur) { cur = R.cur[dir] = { p: best.p, z: best, seen: now, t0: now, key: Math.round(best.p * 100) }; R.ch[dir] = null }
      else { const c = R.ch[dir]; const closer = Math.abs(best.p - X.last) + 0.25 * A < Math.abs(cur.z.p - X.last);
        if (!closer) R.ch[dir] = null; else if (!c || Math.abs(c.p - best.p) > 0.25 * A) R.ch[dir] = { p: best.p, t: now };
        else if (now - c.t >= 120e3 || (dir > 0 ? X.last - (best.p + 0.1 * A) : (best.p - 0.1 * A) - X.last) <= 0.6 * A) { /* 2′ μόνο για αντικατάσταση· αν η τιμή φτάνει ήδη στη νέα ζώνη, αλλάζει αμέσως */ cur = R.cur[dir] = { p: best.p, z: best, seen: now, t0: now, key: Math.round(best.p * 100) }; R.ch[dir] = null } }
    } else R.ch[dir] = null;
    if (!cur) continue;
    const z = cur.z, zoneA = z.p - 0.1 * A, zoneB = z.p + 0.1 * A, inv = z.p - dir * 0.45 * A;
    const tg = (dir > 0 ? LV.sUp : LV.sDn) || [], beyond = q => dir > 0 ? q.p > X.last + 0.3 * A : q.p < X.last - 0.3 * A;
    const far = tg.find(beyond), near = tg.find(q => beyond(q) && Math.abs(q.p - z.p) <= 2 * A), t1 = near || far, t2 = t1 && tg.find(q => dir > 0 ? q.p > t1.p + 0.3 * A : q.p < t1.p - 0.3 * A);
    const dist = (X.last - z.p) * dir, distA = dist / A, edge = dir > 0 ? X.last - zoneB : zoneA - X.last, edgeA = edge / A, inZone = X.last >= zoneA && X.last <= zoneB;
    const risk = Math.abs(X.last - inv), rr = t1 ? Math.abs(t1.p - X.last) / Math.max(risk, 1e-9) : NaN, rrPlan = t1 ? Math.abs(t1.p - z.p) / Math.abs(z.p - inv) : NaN, rrPlan2 = t2 ? Math.abs(t2.p - z.p) / Math.abs(z.p - inv) : NaN;
    let st = "WATCH", why = "η ζώνη απέχει — παρακολούθηση";
    if (distA < -0.45) { st = "INVALIDATED"; why = "η τιμή πέρασε το επίπεδο ακύρωσης" }
    else if (inZone || (distA < 0 && distA >= -0.45)) { st = "ΣΤΗ ΖΩΝΗ"; why = distA < 0 && !inZone ? "η τιμή πέρασε το επίπεδο (πιθανό sweep) — αναμονή reclaim" : "αναμονή trigger (sweep + reclaim + αλλαγή delta)" }
    else if (edgeA <= 0.6) { st = "APPROACHING"; why = "η τιμή πλησιάζει — προετοιμασία" }
    if (st === "ΣΤΗ ΖΩΝΗ" && (TR.d1 * dir > 0 || TR.code === "abs")) { st = "ARMED"; why = TR.code === "abs" ? "πιθανή απορρόφηση στη ζώνη" : "το delta γύρισε υπέρ της πλευράς" }
    let warn = "";
    if (dir < 0 && /exh|abs|trans/.test(TR.code) && TR.d1 <= 0 && /πωλητ|πωλήσ|μετάβαση/.test(TR.phase)) warn = "Το Market Transition δείχνει ότι οι πωλητές χάνουν αποτελεσματικότητα. Το SHORT σενάριο έχει αυξημένο ρίσκο — δεν ακυρώνεται, αλλά θέλει καθαρό trigger.";
    if (dir > 0 && /exh|abs|trans/.test(TR.code) && TR.d1 >= 0 && /αγοραστ|αγορών|μετάβαση/.test(TR.phase)) warn = "Το Market Transition δείχνει ότι οι αγοραστές χάνουν αποτελεσματικότητα. Το LONG σενάριο έχει αυξημένο ρίσκο — δεν ακυρώνεται, αλλά θέλει καθαρό trigger.";
    if (dir < 0 && TR.code === "conf" && TR.col === "up") warn = "Επιβεβαιωμένη ανοδική αλλαγή δομής 1ω — το SHORT πάει κόντρα στη νέα δομή.";
    if (dir > 0 && TR.code === "conf" && TR.col === "dn") warn = "Επιβεβαιωμένη καθοδική αλλαγή δομής 1ω — το LONG πάει κόντρα στη νέα δομή.";
    const walls = (LV.dyn || []).filter(w => Math.abs(w.p - z.p) <= 0.3 * A);
    out.push({ v: 2, key: cur.key, held: now - cur.t0, dir, z, zoneA, zoneB, inv, t1, t2, t1far: far || null, farTP: !near && !!far, dist, distA, edge, edgeA, inZone, rr, rrPlan, rrPlan2, st, why, warn, walls, since: z.since, type: dir > 0 ? "Αντίδραση σε στήριξη (sweep & reclaim)" : "Απόρριψη σε αντίσταση (sweep & reclaim)", exp: now + 4 * 36e5 });
  }
  return out;
}

// ---------------- Market Memory ----------------
function memoryPush(s, TR, X) {
  const key = "tg.in.mem." + s, M = ls.get(key, []), now = Date.now(), last = M[M.length - 1];
  if (!last || last.code !== (TR.aCode || TR.code)) { M.push({ t: now, code: TR.aCode || TR.code, phase: TR.aPhase || TR.phase, col: TR.aCol || TR.col, px: X.last, confT: TR.confT || null }); ls.set(key, M.filter(x => now - x.t < 3 * 864e5).slice(-60)) }
  return ls.get(key, []);
}
function reconstruct(X) { // ανακατασκευή σημερινής ιστορίας από ΠΡΑΓΜΑΤΙΚΑ δεδομένα (5′ κεριά + OI 5′) σε 2ωρα μπλοκ
  const d = E.d[X.s] || {}, oih = d.oih || [], out = [], start = Math.floor(X.now / 864e5) * 864e5;
  for (let a = start; a < X.now; a += 2 * 36e5) {
    const z = X.m5.filter(b => b.t >= a && b.t < a + 2 * 36e5); if (z.length < 6) continue;
    const dp = (z[z.length - 1].c / z[0].o - 1) * 100, dl = sum(z.map(fdelta));
    const o0 = oih.filter(x => x.t <= a).pop(), o1 = oih.filter(x => x.t <= Math.min(X.now, a + 2 * 36e5)).pop(); const doi = o0 && o1 ? (o1.v / o0.v - 1) * 100 : NaN;
    let s = dp >= 0 ? (doi > 0.3 ? "Άνοδος με αύξηση OI (πιθανά νέα longs)" : doi < -0.3 ? "Άνοδος με κλείσιμο θέσεων (πιθανό short covering)" : "Άνοδος") : (doi > 0.3 ? "Πτώση με αύξηση OI (πιθανά νέα shorts)" : doi < -0.3 ? "Πτώση με κλείσιμο θέσεων (πιθανό long unwinding)" : "Πτώση");
    if (Math.abs(dp) < 0.15) s = Math.abs(dl) > 0 && Math.sign(dl) !== 0 ? `Σταθεροποίηση· ${dl > 0 ? "αγοραστές" : "πωλητές"} πιο επιθετικοί χωρίς ουσιαστική κίνηση` : "Σταθεροποίηση";
    out.push({ t: a, s, dp, doi, dl });
  }
  return out;
}

// ---------------- παρουσίαση ----------------
const CSS = `
#inCard{padding:14px}#inCard .inTop{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#inCard .inPills{display:flex;gap:6px;flex-wrap:wrap}#inCard .inPills button{background:#0d1524;border:1px solid #1d2a42;color:#b7c3d6;padding:7px 14px;border-radius:99px;font-weight:800;font-size:13px;cursor:pointer}
#inCard .inPills button.on{color:#fff;border-color:rgba(59,130,246,.7);background:linear-gradient(180deg,rgba(59,130,246,.38),rgba(59,130,246,.14))}
#inCard .inHead{display:flex;justify-content:space-between;align-items:flex-end;margin:12px 2px 4px;gap:10px}
#inCard .inPx{font:850 30px -apple-system,BlinkMacSystemFont,Inter,sans-serif;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
#inCard .inSt{font-size:12px;color:#8592a6;text-align:right;line-height:1.5}#inCard .dot{display:inline-block;width:8px;height:8px;border-radius:99px;margin-right:5px;vertical-align:1px}
#inCard .inBox{border:1px solid #22304a;border-radius:18px;padding:14px;margin-top:12px;background:radial-gradient(700px 220px at 0% -10%,rgba(59,130,246,.10),transparent 60%),linear-gradient(180deg,#0e1524,#0a0f1a)}
#inCard .inBox.bwa{border-color:rgba(245,179,1,.45);background:radial-gradient(600px 200px at 0% 0%,rgba(245,179,1,.10),transparent 60%),linear-gradient(180deg,#0f1624,#0a0f1a)}
#inCard .inBox.bup{border-color:rgba(34,197,94,.45)}#inCard .inBox.bdn{border-color:rgba(239,68,68,.45)}
#inCard .inT{font:700 10.5px ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:1.3px;text-transform:uppercase;color:#7f8fa8;display:flex;justify-content:space-between;gap:8px}
#inCard .inBig{font-weight:850;font-size:20px;margin:6px 0 4px;line-height:1.25}
#inCard .inTx{font-size:14px;line-height:1.5;color:#cdd8ea}#inCard .inSm{font-size:12.5px;color:#8592a6;line-height:1.45}
#inCard .up{color:#22c55e}#inCard .dn{color:#ef4444}#inCard .wa{color:#f5b301}#inCard .bl{color:#60a5fa}#inCard .mut{color:#7f8fa8}
#inCard .inEv{margin:8px 0 0;padding:0;list-style:none}#inCard .inEv li{font-size:13.5px;line-height:1.45;padding:3px 0 3px 20px;position:relative}
#inCard .inEv li:before{position:absolute;left:0;top:3px}#inCard .inEv.p li:before{content:"✔";color:#22c55e}#inCard .inEv.c li:before{content:"✖";color:#ef4444}
#inCard .inAcc{border:1px solid #1d2a42;border-radius:16px;margin-top:10px;background:linear-gradient(180deg,#0d1422,#0a0f1a);overflow:hidden}
#inCard .inAcc>summary{list-style:none;cursor:pointer;padding:13px 14px;display:flex;align-items:center;gap:10px}#inCard .inAcc>summary::-webkit-details-marker{display:none}
#inCard .inAcc>summary .ti{font-weight:800;font-size:15px}#inCard .inAcc>summary .su{font-size:12.5px;color:#8592a6;margin-left:auto;text-align:right;max-width:55%}
#inCard .inAcc>summary .pin{border:0;background:transparent;color:#55627a;font-size:15px;cursor:pointer;padding:0 2px}#inCard .inAcc>summary .pin.on{color:#f5b301}
#inCard .inAcc .bd{padding:0 14px 14px}
#inCard .kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}
#inCard .kv>div{border:1px solid #1a2740;border-radius:12px;padding:8px 10px;background:#0a101b}#inCard .kv b{display:block;font-size:16px;margin-top:2px;font-variant-numeric:tabular-nums}
#inCard .kv span{font-size:11px;color:#7f8fa8;letter-spacing:.3px}
#inCard .bat{display:flex;height:22px;border-radius:10px;overflow:hidden;margin:8px 0 4px;font-weight:800;font-size:12px}
#inCard .bat div{display:flex;align-items:center;padding:0 8px;white-space:nowrap}
#inCard .lad{display:grid;grid-template-columns:86px 1fr 64px;gap:0;font-size:13px;font-variant-numeric:tabular-nums}
#inCard .lad>div{padding:6px 6px;border-bottom:1px solid #131d30}#inCard .lad .now{background:linear-gradient(90deg,rgba(59,130,246,.35),rgba(59,130,246,.05));font-weight:850}
#inCard .tag{display:inline-block;font-size:10.5px;padding:1px 6px;border-radius:99px;border:1px solid;margin-left:4px;vertical-align:1px}
#inCard .st{display:inline-block;font:800 11.5px ui-monospace,Menlo,monospace;padding:4px 10px;border-radius:99px;border:1px solid;letter-spacing:.6px}
#inCard .bar{height:8px;border-radius:99px;background:#16223a;overflow:hidden;margin-top:5px}#inCard .bar i{display:block;height:100%;border-radius:99px}
#inCard .row{display:flex;justify-content:space-between;gap:10px;align-items:center}
#inCard .exp{font-size:11.5px;color:#7f8fa8;border-top:1px dashed #22304a;margin-top:10px;padding-top:8px}
#inCard svg{display:block;width:100%;height:auto}
#inCard .note{margin-top:10px;padding:9px 11px;border-radius:12px;background:rgba(59,130,246,.07);border:1px solid rgba(59,130,246,.25);font-size:12.5px;color:#b7c3d6;line-height:1.45}
#inCard .tl{border-left:2px solid #22304a;margin:8px 0 0 6px;padding-left:12px}#inCard .tl div{position:relative;padding:4px 0;font-size:13.5px}#inCard .tl div:before{content:"";position:absolute;left:-17px;top:10px;width:8px;height:8px;border-radius:99px;background:var(--c,#60a5fa)}
#inCard .sub{border-top:1px solid var(--line);margin-top:12px}#inCard .sub>summary{list-style:none;cursor:pointer;padding:11px 0 2px;color:#60a5fa;font-weight:700;font-size:13.5px;display:flex;justify-content:space-between}#inCard .sub>summary::-webkit-details-marker{display:none}#inCard .sub>summary:after{content:"⌄";font-size:16px}#inCard .sub[open]>summary:after{content:"⌃"}
#inCard .lm{display:flex;flex-direction:column;gap:6px;margin-top:8px}#inCard .lm div{display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;font-size:14px;border-left:3px solid}
#inCard .lm .a{background:rgba(239,68,68,.08);border-color:var(--dn)}#inCard .lm .b{background:rgba(34,197,94,.08);border-color:var(--up)}#inCard .lm .n{background:linear-gradient(90deg,rgba(59,130,246,.35),rgba(59,130,246,.12));border-color:var(--acc);font-weight:850;font-size:16px}
#inCard .lm b{font-variant-numeric:tabular-nums;font-size:15px}#inCard .lm small{color:#8592a6;font-size:11.5px;margin-left:6px}
#inCard .two{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}#inCard .side{border-radius:14px;padding:12px;text-align:center;border:1px solid var(--line)}
#inCard .side.g{background:rgba(34,197,94,.08);border-color:rgba(34,197,94,.35)}#inCard .side.r{background:rgba(239,68,68,.08);border-color:rgba(239,68,68,.35)}
#inCard .side .big{font-size:30px;font-weight:850;font-variant-numeric:tabular-nums}#inCard .lbl{font:700 10.5px ui-monospace,Menlo,monospace;letter-spacing:1.2px;color:#7f8fa8;text-transform:uppercase;margin-top:12px}
#inCard .sc{border:1px solid var(--line);border-radius:14px;padding:11px 12px;margin-top:8px;background:var(--g-tile,#0a101b)}#inCard .sc.l{border-left:3px solid var(--up)}#inCard .sc.s{border-left:3px solid var(--dn)}
#inCard .entry{margin-top:10px;padding:11px 12px;border-radius:12px;border:1px dashed}
#tgNav.has7{width:calc(100vw - 12px);max-width:620px;gap:1px;padding:4px}#tgNav.has7 button{padding:8px 0;letter-spacing:-.35px;text-overflow:clip}
@media(max-width:480px){#tgNav.has7 button{font-size:10px}#tgNav.has7 button b{font-size:16px}}
@media(max-width:420px){#inCard .lad{grid-template-columns:74px 1fr 54px;font-size:12.5px}#inCard .inPx{font-size:26px}}`;

const ST_COL = { "WATCH": "#60a5fa", "APPROACHING": "#f5b301", "ΣΤΗ ΖΩΝΗ": "#f5b301", "ARMED": "#fb923c", "TRIGGERED": "#22c55e", "ACTIVE": "#22c55e", "INVALIDATED": "#ef4444", "EXPIRED": "#7f8fa8", "TOO LATE": "#ef4444", "COMPLETED": "#7f8fa8", "NO TRADE": "#7f8fa8" };
function chip(st) { const c = ST_COL[st] || "#60a5fa"; return `<span class="st" style="color:${c};border-color:${c}66;background:${c}14">${st}</span>` }
function bar(v, max, col) { const w = Math.max(2, Math.min(100, Math.abs(v) / max * 100)); return `<div class="bar"><i style="width:${w}%;background:${col}"></i></div>` }

function svgTransition(X) { // τιμή 12ω (5′) + delta ανά 15′ (4ω)
  const b = X.m5.slice(-144); if (b.length < 10) return ""; const W = 600, H = 170, ph = 110;
  const lo = Math.min(...b.map(x => x.l)), hi = Math.max(...b.map(x => x.h)), y = p => 8 + (hi - p) / (hi - lo || 1) * (ph - 16);
  const path = b.map((x, i) => (i ? "L" : "M") + (i / (b.length - 1) * W).toFixed(1) + " " + y(x.c).toFixed(1)).join(" ");
  const bl = X.blk15, mx = Math.max(...bl.map(z => Math.abs(z.delta)), 1), x0 = W * (1 - 48 / 144), bw = (W - x0) / Math.max(1, bl.length);
  const bars = bl.map((z, i) => { const h = Math.abs(z.delta) / mx * 40, yy = z.delta >= 0 ? 140 - h : 140; return `<rect x="${(x0 + i * bw + 1).toFixed(1)}" y="${yy.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="${z.delta >= 0 ? "#22c55e" : "#ef4444"}" opacity=".8"/>` }).join("");
  return `<svg viewBox="0 0 ${W} ${H}"><rect x="${x0}" y="0" width="${W - x0}" height="${ph}" fill="rgba(245,179,1,.05)"/><path d="${path}" fill="none" stroke="#60a5fa" stroke-width="2"/><line x1="0" x2="${W}" y1="140" y2="140" stroke="#22304a"/>${bars}<text x="4" y="${H - 4}" fill="#7f8fa8" font-size="11">τιμή 12ω (5′) · κάτω: delta ανά 15′, τελευταίες 4ω (πράσινο αγορές, κόκκινο πωλήσεις)</text></svg>`;
}
function svgRadar(X, r) { // τιμή, ζώνη, στόχοι, ακύρωση
  const pts = [X.last, r.zoneA, r.zoneB, r.inv, r.t1 && r.t1.p, r.t2 && r.t2.p].filter(fin); const lo = Math.min(...pts), hi = Math.max(...pts), pad = (hi - lo) * .12 || X.A1 * .3;
  const W = 600, H = 190, y = p => 10 + (hi + pad - p) / (hi - lo + 2 * pad) * (H - 20), m = X.m5.slice(-60), mlo = Math.min(...m.map(b => b.l)), mhi = Math.max(...m.map(b => b.h));
  const path = m.map((b, i) => (i ? "L" : "M") + (i / (m.length - 1) * 330).toFixed(1) + " " + y(b.c).toFixed(1)).join(" ");
  const line = (p, c, lab, dash) => fin(p) ? `<line x1="0" x2="${W}" y1="${y(p)}" y2="${y(p)}" stroke="${c}" stroke-width="1.4" ${dash ? 'stroke-dasharray="6 5"' : ""}/><text x="${W - 4}" y="${y(p) - 4}" fill="${c}" font-size="12" text-anchor="end">${lab} ${px(p)}</text>` : "";
  const proj = `M330 ${y(X.last)} L420 ${y((r.zoneA + r.zoneB) / 2)} L${r.t1 ? 540 : 470} ${y(r.t1 ? r.t1.p : X.last)}`;
  return `<svg viewBox="0 0 ${W} ${H}"><rect x="0" y="${y(r.zoneB)}" width="${W}" height="${Math.max(4, y(r.zoneA) - y(r.zoneB))}" fill="rgba(245,179,1,.18)"/><text x="6" y="${y(r.zoneB) + 13}" fill="#f5b301" font-size="11.5">ΖΩΝΗ ΕΝΔΙΑΦΕΡΟΝΤΟΣ</text>${line(r.inv, "#ef4444", "ακύρωση", true)}${r.t1 ? line(r.t1.p, "#22c55e", "στόχος 1") : ""}${r.t2 ? line(r.t2.p, "#22c55e", "στόχος 2", true) : ""}<path d="${path}" fill="none" stroke="#60a5fa" stroke-width="2"/><circle cx="330" cy="${y(X.last)}" r="4" fill="#60a5fa"/><path d="${proj}" fill="none" stroke="#f5b301" stroke-width="1.6" stroke-dasharray="4 5" opacity=".75"/><text x="336" y="${y(X.last) - 7}" fill="#60a5fa" font-size="12">${px(X.last)}</text></svg>`;
}

function sub(title, body) { return `<details class="sub"><summary>${title}</summary>${body}</details>` }
function acc(id, icon, title, sub, body) {
  const pins = ls.get("tg.in.pins", []), open = (ls.get("tg.in.open", "") === id) || pins.includes(id);
  return `<details class="inAcc" data-id="${id}"${open ? " open" : ""}><summary><span>${icon}</span><span class="ti">${title}</span><span class="su">${sub}</span><button class="pin${pins.includes(id) ? " on" : ""}" data-pin="${id}" title="Καρφίτσωμα">📌</button></summary><div class="bd">${body}</div></details>`;
}

// ---------------- σταθερή οθόνη κατά την ανανέωση (iPhone, 10/12) ----------------
// Η ανανέωση δεδομένων συνεχίζει, αλλά: (α) δεν ξαναζωγραφίζει την ώρα που ο χρήστης κυλά/αγγίζει, (β) αλλάζει ΜΟΝΟ τις κάρτες
// που άλλαξαν, (γ) κρατά ανοιχτές κάρτες/λεπτομέρειες όπως τις άφησε ο χρήστης, (δ) κρατά την ίδια κάρτα στην ίδια θέση οθόνης.
let lastTouch = 0; let selfScroll = 0; for (const ev of ["touchstart", "touchmove", "scroll", "wheel"]) addEventListener(ev, () => { if (ev === "scroll" && Date.now() - selfScroll < 150) return; lastTouch = Date.now() }, { passive: true });
const busy = () => Date.now() - lastTouch < 800;
const keyOf = (n, i) => (n.dataset && n.dataset.id) || (n.tagName + "." + (n.className || "") + "#" + i);
function patch(el, html) {
  const kids = [...el.children]; let anc = null;
  for (let i = 0; i < kids.length; i++) { const r = kids[i].getBoundingClientRect(); if (r.bottom > 0) { anc = { k: keyOf(kids[i], i), top: r.top }; break } }
  const hadAcc = !!el.querySelector("details.inAcc"), openAcc = new Set([...el.querySelectorAll("details.inAcc[open]")].map(x => x.dataset.id)), openSub = new Set([...el.querySelectorAll("details.sub[open]")].map(x => x.querySelector("summary").textContent));
  const t = document.createElement("template"); t.innerHTML = html; const nk = [...t.content.children];
  E.patchT = Date.now();
  for (const x of t.content.querySelectorAll("details.inAcc")) if (hadAcc) x.open = openAcc.has(x.dataset.id);
  for (const x of t.content.querySelectorAll("details.sub")) x.open = openSub.has(x.querySelector("summary").textContent);
  if (nk.length === kids.length && nk.every((n, i) => keyOf(n, i) === keyOf(kids[i], i))) { nk.forEach((n, i) => { if (n.outerHTML !== kids[i].outerHTML) kids[i].replaceWith(n) }) }
  else el.replaceChildren(...nk);
  if (anc) { const now = [...el.children], i = now.findIndex((n, j) => keyOf(n, j) === anc.k); if (i >= 0) { const d = now[i].getBoundingClientRect().top - anc.top; if (Math.abs(d) > 1) { selfScroll = Date.now(); window.scrollBy(0, d) } } }
}
// Μία γραμμή-απόφαση στην κορυφή του Intel: ΣΥΝΔΥΑΖΕΙ ό,τι ήδη υπολογίζεται (Radar V2, κάρτα A, δομή) — κανένας νέος δείκτης,
// καμία ειδοποίηση, καμία αλλαγή σε Radar/SM/triggers. Περίληψη, όχι σήμα εισόδου.
// ακύρωση μέσα σε μαγνήτη: ισχυρό επίπεδο (VAL/POC/VAH/PDH/ίσα υψηλά κ.λπ.) ανάμεσα στη ζώνη και την ακύρωση ή λίγο πέρα από αυτήν
function magnetInv(r, LV, X) {
  const A = X.A1, d = r.dir; if (!LV || !LV.sAll || !fin(A)) return null;
  const strong = z => z.w >= 3 || z.labs.some(l => /VAL|VAH|POC|PDH|PDL|Ίσα/.test(l));
  const nameOf = z => (z.labs.find(l => /VAL|VAH|POC|PDH|PDL/.test(l)) || z.labs[0]).replace(/\s*\(.*\)/, "");
  let inv = r.inv; const hit = [];
  for (let k = 0; k < 2; k++) {   // το πολύ 2 βήματα: αλλιώς η ακύρωση «περπατά» σε πυκνές περιοχές
    const m = LV.sAll.filter(z => strong(z) && Math.abs(z.p - r.z.p) > 0.12 * A && (z.p - r.z.p) * -d > 0 && (z.p - inv) * -d <= 0.3 * A && !hit.includes(z));
    if (!m.length) break;
    const far = m.sort((a, b) => (b.p - a.p) * -d)[0]; hit.push(far); inv = far.p - d * 0.15 * A }
  if (!hit.length) return null;
  const rr = r.t1 ? Math.abs(r.t1.p - r.z.p) / Math.abs(r.z.p - inv) : NaN, last = hit[hit.length - 1];
  return { inv, rr, labs: hit.map(z => `${nameOf(z)} ${px(z.p)}`), alt: `${nameOf(last)} ${px(last.p)}` };
}
function verdict(X, TR, RD2, act, LV) {
  const rank = { ARMED: 4, "ΣΤΗ ΖΩΝΗ": 3, APPROACHING: 2, WATCH: 1 };
  const side = d => d > 0 ? "LONG" : "SHORT", invW = d => d > 0 ? "κάτω από" : "πάνω από";
  const ctx = [];
  if (TR.cover) ctx.push(`${TR.cover.up ? "η άνοδος" : "η πτώση"} των ${hA(TR.cover.t).slice(0, 5)} έγινε χωρίς νέο OI (${TR.cover.up ? "κάλυψη shorts" : "κλείσιμο longs"})`);
  if (TR.ms && TR.ms.h4 && TR.ms.h4.ok) ctx.push(`4ω ${TR.ms.h4.w}`);
  const tail = ctx.length ? ` · ${ctx.join(" · ")}` : "";
  let cls = "bl", head = "", body = "";
  if (act) { cls = act.dir > 0 ? "up" : "dn"; head = `ΣΕ TRADE: ${side(act.dir)}`; body = `από ${px(act.entry)} — δες τη Διαχείριση trade παρακάτω` }
  else {
    const ok = RD2.filter(r => rank[r.st] && r.rrPlan >= 1.5).sort((a, b) => rank[b.st] - rank[a.st] || Math.abs(a.distA) - Math.abs(b.distA));
    const bad = RD2.filter(r => (r.st === "ΣΤΗ ΖΩΝΗ" || r.st === "ARMED") && !(r.rrPlan >= 1.5));
    const r = ok[0], lab = r && r.z.labs && r.z.labs[0] ? ` (${r.z.labs[0]})` : "";
    if (r && r.st === "ARMED") { cls = r.dir > 0 ? "up" : "dn"; head = `ΕΤΟΙΜΟ ${side(r.dir)}`; body = `ζώνη ${px(r.zoneA)}–${px(r.zoneB)}${lab} · ακύρωση ${invW(r.dir)} ${px(r.inv)} · στόχος ${r.t1 ? px(r.t1.p) : "—"} (R/R ${nn(r.rrPlan, 1)}) — θέλει το δικό σου trigger` }
    else if (r && r.st === "ΣΤΗ ΖΩΝΗ") { cls = "wa"; head = `ΣΤΗ ΖΩΝΗ ${side(r.dir)}`; body = `${px(r.zoneA)}–${px(r.zoneB)}${lab} · περίμενε trigger · ακύρωση ${invW(r.dir)} ${px(r.inv)} (R/R ${nn(r.rrPlan, 1)})` }
    else if (bad.length) { const b = bad[0]; cls = "bl"; head = "ΟΧΙ TRADE"; body = `η τιμή είναι σε ζώνη ${side(b.dir)} ${px(b.z.p)}, αλλά το R/R είναι ${nn(b.rrPlan, 2)} — δεν αξίζει το ρίσκο${r ? ` · επόμενη ευκαιρία: ${side(r.dir)} στο ${px(r.z.p)}${lab} (R/R ${nn(r.rrPlan, 1)})` : ""}` }
    else if (r) { cls = "wa"; head = `ΠΕΡΙΜΕΝΕ ${side(r.dir)}`; body = `στο ${px(r.z.p)}${lab}, ${nn(Math.abs(r.distA), 1)} ATR μακριά · ακύρωση ${invW(r.dir)} ${px(r.inv)} (R/R ${nn(r.rrPlan, 1)}) — μην κυνηγάς την τιμή` }
    else { cls = "bl"; head = "ΟΧΙ TRADE"; body = "καμία ζώνη με καλό R/R κοντά στην τιμή — περίμενε" }
    if (r && r.warn && head !== "ΟΧΙ TRADE") body += ` · ⚠ ${r.warn.split(" — ")[0].replace(/\.$/, "")}`;
    if (r && head !== "ΟΧΙ TRADE") { const mg = magnetInv(r, LV, X);
      if (mg) body += ` · ⚠ η ακύρωση ${px(r.inv)} πέφτει πάνω σε μαγνήτη (${mg.labs.join(", ")}) — ασφαλέστερη ακύρωση ${invW(r.dir)} ${px(mg.inv)}${fin(mg.rr) ? `, τότε R/R ${nn(mg.rr, 1)}${mg.rr < 1.5 ? ` — αδύναμο· πιο καθαρό σημείο για ${side(r.dir)}: ${mg.alt}` : ""}` : ""}` }
  }
  return `<div class="inBox b${cls}" id="inVerdict"><div class="inT"><span>Τώρα · ${nm(X.s)}</span><span>περίληψη, όχι σήμα</span></div><div class="inBig ${cls}" style="font-size:20px">${head}</div><div class="inTx">${body}${tail}</div></div>`;
}

function render() {
  if (busy()) { clearTimeout(E.defer); E.defer = setTimeout(render, 900); return }   // ο χρήστης κυλά/διαβάζει: ανανέωση μόλις σταματήσει
  const el = $("inBody"); if (!el) return; const s = E.sym, X = compute(s);
  const d = E.d[s] || {}, t24 = d.t24, okAge = E.lastOk ? Date.now() - E.lastOk : Infinity;
  const live = okAge < 60e3 && !E.err, stCol = live ? "#22c55e" : okAge < 180e3 ? "#f5b301" : "#ef4444";
  $("inHeadPx").innerHTML = `<div><div class="inSm">${nm(s)} · Binance futures${s === "XAUUSDT" ? " (XAUUSDT perp)" : ""}</div><div class="inPx">${X ? px(X.last) : "—"}</div><div class="${t24 && +t24.priceChangePercent >= 0 ? "up" : "dn"}" style="font-weight:800">${t24 ? pc(+t24.priceChangePercent) + " 24ω" : ""}</div></div><div class="inSt"><span class="dot" style="background:${stCol}"></span>${live ? "Συνδεδεμένο" : Date.now() < E.pauseUntil ? "Παύση (όριο Binance)" : E.err ? "Πρόβλημα σύνδεσης" : "Φόρτωση…"}<br>δεδομένα ${age(E.lastOk)} πριν${E.err ? `<br><span class="wa">${esc(E.err)}</span>` : ""}</div>`;
  if (!X) { el.innerHTML = `<div class="inBox"><div class="inTx mut">Φόρτωση δεδομένων…</div></div>`; return }
  const TR = transition(X), LV = levels(X), RD = radar(X, LV, TR), RD2 = radar2(X, LV, TR), MEM = memoryPush(s, TR, X), gold = s === "XAUUSDT";
  let h = "";
  try { const act = ((window.TGRT && window.TGRT.SM && window.TGRT.SM.list) || []).find(x => x.sym === s && (x.ver || "SM-1") === "SM-1" && x.rad !== "V1" && (x.st === "ACTIVE" || x.st === "TRIGGERED") && x.entry); h += verdict(X, TR, RD2, act, LV) } catch (e) { }
  // A. Market Transition
  h += `<div class="inBox b${TR.aCol || TR.col}"><div class="inT"><span>A · Τι αλλάζει στην αγορά</span><span>πειραματικό</span></div><div class="inBig ${TR.aCol || TR.col}">${TR.aPhase || TR.phase}</div><div class="inTx">${TR.aText || TR.text}</div>${svgTransition(X)}
    <div class="row" style="align-items:flex-start;gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:220px"><div class="inSm" style="margin-top:6px">Υπέρ της υπόθεσης</div><ul class="inEv p">${TR.pro.map(x => `<li>${x}</li>`).join("") || "<li>—</li>"}</ul></div><div style="flex:1;min-width:220px"><div class="inSm" style="margin-top:6px">Κατά της υπόθεσης</div><ul class="inEv c">${TR.con.map(x => `<li>${x}</li>`).join("") || '<li class="mut">Δεν εντοπίστηκε κάτι από τους ελέγχους της κάρτας — αυτό δεν αποδεικνύει ότι δεν υπάρχει εξάντληση</li>'}</ul></div></div>${(TR.notes || []).length ? `<div class="inSm" style="margin-top:8px">${TR.notes.map(x => `<div class="wa">⚠ ${x}</div>`).join("")}</div>` : ""}${structBox(TR.ms)}
    <div class="exp">Όρια διόρθωσης 0,5 / 1 ATR σε 2ω: πειραματικά. Διόρθωση = πίεση ΚΟΝΤΡΑ στην τάση με αποτέλεσμα · Εξάντληση = η πλευρά της τάσης πιέζει ΧΩΡΙΣ αποτέλεσμα · Αλλαγή δομής 1ω = κλείσιμο 1ω πέρα από το τελευταίο swing (δεν είναι αλλαγή τάσης 4ω) · Επιβεβαιωμένη αλλαγή 4H = CHoCH 4ω (<24ω) + 2ο BOS 4ω στη νέα κατεύθυνση · Πιθανή αλλαγή 4H = CHoCH 4ω + συμφωνία 2ω και 1ω (ίδιοι υπολογισμοί με το Multi-Timeframe, άλλη διατύπωση) · Δεν απαιτείται retest.<br>Φάσεις σήμερα: ${MEM.filter(m => m.t > Date.now() - 864e5).slice(-5).map(m => `<span class="${m.col}">${m.confT ? `${hA(m.confT)} ${esc(m.phase.split(" —")[0])} <span class="mut">(η συσκευή το είδε ${hA(m.t)})</span>` : `${hA(m.t)} ${esc(m.phase.split(" —")[0])}`}</span>`).join(" → ") || "—"}${TR.confT ? ` · <b>Επιβεβαίωση δομής 1ω: κλείσιμο κεριού ${hA(TR.confT)}</b> (από τα δεδομένα)` : ""} · Δεν είναι πρόβλεψη αντιστροφής· περιγράφει τη συμπεριφορά.</div></div>`;
  // B. Intraday Radar
  const SMa = ((window.TGRT && window.TGRT.SM && window.TGRT.SM.list) || []).filter(x => x.sym === s && (x.ver || "SM-1") === "SM-1" && x.rad !== "V1" && (x.st === "ACTIVE" || x.st === "TRIGGERED") && x.entry);   // η V1 είναι αθόρυβη σύγκριση: δεν εμφανίζεται ως δεύτερη κάρτα του ίδιου trade
  for (const a of SMa) { const e = a.entry, Rn = (X.last - e.px) * a.dir / e.risk;
    h += `<div class="inBox b${a.dir > 0 ? "up" : "dn"}"><div class="inT"><span>B · Radar · ενεργό trade (SM-1)</span><span>υποθετικό · πειραματικό</span></div><div class="row" style="margin-top:8px"><div class="inBig ${a.dir > 0 ? "up" : "dn"}">${a.dir > 0 ? "LONG" : "SHORT"} ACTIVE · ${Rn >= 0 ? "+" : ""}${nn(Rn, 2)}R</div>${chip("ACTIVE")}</div>
      <div class="kv"><div><span>Είσοδος (${hA(e.t)})</span><b>${px(e.px)}</b></div><div><span>Stop trade (σταθερό)</span><b class="dn">${px(e.stop)}</b></div><div><span>TP1 / TP2 (σταθερά)</span><b class="up">${px(e.tp)} / ${px(e.tp2)}</b></div><div><span>R/R στο trigger TP1 / TP2</span><b>${nn(e.rr, 2)} / ${fin(e.rr2) ? nn(e.rr2, 2) : "—"}</b></div></div>
      <div class="inSm" style="margin-top:6px">Δεν είναι νέα ευκαιρία: τα επίπεδα πάγωσαν τη στιγμή του trigger και δεν αλλάζουν αναδρομικά.${fin(a.R) ? ` Η πολιτική TP1 έκλεισε ${nn(a.R, 2)}R· συνεχίζει μόνο η σκιώδης TP2.` : ""}</div></div>` }
  // V2: LONG και SHORT ανεξάρτητα, σε σταθερή σειρά — η αλλαγή της πλησιέστερης ζώνης ΔΕΝ είναι αλλαγή κατεύθυνσης
  const SIDES = [1, -1].map(d => RD2.find(r => r.dir === d && r.st !== "INVALIDATED" && !SMa.some(a => a.dir === r.dir && Math.abs(a.lvl - r.z.p) < 0.25 * X.A1))).filter(Boolean);
  if (!SIDES.length && !SMa.length) h += `<div class="inBox"><div class="inT"><span>B · Radar · επόμενη ευκαιρία</span><span>πειραματικό</span></div><div class="row" style="margin-top:8px"><div class="inBig mut">NO TRADE</div>${chip("NO TRADE")}</div><div class="inTx">Δεν υπάρχει σημαντικό επίπεδο σε λογική απόσταση (0,15–3 ATR) — περιμένουμε.</div></div>`;
  if (SIDES.length === 1 && !SMa.length) { const d = -SIDES[0].dir; h += `<div class="inBox"><div class="inT"><span>B · Radar · ${d > 0 ? "LONG" : "SHORT"} σενάριο</span><span>πειραματικό</span></div><div class="inSm" style="margin-top:6px">Καμία δομική ζώνη ${d > 0 ? "στήριξης" : "αντίστασης"} σε απόσταση έως 3 ATR — η πλευρά ${d > 0 ? "LONG" : "SHORT"} παρακολουθείται ανεξάρτητα και θα εμφανιστεί μόλις υπάρξει.</div></div>` }
  if (SIDES.length) h += "<!--CMP-->";   // συγκριτικό συμπέρασμα: συμπληρώνεται στο τέλος, όταν έχουν υπολογιστεί Pressure και Battle
  for (const r of SIDES) {
    const dcol = r.dir > 0 ? "up" : "dn";
    // μία πηγή αλήθειας: αν η μηχανή καταστάσεων (SM-1) έχει setup στο ίδιο επίπεδο/πλευρά, δείχνουμε τη δική της κατάσταση
    const SMl = (window.TGRT && window.TGRT.SM && window.TGRT.SM.list) || [], twin = SMl.find(x => x.sym === s && (x.ver || "SM-1") === "SM-1" && x.rad === "V2" && x.dir === r.dir && Math.abs(x.lvl - r.z.p) < 0.25 * X.A1 && !["COMPLETED", "INVALIDATED", "EXPIRED", "TOO LATE"].includes(x.st));
    if (twin) { r.st = twin.st; r.why = twin.hist.length ? twin.hist[twin.hist.length - 1].why : r.why }
    h += `<div class="inBox"><div class="inT"><span>B · Radar · ${r.dir > 0 ? "LONG" : "SHORT"} σενάριο</span><span>πειραματικό · ζώνη σταθερή ${age(Date.now() - r.held)}</span></div>
      <div class="lbl" style="margin-top:8px">Πιθανή ευκαιρία (όχι σήμα εισόδου)</div><div class="row"><div class="inBig ${dcol}">${r.dir > 0 ? "LONG" : "SHORT"} σενάριο · ${px(r.zoneA)}–${px(r.zoneB)}</div>${((r.st === "ARMED" || r.st === "ΣΤΗ ΖΩΝΗ") && !(r.rrPlan >= 1.5) ? `<span class="st" style="color:#fb923c;border-color:#fb923c66;background:#fb923c14">${r.st} — NO TRADE (ανεπαρκές R/R)</span>` : chip(r.st))}</div>
      <div class="inSm">${r.type} · επίπεδο: ${r.z.labs.slice(0, 3).join(" + ")}${r.since ? ` · <b>το επίπεδο υπάρχει από ${new Date(r.since).toLocaleString("el-GR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" })}</b>` : ""}</div>${r.warn ? `<div class="note" style="border-color:rgba(245,179,1,.45);background:rgba(245,179,1,.07)">⚠️ ${r.warn}</div>` : ""}${svgRadar(X, r)}
      <div class="kv"><div><span>Απόσταση από το πλησιέστερο όριο</span><b>${r.inZone ? "μέσα στη ζώνη" : r.edge < 0 ? "πέρασε το όριο" : pc(r.edge / X.last * 100) + " · " + nn(r.edgeA, 2) + " ATR"}</b><span>από το κέντρο ${px(r.z.p)}: ${pc(Math.abs(r.dist) / X.last * 100)}</span></div><div><span>Κατάσταση</span><b style="font-size:13.5px">${r.why}</b></div>
      <div><span>Ακύρωση σεναρίου</span><b class="dn">${px(r.inv)}</b><span>όχι stop trade — το stop ορίζεται στο trigger (άκρο sweep ±0,05 ATR)</span></div><div><span>Στόχοι</span><b class="up">${r.t1 ? px(r.t1.p) : "—"}${r.t2 ? " · " + px(r.t2.p) : ""}</b>${r.farTP ? `<span class="wa">χωρίς κοντινό στόχο: το TP1 απέχει ${nn(Math.abs(r.t1.p - r.z.p) / X.A1, 1)} ATR (>2)</span>` : ""}</div>
      <div><span>R/R σχεδίου · προς TP1 / TP2</span><b>${fin(r.rrPlan) ? nn(r.rrPlan, 2) : "—"} / ${fin(r.rrPlan2) ? nn(r.rrPlan2, 2) : "—"}</b><span>το φίλτρο κρίνεται στο TP1 (η έξοδος της SM-1)</span></div><div><span>R/R αν μπεις τώρα</span><b class="${fin(r.rr) && r.rr < 1.2 ? "dn" : ""}">${fin(r.rr) ? nn(r.rr, 1) : "—"}</b></div></div>
      ${(() => { const MIN = ls.get("tg.rt.minrr", 1.5); let t, c, d;
        if (r.st === "INVALIDATED") { t = "NO TRADE"; c = "var(--dn)"; d = "Η υπόθεση ακυρώθηκε." }
        else if (!fin(r.rrPlan) || r.rrPlan < MIN) { t = "NO TRADE"; c = "var(--dn)"; d = `Το R/R από τη ζώνη (${fin(r.rrPlan) ? nn(r.rrPlan, 1) : "—"}) είναι κάτω από το ελάχιστο 1:${nn(MIN, 1)} — δεν αξίζει, ακόμα κι αν έρθει η τιμή.` }
        else if (r.st === "TOO LATE" || (r.dist < 0 && fin(r.rr) && r.rr < MIN)) { t = "TOO LATE — ΜΗΝ ΚΥΝΗΓΑΣ ΤΗΝ ΤΙΜΗ"; c = "var(--dn)"; d = `Από την τρέχουσα τιμή το R/R είναι ${nn(r.rr, 1)}.` }
        else if (r.st === "ARMED") { t = "ΕΤΟΙΜΟΤΗΤΑ — περίμενε το trigger"; c = "var(--warn)"; d = "Η τιμή είναι στη ζώνη με πρώιμες ενδείξεις. Είσοδος ΜΟΝΟ αν ολοκληρωθεί το trigger."; }
        else { t = "ΑΝΑΜΟΝΗ — δεν υπάρχει είσοδος τώρα"; c = "var(--acc)"; d = "Πιθανή ευκαιρία, όχι είσοδος. Περιμένουμε την τιμή στη ζώνη και το trigger." }
        return `<div class="entry" style="border-color:${c};color:${c}"><div class="lbl" style="margin:0 0 4px;color:${c}">Δυνατότητα εισόδου τώρα</div><b style="font-size:16px">${t}</b><div class="inSm" style="margin-top:4px">${d} Ελάχιστο R/R: ${nn(MIN, 1)}.</div></div>` })()}
      <div class="inSm" style="margin-top:8px"><b>Trigger (SM-1):</b> sweep του ${px(r.z.p)} και επιστροφή ≥0,02 ATR ${r.dir > 0 ? "πάνω" : "κάτω"} από αυτό με delta 30″ ${r.dir > 0 ? "θετικό" : "αρνητικό"} — από τη ροή συναλλαγών, χωρίς αναμονή κεριού. <b>SM-2 (shadow):</b> απορρόφηση μέσα στη ζώνη χωρίς sweep και έξοδος από το ${r.dir > 0 ? "άνω" : "κάτω"} όριο. Λήξη: ${hA(r.exp)}.</div>
      <div class="inSm" style="margin-top:6px"><b>Δυναμικά επίπεδα (τοίχοι) κοντά στη ζώνη:</b> ${r.walls.length ? r.walls.slice(0, 4).map(w => `${w.sd === "b" ? "αγορών" : "πωλήσεων"} ${px(w.p)} ${usd(w.v).replace("+", "")} · ${age(Date.now() - w.ageS * 1e3)} · παρουσία ${Math.round(w.pres * 100)}% · <span class="${w.stab === "σταθερός" ? "up" : w.stab === "μέτριος" ? "wa" : "dn"}">${w.stab}</span>`).join(" · ") : "κανένας"} — πληροφορία, δεν ορίζουν τη ζώνη.</div>
      <div class="exp">Η ζώνη, το trigger και η ακύρωση είναι τρία διαφορετικά επίπεδα. Τα στοπ/στόχοι δεν μετακινούνται για να «χωρέσει» καθυστερημένη είσοδος. Η ζώνη LONG και η ζώνη SHORT παρακολουθούνται χωριστά· αλλαγή ζώνης δεν σημαίνει αλλαγή κατεύθυνσης της αγοράς.</div></div>`;
  }
  // ---- συμπτυγμένες κάρτες ----
  // Daily Plan
  const bias = TR.col === "up" ? ["ανοδικό", "up"] : TR.col === "dn" ? ["καθοδικό", "dn"] : ["ουδέτερο / αναμονή", "wa"];
  const regime = X.rng60 < 0.6 && X.compPct < 0.3 ? "Συμπίεση" : X.st1.dir ? (X.st1.dir > 0 ? "Ανοδική τάση" : "Καθοδική τάση") : "Εύρος (range)";
  const evs = (EV.list || []).filter(e => e.t >= X.now - 36e5 && e.t <= X.now + 24 * 36e5 && /USD|EUR|GBP|JPY/.test(e.country));
  const nextS = X.S.filter(z => !z.done).map(z => `${z.n.split(" (")[0]} ${z.live ? "σε εξέλιξη" : "ανοίγει " + hA(z.a)}`).join(" · ");
  const lv = (lab, v) => `<div><span>${lab}</span><b>${px(v)}</b></div>`;
  const noTrade = X.vpT && Math.abs(X.last - X.vpT.poc) < 0.15 * X.A1;
  const scen = RD2.map(r => `<li><b class="${r.dir > 0 ? "up" : "dn"}">${r.dir > 0 ? "LONG" : "SHORT"}</b> στη ζώνη ${px(r.zoneA)}–${px(r.zoneB)} (${r.z.labs[0]}) · trigger: sweep & reclaim με delta υπέρ · ακύρωση ${px(r.inv)} · στόχος ${r.t1 ? px(r.t1.p) : "—"}</li>`).join("");
  const evMax = (EV.list || []).reduce((m, e) => Math.max(m, e.t), 0), evStale = !EV.list || !EV.list.length || evMax < X.now + 2 * 864e5;
  const scen2 = RD2.length ? RD2.map(r => `<div class="sc ${r.dir > 0 ? "l" : "s"}"><div class="row"><b class="${r.dir > 0 ? "up" : "dn"}">${r.dir > 0 ? "LONG" : "SHORT"} · ${px(r.zoneA)}–${px(r.zoneB)}</b>${chip(r.st)}</div><div class="inSm" style="margin-top:4px">${r.z.labs[0]} · trigger: sweep & reclaim με delta υπέρ · ακύρωση <b class="dn">${px(r.inv)}</b> · στόχος <b class="up">${r.t1 ? px(r.t1.p) : "—"}</b>${r.farTP ? ` <span class="wa">· χωρίς κοντινό στόχο: το TP1 απέχει ${nn(Math.abs(r.t1.p - r.z.p) / X.A1, 1)} ATR (>2) — το R/R ${nn(r.rrPlan, 1)} είναι φουσκωμένο</span>` : ""}</div></div>`).join("") : '<div class="sc"><b class="mut">NO TRADE</b><div class="inSm">Κανένα επίπεδο σε λογική απόσταση — αναμονή.</div></div>';
  const MT = (() => { try { return window.TGMTF ? window.TGMTF.analyze(s) : null } catch (e) { return null } })(), BN = { cont: "Trend Continuation", retr: "Retracement", trans: "Transition", rev: "Reversal", range: "Range", comp: "Compression" };
  const mtRow = MT && MT.ok ? `<div class="kv"><div><span>Κύρια τάση (${MT.src})</span><b class="${MT.M > 0 ? "up" : MT.M < 0 ? "dn" : "mut"}">${MT.M > 0 ? "ανοδική" : MT.M < 0 ? "καθοδική" : "χωρίς καθαρή τάση"}</b></div><div><span>Ενδοημερήσια κατεύθυνση (15′)</span><b class="${MT.cur > 0 ? "up" : MT.cur < 0 ? "dn" : "mut"}">${MT.cur > 0 ? "ανοδική" : MT.cur < 0 ? "καθοδική" : "χωρίς κατεύθυνση"}</b><span>${MT.M && MT.cur === -MT.M ? "κόντρα στην κύρια τάση — " + BN[MT.beh] : MT.M && MT.cur === MT.M ? "με την κύρια τάση — " + BN[MT.beh] : BN[MT.beh]}</span></div></div>` : "";
  const plan = `${mtRow}<div class="kv" style="margin-top:${mtRow ? 8 : 0}px"><div><span>Κατάσταση αγοράς (συμπεριφορά 1ω)</span><b class="${bias[1]}">${bias[0]}</b></div><div><span>Καθεστώς</span><b>${regime}</b></div></div>
    <div class="lbl">Σενάρια ημέρας</div>${scen2}
    ${noTrade ? `<div class="note">⛔ Η τιμή είναι πάνω στο σημερινό POC (${px(X.vpT.poc)}): περιοχή χωρίς πλεονέκτημα — no-trade μέχρι να φύγει προς τα άκρα.</div>` : ""}
    ${evStale ? `<div class="note" style="border-color:rgba(245,179,1,.45);background:rgba(245,179,1,.07)">⚠️ Το οικονομικό ημερολόγιο καλύπτει μόνο έως ${evMax ? new Date(evMax).toLocaleDateString("el-GR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Athens" }) : "—"} (η πηγή δεν έχει δημοσιεύσει ακόμα την επόμενη εβδομάδα). Έλεγξε τα γεγονότα και αλλού.</div>` : ""}
    <div class="inSm" style="margin-top:10px"><b>Γεγονότα 24ω:</b> ${evs.length ? evs.map(e => `${hA(e.t)} ${e.country} ${esc(e.title)}`).join(" · ") : "κανένα σημαντικό στο ημερολόγιο"}${EV.list && EV.list.length ? ` <span class="mut">(ημερολόγιο έως ${new Date(evMax).toLocaleDateString("el-GR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Athens" })})</span>` : ""}</div>
    
    ${sub("Επίπεδα, συνεδρίες, δομή και value area", `<div class="kv"><div><span>Daily bias (συμπεριφορά, όχι μοντέλο)</span><b class="${bias[1]}">${bias[0]}</b></div><div><span>Καθεστώς</span><b>${regime}</b></div>
    <div><span>Δομή 4ω</span><b class="${X.st4.c}">${X.st4.s}</b></div><div><span>Δομή 1ω</span><b class="${X.st1.c}">${X.st1.s}</b></div>
    ${X.pd ? lv("PDH", X.pd.h) + lv("PDL", X.pd.l) : ""}${X.pw ? lv("Προηγ. εβδομάδα υψηλό", X.pw.h) + lv("Προηγ. εβδομάδα χαμηλό", X.pw.l) : ""}
    ${X.S.map(z => z.started ? `<div><span>${z.n}</span><b>${px(z.lo)} – ${px(z.hi)}</b></div>` : `<div><span>${z.n}</span><b class="mut">ανοίγει ${hA(z.a)}</b></div>`).join("")}
    ${[X.IBL, X.IB].filter(Boolean).map(ib => `<div><span>Initial Balance ${ib.n}</span><b>${px(ib.lo)} – ${px(ib.hi)}</b></div>`).join("")}
    ${X.vpY ? `<div><span>Χθεσινό VAH / POC / VAL</span><b style="font-size:13.5px">${px(X.vpY.vah)} / ${px(X.vpY.poc)} / ${px(X.vpY.val)}</b></div>` : ""}${X.vpT ? `<div><span>Σημερινό VAH / POC / VAL</span><b style="font-size:13.5px">${px(X.vpT.vah)} / ${px(X.vpT.poc)} / ${px(X.vpT.val)}</b></div>` : ""}</div>
    `)}
    <div class="exp">Ώρες σε ώρα Ελλάδας με αυτόματη θερινή ώρα ανά αγορά. Συνεδρίες: ${nextS || "όλες έκλεισαν για σήμερα"}. VAH/POC/VAL/HVN/LVN = προσέγγιση από κεριά 5′ (όχι πραγματικό volume-at-price). Το μοντέλο 4H δεν χρησιμοποιείται ως φίλτρο (audit 10/12: AUC 0,511).</div>`;
  h += acc("plan", "🗓", "Daily Plan", `${bias[0]} · ${regime}`, plan);
  // Liquidity Map
  const KIND = { book: ["ορατή εντολή", "#22c55e"], liq: ["εκτίμηση ρευστότητας", "#f5b301"], vp: ["όγκος (προσέγγιση)", "#60a5fa"], tech: ["τεχνικό επίπεδο", "#7f8fa8"] };
  const rowL = z => { const k = [...z.kinds].map(x => `<span class="tag" style="color:${KIND[x][1]};border-color:${KIND[x][1]}55">${KIND[x][0]}</span>`).join(""); return `<div class="${z.p > X.last ? "dn" : "up"}">${px(z.p)}</div><div>${z.labs.slice(0, 2).join(" · ")}${z.labs.length > 2 ? ` +${z.labs.length - 2}` : ""}${k}</div><div class="mut" style="text-align:right">${pc((z.p / X.last - 1) * 100)}</div>` };
  const far = z => Math.abs(z.p - X.last) >= 0.1 * X.A1, nU = LV.up.find(far), nD = LV.dn.find(far);
  const shortLab = z => z.labs[0].replace(/ \(πιθανά stops από (πάνω|κάτω)\)/, "").replace(" (σήμερα)", "");
  const imp = arr => arr.filter(z => Math.abs(z.p - X.last) >= 0.1 * X.A1).sort((a, b) => b.w - a.w).slice(0, 3).sort((a, b) => b.p - a.p);
  const iU = imp(LV.up), iD = imp(LV.dn);
  const lm = `<div class="lm">${iU.map(z => `<div class="a"><span>${shortLab(z)}<small>${pc((z.p / X.last - 1) * 100)}</small></span><b class="dn">${px(z.p)}</b></div>`).join("")}<div class="n"><span>● ΤΡΕΧΟΥΣΑ ΤΙΜΗ</span><b>${px(X.last)}</b></div>${iD.map(z => `<div class="b"><span>${shortLab(z)}<small>${pc((z.p / X.last - 1) * 100)}</small></span><b class="up">${px(z.p)}</b></div>`).join("")}</div>`;
  const map = lm + `<div class="kv">${nU ? `<div><span>Ενδιαφέρον πάνω ↑</span><b class="dn">${px(nU.p)}</b><span>${pc((nU.p / X.last - 1) * 100)} · ${shortLab(nU)}</span></div>` : "<div><span>Ενδιαφέρον πάνω ↑</span><b>—</b></div>"}${nD ? `<div><span>Ενδιαφέρον κάτω ↓</span><b class="up">${px(nD.p)}</b><span>${pc((nD.p / X.last - 1) * 100)} · ${shortLab(nD)}</span></div>` : "<div><span>Ενδιαφέρον κάτω ↓</span><b>—</b></div>"}</div>` + sub("Όλα τα επίπεδα και οι λεπτομέρειες", `<div class="lad">${LV.up.slice(0, 6).reverse().map(rowL).join("")}<div class="now">${px(X.last)}</div><div class="now">● τιμή τώρα</div><div class="now"></div>${LV.dn.slice(0, 6).map(rowL).join("")}</div>
    <div class="exp">Πράσινη ετικέτα = πραγματική ορατή εντολή στο βιβλίο (Binance, ±${X.BK ? nn(X.BK.cov, 2) : "—"}% κάλυψη, ηλικία από τότε που άνοιξε η σελίδα). Πορτοκαλί = εκτίμηση (ίσα υψηλά/χαμηλά). Μπλε/γκρι = τεχνικά επίπεδα. Ρευστοποιήσεις: δεν υπάρχει αξιόπιστη δωρεάν πηγή εδώ — δεν εμφανίζονται.</div>`);
  h += acc("liq", "🗺", "Liquidity Map", `${nU ? "↑ " + px(nU.p) : ""}${nU && nD ? " · " : ""}${nD ? "↓ " + px(nD.p) : ""}`, map);
  // Market Battle — επιθετικότητα ΚΑΙ αποτελεσματικότητα στο ΙΔΙΟ χρονικό παράθυρο (επιλογή χρήστη, προεπιλογή 15′)
  const TFO = [["5m", 5], ["15m", 15], ["30m", 30], ["1H", 60], ["2H", 120], ["4H", 240]], tfLab = m => m < 60 ? m + "′" : m / 60 + "ω";
  const tfSel = (k, cur) => `<div class="tfSel" style="margin:2px 0 8px">${TFO.map(([l, m]) => `<button data-tf="${k}:${m}" class="${m === cur ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const WB = ls.get("tg.tf.battle", 15), WP = ls.get("tg.tf.press", 60);
  const BB = X.B, w = X.win(WB), sw = X.swin(WB);
  const effTxt = v => !fin(v) ? "—" : v > 0.15 ? "αποτελεσματικοί" : v > -0.05 ? "μικρό αποτέλεσμα" : "αναποτελεσματικοί (η τιμή πάει κόντρα)";
  // ζώνη ουδετερότητας: επιθετικός όγκος 47–53% δεν χαρακτηρίζεται κυριαρχία καμίας πλευράς
  const bp0 = w && w.buy + w.sell > 0 ? w.buy / (w.buy + w.sell) * 100 : NaN, NEU = fin(bp0) && Math.abs(bp0 - 50) < 3;
  const ctrl = w && NEU ? (Math.abs(w.dpA) < 0.1 ? ["Ισορροπία δυνάμεων", "bl"] : [`Η τιμή κινείται ${w.dpA > 0 ? "πάνω" : "κάτω"} χωρίς επιθετική κυριαρχία`, "bl"]) : w ? (w.delta > 0 && w.dpA > 0.05 ? ["Οι αγοραστές ελέγχουν", "up"] : w.delta < 0 && w.dpA < -0.05 ? ["Οι πωλητές ελέγχουν", "dn"] : w.delta > 0 ? ["Επιθετικοί αγοραστές με περιορισμένο αποτέλεσμα", "wa"] : ["Επιθετικοί πωλητές με περιορισμένο αποτέλεσμα", "wa"]) : ["—", "mut"];
  const wPrev = (() => { const z = X.m5 && d.m1 ? d.m1.filter(b => b.ct < Date.now()).slice(-2 * WB, -WB) : []; return z.length >= WB ? { delta: sum(z.map(fdelta)) } : null })();
  const shift = wPrev && w ? Math.sign(wPrev.delta) !== Math.sign(w.delta) : false;
  const tb = (b, s_) => { const t = b + s_ || 1; return `<div class="bat"><div style="width:${b / t * 100}%;background:linear-gradient(90deg,#16a34a,#22c55e);color:#04120a">${Math.round(b / t * 100)}%</div><div style="width:${s_ / t * 100}%;background:linear-gradient(90deg,#ef4444,#b91c1c);justify-content:flex-end">${Math.round(s_ / t * 100)}%</div></div>` };
  const spotDom = sw && w ? Math.abs(sw.delta) / (Math.abs(sw.delta) + Math.abs(w.delta)) : NaN;
  // αποτελεσματικότητα στο ίδιο παράθυρο: 4 υπο-τμήματα του παραθύρου, μονάδα delta αναλογική με το μήκος τους
  const BLK = (() => { const m1c = (d.m1 || []).filter(b => b.ct < Date.now()), bl = Math.max(1, Math.round(WB / 4)), z = m1c.slice(-bl * 4), out = []; for (let i = 0; i + bl <= z.length; i += bl) { const q = z.slice(i, i + bl); out.push({ delta: sum(q.map(fdelta)), dpA: (q[q.length - 1].c - q[0].o) / X.A1 }) } return { out, unit: X.unit * bl / 15 } })();
  const effSide = sg => { const z = BLK.out.filter(q => Math.sign(q.delta) === sg && Math.abs(q.delta) >= 0.3 * BLK.unit); if (z.length < 1 || !(BLK.unit > 0)) return NaN; return sum(z.map(q => q.dpA * sg)) / sum(z.map(q => Math.abs(q.delta) / BLK.unit)) };
  const eB = effSide(1), eS = effSide(-1), lev = v => !fin(v) ? ["δεν πίεσαν", 0, "mut"] : v > 0.12 ? ["Υψηλή", Math.min(100, 55 + v * 150), ""] : v > 0.03 ? ["Μέτρια", 45, ""] : ["Χαμηλή", Math.max(8, 25 + v * 100), ""];
  const LB = lev(eB), LS = lev(eS), bp = w ? Math.round(w.buy / (w.buy + w.sell) * 100) : NaN;
  // «χάνουν τον έλεγχο» ΜΟΝΟ με τεκμηριωμένη εξασθένηση: ίδια πλευρά, επιθετικότητα −30% έναντι του προηγούμενου ίσου παραθύρου, χωρίς αποτέλεσμα στην τιμή
  const weak = !NEU && ctrl[1] === "wa" && wPrev && w && Math.sign(wPrev.delta) === Math.sign(w.delta) && Math.abs(w.delta) < 0.7 * Math.abs(wPrev.delta);
  const sideL = w && w.delta < 0 ? LS : LB, sideN = w && w.delta < 0 ? "πωλητές" : "αγοραστές";
  const head = NEU ? ctrl[0] : ctrl[1] === "wa" ? (weak ? `Οι ${sideN} εξασθενούν` : sideL[0] === "Χαμηλή" ? `Επιθετικοί ${sideN} χωρίς ουσιαστικό αποτέλεσμα` : ctrl[0]) : ctrl[0];
  const battle = `${tfSel("battle", WB)}<div class="inSm">${nm(s)} · τελευταία ${tfLab(WB)} (futures) · επιθετικότητα και αποτελεσματικότητα στο ίδιο παράθυρο</div>
    <div class="two"><div class="side g"><div class="up" style="font-weight:800">↗ ΑΓΟΡΑΣΤΕΣ</div><div class="big">${fin(bp) ? bp + "%" : "—"}</div><div class="inSm">επιθετικός όγκος</div></div><div class="side r"><div class="dn" style="font-weight:800">↘ ΠΩΛΗΤΕΣ</div><div class="big">${fin(bp) ? 100 - bp + "%" : "—"}</div><div class="inSm">επιθετικός όγκος</div></div></div>
    <div class="lbl">Επιθετικότητα${NEU ? ' <span class="mut">· ουδέτερη ζώνη 47–53%</span>' : ""}</div>${w ? tb(w.buy, w.sell) : ""}
    <div class="lbl">Αποτελεσματικότητα (${tfLab(WB)})</div>
    <div class="row inSm" style="margin-top:6px"><span class="up">Αγοραστές</span><b class="up">${LB[0]}</b></div>${bar(LB[1], 100, "var(--up)")}
    <div class="row inSm" style="margin-top:8px"><span class="dn">Πωλητές</span><b class="dn">${LS[0]}</b></div>${bar(LS[1], 100, "var(--dn)")}
    <div class="inBig ${ctrl[1]}" style="margin-top:14px">${head}</div><div class="inTx">${w && NEU ? `Αγοραστές και πωλητές σχεδόν ισοδύναμοι (${Math.round(bp0)}% / ${100 - Math.round(bp0)}%, ζώνη ουδετερότητας 47–53%) — η διαφορά δεν θεωρείται κυριαρχία.` : w ? (w.delta < 0 && w.dpA > -0.05 ? `Οι πωλητές είναι πιο επιθετικοί, αλλά η τιμή στο παράθυρο δεν έπεσε ουσιαστικά (${nn(w.dpA, 2)} ATR)· αποτελεσματικότητα ανά μονάδα όγκου: ${LS[0].toLowerCase()}. ${weak ? `Η επιθετικότητά τους μειώθηκε ${Math.round((1 - Math.abs(w.delta) / Math.abs(wPrev.delta)) * 100)}% έναντι του προηγούμενου ${tfLab(WB)}.` : "Δεν υπάρχει ακόμη ένδειξη εξασθένησης."} Πιθανή απορρόφηση — όχι βεβαιότητα.` : w.delta > 0 && w.dpA < 0.05 ? `Οι αγοραστές είναι πιο επιθετικοί, αλλά η τιμή στο παράθυρο δεν ανέβηκε ουσιαστικά (${nn(w.dpA, 2)} ATR)· αποτελεσματικότητα ανά μονάδα όγκου: ${LB[0].toLowerCase()}. ${weak ? `Η επιθετικότητά τους μειώθηκε ${Math.round((1 - Math.abs(w.delta) / Math.abs(wPrev.delta)) * 100)}% έναντι του προηγούμενου ${tfLab(WB)}.` : "Δεν υπάρχει ακόμη ένδειξη εξασθένησης."} Πιθανή απορρόφηση/διανομή — όχι βεβαιότητα.` : w.delta > 0 ? "Οι αγοραστές πιέζουν και η τιμή ακολουθεί." : "Οι πωλητές πιέζουν και η τιμή ακολουθεί.") : ""}</div>
    <div class="inSm" style="margin-top:6px">Οι μπάρες αποτελεσματικότητας είναι ενδεικτικές (κίνηση τιμής ανά μονάδα επιθετικού όγκου), όχι βαθμονομημένες πιθανότητες.</div>
    ${sub("Αναλυτικά: 5′ / 15′ / 60′, spot, αλλαγή ελέγχου", `${[["5′", BB.w5], ["15′", BB.w15], ["60′", BB.w60]].map(([l, z]) => z ? `<div class="row inSm" style="margin-top:6px"><span>Futures ${l}: αγορές ${usd(z.buy).replace("+", "")} · πωλήσεις ${usd(z.sell).replace("+", "")}</span><span>${pc(z.dp)}</span></div>${tb(z.buy, z.sell)}` : "").join("")}
    ${!gold && BB.s15 ? `<div class="row inSm" style="margin-top:6px"><span>Spot 15′: αγορές ${usd(BB.s15.buy).replace("+", "")} · πωλήσεις ${usd(BB.s15.sell).replace("+", "")}</span></div>${tb(BB.s15.buy, BB.s15.sell)}` : ""}
    <div class="kv"><div><span>Αποτελεσματικότητα αγοραστών (1ω)</span><b class="${X.effNow > 0 && TR.d1 > 0 ? "up" : "mut"}">${TR.d1 > 0 ? effTxt(X.effNow) : "δεν πιέζουν"}</b></div><div><span>Αποτελεσματικότητα πωλητών (1ω)</span><b class="${X.effNow > 0 && TR.d1 < 0 ? "dn" : "mut"}">${TR.d1 < 0 ? effTxt(X.effNow) : "δεν πιέζουν"}</b></div>
    <div><span>Αλλαγή ελέγχου (${tfLab(WB)} vs προηγ. ${tfLab(WB)})</span><b class="${shift ? "wa" : "mut"}">${shift ? "ΝΑΙ — άλλαξε πλευρά" : "όχι"}</b></div><div><span>Ποιος οδηγεί</span><b>${gold ? "μόνο futures (χωρίς spot)" : fin(spotDom) ? (spotDom > 0.5 ? "Spot" : "Futures") + ` (${Math.round(Math.max(spotDom, 1 - spotDom) * 100)}%)` : "—"}</b></div></div>
    <div class="note"><b class="${ctrl[1]}">${ctrl[0]}.</b> ${w ? `Τα τελευταία ${tfLab(WB)} delta ${usd(w.delta)} και η τιμή ${pc(w.dp)} (${nn(w.dpA, 2)} ATR).` : ""} Μεγαλύτερος όγκος πωλήσεων δεν σημαίνει υποχρεωτικά κυριαρχία πωλητών — μετράει τι πέτυχαν στην τιμή.</div>
    <div class="exp">Από κεριά 1′ Binance (taker buy/sell) · futures ${age(X.ages.m1)}${gold ? "" : ` · spot ${age(X.ages.s1)}`}. Δεν είναι ταυτότητα «φάλαινας».</div>`)}`;
  h += acc("battle", "⚔️", "Market Battle", `<span class="${ctrl[1]}">${ctrl[0]}</span>`, battle);
  // Market Pressure
  const OI = X.OI, f = X.prem && X.prem.f;
  // παράθυρο επιλογής χρήστη (προεπιλογή 1ω = ίδια συμπεριφορά με πριν)· κατώφλια κλιμακώνονται με √(παράθυρο/60′)
  const wP = X.win(WP), sP = X.swin(WP), oiW = fin(OI.now) ? (OI.now / X.oiAgo(WP) - 1) * 100 : NaN, pW = wP ? wP.dp : NaN, kS = Math.sqrt(WP / 60), dW = WP === 60 ? TR.d1 : wP ? wP.delta : NaN;
  const sc = (oiW < -0.3 * kS && pW > 0.2 * kS), lu = (oiW < -0.3 * kS && pW < -0.2 * kS), nl = (oiW > 0.3 * kS && pW > 0.2 * kS), ns = (oiW > 0.3 * kS && pW < -0.2 * kS);
  const squeezeS = ns && f < 0 && dW > 0, squeezeL = nl && f > 0.0003 && dW < 0;
  const comp = fin(X.compPct) && X.compPct < 0.3;
  const pHead = sc ? ["Πιθανό κλείσιμο shorts (OI ↓ · τιμή ↑)", "up"] : lu ? ["Πιθανό κλείσιμο longs (OI ↓ · τιμή ↓)", "dn"] : squeezeS ? ["Συνθήκες για short squeeze", "wa"] : squeezeL ? ["Συνθήκες για long squeeze", "wa"] : ns ? ["Πιθανά νέα shorts (OI ↑ · τιμή ↓)", "dn"] : nl ? ["Πιθανά νέα longs (OI ↑ · τιμή ↑)", "up"] : TR.code === "abs" ? ["Απορρόφηση: επιθετικότητα χωρίς αποτέλεσμα", "wa"] : comp ? ["Η αγορά συμπιέζεται", "wa"] : ["Χωρίς ιδιαίτερη πίεση", "bl"];
  const pTxt = comp && oiW > 0.2 * kS ? "Οι ανοιχτές θέσεις αυξάνονται, αλλά η τιμή μένει σε στενό εύρος. Πιθανή εκτόνωση, χωρίς επιβεβαιωμένη κατεύθυνση." : comp ? "Το εύρος της τελευταίας ώρας είναι από τα μικρότερα των τελευταίων ημερών. Συχνά προηγείται κίνησης — η κατεύθυνση δεν είναι γνωστή." : sc ? `Η τιμή ανεβαίνει ενώ οι ανοιχτές θέσεις μειώνονται: συμβατό με κλείσιμο shorts (short covering) και όχι με νέες αγορές — δεν το αποδεικνύει, γιατί το OI δεν δείχνει ποια πλευρά έκλεισε. Συχνά βραχύβιο.` : lu ? `Η τιμή πέφτει ενώ οι θέσεις μειώνονται: συμβατό με κλείσιμο longs (long unwinding) — δεν το αποδεικνύει. Μετά από τέτοιο καθάρισμα η τιμή συχνά σταθεροποιείται.` : ns ? `Οι ανοιχτές θέσεις αυξάνονται ενώ η τιμή πέφτει: συμβατό με νέα shorts, χωρίς να το αποδεικνύει (κάθε νέα θέση έχει αγοραστή και πωλητή)${fin(dW) ? (dW < 0 ? "· το αρνητικό delta (επιθετικοί πωλητές) ενισχύει την υπόθεση" : "· το delta δεν είναι αρνητικό, άρα η υπόθεση είναι πιο αδύναμη") : ""}. Αν η τιμή σταματήσει να πέφτει, πιθανοί νέοι short μπορεί να πιεστούν.` : nl ? `Οι ανοιχτές θέσεις αυξάνονται ενώ η τιμή ανεβαίνει: συμβατό με νέα longs, χωρίς να το αποδεικνύει${fin(dW) ? (dW > 0 ? "· το θετικό delta (επιθετικοί αγοραστές) ενισχύει την υπόθεση" : "· το delta δεν είναι θετικό, άρα η υπόθεση είναι πιο αδύναμη") : ""}. Αν η τιμή σταματήσει να ανεβαίνει, πιθανοί νέοι long μπορεί να πιεστούν.` : "Οι μετρήσεις δεν δείχνουν συσσώρευση πίεσης αυτή τη στιγμή.";
  const pAct = pHead[1] === "bl" ? "ΟΥΔΕΤΕΡΟ" : "ΠΑΡΑΚΟΛΟΥΘΗΣΗ — ΑΝΑΜΟΝΗ";
  const svgP = (() => { const m = X.m5.slice(-72); if (m.length < 20) return ""; const W = 600, H = 150, lo = Math.min(...m.map(b => b.l)), hi = Math.max(...m.map(b => b.h)), y = p => 8 + (hi - p) / (hi - lo || 1) * (H - 26);
    const up = [], dn = []; m.forEach((b, i) => { const z = m.slice(Math.max(0, i - 5), i + 1); up.push([i, Math.max(...z.map(q => q.h))]); dn.push([i, Math.min(...z.map(q => q.l))]) });
    const X_ = i => (i / (m.length - 1) * W).toFixed(1), band = "M" + up.map(([i, p]) => X_(i) + " " + y(p).toFixed(1)).join(" L") + " L" + dn.slice().reverse().map(([i, p]) => X_(i) + " " + y(p).toFixed(1)).join(" L") + "Z";
    return `<svg viewBox="0 0 ${W} ${H}"><path d="${band}" fill="rgba(245,179,1,.10)" stroke="rgba(245,179,1,.55)" stroke-dasharray="5 5"/><path d="M${m.map((b, i) => X_(i) + " " + y(b.c).toFixed(1)).join(" L")}" fill="none" stroke="var(--acc)" stroke-width="2"/><circle cx="${W}" cy="${y(m[m.length - 1].c)}" r="4" fill="var(--warn)"/><text x="4" y="${H - 4}" fill="#7f8fa8" font-size="11">τιμή 6ω (5′) · κίτρινο: εύρος τελευταίων 30′ σε κάθε σημείο (στένεμα = συμπίεση)</text></svg>` })();
  const tile = (lab, v, cls) => `<div><span>${lab}</span><b class="${cls || ""}">${v}</b></div>`;
  const cl = v => fin(v) ? (v > 0 ? "up" : "dn") : "mut";   // μη διαθέσιμο = ουδέτερο
  const pres = `${tfSel("press", WP)}<div class="inSm">Παράθυρο ${tfLab(WP)} · OI, τιμή και delta στο ίδιο παράθυρο${WP > 240 ? "" : ""}</div><div class="inBig ${pHead[1]}" style="margin-top:6px">${pHead[0]}</div>${svgP}
    <div class="kv">${tile(`OI · ${tfLab(WP)} (ποσότητα)`, pc(oiW), cl(oiW))}${tile(`Τιμή · ${tfLab(WP)}`, pc(pW), cl(pW))}${tile(`Spot delta · ${tfLab(WP)}`, gold ? "δεν υπάρχει (χρυσός: μόνο futures)" : usd(sP && sP.delta), gold ? "mut" : cl(sP && sP.delta))}${tile(`Futures delta · ${tfLab(WP)}`, usd(wP && wP.delta), cl(wP && wP.delta))}${tile("OI · 4ω (ποσότητα)", pc(OI.c240), cl(OI.c240))}${tile("Συμπίεση (εύρος 60′)", fin(X.compPct) ? Math.round(X.compPct * 100) + "ο εκατοστημόριο" : "—", comp ? "wa" : "")}</div>
    <div class="inTx" style="margin-top:12px"><b>Τι συμβαίνει;</b><br>${pTxt}</div><div class="wa" style="font-weight:800;margin-top:8px">${pAct}</div>
    ${sub("Αναλυτικές μετρήσεις", `<div class="kv">
    <div><span>OI (ποσότητα) 15′ / 60′ / 4ω</span><b>${pc(OI.c15)} / ${pc(OI.c60)} / ${pc(OI.c240)}</b></div><div><span>Επιτάχυνση OI (15′ vs προηγ. 15′)</span><b class="${OI.acc > 0.1 ? "wa" : "mut"}">${fin(OI.acc) ? (OI.acc > 0 ? "επιταχύνει " : "επιβραδύνει ") + nn(OI.acc, 2) + " μ.%" : "—"}</b></div>
    <div><span>Futures delta 15′ / 60′</span><b>${usd(BB.w15 && BB.w15.delta)} / ${usd(BB.w60 && BB.w60.delta)}</b></div><div><span>Spot delta 15′ / 60′</span><b>${gold ? "δεν υπάρχει" : usd(BB.s15 && BB.s15.delta) + " / " + usd(BB.s60 && BB.s60.delta)}</b></div>
    <div><span>Αποτελεσματικότητα τιμής (τώρα vs πριν)</span><b>${fin(X.effNow) && fin(X.effPrev) ? nn(X.effNow, 2) + " vs " + nn(X.effPrev, 2) : "—"}</b></div><div><span>Συμπίεση (εύρος 60′)</span><b class="${X.compPct < 0.25 ? "wa" : ""}">${nn(X.rng60, 2)} ATR · ${fin(X.compPct) ? Math.round(X.compPct * 100) + "ο εκατοστημόριο" : "—"}</b></div>
    <div><span>Επιτάχυνση όγκου (15′ vs διάμεσο)</span><b class="${X.VA > 1.8 ? "wa" : ""}">${fin(X.VA) ? nn(X.VA, 1) + "×" : "—"}</b></div><div><span>Επιτάχυνση τιμής (15′ vs προηγ.)</span><b>${fin(X.PA) ? nn(X.PA, 1) + "×" : "—"}</b></div>
    <div><span>Βιβλίο ±0,5% (αγορές)</span><b>${X.BK ? Math.round(X.BK.imb * 100) + "%" : "—"}</b>${X.BK ? bar(X.BK.imb, 1, X.BK.imb >= .5 ? "#22c55e" : "#ef4444") : ""}</div><div><span>Funding</span><b class="${f > 0.0003 ? "dn" : f < 0 ? "up" : ""}">${fin(f) ? (f * 100).toFixed(4).replace(".", ",") + "%" : "—"}</b></div></div>
    <div class="note">${[sc && "Πιθανό <b>short covering</b>: η τιμή ανεβαίνει και το OI πέφτει.", lu && "Πιθανό <b>long unwinding</b>: η τιμή πέφτει και το OI πέφτει.", nl && "Πιθανά νέες θέσεις στην άνοδο (OI ↑ με τιμή ↑) — πιθανά νέα longs, όχι βέβαιο.", ns && "Πιθανά νέες θέσεις στην πτώση (OI ↑ με τιμή ↓) — πιθανά νέα shorts, όχι βέβαιο.", squeezeS && "⚠️ Συνθήκες για <b>short squeeze</b>: πιθανά νέα shorts, αρνητικό funding και αγοραστές επιθετικοί.", squeezeL && "⚠️ Συνθήκες για <b>long squeeze</b>: πιθανά νέα longs, υψηλό funding και πωλητές επιθετικοί.", TR.code === "abs" && "Ενδείξεις <b>απορρόφησης</b>: επιθετικότητα χωρίς αποτέλεσμα στην τιμή."].filter(Boolean).join("<br>") || "Χωρίς ιδιαίτερη συσσώρευση πίεσης αυτή τη στιγμή."}</div>
    <div class="exp">Το OI μόνο του δεν δείχνει ποιος ανοίγει ή κλείνει — συνδυάζεται με τιμή και delta. OI σε ποσότητα συμβολαίων (όχι $) · ηλικία OI ${age(OI.age)}, ιστορικό 5′ ${age(OI.histAge)}. Καμία σύνθετη βαθμολογία δεν δείχνεται ως πιθανότητα μέχρι να βαθμονομηθεί.</div>
    ${(() => { const W = E.walls[s]; if (!W) return ""; const g = W.gone.filter(x => /ακυρώθηκε/.test(x.how)).slice(0, 4); return g.length ? `<div class="inSm" style="margin-top:8px"><b>Τοίχοι που εξαφανίστηκαν πριν φτάσει η τιμή:</b> ${g.map(x => `${x.sd === "b" ? "αγορών" : "πωλήσεων"} ${px(x.p)} (έζησε ${age(x.first).replace(/[″′ω]/, m => m)} · ${hA(x.at)})`).join(" · ")}</div>` : "" })()}`)}`;
  const pSum = sc ? "πιθανό short covering" : lu ? "πιθανό long unwinding" : ns ? "πιθανά νέα shorts" : nl ? "πιθανά νέα longs" : TR.code === "abs" ? "απορρόφηση" : "ήπια";
  h += acc("press", "🌡", "Market Pressure", pSum, pres);
  // Market Memory
  const RC = reconstruct(X);
  const mem = `<div class="inSm">Σήμερα (UTC) σε 2ωρα, από πραγματικά δεδομένα Binance:</div><div class="tl">${RC.map(r => `<div style="--c:${r.dp >= 0 ? "#22c55e" : "#ef4444"}"><b>${hA(r.t)}</b> — ${r.s} · τιμή ${pc(r.dp)}${fin(r.doi) ? " · OI " + pc(r.doi) : ""}</div>`).join("") || "<div>—</div>"}</div>
    <div class="inSm" style="margin-top:10px">Αλλαγές φάσης που είδε αυτή η συσκευή:</div><div class="tl">${MEM.slice(-8).reverse().map(m => `<div style="--c:${m.col === "up" ? "#22c55e" : m.col === "dn" ? "#ef4444" : m.col === "wa" ? "#f5b301" : "#60a5fa"}"><b>${hA(m.t)}</b> — ${esc(m.phase)} · ${px(m.px)}</div>`).join("") || "<div>—</div>"}</div>
    <div class="note">⚠️ Περιορισμένη ιστορική κάλυψη: η μόνιμη καταγραφή στο Sheet δεν έχει συνδεθεί ακόμα. Οι αλλαγές φάσης κρατιούνται μόνο σε αυτή τη συσκευή (3 μέρες). Δεν εμφανίζονται επινοημένες ιστορικές αναγνώσεις.</div>`;
  h += acc("mem", "🧠", "Market Memory", RC.length ? RC[RC.length - 1].s : "—", mem);
  h += `<p class="inSm" style="margin:14px 2px 0">Intel · Φάση 1 · πειραματικό. Τίποτα εδώ δεν είναι επενδυτική συμβουλή ή επαληθευμένη στρατηγική. Οι υπάρχουσες καρτέλες λειτουργούν ανεξάρτητα.</p>`;
  // ---- B · σύγκριση σεναρίων LONG / SHORT (μόνο ανάγνωση υπαρχόντων υπολογισμών — δεν αλλάζει σενάρια, επίπεδα, triggers ή SM-1/SM-2) ----
  if (h.includes("<!--CMP-->")) { let cmp = ""; try {
    const F = [], vote = (name, v, why) => F.push({ name, v, why });   // v: +1 LONG, −1 SHORT, 0 ουδέτερο, null μη διαθέσιμο
    const MTc = (() => { try { return window.TGMTF ? window.TGMTF.analyze(s) : null } catch (e) { return null } })();
    // Δομή = ΕΝΑΣ παράγοντας (4ω/1ω και 15′ είναι συσχετισμένα): ψήφος μόνο όταν η ενδοημερήσια δεν είναι κόντρα στην κύρια τάση
    if (MTc && MTc.ok) { const dw = t => t > 0 ? "ανοδική" : t < 0 ? "καθοδική" : "χωρίς κατεύθυνση", v = MTc.M && MTc.cur !== -MTc.M ? MTc.M : 0;
      vote(`Market Structure (${MTc.src} + 15′)`, v, `κύρια ${dw(MTc.M)}, ενδοημερήσια ${dw(MTc.cur)}${MTc.M && MTc.cur === -MTc.M ? " — κόντρα μεταξύ τους" : ""}`) }
    else vote("Market Structure", null, "δεν υπολογίστηκε");
    if (X.vpT && fin(X.vpT.vah) && fin(X.vpT.val)) vote("Volume Profile (σήμερα, προσέγγιση)", X.last > X.vpT.vah ? 1 : X.last < X.vpT.val ? -1 : 0, X.last > X.vpT.vah ? `πάνω από VAH ${px(X.vpT.vah)}` : X.last < X.vpT.val ? `κάτω από VAL ${px(X.vpT.val)}` : `μέσα στην αξία ${px(X.vpT.val)}–${px(X.vpT.vah)}`);
    else vote("Volume Profile", null, "μη διαθέσιμο");
    vote(`Market Pressure (${tfLab(WP)})`, nl || sc ? 1 : ns || lu ? -1 : fin(oiW) ? 0 : null, nl ? "πιθανά νέα longs" : sc ? "πιθανό κλείσιμο shorts" : ns ? "πιθανά νέα shorts" : lu ? "πιθανό κλείσιμο longs" : fin(oiW) ? "χωρίς ιδιαίτερη πίεση" : "μη διαθέσιμο");
    const bv = !w ? null : NEU ? 0 : ctrl[1] === "up" ? 1 : ctrl[1] === "dn" ? -1 : 0;
    vote(`Market Battle (${tfLab(WB)})`, bv, w ? ctrl[0].toLowerCase() : "μη διαθέσιμο");
    const av = F.filter(f => f.v !== null), nL = av.filter(f => f.v > 0).length, nS = av.filter(f => f.v < 0).length;
    const verdict = av.length < 3 ? ["NEUTRAL", "mut", `ανεπαρκή δεδομένα (${av.length}/${F.length} παράγοντες διαθέσιμοι)`] : nL - nS >= 2 ? ["LONG προβάδισμα", "up", `${nL} από ${av.length} παράγοντες υπέρ LONG, ${nS} υπέρ SHORT`] : nS - nL >= 2 ? ["SHORT προβάδισμα", "dn", `${nS} από ${av.length} παράγοντες υπέρ SHORT, ${nL} υπέρ LONG`] : ["NEUTRAL — κανένα σαφές προβάδισμα", "bl", `${nL} υπέρ LONG, ${nS} υπέρ SHORT, ${av.length - nL - nS} ουδέτεροι — διαφορά < 2`];
    const sd = d => SIDES.find(r => r.dir === d), rL = sd(1), rS = sd(-1), A = X.A1;
    // περιθώριο κίνησης: απόσταση της ζώνης από το TP1 και από το πρώτο σημαντικό επίπεδο της Liquidity Map στην κατεύθυνση του trade
    const room = r => { if (!r) return null; const arr = (r.dir > 0 ? LV.up : LV.dn).filter(z => z.w >= 2 && (z.p - r.z.p) * r.dir > 0.3 * A); const ob = arr[0];
      return { tp: r.t1 ? Math.abs(r.t1.p - r.z.p) / A : NaN, ob: ob ? Math.abs(ob.p - r.z.p) / A : NaN, obL: ob ? shortLab(ob) + " " + px(ob.p) : "", far: r.farTP } };
    const mL = room(rL), mS = room(rS), roomV = r => r ? Math.min(fin(r.tp) ? r.tp : Infinity, fin(r.ob) ? r.ob : Infinity) : NaN;
    const vL = roomV(mL), vS = roomV(mS);
    const roomAns = !rL && !rS ? "—" : !rL || !rS ? `μόνο ${rL ? "LONG" : "SHORT"} σενάριο (${nn(rL ? vL : vS, 1)} ATR)` : Math.abs(vL - vS) < 0.3 ? `παρόμοιο (LONG ${nn(vL, 1)} · SHORT ${nn(vS, 1)} ATR)` : `${vL > vS ? "LONG" : "SHORT"} (LONG ${nn(vL, 1)} · SHORT ${nn(vS, 1)} ATR ως το πρώτο εμπόδιο)`;
    const rrTxt = r => r ? `${nn(r.rrPlan, 2)}${r.farTP ? " (φουσκωμένο: TP1 >2 ATR)" : r.rrPlan < 1.5 ? " (<1,5: κάτω από το φίλτρο)" : ""}` : "—";
    const rrOk = r => r && fin(r.rrPlan) && !r.farTP, rrAns = !rL && !rS ? "—" : rrOk(rL) && rrOk(rS) ? (Math.abs(rL.rrPlan - rS.rrPlan) < 0.2 ? "παρόμοιο" : rL.rrPlan > rS.rrPlan ? "LONG" : "SHORT") : rrOk(rL) ? "LONG (το SHORT δεν συγκρίνεται αξιόπιστα)" : rrOk(rS) ? "SHORT (το LONG δεν συγκρίνεται αξιόπιστα)" : "χωρίς αξιόπιστη σύγκριση";
    const inZ = SIDES.find(r => r.st === "ARMED" || r.st === "ΣΤΗ ΖΩΝΗ"), appr = SIDES.find(r => r.st === "APPROACHING");
    const lead = verdict[1] === "up" ? 1 : verdict[1] === "dn" ? -1 : 0;
    const noRR = inZ && !(inZ.rrPlan >= 1.5);   // μόνο διατύπωση: το φίλτρο R/R ήδη αποκλείει trade
    const entry = SMa.length ? ["Υπάρχει ήδη ενεργό trade SM-1 — όχι νέα είσοδος", "wa"] : noRR ? [`Ζώνη ${inZ.dir > 0 ? "LONG" : "SHORT"}: ${inZ.st} — NO TRADE (ανεπαρκές R/R)`, "wa", `R/R ${nn(inZ.rrPlan, 2)} < 1,5 — δεν γίνεται trade`] : inZ ? [`Η τιμή είναι στη ζώνη ${inZ.dir > 0 ? "LONG" : "SHORT"} (${inZ.st}) — είσοδος ΜΟΝΟ με trigger SM-1 (sweep + reclaim + delta)${lead && inZ.dir !== lead ? ", κόντρα στο προβάδισμα" : ""}`, "wa"] : appr ? [`Αναμονή — η τιμή πλησιάζει τη ζώνη ${appr.dir > 0 ? "LONG" : "SHORT"}`, "mut"] : ["Αναμονή — καμία ζώνη σε απόσταση εισόδου", "mut"];
    cmp = `<div class="inBox"><div class="inT"><span>B · Radar · σύγκριση σεναρίων</span><span>πειραματικό</span></div>
      <div class="row" style="margin-top:8px"><div class="inBig ${verdict[1]}">${verdict[0]}</div></div><div class="inTx">${verdict[2]}.</div>
      <div class="kv"><div><span>Υποστήριξη από δεδομένα</span><b class="${verdict[1]}">${verdict[0].split(" —")[0]}</b><span>${nL} LONG · ${nS} SHORT · ${av.length - nL - nS} ουδέτ.${F.length - av.length ? ` · ${F.length - av.length} μη διαθ.` : ""}</span></div>
        <div><span>Περιθώριο κίνησης</span><b>${roomAns}</b><span>${[mL && mL.obL ? "LONG εμπόδιο: " + mL.obL : "", mS && mS.obL ? "SHORT εμπόδιο: " + mS.obL : ""].filter(Boolean).join(" · ")}</span></div>
        <div><span>Risk/Reward (TP1)</span><b>${rrAns}</b><span>LONG ${rrTxt(rL)} · SHORT ${rrTxt(rS)}</span></div>
        <div><span>Είσοδος τώρα;</span><b class="${entry[1]}">${entry[2] !== undefined ? entry[0] : entry[0].split(" — ")[0]}</b><span>${entry[2] !== undefined ? entry[2] : entry[0].split(" — ")[1] || ""}</span></div></div>
      <details class="sub"><summary>Παράγοντες σύγκρισης</summary><div class="inSm">${F.map(f => `<div class="row" style="margin-top:4px"><span>${f.name}</span><b class="${f.v === null ? "mut" : f.v > 0 ? "up" : f.v < 0 ? "dn" : "mut"}">${f.v === null ? "μη διαθέσιμο" : f.v > 0 ? "LONG" : f.v < 0 ? "SHORT" : "ουδέτερο"} · <span class="inSm">${f.why}</span></b></div>`).join("")}</div></details>
      <div class="exp">Προβάδισμα = διαφορά ≥2 ανάμεσα σε ανεξάρτητους παράγοντες (Market Structure 4ω/1ω+15′ ως ένας, Volume Profile, Pressure, Battle) — χωρίς ποσοστά πιθανότητας. Το καλύτερο R/R δείχνει μόνο πόσο κερδίζεις αν πετύχει, ΟΧΙ πόσο πιθανό είναι. Το περιθώριο μετριέται ως το πρώτο εμπόδιο (TP1 ή σημαντικό επίπεδο της Liquidity Map). Pressure/Battle με τα παράθυρα που έχεις επιλέξει. Δεν αλλάζει σενάρια, επίπεδα ή triggers.</div></div>` } catch (e) { cmp = "" }
    h = h.replace("<!--CMP-->", cmp) }
  patch(el, h);
}

// ---------------- καρτέλα & πλοήγηση (χωρίς αλλαγή στο tgopen.js) ----------------
let shown = false, timer = null;
function show(on) {
  shown = on; const app = $("app"), card = $("inCard"); if (!app || !card) return;
  if (on) {
    for (const c of app.children) { if (c.tagName === "HEADER") { for (const h of c.children) if (!h.classList.contains("logo")) h.classList.add("tgHide"); continue } c.classList.toggle("tgHide", c !== card) }
    for (const b of document.querySelectorAll("#tgNav button")) b.classList.toggle("on", b.dataset.k === "intel");
    const sig = $("tpSig"); if (sig) sig.style.display = "none";
    try { window.scrollTo(0, 0); history.replaceState(null, "", "#intel") } catch (e) { }
    pull(true).then(render); if (!timer) timer = setInterval(loop, 10e3);
  } else { card.classList.add("tgHide"); if (location.hash === "#intel") try { history.replaceState(null, "", location.pathname + location.search) } catch (e) { } }
}
async function loop() { if (!shown || document.hidden) return; await pull(false); render() }
function build() {
  const app = $("app"), nav = $("tgNav"); if (!app || !nav || $("inCard")) return !!$("inCard");
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const card = document.createElement("section"); card.id = "inCard"; card.className = "card tgx tgHide"; card.dataset.tab = "intel";
  card.innerHTML = `<div class="ldTop"><div class="ldTitle">🛰 <b>Intelligence</b></div><span class="ldLive"><i></i>ΖΩΝΤΑΝΟ 10–30″</span></div><div class="inTop"><div class="inPills">${ASSETS.map(a => `<button data-s="${a[0]}" class="${a[0] === E.sym ? "on" : ""}">${a[1]}</button>`).join("")}</div></div><div class="inHead" id="inHeadPx"></div><div id="inBody"></div>`;
  app.appendChild(card);
  const b = document.createElement("button"); b.dataset.k = "intel"; b.innerHTML = "<b>🛰</b>Intel"; nav.appendChild(b); nav.classList.add("has7");
  b.addEventListener("click", e => { e.stopPropagation(); show(true) });
  nav.addEventListener("click", e => { const x = e.target.closest("button"); if (x && x.dataset.k !== "intel") shown = false });
  card.addEventListener("click", e => {
    const tb = e.target.closest("[data-tf]"); if (tb) { e.preventDefault(); e.stopPropagation(); const [k, m] = tb.dataset.tf.split(":"); ls.set("tg.tf." + k, +m); lastTouch = 0; render(); return }
    const p = e.target.closest("[data-pin]"); if (p) { e.preventDefault(); e.stopPropagation(); const id = p.dataset.pin, P = ls.get("tg.in.pins", []); ls.set("tg.in.pins", P.includes(id) ? P.filter(x => x !== id) : P.concat(id)); render(); return }
    const s = e.target.closest("[data-s]"); if (s) { E.sym = s.dataset.s; ls.set("tg.in.sym", E.sym); for (const x of card.querySelectorAll("[data-s]")) x.classList.toggle("on", x === s); $("inBody").innerHTML = '<div class="inBox"><div class="inTx mut">Φόρτωση…</div></div>'; pull(true).then(render) }
  });
  card.addEventListener("toggle", e => { const d = e.target; if (d.tagName !== "DETAILS" || !d.open || !d.classList.contains("inAcc") || Date.now() - (E.patchT || 0) < 600) return; /* αγνοεί ανοίγματα από την ανανέωση */ ls.set("tg.in.open", d.dataset.id); const P = ls.get("tg.in.pins", []); for (const x of card.querySelectorAll("details.inAcc[open]")) if (x !== d && !P.includes(x.dataset.id)) x.open = false }, true);
  if (location.hash === "#intel") setTimeout(() => show(true), 60);
  return true;
}
const iv = setInterval(() => { if (build()) clearInterval(iv) }, 500);
window.TGINTEL = { E, compute, transition, levels, radar, radar2, sessions, profile, show, pull, patch, busy, H: { px, nn, pc, usd, esc, hA, age, chip, fin, sum, bar } };
})();

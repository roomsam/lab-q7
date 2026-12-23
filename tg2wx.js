/* TradingGym V2 — «Καιρός αγοράς» (ΣΚΙΩΔΗΣ ένδειξη, όχι σήμα εισόδου)
   Δύο γραμμές:
   1) Πιθανότητα μεγάλης κίνησης (≥1% σε 5′ μέσα στην επόμενη ώρα): ησυχία / κανονικά / αυξημένη / υψηλή
      — από όγκο («ξύπνημα»), ώρα (15:00–18:00 Ελλάδας), μεταβολή OI 2ω, εύρος 60′. Μετρημένο στο BTC 2021–2026.
   2) Προς τα πού γέρνει η επόμενη μεγάλη κίνηση: τάση 12–24ω (VWAP 24ω, ορμή 12ω, θέση στο εύρος 7 ημερών, delta 4ω)
      ΜΕΙΟΝ 0,7 × πλήθος (αναλογία λογαριασμών long/short), όλα ως z-score 30 ημερών. Μετρημένο 2021–2026 (χρυσός: 1 έτος).
   Ο υπολογισμός είναι καθαρή συνάρτηση (compute) — ελέγχεται σε Node απέναντι στον ιστορικό έλεγχο.
   Δεν αλλάζει στρατηγικές, μοντέλα, thresholds, Radar ή ειδοποιήσεις. Γράφει μόνο το κλειδί tg2.wx.log (ιστορικό αλλαγών κατάστασης, αυτή η συσκευή). */
(function (root) {
"use strict";
var fin = Number.isFinite;
var P = { vwap: 96, mom: 48, pos: 672, delta: 16, z: 2880, accZ: 360, accMin: 300, cw: 0.7, th: 1.3 };
/* ιστορικά ποσοστά (βλ. έλεγχο 23/12/2026): [πάνω, κάτω] πρώτη κίνηση μεγέθους mv μέσα σε 12 ώρες */
var HIST = {
  BTC:  { mv: 4,   up: [8.7, 6.1],  down: [5.6, 11.3], base: [6.8, 7.5],  span: "2021–2026" },
  ETH:  { mv: 5,   up: [8.6, 5.5],  down: [5.4, 10.5], base: [7.6, 8.6],  span: "2022–2026" },
  SOL:  { mv: 7,   up: [8.1, 4.8],  down: [3.7, 7.4],  base: [8.5, 7.6],  span: "2022–2026" },
  GOLD: { mv: 1.5, up: [12.7, 8.5], down: [11.5, 17.8], base: [10.5, 11.8], span: "1 έτος (μικρό δείγμα)" }
};
/* % πιθανότητα «απότομης κίνησης» (≥ big% μέσα σε 5′) στην επόμενη ώρα, ανά κατάσταση — μετρημένο ανά αγορά (BTC/ETH/SOL 2021–2026, χρυσός 1 έτος) */
var RISK = {
  BTC:  { big: 1,     quiet: 2.2, normal: 3.6, elevated: 5.1, high: 7.4 },
  ETH:  { big: 1.25,  quiet: 2.3, normal: 3.8, elevated: 5.2, high: 7.5 },
  SOL:  { big: 1.75,  quiet: 2.3, normal: 3.4, elevated: 4.5, high: 4.7 },
  GOLD: { big: 0.375, quiet: 2.8, normal: 4.6, elevated: 8.4, high: 15.8 }
};

function zLast(arr, w, min) {          // z της τελευταίας τιμής στο παράθυρο των τελευταίων w (δείγμα, ddof=1)
  var n = arr.length, a = arr.slice(Math.max(0, n - w)), s = 0, c = 0, i;
  for (i = 0; i < a.length; i++) if (fin(a[i])) { s += a[i]; c++ }
  if (c < (min || w) || !fin(a[a.length - 1])) return NaN;
  var m = s / c, v = 0; for (i = 0; i < a.length; i++) if (fin(a[i])) v += (a[i] - m) * (a[i] - m);
  var sd = Math.sqrt(v / (c - 1)); return sd > 0 ? (a[a.length - 1] - m) / sd : NaN;
}
/* k15: γραμμές kline 15′ της Binance (μόνο ΚΛΕΙΣΜΕΝΑ κεριά), acc: [[t, αναλογία], …] ανά 2 ώρες */
function direction(k15, acc) {
  var n = k15.length, need = P.z + P.pos;
  var out = { ok: false, need: need, have: n, trend: NaN, crowd: NaN, comp: NaN, state: "na", f: [], accN: acc ? acc.length : 0 };
  if (n < need) return out;
  var c = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), q = new Float64Array(n), d = new Float64Array(n), tq = new Float64Array(n), i;
  for (i = 0; i < n; i++) { var r = k15[i]; h[i] = +r[2]; l[i] = +r[3]; c[i] = +r[4]; q[i] = +r[7]; d[i] = 2 * (+r[10]) - (+r[7]); tq[i] = (h[i] + l[i] + c[i]) / 3 * q[i] }
  var cq = new Float64Array(n + 1), ctq = new Float64Array(n + 1), cd = new Float64Array(n + 1);
  for (i = 0; i < n; i++) { cq[i + 1] = cq[i] + q[i]; ctq[i + 1] = ctq[i] + tq[i]; cd[i + 1] = cd[i] + d[i] }
  var f1 = [], f2 = [], f3 = [], f4 = [], from = n - P.z;
  for (i = from; i < n; i++) {
    var vq = cq[i + 1] - cq[i + 1 - P.vwap]; f1.push(vq > 0 ? (c[i] / ((ctq[i + 1] - ctq[i + 1 - P.vwap]) / vq) - 1) * 100 : NaN);
    f2.push((c[i] / c[i - P.mom] - 1) * 100);
    var hi = -Infinity, lo = Infinity, j; for (j = i - P.pos + 1; j <= i; j++) { if (h[j] > hi) hi = h[j]; if (l[j] < lo) lo = l[j] }
    f3.push(hi > lo ? (c[i] - lo) / (hi - lo) : NaN);
    var dq = cq[i + 1] - cq[i + 1 - P.delta]; f4.push(dq > 0 ? (cd[i + 1] - cd[i + 1 - P.delta]) / dq : NaN);
  }
  var z = [zLast(f1, P.z), zLast(f2, P.z), zLast(f3, P.z), zLast(f4, P.z)];
  out.f = [f1[f1.length - 1], f2[f2.length - 1], f3[f3.length - 1], f4[f4.length - 1]]; out.z = z;
  out.trend = z.every(fin) ? (z[0] + z[1] + z[2] + z[3]) / 4 : NaN;
  var lastOpen = +k15[n - 1][0], a = (acc || []).filter(function (x) { return +x[0] <= lastOpen && fin(+x[1]) }).map(function (x) { return +x[1] });
  out.accN = a.length; out.acc = a.length ? a[a.length - 1] : NaN;
  out.crowd = zLast(a, P.accZ, Math.min(P.accMin, P.accZ));
  if (fin(out.trend) && fin(out.crowd)) { out.comp = out.trend - P.cw * out.crowd; out.state = out.comp >= P.th ? "up" : out.comp <= -P.th ? "down" : "neutral"; out.ok = true }
  out.asof = +k15[n - 1][6];
  return out;
}
function median(a) { var b = a.filter(fin).sort(function (x, y) { return x - y }), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN }
function athensHour(t) { try { return +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", hour: "2-digit", hour12: false }).format(new Date(t)) % 24 } catch (e) { return new Date(t).getUTCHours() + 2 } }
/* m1: κεριά 1′ (τα κλεισμένα), oih: ιστορικό OI 5′ [{timestamp,sumOpenInterest}] */
function risk(m1, oih, now) {
  var out = { ok: false, state: "na", wake: NaN, oi120: NaN, rng: NaN, us: false, moving: false };
  var k = (m1 || []).filter(function (r) { return +r[6] < now }), n = k.length; if (n < 240) return out;
  var qv = k.map(function (r) { return +r[7] });
  var base = median(qv.slice(n - 225, n - 45)), w = median(qv.slice(n - 15)); out.wake = base > 0 ? w / base : NaN;
  var rr = function (e) { var hi = -Infinity, lo = Infinity; for (var i = e - 59; i <= e; i++) { if (+k[i][2] > hi) hi = +k[i][2]; if (+k[i][3] < lo) lo = +k[i][3] } return (hi - lo) / +k[e][4] };
  var cur = rr(n - 1), s = 0, c = 0; for (var e = Math.max(59, n - 1440); e < n; e += 5) { s += rr(e); c++ }
  out.rng = c >= 100 && s > 0 ? cur / (s / c) : NaN;
  var cl = +k[n - 1][4]; out.r5 = (cl / +k[n - 6][4] - 1) * 100; out.r30 = (cl / +k[n - 31][4] - 1) * 100;
  out.moving = Math.abs(out.r5) >= 0.4 || Math.abs(out.r30) >= 1.0;
  var o = (oih || []).filter(function (x) { return fin(+x.sumOpenInterest) });
  if (o.length >= 25) { var a = +o[o.length - 1].sumOpenInterest, b = +o[o.length - 25].sumOpenInterest; if (b > 0 && +o[o.length - 1].timestamp - +o[o.length - 25].timestamp <= 125 * 6e4) out.oi120 = (a / b - 1) * 100 }
  var hr = athensHour(now); out.us = hr >= 15 && hr < 18; out.hour = hr;
  if (!fin(out.wake)) return out;
  var oa = Math.abs(out.oi120), quiet = out.wake < 0.7 && fin(out.rng) && out.rng < 0.6;
  var high = out.us && out.wake >= 1.5 && oa >= 0.5;
  var elev = (out.us && out.wake >= 1.5) || out.wake >= 3 || (oa >= 1.0 && out.wake >= 1.5);
  out.state = quiet ? "quiet" : high ? "high" : elev ? "elevated" : "normal"; out.ok = true;
  return out;
}
/* ειδοποίηση μέσα στην εφαρμογή: ΜΟΝΟ «Υψηλή» πιθανότητα + καθαρή κλίση (όχι ουδέτερη), και όχι όταν η κίνηση έχει ήδη ξεκινήσει */
function alertOf(dir, rk) { return !!(dir && rk && dir.ok && rk.ok && rk.state === "high" && !rk.moving && (dir.state === "up" || dir.state === "down")) }
var API = { P: P, HIST: HIST, RISK: RISK, direction: direction, risk: risk, zLast: zLast, alertOf: alertOf };
if (typeof module !== "undefined" && module.exports) { module.exports = API; return }

/* ------------------------------------------------ φόρτωση + εμφάνιση (browser) ------------------------------------------------ */
var CORE = root.TG2; if (!CORE) return;
var FAPI = "https://fapi.binance.com", S = { d: {}, busy: {}, err: {}, last: {} }, LOGK = "tg2.wx.log";
function getJ(u) { return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json() }) }
function merge(old, rows) { var m = new Map((old || []).map(function (x) { return [+x[0], x] })); rows.forEach(function (x) { m.set(+x[0], x) }); return Array.from(m.values()).sort(function (a, b) { return a[0] - b[0] }).slice(-4800) }
async function load(a, full) {
  if (S.busy[a]) return; S.busy[a] = 1;
  var sym = CORE.ASSETS[a].s, D = S.d[a] = S.d[a] || { k: [], acc: [], kAt: 0, accAt: 0 };
  try {
    if (full || D.k.length < P.z + P.pos) {
      var rows = await getJ(FAPI + "/fapi/v1/klines?symbol=" + sym + "&interval=15m&limit=1500"); D.k = merge(D.k, rows);
      for (var p = 0; p < 3 && D.k.length < 4500; p++) { var end = +D.k[0][0] - 1; rows = await getJ(FAPI + "/fapi/v1/klines?symbol=" + sym + "&interval=15m&limit=1500&endTime=" + end); if (!rows.length) break; D.k = merge(D.k, rows) }
    } else { D.k = merge(D.k, await getJ(FAPI + "/fapi/v1/klines?symbol=" + sym + "&interval=15m&limit=8")) }
    D.kAt = Date.now();
    if (Date.now() - D.accAt > 20 * 6e4) { var ar = await getJ(FAPI + "/futures/data/globalLongShortAccountRatio?symbol=" + sym + "&period=2h&limit=500"); D.acc = ar.map(function (x) { return [+x.timestamp, +x.longShortRatio] }).sort(function (x, y) { return x[0] - y[0] }); D.accAt = Date.now() }
    if (CORE.C.asset !== a) {            // μη επιλεγμένο asset: ελαφριά δεδομένα για τη γραμμή «μεγάλη κίνηση» (το επιλεγμένο τα έχει ήδη ο πυρήνας)
      D.m1 = await getJ(FAPI + "/fapi/v1/klines?symbol=" + sym + "&interval=1m&limit=1500");
      D.m1At = Date.now();
      D.oih = await getJ(FAPI + "/futures/data/openInterestHist?symbol=" + sym + "&period=5m&limit=30"); }
    S.err[a] = null;
  } catch (e) { S.err[a] = String(e && e.message || e).slice(0, 80) }
  S.busy[a] = 0; paint();
}
function calc(a) {
  var D = S.d[a], now = Date.now(); if (!D) return null;
  var k = D.k.filter(function (r) { return +r[6] < now });
  var raw = CORE.C.asset === a ? CORE.raw() : { m1: D.m1, oih: D.oih };
  var dr = direction(k, D.acc), rk = risk(raw.m1, raw.oih, now);
  if (S.force && S.force[a]) { Object.assign(rk, S.force[a].risk || {}); Object.assign(dr, S.force[a].dir || {}) }   // μόνο για έλεγχο εμφάνισης (ορίζεται χειροκίνητα από την κονσόλα/τα tests)
  return { dir: dr, risk: rk, alert: alertOf(dr, rk), px: k.length ? +k[k.length - 1][4] : NaN };
}
function logState(a, R) {
  try { var key = R.dir.state + "|" + R.risk.state + (R.alert ? "|A" : ""); if (S.last[a] === key || !R.dir.ok) { S.last[a] = key; return }
    var first = S.last[a] === undefined; S.last[a] = key;
    var L = JSON.parse(localStorage.getItem(LOGK) || "[]"), prev = L.filter(function (x) { return x.a === a }).pop();
    if (first && prev && prev.d === R.dir.state && prev.r === R.risk.state && !!prev.al === !!R.alert) return;     // ίδια κατάσταση με την τελευταία καταγραφή: όχι διπλή εγγραφή
    L.push({ t: Date.now(), a: a, d: R.dir.state, r: R.risk.state, al: R.alert ? 1 : 0, c: +R.dir.comp.toFixed(2), tr: +R.dir.trend.toFixed(2), cr: +R.dir.crowd.toFixed(2), px: R.px });
    localStorage.setItem(LOGK, JSON.stringify(L.slice(-500))) } catch (e) { }
}
var TXT = { quiet: ["Ησυχία", "q"], normal: ["Κανονικά", "n"], elevated: ["Αυξημένη", "e"], high: ["Υψηλή", "h"], na: ["—", "x"] };
var DTX = { up: ["Γέρνει πάνω", "u"], down: ["Γέρνει κάτω", "d"], neutral: ["Ουδέτερο", "x"], na: ["—", "x"] };
function f2(v, d) { return fin(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d === undefined ? 2 : d) : "—" }
function paint() {
  var el = document.getElementById("wx"); if (!el) return; var a = CORE.C.asset, R = calc(a), H = HIST[a];
  if (!R) { el.innerHTML = '<div class="wxl"><span class="mu">Φόρτωση ιστορικού 46 ημερών…</span></div>'; return }
  var r = R.risk, d = R.dir;
  var rs = r.moving ? ["Ήδη σε κίνηση", "h"] : TXT[r.state], RK = RISK[a], rp = r.moving || !r.ok ? "" : "≈" + String(RK[r.state]).replace(".", ",") + "% την επόμενη ώρα";
  var why = []; if (r.ok) { why.push("όγκος ×" + (fin(r.wake) ? r.wake.toFixed(1).replace(".", ",") : "—")); if (fin(r.oi120)) why.push("OI 2ω " + f2(r.oi120).replace(".", ",") + "%"); if (r.us) why.push("15:00–18:00") }
  var ds = DTX[d.state], dp = "";
  if (d.ok) { var pr = d.state === "up" ? H.up : d.state === "down" ? H.down : H.base; var mv = String(H.mv).replace(".", ","); dp = "ιστορικά: +" + mv + "% πρώτα " + String(pr[0]).replace(".", ",") + "% · −" + mv + "% πρώτα " + String(pr[1]).replace(".", ",") + "%" }
  var miss = !d.ok ? (S.err[a] ? "σφάλμα φόρτωσης: " + S.err[a] : d.have < d.need ? "χρειάζονται " + d.need + " κεριά 15′ (υπάρχουν " + d.have + ")" : d.accN < P.accMin ? "λίγα δεδομένα θέσεων (" + d.accN + "/" + P.accMin + ")" : "ελλιπή δεδομένα") : "";
  var ICO = '<svg class="wxi" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>';
  var ban = R.alert ? '<div class="wxa wxa-' + ds[1] + '">' + ICO + '<div><b>Υψηλή πιθανότητα απότομης κίνησης · ' + (d.state === "up" ? "γέρνει πάνω ↑" : "γέρνει κάτω ↓") + '</b><small>ιστορικά ακολουθεί κίνηση ≥' + String(RK.big).replace(".", ",") + '% σε 5′ περίπου ' + Math.round(RK.high) + ' στις 100 φορές μέσα σε μία ώρα — προσοχή, όχι σήμα εισόδου</small></div></div>' : "";
  el.innerHTML = ban +
    '<div class="wxl"><span class="wxk">Μεγάλη κίνηση</span><b class="wxs wx-' + rs[1] + '">' + rs[0] + '</b><span class="wxp n">' + rp + '</span><small class="mu">' + why.join(" · ") + '</small></div>' +
    '<div class="wxl"><span class="wxk">Κατεύθυνση</span><b class="wxs wx-' + ds[1] + '">' + ds[0] + '</b><span class="wxp n">' + (d.ok ? "δείκτης " + f2(d.comp).replace(".", ",") : miss) + '</span><small class="mu">' + (d.ok ? "τάση " + f2(d.trend).replace(".", ",") + " · πλήθος long " + f2(d.crowd).replace(".", ",") : "") + '</small></div>' +
    (dp ? '<div class="cap">' + dp + " σε 12 ώρες (" + H.span + "). " + "1η γραμμή: κίνηση ≥" + String(RK.big).replace(".", ",") + "% μέσα σε 5′" + (a === "SOL" ? " (στο SOL η διάκριση είναι αδύναμη)" : "") + ". " + "Σκιώδης ένδειξη υπό μέτρηση — όχι σήμα εισόδου. Κλίση &ge; +1,3 = πάνω, &le; −1,3 = κάτω. Πολλοί λογαριασμοί long μετράνε ΑΡΝΗΤΙΚΑ.</div>" : '<div class="cap">Σκιώδης ένδειξη υπό μέτρηση — όχι σήμα εισόδου.</div>');
  if (d.ok) logState(a, R);
  badges();
}
function badges() {                    // σήμα πάνω στις κάρτες των assets: φαίνεται σε όλες τις καρτέλες
  Object.keys(CORE.ASSETS).forEach(function (k) { var b = document.querySelector('#assets button[data-k="' + k + '"]'); if (!b) return;
    var R = S.d[k] ? calc(k) : null, on = !!(R && R.alert), el = b.querySelector(".wxb");
    if (on && !el) { el = document.createElement("span"); el.className = "wxb"; el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>'; b.appendChild(el) }
    if (el) { if (!on) el.remove(); else { el.dataset.d = R.dir.state; el.title = "Υψηλή πιθανότητα απότομης κίνησης · " + (R.dir.state === "up" ? "γέρνει πάνω" : "γέρνει κάτω"); if (k !== CORE.C.asset) logState(k, R) } } }) }
var curA = null;
var rot = 0;
function tick() { var a = CORE.C.asset; if (document.hidden) return; var D = S.d[a];
  if (a !== curA) { curA = a; paint(); load(a, !D || D.k.length < P.z + P.pos); return }
  if (!D || Date.now() - D.kAt > 5 * 6e4) { load(a, false); return }
  paint();
  // τα υπόλοιπα assets, ένα τη φορά (ένα ανά 30″ → το καθένα ανανεώνεται περίπου ανά 90″)
  var others = Object.keys(CORE.ASSETS).filter(function (k) { return k !== a }), k = others[rot++ % others.length], Dk = S.d[k];
  if (!S.busy[k]) load(k, !Dk || Dk.k.length < P.z + P.pos) }
CORE.on(function (t) { if (t === "data") { if (CORE.C.asset !== curA) tick(); else paint() } });
setInterval(tick, 30e3); setTimeout(tick, 2500);
root.TG2WX = Object.assign({ S: S, load: load, calc: calc, paint: paint, log: function () { try { return JSON.parse(localStorage.getItem(LOGK) || "[]") } catch (e) { return [] } } }, API);
})(typeof window !== "undefined" ? window : globalThis);

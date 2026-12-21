/* TradingGym V2 — κοινός πυρήνας πραγματικών δεδομένων (Binance).
   · ΕΝΑ WebSocket (kline 1m του επιλεγμένου asset) · REST σταδιακά, με συγχώνευση κατά openTime (χωρίς διπλές εγγραφές)
   · έλεγχος stale / αποσύνδεσης · αυτόματη επανασύνδεση με backoff · πλήρης επαναφόρτωση μετά από background (κάλυψη κενών)
   · σεβασμός ορίων Binance (429/418 → παύση) · ΚΑΝΕΝΑ mock δεδομένο · ελλιπή δεδομένα μένουν ελλιπή (NaN), όχι 0
   Δεν φορτώνει και δεν αγγίζει κανένα αρχείο της Classic (tgrt, notify, tglog κ.λπ.). Γράφει μόνο κλειδιά tg2.* */
(function () {
"use strict";
const FAPI = "https://fapi.binance.com", SAPI = "https://api.binance.com", WSB = "wss://fstream.binance.com/market/ws/";
const ASSETS = { BTC: { s: "BTCUSDT", spot: "BTCUSDT", dec: 0 }, ETH: { s: "ETHUSDT", spot: "ETHUSDT", dec: 2 }, SOL: { s: "SOLUSDT", spot: "SOLUSDT", dec: 2 }, GOLD: { s: "XAUUSDT", spot: null, dec: 1 } };
const D1 = 864e5, fin = Number.isFinite;
const C = { asset: "BTC", raw: {}, at: {}, err: [], ws: null, wsState: "init", wsLast: 0, priceAt: 0, pauseUntil: 0, timers: [], hiddenAt: 0, listeners: [], reqs: 0, fails: 0, version: "v2-flow-beta-2026-12-21" };
const log = (m) => { C.err.push({ t: Date.now(), m: String(m).slice(0, 160) }); if (C.err.length > 30) C.err.shift() };

async function get(url) {
  if (Date.now() < C.pauseUntil) throw new Error("παύση ορίου Binance");
  C.reqs++;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12e3);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    if (r.status === 429 || r.status === 418) { const ra = +(r.headers.get("retry-after") || 60); C.pauseUntil = Date.now() + ra * 1e3; throw new Error("όριο Binance " + r.status) }
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(to) }
}
function R(a) { a = a || C.asset; return C.raw[a] = C.raw[a] || {} }
function mergeK(key, rows, a) { const r = R(a), m = new Map((r[key] || []).map(x => [+x[0], x])); for (const x of rows) m.set(+x[0], x); const keep = { m1: 1500, m5: 700, m15: 450, h1: 520, h4: 520, d1: 320, s5: 700 }[key] || 800;
  r[key] = [...m.values()].sort((a, b) => a[0] - b[0]).slice(-keep) }
/* Πότε ΠΡΩΤΟΕΙΔΑΜΕ κάθε επίσημο σημείο OI. Η «καθυστέρηση της πηγής» μετριέται ΜΟΝΟ όταν είχαμε ήδη ρωτήσει την πηγή μετά το όριο του σημείου και δεν το είχε
   (τότε ξέρουμε ότι δημοσιεύτηκε ανάμεσα στον προηγούμενο και σε αυτόν τον έλεγχο). Αν δεν είχαμε ρωτήσει στο μεταξύ (σελίδα στο παρασκήνιο, αναμονή ορίου,
   αποτυχημένο αίτημα), η διαφορά είναι ΔΙΚΗ ΜΑΣ απουσία και δεν αποδίδεται στην πηγή: 0 = άγνωστο. */
function mergeOI(rows, a) { const r = R(a), now = Date.now(), prev = r.oihCheck || 0; r.oiSeen = r.oiSeen || {}; r.oiSeenLo = r.oiSeenLo || {};
  for (const x of rows) { const ts = +x.timestamp; if (r.oiSeen[ts] !== undefined) continue; if (r.oih && r.oih.length && prev > ts) { r.oiSeen[ts] = now; r.oiSeenLo[ts] = prev } else r.oiSeen[ts] = 0 }
  r.oihCheck = now; { const kk = Object.keys(r.oiSeenLo); if (kk.length > 600) for (const k of kk.slice(0, kk.length - 600)) delete r.oiSeenLo[k] }
  const m = new Map((r.oih || []).map(x => [+x.timestamp, x])); for (const x of rows) m.set(+x.timestamp, x); const ks = Object.keys(r.oiSeen); if (ks.length > 600) for (const k of ks.slice(0, ks.length - 600)) delete r.oiSeen[k]; r.oih = [...m.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-520) }
const mark = (k, a) => { C.at[(a || C.asset) + ":" + k] = Date.now() };
const ageOf = (k) => { const t = C.at[C.asset + ":" + k]; return t ? Date.now() - t : Infinity };

// ---- στιγμιότυπο OI στο όριο 5′: η Binance δημοσιεύει το ιστορικό OI 5′ με καθυστέρηση λεπτών· το ζωντανό /openInterest όχι.
// Κρατάμε την τιμή του ζωντανού OI ακριβώς στο όριο ως ΠΡΟΣΩΡΙΝΟ σημείο, μέχρι να έρθει το επίσημο από την πηγή (που το αντικαθιστά).
function snapOI(a, o) { if (!o || !fin(+o.openInterest)) return; const now = Date.now(), b = Math.floor(now / 3e5) * 3e5, off = now - b; if (off > 8e3) return;   // μόνο αν η απάντηση ήρθε ≤8″ μετά το όριο (ρολόι συσκευής)
  const r = R(a); r.oiSnap = r.oiSnap || {}; if (!r.oiSnap[b] || off < r.oiSnap[b].off) r.oiSnap[b] = { v: +o.openInterest, off, srv: +o.time || null };
  const ks = Object.keys(r.oiSnap).sort(); for (const k of ks.slice(0, Math.max(0, ks.length - 30))) delete r.oiSnap[k] }
let snapTimer = null;
function armSnap() { clearTimeout(snapTimer); const now = Date.now(), nb = Math.ceil((now + 500) / 3e5) * 3e5;
  snapTimer = setTimeout(async () => { const a = C.asset; if (!document.hidden) { try { const o = await get(`${FAPI}/fapi/v1/openInterest?symbol=${ASSETS[a].s}`); R(a).oi = o; mark("oi", a); snapOI(a, o);
      mergeK("m5", await get(`${FAPI}/fapi/v1/klines?symbol=${ASSETS[a].s}&interval=5m&limit=3`), a); mark("m5", a); emit("data") } catch (e) { log("snap: " + e.message) }
      // το επίσημο σημείο 5′ της πηγής βγαίνει συνήθως σε λίγα δευτερόλεπτα: το ζητάμε στα +7″ με μοναδικό αίτημα (endTime)
      setTimeout(async () => { if (document.hidden || C.asset !== a) return; try { mergeOI(await get(`${FAPI}/futures/data/openInterestHist?symbol=${ASSETS[a].s}&period=5m&limit=6&endTime=${Date.now()}`), a); mark("oih", a); emit("data") } catch (e) { log("oih+7: " + e.message) }
        const bnd = Math.floor(Date.now() / 3e5) * 3e5, oh = R(a).oih || [], have = oh.length && +oh[oh.length - 1].timestamp >= bnd;
        if (!have) setTimeout(async () => { if (document.hidden || C.asset !== a) return; try { mergeOI(await get(`${FAPI}/futures/data/openInterestHist?symbol=${ASSETS[a].s}&period=5m&limit=6&endTime=${Date.now()}`), a); mark("oih", a); emit("data") } catch (e) { log("oih+13: " + e.message) } }, 6000) }, 6000) }
    armSnap() }, nb - now + 900) }
// ---- φόρτωση: full (αρχικά / μετά από background) και incremental ----
async function job(k, fn, a, ok) { a = a || C.asset; try { await fn(); mark(k, a); if (ok) ok[k] = 1 } catch (e) { C.fails++; log(k + ": " + e.message) } }
async function full(asset) {
  const a = asset || C.asset, ok = {}, J = (k, fn) => job(k, fn, a, ok);
  const A = ASSETS[a], s = A.s, now = Date.now(), day = Math.floor(now / D1) * D1, kl = (i, l, x = "") => `${FAPI}/fapi/v1/klines?symbol=${s}&interval=${i}&limit=${l}${x}`;
  await Promise.all([
    J("m1", async () => mergeK("m1", await get(kl("1m", 1500)), a)),
    J("m5", async () => mergeK("m5", await get(kl("5m", 600)), a)),
    J("m15", async () => mergeK("m15", await get(kl("15m", 400)), a)),
    J("h1", async () => mergeK("h1", await get(kl("1h", 500)), a)),
    J("h4", async () => mergeK("h4", await get(kl("4h", 500)), a)),
    J("d1", async () => mergeK("d1", await get(kl("1d", 300)), a)),
    J("oih", async () => mergeOI(await get(`${FAPI}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=500&endTime=${Date.now()}`), a)),
    J("oi", async () => { R(a).oi = await get(`${FAPI}/fapi/v1/openInterest?symbol=${s}`) }),
    J("prem", async () => { R(a).prem = await get(`${FAPI}/fapi/v1/premiumIndex?symbol=${s}`) }),
    J("t24", async () => { R(a).t24 = await get(`${FAPI}/fapi/v1/ticker/24hr?symbol=${s}`) }),
    J("depth", async () => { R(a).depth = await get(`${FAPI}/fapi/v1/depth?symbol=${s}&limit=500`) }),
    J("m1y", async () => { const r = R(a); if (!(r.m1y && r.m1yDay === day)) { r.m1y = await get(kl("1m", 1440, `&startTime=${day - D1}`)); r.m1yDay = day } }),
    A.spot ? J("s5", async () => mergeK("s5", await get(`${SAPI}/api/v3/klines?symbol=${A.spot}&interval=5m&limit=600`), a)) : Promise.resolve()
  ]);
  R(a).loadedAt = Date.now(); R(a).day = day; return ok;
}
let tick = 0;
async function incr() {
  const a = C.asset, J = (k, fn) => job(k, fn, a);
  if (document.hidden || !C.ready) return;
  const A = ASSETS[C.asset], s = A.s, kl = (i, l) => `${FAPI}/fapi/v1/klines?symbol=${s}&interval=${i}&limit=${l}`, now = Date.now(), day = Math.floor(now / D1) * D1;
  if (R(a).day !== day) { await full(a); if (C.asset === a) emit("data"); return }   // νέα ημέρα UTC: πλήρης επαναφόρτωση (VA χθες κ.λπ.)
  tick++;
  const jobs = [J("m5", async () => mergeK("m5", await get(kl("5m", 30)), a)), J("oi", async () => { const o = await get(`${FAPI}/fapi/v1/openInterest?symbol=${s}`); R(a).oi = o; snapOI(a, o) })];
  if (C.wsState !== "live") jobs.push(J("m1", async () => mergeK("m1", await get(kl("1m", 30)), a)));   // χωρίς WS: τιμή από REST
  const lastB = Math.floor(now / 3e5) * 3e5, oh = R(a).oih || [], histLast = oh.length ? +oh[oh.length - 1].timestamp : 0;
  if (histLast < lastB && tick % 4 !== 0) jobs.push(J("oih", async () => mergeOI(await get(`${FAPI}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=6&endTime=${Date.now()}`), a)));   // (endTime=τώρα: μοναδικό αίτημα κάθε φορά — το ίδιο αίτημα επαναλαμβανόμενο επιστρέφει παλιά απάντηση για λεπτά) η πηγή δεν έβγαλε ακόμα το τελευταίο 5′: ρωτάμε κάθε 15″ ώστε η καθυστέρηση της εφαρμογής να είναι ≤15″
  if (tick % 4 === 0) jobs.push(J("m15", async () => mergeK("m15", await get(kl("15m", 20)), a)), J("h1", async () => mergeK("h1", await get(kl("1h", 6)), a)),
    J("oih", async () => mergeOI(await get(`${FAPI}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=30&endTime=${Date.now()}`), a)),
    J("prem", async () => { R(a).prem = await get(`${FAPI}/fapi/v1/premiumIndex?symbol=${s}`) }), J("t24", async () => { R(a).t24 = await get(`${FAPI}/fapi/v1/ticker/24hr?symbol=${s}`) }),
    J("m1r", async () => mergeK("m1", await get(kl("1m", 60)), a)),
    A.spot ? J("s5", async () => mergeK("s5", await get(`${SAPI}/api/v3/klines?symbol=${A.spot}&interval=5m&limit=30`), a)) : Promise.resolve());
  if (tick % 2 === 0) jobs.push(J("depth", async () => { R(a).depth = await get(`${FAPI}/fapi/v1/depth?symbol=${s}&limit=500`) }));
  if (tick % 20 === 0) jobs.push(J("h4", async () => mergeK("h4", await get(kl("4h", 6)), a)), J("d1", async () => mergeK("d1", await get(kl("1d", 4)), a)));
  await Promise.all(jobs); if (C.asset === a) emit("data");
}

// ---- WebSocket (ένα, μόνο για το επιλεγμένο asset) ----
let backoff = 1000, wsTimer = null;
function wsOpen() {
  wsClose(); if (document.hidden) return;
  const s = ASSETS[C.asset].s.toLowerCase(), a = C.asset;
  let ws; try { ws = new WebSocket(WSB + s + "@kline_1m") } catch (e) { log("ws: " + e.message); C.wsState = "off"; return }
  C.ws = ws; C.wsState = "connecting"; const g = GEN;
  ws.onopen = () => { C.wsState = "live"; backoff = 1000; emit("conn") };
  ws.onmessage = (ev) => { if (C.asset !== a || g !== GEN || C.ws !== ws) return; try { const k = JSON.parse(ev.data).k; if (!k) return;
    mergeK("m1", [[k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q]], a); C.wsLast = C.priceAt = Date.now(); emit("tick") } catch (e) { log("ws msg") } };
  ws.onerror = () => { log("ws error") };
  ws.onclose = () => { if (C.ws !== ws) return; C.wsState = "off"; emit("conn"); if (!document.hidden) { clearTimeout(wsTimer); wsTimer = setTimeout(wsOpen, backoff); backoff = Math.min(30e3, backoff * 2) } };
}
function wsClose() { clearTimeout(wsTimer); if (C.ws) { const w = C.ws; C.ws = null; try { w.onclose = null; w.close() } catch (e) { } } C.wsState = "off" }

// ---- κατάσταση σύνδεσης ----
function conn() {
  const r = C.raw[C.asset] || {}, m1 = r.m1 || [], lastK = m1.length ? +m1[m1.length - 1][0] : 0;
  const pa = Math.max(C.priceAt, C.at[C.asset + ":m1"] || 0, C.at[C.asset + ":m1r"] || 0), age = Date.now() - pa;
  if (!navigator.onLine) return { k: "off", lab: "Χωρίς internet", age };
  if (Date.now() < C.pauseUntil) return { k: "stale", lab: "Παύση (όριο Binance)", age };
  if (age < 20e3) return { k: "live", lab: C.wsState === "live" ? "Live" : "Live (REST)", age };
  if (age < 120e3) return { k: "stale", lab: "Καθυστέρηση", age };
  return { k: "off", lab: "Αποσύνδεση", age };
}

// ---- κύκλος ζωής ----
function emit(t) { if ((t === "data" || t === "tick") && !C.ready) return;   // όσο φορτώνει το νέο asset δεν ζωγραφίζεται τίποτα
  for (const f of C.listeners) try { f(t) } catch (e) { log("render: " + e.message) } }
// Αλλαγή asset: ΑΜΕΣΗ εκκαθάριση των δεδομένων του (όχι παλιά cache), «loading» μέχρι να ολοκληρωθεί ΠΛΗΡΗΣ φόρτωση του ΙΔΙΟΥ asset και να
// επαληθευτεί το σύμβολο της απάντησης. Κάθε εκκίνηση έχει αύξοντα αριθμό (GEN): ό,τι ανήκει σε παλιότερη εκκίνηση δεν ενεργοποιεί τίποτα.
let GEN = 0, startTimer = null; const loads = [];
function start(asset) {
  const g = ++GEN; C.asset = asset; C.gen = g; C.ready = false; C.readyAt = 0; C.since = Date.now(); C.priceAt = 0; C.wsLast = 0;
  for (const t of C.timers) clearInterval(t); C.timers = []; clearTimeout(startTimer); clearTimeout(snapTimer); wsClose();
  const old = C.raw[asset] || {}; C.raw[asset] = { oiSnap: old.oiSnap, m1y: old.m1y, m1yDay: old.m1yDay };   // κρατάμε μόνο μετρήσεις που δεν παλιώνουν (στιγμιότυπα OI ορίου, χθεσινά κεριά)
  for (const k of Object.keys(C.at)) if (k.indexOf(asset + ":") === 0) delete C.at[k];
  emit("loading");
  const n = loads.filter(t => Date.now() - t < 60e3).length, wait = n >= 24 ? 3000 : n >= 12 ? 1500 : 250;   // γρήγορες εναλλαγές: φορτώνει μόνο το τελικό asset (προστασία ορίου Binance)
  loads.push(Date.now()); if (loads.length > 40) loads.shift();
  const run = async () => { if (g !== GEN) return;
    if (document.hidden) { startTimer = setTimeout(run, 1000); return }
    const ok = await full(asset); if (g !== GEN) return;
    const r = C.raw[asset] || {}, okSym = r.t24 && r.t24.symbol === ASSETS[asset].s, core = ["m1", "m5", "m15", "h1", "h4", "d1", "t24"].every(k => ok[k]);   // τα βασικά πρέπει να ήρθαν ΣΕ ΑΥΤΗ τη φόρτωση
    if (!core || !okSym) { log("φόρτωση " + asset + ": ελλιπής — νέα προσπάθεια"); emit("loading"); startTimer = setTimeout(run, 3000); return }
    C.ready = true; C.readyAt = Date.now(); emit("data"); wsOpen(); armSnap();
    C.timers.push(setInterval(incr, 15e3));
    C.timers.push(setInterval(() => { if (C.wsState === "live" && Date.now() - C.wsLast > 30e3) { log("ws σιωπηλό >30″ — επανασύνδεση"); wsOpen() } emit("conn") }, 5e3)) };
  startTimer = setTimeout(run, wait);
}
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) { C.hiddenAt = Date.now(); wsClose(); return }
  const away = Date.now() - (C.hiddenAt || Date.now()), a = C.asset, g = GEN;
  if (!C.ready) return;                                  // φόρτωση σε εξέλιξη: συνεχίζει μόνη της
  if (away > 60e3) { start(a); return }                  // επιστροφή μετά από ώρα: πλήρης επαναφόρτωση με «loading», όχι συρραφή με κενά
  if (g !== GEN || C.asset !== a) return;
  emit("data"); wsOpen(); armSnap();
});
addEventListener("online", () => { if (!C.ready) return; wsOpen(); incr() });
addEventListener("offline", () => emit("conn"));

window.TG2 = { C, ASSETS, start, on: f => C.listeners.push(f), raw: () => R(), conn, ageOf, full, incr, version: C.version };
})();

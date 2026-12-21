/* TradingGym — κοινός διαχειριστής αιτημάτων REST προς το Binance (Classic, V2, Order Flow).
   Φορτώνεται ΠΡΩΤΟΣ. Τυλίγει το window.fetch ΜΟΝΟ για fapi.binance.com / api.binance.com· όλα τα άλλα αιτήματα περνούν ανέγγιχτα.
   Δεν αλλάζει ΤΙ ζητά η εφαρμογή ούτε τα δεδομένα που επιστρέφονται — μόνο ΠΟΤΕ φεύγει κάθε αίτημα.
   1. Όριο: στόχος ≤ 60% του ορίου του Binance (βάρος/λεπτό ανά IP και όρια ανά endpoint), με κοινό λογαριασμό για ΟΛΕΣ τις καρτέλες της συσκευής.
   2. Προτεραιότητα: πρώτα τα δεδομένα πραγματικού χρόνου, μετά τα υπόλοιπα, τελευταίο το ιστορικό.
   3. 429 → άμεση παύση νέων αιτημάτων. 418 → πλήρης αναμονή μέχρι τη λήξη του αποκλεισμού. Η αναμονή αποθηκεύεται και ισχύει και μετά από refresh.
   4. Ιστορικά κεριά / funding: αποθήκευση στη συσκευή και λήψη ΜΟΝΟ όσων λείπουν· η απάντηση είναι ίδια με του Binance (ελέγχεται επικάλυψη σε κάθε λήψη).
   Όσα αιτήματα ιστορικού δεν χωρούν στο όριο ΠΕΡΙΜΕΝΟΥΝ (δεν αποτυγχάνουν): τα μοντέλα παίρνουν πλήρη δεδομένα, απλώς αργότερα.
   Δεν αγγίζει WebSocket, στρατηγικές, μοντέλα, thresholds, ιστορικό setups ή Discord. Γράφει μόνο κλειδιά tgnet.* και τη βάση IndexedDB «tgnet1». */
(function () {
"use strict";
if (window.TGNET || typeof window.fetch !== "function") return;
const F0 = window.fetch.bind(window), fin = Number.isFinite;
const CFG = Object.assign({
  share: 0.6,            // στόχος κατανάλωσης: 60% κάθε ορίου
  limW: 2400,            // βάρος/λεπτό fapi (διαβάζεται και δυναμικά από το exchangeInfo, βλ. limits())
  limS: 6000,            // βάρος/λεπτό spot api
  fdLim: 1000, fdWin: 300e3,       // /futures/data/*: 1000 αιτήματα / 5′ ανά endpoint (τεκμηρίωση Binance)
  frLim: 500, frBigLim: 100,       // fundingRate: limit ≤200 → 500/5′ · limit >200 → 100/5′ (τεκμηρίωση Binance)
  headroom: 150, fdHeadroom: 80,         // βάρος που μένει πάντα ελεύθερο για τα δεδομένα πραγματικού χρόνου (το ιστορικό δεν το χρησιμοποιεί)
  maxInFlight: 8, timeoutMs: 25000,
  fdTtl: 30e3,           // ίδιο ακριβώς αίτημα /futures/data μέσα σε 30″ → ίδια απάντηση (οι σειρές αυτές έχουν βήμα ≥5′)
  fullEvery: 24 * 36e5,  // πλήρης ανανέωση κάθε σειράς της cache το πολύ ανά 24 ώρες
  capRows: 60000, cache: true, banner: true
}, window.TGNET_CFG || {});
const ST = { sent: 0, weight: 0, queuedMax: 0, heldMs: 0, coalesced: 0, kHit: 0, kTail: 0, kFull: 0, kMismatch: 0, fTail: 0, fFull: 0, fdHit: 0, r429: 0, r418: 0, rejected: 0, usedHdr: null, hdrSeen: false, errs: [] };
const MLS = new Map();   // αν η αποθήκη της συσκευής δεν γράφει (π.χ. ιδιωτική περιήγηση), ο λογαριασμός κρατιέται στη μνήμη της σελίδας
const lsGet = (k, d) => { if (MLS.has(k)) return MLS.get(k); try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch (e) { return d } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); MLS.delete(k) } catch (e) { MLS.set(k, v) } };
const note = m => { ST.errs.push({ t: Date.now(), m: String(m).slice(0, 140) }); if (ST.errs.length > 30) ST.errs.shift() };

/* ---------- όρια (δυναμικά όπου διατίθενται) ---------- */
function limits() { const L = lsGet("tgnet.lim", null); return L && fin(L.w) && L.w >= 300 && L.w <= 20000 ? L : { w: CFG.limW, at: 0 } }
const capW = () => Math.floor(limits().w * CFG.share);

/* ---------- ταξινόμηση αιτήματος: βάρος, κάδοι ορίου, προτεραιότητα ---------- */
// Βάρη κατά την τεκμηρίωση Binance USDⓈ-M. Άγνωστο endpoint → συντηρητικά 5.
function classify(u) {
  const p = u.pathname, q = u.searchParams, lim = +q.get("limit") || 0, sym = q.get("symbol"), B = [];
  if (u.host === "api.binance.com") {
    const w = /klines$/.test(p) ? 2 : /ticker\/24hr$/.test(p) ? (sym ? 2 : 80) : /depth$/.test(p) ? (lim <= 100 ? 5 : lim <= 500 ? 25 : 50) : 4;
    B.push({ id: "s", cost: w, cap: Math.floor(CFG.limS * CFG.share), win: 60e3 });
    return { w, B, pri: q.get("startTime") || lim >= 500 ? 2 : 0, kind: "spot" };
  }
  if (p.startsWith("/futures/data/")) {
    const ep = p.slice(14);
    B.push({ id: "fd:" + ep, cost: 1, cap: Math.floor(CFG.fdLim * CFG.share) - 5, win: CFG.fdWin });
    // μεγάλες σειρές (limit > 30: ιστορικό για μοντέλα/Φόρτωμα) = ιστορικό: περιμένουν και αφήνουν πάντα περιθώριο για τα μικρά, τρέχοντα αιτήματα (π.χ. το τελευταίο σημείο OI 5′)
    return { w: 0, B, pri: (lim || 30) > 30 ? 2 : 1, kind: "fd" };
  }
  let w = 5, pri = 1, kind = "other";
  if (/[kK]lines$/.test(p)) { const L = lim || 500; w = L < 100 ? 1 : L < 500 ? 2 : L <= 1000 ? 5 : 10; kind = "klines"; pri = q.get("startTime") || L >= 500 ? 2 : 0 }
  else if (p.endsWith("/depth")) { const L = lim || 500; w = L <= 50 ? 2 : L <= 100 ? 5 : L <= 500 ? 10 : 20; kind = "depth"; pri = 0 }
  else if (p.endsWith("/ticker/24hr")) { w = sym ? 1 : 40; pri = sym ? 0 : 1 }
  else if (p.endsWith("/ticker/price") || p.endsWith("/ticker/bookTicker")) { w = sym ? 1 : 2; pri = 0 }
  else if (p.endsWith("/premiumIndex")) { w = sym ? 1 : 10; pri = 0 }
  else if (p.endsWith("/openInterest") || p.endsWith("/time") || p.endsWith("/ping")) { w = 1; pri = 0 }
  else if (p.endsWith("/aggTrades")) { w = 20; pri = 1 }
  else if (p.endsWith("/trades")) { w = 5 }
  else if (p.endsWith("/exchangeInfo")) { w = 1; pri = 2 }
  else if (p.endsWith("/fundingRate") || p.endsWith("/fundingInfo")) {
    const big = p.endsWith("/fundingRate") && (lim || 100) > 200; w = 1; kind = "funding"; pri = big ? 2 : 1;
    B.push(big ? { id: "frB", cost: 1, cap: Math.floor(CFG.frBigLim * CFG.share), win: 300e3 } : { id: "fr", cost: 1, cap: Math.floor(CFG.frLim * CFG.share), win: 300e3 });
  }
  B.push({ id: "w", cost: w, cap: capW(), win: 60e3 });
  // ρυθμός ιστορικού: το ιστορικό απλώνεται ομαλά μέσα στο λεπτό (όχι όλο στα πρώτα δευτερόλεπτα), ώστε κάθε καρτέλα/σελίδα που ανοίγει να βρίσκει αμέσως περιθώριο
  if (pri === 2) B.push({ id: "wH", cost: w, cap: Math.max(w, Math.floor((capW() - CFG.headroom) / 6)), win: 10e3 });
  return { w, B, pri, kind };
}

/* ---------- κοινός λογαριασμός κατανάλωσης (όλες οι καρτέλες) ---------- */
// tgnet.led = { κάδος: [[ms, κόστος], …] } — ανάγνωση/εγγραφή μέσα σε Web Lock ώστε δύο καρτέλες να μη δεσμεύσουν το ίδιο περιθώριο.
const LOCKS = !!(navigator.locks && navigator.locks.request);
const withLock = f => LOCKS ? navigator.locks.request("tgnet-led", f) : Promise.resolve().then(f);
function ledRead(now) { const L = lsGet("tgnet.led", {}) || {}; for (const k in L) { const win = k === "w" || k === "s" ? 60e3 : k === "wH" ? 10e3 : 300e3; L[k] = (L[k] || []).filter(e => now - e[0] < win && e[0] <= now + 5000); if (!L[k].length) delete L[k] } return L }
const usedIn = (L, id) => (L[id] || []).reduce((s, e) => s + e[1], 0);
/* Δεσμεύει το κόστος σε ΟΛΟΥΣ τους κάδους του αιτήματος ή σε κανέναν. Επιστρέφει 0 (δεσμεύτηκε) ή ms αναμονής + τον κάδο που μπλοκάρει. */
function tryReserve(c, now) {
  const L = ledRead(now); let wait = 0, blk = null;
  for (const b of c.B) {
    const cap = Math.max(b.cost, b.cap - (c.pri === 2 ? (b.id === "w" ? CFG.headroom : b.id.startsWith("fd:") ? CFG.fdHeadroom : 0) : 0)), used = usedIn(L, b.id);
    if (used + b.cost <= cap) continue;
    let free = 0, w = 1000; for (const e of (L[b.id] || [])) { free += e[1]; if (used - free + b.cost <= cap) { w = e[0] + b.win - now + 30; break } }
    if (w > wait) { wait = w; blk = b.id }
  }
  if (wait > 0) return { wait, blk };
  for (const b of c.B) { const a = L[b.id] = L[b.id] || [], last = a[a.length - 1]; if (last && now - last[0] < b.win / 240) { last[1] += b.cost; last[0] = now } else a.push([now, b.cost]) }   // συγχώνευση κοντινών εγγραφών με τον ΝΕΟΤΕΡΟ χρόνο: λήγουν αργότερα, ποτέ νωρίτερα
  lsSet("tgnet.led", L); return { wait: 0 };
}
function ledAdd(id, cost) { return withLock(() => { const now = Date.now(), L = ledRead(now); (L[id] = L[id] || []).push([now, cost]); lsSet("tgnet.led", L) }) }

/* ---------- παύση 429 / 418 (κοινή, επιβιώνει του refresh) ---------- */
function pause() { const P = lsGet("tgnet.pause", null); return P && P.until > Date.now() ? P : null }
function setPause(until, code, why) { const P = pause(); if (P && P.until >= until && P.code >= code) return; lsSet("tgnet.pause", { until, code, at: Date.now(), why: why || "" }); note(`παύση ${code} έως ${new Date(until).toISOString().slice(11, 19)}Z`); paint() }
async function onStatus(r) {
  const now = Date.now();
  if (r.status === 429) {
    ST.r429++; const ra = +r.headers.get("retry-after"), last = lsGet("tgnet.last429", 0); lsSet("tgnet.last429", now);
    let ms = fin(ra) && ra > 0 ? ra * 1000 : 60e3 - (now % 60e3) + 5000;           // χωρίς οδηγία: μέχρι το επόμενο λεπτό του Binance + 5″
    ms = Math.max(ms, 20e3); if (now - last < 5 * 60e3) ms = Math.max(ms * 2, 120e3);   // δεύτερο 429 μέσα σε 5′: διπλάσια αναμονή, τουλάχιστον 2′
    setPause(now + ms, 429, "429");
  } else if (r.status === 418) {
    ST.r418++; let until = 0; try { const m = (await r.clone().text()).match(/until\s+(\d{13})/); if (m) until = +m[1] + 5000 } catch (e) { }
    if (!until) { const ra = +r.headers.get("retry-after"); until = now + (fin(ra) && ra > 0 ? ra * 1000 : 15 * 60e3) }
    setPause(until, 418, "418");
  }
  const h = r.headers.get("x-mbx-used-weight-1m");                                  // διαθέσιμο μόνο αν το Binance το εκθέτει στον browser
  if (h !== null && fin(+h)) { ST.hdrSeen = true; ST.usedHdr = +h; const now2 = Date.now(), own = usedIn(ledRead(now2), "w"); if (+h > own + 25) ledAdd("w", +h - own) }   // άλλες συσκευές στο ίδιο IP
}

/* ---------- ουρά ---------- */
const Q = [], INF = new Map(); let inFlight = 0, pumping = false, wake = 0, seq = 0;
const netErr = m => new TypeError("tgnet: " + m);
/* Ένα αίτημα δικτύου. Ίδιο URL που είναι ήδη σε αναμονή/εξέλιξη μοιράζεται την ίδια απάντηση. */
function net(url, c, signal) {
  let job = INF.get(url);
  if (job) ST.coalesced++;
  else {
    const P = pause();
    if (P && c.pri < 2) { ST.rejected++; return Promise.reject(netErr("αναμονή ορίου Binance έως " + new Date(P.until).toLocaleTimeString())) }
    job = { url, c, t: Date.now(), n: seq++, waiters: 0, state: "q" };
    job.p = new Promise((res, rej) => { job.res = res; job.rej = rej });
    job.p.catch(() => { }); INF.set(url, job); Q.push(job); if (Q.length > ST.queuedMax) ST.queuedMax = Q.length; kick(0);
  }
  job.waiters++;
  return new Promise((res, rej) => {
    let done = false; const fin2 = () => { if (done) return false; done = true; if (signal) signal.removeEventListener("abort", onAb); return true };
    const onAb = () => { if (!fin2()) return; job.waiters--; if (job.waiters <= 0 && job.state === "q") { const i = Q.indexOf(job); if (i >= 0) Q.splice(i, 1); INF.delete(url); job.state = "x" } rej(new DOMException("Aborted", "AbortError")) };
    if (signal) { if (signal.aborted) return onAb(); signal.addEventListener("abort", onAb) }
    job.p.then(r => { if (fin2()) res(r.clone()) }, e => { if (fin2()) rej(e) });
  });
}
function kick(ms) { if (wake) { clearTimeout(wake); wake = 0 } wake = setTimeout(() => { wake = 0; pump() }, ms) }
async function pump() {
  if (pumping) return; pumping = true;
  try {
    const P = pause();
    if (P) {      // σε παύση: ό,τι δεν είναι ιστορικό απορρίπτεται αμέσως (θα ξαναζητηθεί από την εφαρμογή)· το ιστορικό περιμένει τη λήξη
      for (let i = Q.length - 1; i >= 0; i--) if (Q[i].c.pri < 2) { const j = Q[i]; Q.splice(i, 1); INF.delete(j.url); j.state = "x"; ST.rejected++; j.rej(netErr("αναμονή ορίου Binance")) }
      if (Q.length) kick(Math.min(P.until - Date.now() + 200, 15000)); paint(); return;
    }
    Q.sort((a, b) => a.c.pri - b.c.pri || a.n - b.n);
    const blocked = new Set(); let minWait = Infinity;
    for (let i = 0; i < Q.length && inFlight < CFG.maxInFlight;) {
      const j = Q[i]; if (j.c.B.some(b => blocked.has(b.id))) { i++; continue }
      const r = await withLock(() => tryReserve(j.c, Date.now()));
      if (pause()) break;
      if (r.wait > 0) { blocked.add(r.blk); if (r.wait < minWait) minWait = r.wait; i++; continue }
      Q.splice(i, 1); send(j);
    }
    if (Q.length) kick(inFlight >= CFG.maxInFlight ? 150 : Math.max(120, Math.min(fin(minWait) ? minWait : 400, 2500)));
  } catch (e) { note("pump: " + e.message); if (Q.length) kick(1000) }
  finally { pumping = false; paint() }
}
function send(j) {
  j.state = "f"; inFlight++; ST.sent++; ST.weight += j.c.w; ST.heldMs += Date.now() - j.t;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), CFG.timeoutMs);
  let again = false;
  F0(j.url, { signal: ctl.signal, cache: "no-store" })
    .then(async r => {
      try { await onStatus(r) } catch (e) { }
      // αίτημα ΙΣΤΟΡΙΚΟΥ που πρόλαβε να φύγει και πήρε 429/418: δεν παραδίδεται το σφάλμα· ξαναμπαίνει στην ουρά και στέλνεται μετά τη λήξη της αναμονής
      if ((r.status === 429 || r.status === 418) && j.c.pri === 2 && (j.tries = (j.tries || 0) + 1) <= 3 && j.waiters > 0) { again = true; j.state = "q"; Q.push(j); return }
      j.res(r);
    }, e => j.rej(e))
    .finally(() => { clearTimeout(to); inFlight--; if (!again) INF.delete(j.url); kick(0) });
}

/* ---------- αποθήκη ιστορικού (IndexedDB) ---------- */
// Κάθε σειρά = συμπαγής ακολουθία ΚΛΕΙΣΤΩΝ κεριών ως κείμενα JSON όπως τα έδωσε το Binance. Το τελευταίο κερί κάθε απάντησης (πιθανώς ανοιχτό) δεν αποθηκεύεται ποτέ.
const IV = { "1m": 6e4, "3m": 18e4, "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5, "2h": 72e5, "4h": 144e5, "6h": 216e5, "8h": 288e5, "12h": 432e5, "1d": 864e5 };
let DBP = null; const MEM = new Map(), CHAIN = new Map();
function db() {
  if (!CFG.cache || !window.indexedDB) return Promise.resolve(null);
  return DBP = DBP || new Promise(res => { try { const rq = indexedDB.open("tgnet1", 1); rq.onupgradeneeded = () => { rq.result.createObjectStore("k") }; rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null) } catch (e) { res(null) } });
}
async function recGet(key) {
  if (MEM.has(key)) { const v = MEM.get(key); MEM.delete(key); MEM.set(key, v); return v }
  const d = await db(); if (!d) return null;
  const v = await new Promise(res => { try { const rq = d.transaction("k").objectStore("k").get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null) } catch (e) { res(null) } });
  memPut(key, v); return v;
}
function memPut(key, v) { MEM.delete(key); MEM.set(key, v); while (MEM.size > 14) MEM.delete(MEM.keys().next().value) }
async function recPut(key, v) {
  memPut(key, v); const d = await db(); if (!d) return;
  try { const tx = d.transaction("k", "readwrite"); if (v) tx.objectStore("k").put(v, key); else tx.objectStore("k").delete(key) } catch (e) { note("idb: " + e.message) }
}
const serial = (key, f) => { const p = (CHAIN.get(key) || Promise.resolve()).then(f, f); CHAIN.set(key, p.catch(() => { })); return p };
const rowT = s => +s.slice(1, s.indexOf(","));
const jsonResp = (body, tag) => new Response(body, { status: 200, headers: { "content-type": "application/json", "x-tgnet": tag } });
const contiguous = (ts, iv) => { for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] !== iv) return false; return true };

/* Κεριά: ίδια απάντηση με το Binance, με λήψη μόνο της ουράς που λείπει. Οποιαδήποτε αμφιβολία (ασυνέχεια, διαφορά στην επικάλυψη, ρολόι) → κανονικό πλήρες αίτημα. */
function klines(u, signal) {
  const q = u.searchParams, sym = q.get("symbol"), iv = IV[q.get("interval")], N = +q.get("limit") || 500, S = q.get("startTime");
  for (const k of q.keys()) if (!["symbol", "interval", "limit", "startTime"].includes(k)) return net(u.href, classify(u), signal);
  // μικρά αιτήματα (N < 200: βάρος 1–2) δεν περνούν από την αποθήκη — δεν αξίζει το κόστος επεξεργασίας
  if (!CFG.cache || !window.indexedDB || !sym || !iv || N < 200 || N > 1500 || (S !== null && !fin(+S))) return net(u.href, classify(u), signal);
  const key = (u.host === "api.binance.com" ? "s" : "f") + "|" + sym + "|" + q.get("interval");
  return serial(key, async () => {
    let rec = await recGet(key); const now = Date.now();
    // αποθήκευση απάντησης πλήρους αιτήματος (όλα εκτός από το τελευταίο κερί)
    const ingest = async (rows, wasFull) => {
      if (!Array.isArray(rows) || rows.length < 2) return;
      // το τελευταίο κερί της απάντησης θεωρείται κλειστό μόνο αν έκλεισε πριν από >10′ (σελίδες παλαιού ιστορικού)· αλλιώς δεν αποθηκεύεται.
      // Αν το ρολόι της συσκευής είναι λάθος, ο έλεγχος επικάλυψης στην επόμενη λήψη το εντοπίζει και η σειρά ξαναφορτώνεται ολόκληρη.
      const lastClosed = +rows[rows.length - 1][6] < now - 6e5;
      const str = (lastClosed ? rows : rows.slice(0, -1)).map(r => JSON.stringify(r)), ts = str.map(rowT); if (!contiguous(ts, iv)) { if (rec) { rec = null; await recPut(key, null) } return }
      const tE = ts[ts.length - 1];
      if (rec && rec.rows.length && ts[0] >= rec.t0 && ts[0] <= rec.t1 + iv) {       // επεκτείνει/επικαλύπτει το τέλος της σειράς που έχουμε
        const i0 = (ts[0] - rec.t0) / iv; rec.rows = rec.rows.slice(0, i0).concat(str);
      } else if (rec && rec.rows.length && ts[0] < rec.t0 && tE >= rec.t0 - iv) {    // συνδέεται με την αρχή της: προστίθεται μπροστά
        rec.rows = str.slice(0, (rec.t0 - ts[0]) / iv).concat(rec.rows);
      } else if (!rec || !rec.rows.length || ts[0] > rec.t1 + iv) rec = { rows: str, complete: false, fullAt: 0 };   // νεότερο, ασύνδετο: νέα σειρά
      else if (S !== null && N >= 1000) rec = { rows: str, complete: false, fullAt: 0 };   // παλαιότερο κομμάτι σελιδοποίησης: οι επόμενες σελίδες θα το φέρουν ως το παρόν
      else return;                                                                   // παλαιότερο, ασύνδετο, μεμονωμένο: δεν αντικαθιστά τη νεότερη σειρά
      if (rec.rows.length > CFG.capRows) rec.rows = rec.rows.slice(-CFG.capRows);
      rec.t0 = rowT(rec.rows[0]); rec.t1 = rowT(rec.rows[rec.rows.length - 1]);
      if (wasFull) { rec.fullAt = now; if (rows.length < N) rec.complete = true }      // λιγότερα από όσα ζητήθηκαν = όλο το ιστορικό του συμβόλου
      await recPut(key, rec);
    };
    const full = async () => { ST.kFull++; const r = await net(u.href, classify(u), signal); if (r.ok) { try { await ingest(await r.clone().json(), S === null) } catch (e) { } } return r };
    const tail = async (start, L) => { const t = new URL(u.href); t.searchParams.set("limit", String(L)); if (start !== null) t.searchParams.set("startTime", String(start)); return net(t.href, classify(t), signal) };
    if (!rec || !rec.rows || !rec.rows.length) return full();
    if (S === null) {
      /* Τα τελευταία N κεριά. */
      if (now - (rec.fullAt || 0) > CFG.fullEvery) return full();
      const m = Math.floor((now - rec.t1) / iv) + 3; if (m < 2 || m >= N || m > 1000) return full();
      const r = await tail(null, Math.max(m, 5)); if (!r.ok) return r;
      let T; try { T = await r.clone().json() } catch (e) { return r } if (!Array.isArray(T) || !T.length) return full();
      const tT = T.map(x => +x[0]), i0 = (tT[0] - rec.t0) / iv;
      if (tT[0] > rec.t1 || i0 < 0 || !Number.isInteger(i0) || !contiguous(tT, iv)) return full();        // καμία επικάλυψη ή ασυνέχεια
      const ts = T.map(x => JSON.stringify(x));
      for (let j = 0; i0 + j < rec.rows.length && j < ts.length - 1; j++) if (rec.rows[i0 + j] !== ts[j]) { ST.kMismatch++; note("διαφορά επικάλυψης " + key); rec = null; await recPut(key, null); return full() }
      const merged = rec.rows.slice(0, i0).concat(ts);
      if (merged.length < N && !rec.complete) return full();
      ST.kTail++; rec.rows = merged.slice(0, -1); if (rec.rows.length > CFG.capRows) rec.rows = rec.rows.slice(-CFG.capRows);
      rec.t0 = rowT(rec.rows[0]); rec.t1 = rowT(rec.rows[rec.rows.length - 1]); await recPut(key, rec);
      return jsonResp("[" + merged.slice(-N).join(",") + "]", "tail");
    }
    /* Από startTime και μετά, έως N κεριά. */
    const g = Math.ceil(+S / iv) * iv; if (g < rec.t0 || g > rec.t1 + iv) return full();
    const i = (g - rec.t0) / iv, avail = rec.rows.length - i;
    if (N - avail + 1 > 1500) return full();                                         // η ουρά δεν χωρά σε ένα αίτημα: κανονικό αίτημα (η απάντηση επεκτείνει τη σειρά)
    if (avail >= N) { ST.kHit++; return jsonResp("[" + rec.rows.slice(i, i + N).join(",") + "]", "hit") }
    const r = await tail(rec.t1, Math.min(1500, N - avail + 1)); if (!r.ok) return r;
    let T; try { T = await r.clone().json() } catch (e) { return r } if (!Array.isArray(T) || !T.length) return full();
    const ts = T.map(x => JSON.stringify(x)), tT = T.map(x => +x[0]);
    if (tT[0] !== rec.t1 || !contiguous(tT, iv)) return full();
    if (ts.length > 1 && ts[0] !== rec.rows[rec.rows.length - 1]) { ST.kMismatch++; note("διαφορά επικάλυψης " + key); rec = null; await recPut(key, null); return full() }
    if (ts.length === 1 && ts[0] !== rec.rows[rec.rows.length - 1]) return full();   // μόνο ένα κερί και διαφέρει: δεν ξέρουμε αν είναι ανοιχτό — πλήρες αίτημα
    const out = rec.rows.slice(i).concat(ts.slice(1)); ST.kTail++;
    if (ts.length > 2) { rec.rows = rec.rows.concat(ts.slice(1, -1)); if (rec.rows.length > CFG.capRows) rec.rows = rec.rows.slice(-CFG.capRows); rec.t0 = rowT(rec.rows[0]); rec.t1 = rowT(rec.rows[rec.rows.length - 1]); await recPut(key, rec) }
    return jsonResp("[" + out.join(",") + "]", "tail");
  });
}

/* Funding: οι τελευταίες N εγγραφές. Κάθε εγγραφή είναι οριστική μόλις δημοσιευτεί· λήψη μόνο των τελευταίων και συγχώνευση κατά fundingTime. */
function funding(u, signal) {
  const q = u.searchParams, sym = q.get("symbol"), N = +q.get("limit") || 100;
  for (const k of q.keys()) if (!["symbol", "limit"].includes(k)) return net(u.href, classify(u), signal);
  if (!CFG.cache || !window.indexedDB || !sym || N <= 200) return net(u.href, classify(u), signal);
  const key = "fr|" + sym;
  return serial(key, async () => {
    let rec = await recGet(key); const now = Date.now();
    const full = async () => { ST.fFull++; const r = await net(u.href, classify(u), signal); if (r.ok) { try { const a = await r.clone().json(); if (Array.isArray(a) && a.length) { rec = { rows: a.map(x => JSON.stringify(x)), ts: a.map(x => +x.fundingTime), fullAt: now, complete: a.length < N, n: N }; await recPut(key, rec) } } catch (e) { } } return r };
    if (!rec || !rec.rows || !rec.rows.length || now - (rec.fullAt || 0) > CFG.fullEvery || (rec.rows.length < N && !(rec.complete && rec.n >= N))) return full();
    const t = new URL(u.href); t.searchParams.set("limit", "8"); const r = await net(t.href, classify(t), signal); if (!r.ok) return r;
    let T; try { T = await r.clone().json() } catch (e) { return r } if (!Array.isArray(T) || !T.length) return full();
    const tT = T.map(x => +x.fundingTime), ts = T.map(x => JSON.stringify(x)), i0 = rec.ts.indexOf(tT[0]);
    if (i0 < 0) return full();                                                        // καμία επικάλυψη
    for (let j = 0; i0 + j < rec.rows.length && j < ts.length; j++) if (rec.rows[i0 + j] !== ts[j]) { ST.kMismatch++; note("διαφορά funding " + sym); return full() }
    rec.rows = rec.rows.slice(0, i0).concat(ts); rec.ts = rec.ts.slice(0, i0).concat(tT);
    if (rec.rows.length > 1200) { rec.rows = rec.rows.slice(-1200); rec.ts = rec.ts.slice(-1200) }
    await recPut(key, rec); ST.fTail++;
    return jsonResp("[" + rec.rows.slice(-N).join(",") + "]", "tail");
  });
}

/* /futures/data: ίδιο ακριβώς URL μέσα σε fdTtl → ίδια απάντηση (μόνο στη μνήμη της σελίδας). */
const FD = new Map();
function fdata(u, signal) {
  const now = Date.now(), k = u.href, e = FD.get(k);
  if (e && now - e.t < CFG.fdTtl) { ST.fdHit++; return Promise.resolve(jsonResp(e.body, "ttl")) }
  return net(k, classify(u), signal).then(async r => { if (r.ok) { try { FD.set(k, { t: Date.now(), body: await r.clone().text() }); if (FD.size > 600) for (const [kk, v] of FD) { if (Date.now() - v.t > CFG.fdTtl) FD.delete(kk) } } catch (e2) { } } return r });
}

/* ---------- το fetch της σελίδας ---------- */
window.fetch = function (input, init) {
  let u; try { u = new URL(typeof input === "string" ? input : input && input.url, location.href) } catch (e) { return F0(input, init) }
  if (u.host !== "fapi.binance.com" && u.host !== "api.binance.com") return F0(input, init);
  const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase(); if (method !== "GET") return F0(input, init);
  const signal = (init && init.signal) || (input && typeof input !== "string" && input.signal) || null;
  try {
    if (/\/(fapi\/v1|api\/v3)\/klines$/.test(u.pathname)) return klines(u, signal);
    if (u.pathname === "/fapi/v1/fundingRate") return funding(u, signal);
    if (u.pathname.startsWith("/futures/data/")) return fdata(u, signal);
    return net(u.href, classify(u), signal);
  } catch (e) { note("fetch: " + e.message); return F0(input, init) }
};

/* ---------- δυναμική ανάγνωση ορίου (το πολύ μία φορά την εβδομάδα, με χαμηλή προτεραιότητα) ---------- */
function refreshLimits() {
  const L = lsGet("tgnet.lim", null); if (L && Date.now() - L.at < 7 * 864e5) return;
  const u = new URL("https://fapi.binance.com/fapi/v1/exchangeInfo");
  net(u.href, classify(u), null).then(r => r.ok ? r.json() : null).then(j => { const x = j && (j.rateLimits || []).find(z => z.rateLimitType === "REQUEST_WEIGHT" && z.interval === "MINUTE" && z.intervalNum === 1); if (x && fin(+x.limit)) lsSet("tgnet.lim", { w: +x.limit, at: Date.now() }) }).catch(() => { });
}
setTimeout(refreshLimits, 90e3);

/* ---------- διακριτική ένδειξη ---------- */
let bar = null, lastBusy = 0;
function paint() {
  if (!CFG.banner || !document.body) return;
  const P = pause(), now = Date.now(); if (Q.length) { if (!lastBusy) lastBusy = now } else lastBusy = 0;
  const txt = P ? (P.code === 418 ? "Το Binance έχει αποκλείσει προσωρινά αυτό το δίκτυο" : "Όριο αιτημάτων Binance") + ` — αναμονή έως ${new Date(P.until).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}. Οι ζωντανές ροές συνεχίζουν· τα υπόλοιπα δεδομένα θα φορτώσουν μόνα τους μετά.`
    : lastBusy && now - lastBusy > 4000 ? `Φόρτωση ιστορικού με ρυθμό ασφαλείας (όριο Binance) — ${Q.length} σε αναμονή` : "";
  if (!txt) { if (bar) bar.style.display = "none"; return }
  if (!bar) { bar = document.createElement("div"); bar.id = "tgnetBar"; bar.setAttribute("role", "status"); bar.style.cssText = "position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:2147483000;padding:9px 12px;border-radius:12px;font:500 12.5px/1.35 -apple-system,system-ui,sans-serif;color:#fff;background:rgba(20,24,38,.94);border:1px solid rgba(255,190,90,.55);box-shadow:0 6px 24px rgba(0,0,0,.35);pointer-events:none;text-align:center"; document.body.appendChild(bar) }
  bar.style.display = "block"; if (bar.textContent !== txt) bar.textContent = txt;
}
setInterval(paint, 1000);
window.addEventListener("storage", e => { if (e.key === "tgnet.pause") { paint(); kick(0) } });

window.TGNET = {
  cfg: CFG, stat: () => Object.assign({ queued: Q.length, inFlight, pause: pause(), usedW: usedIn(ledRead(Date.now()), "w"), capW: capW(), limit: limits().w, locks: LOCKS }, ST),
  used: id => usedIn(ledRead(Date.now()), id || "w"), classify: s => { const c = classify(new URL(s)); return { w: c.w, pri: c.pri, kind: c.kind, buckets: c.B.map(b => b.id + ":" + b.cost + "/" + b.cap) } },
  pause, clearCache: async () => { MEM.clear(); const d = await db(); if (d) try { d.transaction("k", "readwrite").objectStore("k").clear() } catch (e) { } }, raw: F0
};
})();

/* TradingGym V2 — Φόρτωμα αγοράς (μεταφορά από την Classic).
   ΙΔΙΑ λογική: η μηχανή είναι το κοινό αρχείο tgload.js (TGLOAD.run) και η προετοιμασία δεδομένων (fetchAll) είναι ίδια γραμμή-γραμμή με της Classic
   (ίδια σύμβολα, ίδια endpoints, 100 κεριά 5′, ATR 4ω, ποσοστημόρια μεγάλων/λιανικής, επανάληψη κάθε 5′ στα +25″).
   Ίδιο ημερολόγιο (tg.load.log2, ίδιο κλειδί ανά γεγονός) → καμία διπλή καταγραφή όποια εφαρμογή κι αν είναι ανοιχτή.
   Ρευστοποιήσεις (21/12): ίδια ροή με την Classic (Binance !forceOrder@arr, μόνο τα 23 σύμβολα, 24 ώρες, έως 6000). Η V2 διαβάζει και ό,τι έχει
   αποθηκεύσει η Classic (tg.liq, μόνο ανάγνωση) και κρατά τα δικά της στο tg2.liq. Τα δεδομένα είναι ΜΕΡΙΚΑ: δείγμα της Binance και μόνο όσο ήταν
   ανοιχτή η εφαρμογή. Επηρεάζουν μόνο τις ετικέτες «απορρόφηση ρευστοποιήσεων», όχι τα γεγονότα/σήματα της μηχανής. */
(function () {
"use strict";
const API = "https://fapi.binance.com", NB = 100, SPARK = 36, KEY = "tg.load.log2", fin = Number.isFinite;
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
const LSYMS = SYMS.concat(["QQQUSDT", "SPYUSDT", "CLUSDT"]), LNAME = { QQQUSDT: "Nasdaq (QQQ)", SPYUSDT: "S&P 500 (SPY)", CLUSDT: "Πετρέλαιο (WTI)" };
const HIST = { long: { 0: [47, 38], 1: [44, 35], 2: [42, 37], 3: [44, 39], 4: [48, 45], 5: [48, 41] }, short: { 0: [51, 39], 1: [51, 39], 2: [50, 34], 3: [51, 39], 4: [55, 45], 5: [49, 40] } };
const SESS = [[22, 24, "2 ώρες πριν την Ασία"], [0, 2, "άνοιγμα Ασίας"], [2, 7, "Ασία"], [7, 12, "Λονδίνο"], [12, 16, "Αμερική"], [16, 22, "βράδυ ΗΠΑ"]];
const sessIdx = t => { const h = new Date(t).getUTCHours(); return SESS.findIndex(([a, b]) => h >= a && h < b) };
const L = window.TG2L = { out: null, D: null, at: 0, err: null, busy: false, runs: 0, listeners: [], LSYMS, SYMS, on: f => L.listeners.push(f), run, log: readLog, fetchAll, PCT: { at: 0, v: {} } };
// ---- ροή ρευστοποιήσεων (ίδια μορφή εγγραφής με την Classic: {t,s,side:"L"|"S",v,p}) ----
const LQ = { a: [], ws: null, state: "—", n0: 0 };
function lqLoad() { const rd = k => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : [] } catch (e) { return [] } }, now = Date.now(), seen = new Set(), out = [];
  for (const x of rd("tg.liq").concat(rd("tg2.liq"))) { if (!x || !fin(x.t) || now - x.t >= 864e5 || !SYMS.includes(x.s)) continue; const k = x.t + x.s + x.side + x.v; if (seen.has(k)) continue; seen.add(k); out.push(x) }
  out.sort((a, b) => a.t - b.t); LQ.a = out.slice(-6000); LQ.n0 = LQ.a.length }
function lqSave() { const now = Date.now(); LQ.a = LQ.a.filter(x => now - x.t < 864e5); if (LQ.a.length > 6000) LQ.a = LQ.a.slice(-6000); try { localStorage.setItem("tg2.liq", JSON.stringify(LQ.a)) } catch (e) { } }
function lqConnect() { if (LQ.ws || document.hidden) return; let ws; try { ws = new WebSocket("wss://fstream.binance.com/market/ws/!forceOrder@arr") } catch (e) { LQ.state = "σφάλμα"; return } LQ.ws = ws;
  ws.onopen = () => { LQ.state = "συνδεδεμένο" };
  ws.onmessage = ev => { try { const m = JSON.parse(ev.data), o = m.o; if (!o || !SYMS.includes(o.s)) return; const v = (+o.ap || +o.p) * (+o.z || +o.q); LQ.a.push({ t: +o.T || m.E, s: o.s, side: o.S === "SELL" ? "L" : "S", v, p: +o.ap || +o.p }) } catch (e) { } };
  ws.onclose = () => { if (LQ.ws === ws) { LQ.ws = null; LQ.state = "αποσυνδέθηκε"; if (!document.hidden) setTimeout(lqConnect, 5000) } }; ws.onerror = () => { try { ws.close() } catch (e) { } } }
L.LQ = LQ;
async function j(url) { for (let a = 0; a < 2; a++) { try { const r = await fetch(url); if (r.ok) return await r.json() } catch (e) { } await new Promise(r => setTimeout(r, 600)) } throw new Error(url) }
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]) } catch (e) { out[k] = null } } })); return out }
function nextOpen(now) { const d = new Date(now), c = [];
  for (const [h, n] of [[0, "Τόκιο"], [8, "Λονδίνο"]]) { const x = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h); c.push([x > now ? x : x + 864e5, n]) }
  for (let k = 0; k < 2; k++) { const dd = new Date(now + k * 864e5); const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(dd).reduce((a, x) => (a[x.type] = x.value, a), {});
    const nyMid = Date.UTC(+p.year, +p.month - 1, +p.day, 0, 0), localNow = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute), off = localNow - Math.floor((now + k * 864e5) / 6e4) * 6e4, x = nyMid + 9.5 * 36e5 - off; if (x > now) { c.push([x, "Νέα Υόρκη"]); break } }
  c.sort((a, b) => a[0] - b[0]); return c[0] }
async function pctRefresh() { if (Date.now() - L.PCT.at < 36e5) return; const v = {};
  await pool(LSYMS, 4, async s => { const q = `symbol=${s}&period=1h&limit=500`; const [tp, gl] = await Promise.all([j(`${API}/futures/data/topLongShortPositionRatio?${q}`).catch(() => []), j(`${API}/futures/data/globalLongShortAccountRatio?${q}`).catch(() => [])]);
    v[s] = { top: tp.map(x => +x.longAccount).filter(fin).sort((a, b) => a - b), ret: gl.map(x => +x.longAccount).filter(fin).sort((a, b) => a - b) } });
  L.PCT = { at: Date.now(), v } }
const pctOf = (arr, x) => { if (!arr || !arr.length || !fin(x)) return NaN; let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m } return Math.round(lo / arr.length * 100) };
// ίδια προετοιμασία δεδομένων με την Classic (index.html → fetchAll)
async function fetchAll() {
  const D = {}, now = Date.now();
  await pool(LSYMS, 5, async s => { const q = `symbol=${s}&period=5m&limit=${NB}`;
    const [k5, k4, oi, tp, gl] = await Promise.all([j(`${API}/fapi/v1/klines?symbol=${s}&interval=5m&limit=${NB}`), j(`${API}/fapi/v1/klines?symbol=${s}&interval=4h&limit=30`), j(`${API}/futures/data/openInterestHist?${q}`), j(`${API}/futures/data/topLongShortPositionRatio?${q}`).catch(() => []), j(`${API}/futures/data/globalLongShortAccountRatio?${q}`).catch(() => [])]);
    const c4 = k4.filter(x => +x[6] < now); let tr = []; for (let i = 1; i < c4.length; i++) { const h = +c4[i][2], l = +c4[i][3], p = +c4[i - 1][4]; tr.push(Math.max(h - l, Math.abs(h - p), Math.abs(l - p))) }
    D[s] = { k: new Map(k5.filter(x => +x[6] < now).map(x => [+x[0], x])), oi: new Map(oi.map(x => [+x.timestamp, +x.sumOpenInterestValue])), tp: new Map(tp.map(x => [+x.timestamp, +x.longAccount])), gl: new Map(gl.map(x => [+x.timestamp, +x.longAccount])), atr4: tr.slice(-14).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(14, tr.length)) } });
  const T = [...D.BTCUSDT.k.keys()].sort((a, b) => a - b), g = (m, t) => { const v = m.get(t + 3e5) ?? m.get(t); return v === undefined ? NaN : v };
  // ρευστοποιήσεις ($) ανά 5′ — ίδιος υπολογισμός με την Classic
  const t0 = T[0], nT = T.length, lqIdx = {}; for (const x of LQ.a) { const k = Math.floor((x.t - t0) / 3e5); if (k < 0 || k >= nT || !D[x.s]) continue; const a = lqIdx[x.s] || (lqIdx[x.s] = { L: new Float64Array(nT), S: new Float64Array(nT) }); a[x.side === "L" ? "L" : "S"][k] += x.v }
  L.lqHas = LQ.a.length > 0;
  const out = {}; for (const s of LSYMS) { const d = D[s]; if (!d) continue; const K = t => d.k.get(t);
    out[s] = { t: T, o: T.map(t => K(t) ? +K(t)[1] : NaN), h: T.map(t => K(t) ? +K(t)[2] : NaN), l: T.map(t => K(t) ? +K(t)[3] : NaN), c: T.map(t => K(t) ? +K(t)[4] : NaN), qv: T.map(t => K(t) ? +K(t)[7] : NaN), tbq: T.map(t => K(t) ? +K(t)[10] : NaN), oi: T.map(t => g(d.oi, t)), top: T.map(t => g(d.tp, t)), ret: T.map(t => g(d.gl, t)), atr4: d.atr4, liqL: lqIdx[s] ? Array.from(lqIdx[s].L) : undefined, liqS: lqIdx[s] ? Array.from(lqIdx[s].S) : undefined } }
  await pctRefresh(); return out }
function readLog() { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : [] } catch (e) { return [] } }
// ημερολόγιο: ίδιος κανόνας με την Classic. Πριν από κάθε εγγραφή ξαναδιαβάζεται η αποθήκη, ώστε ό,τι έγραψε η άλλη εφαρμογή να μη χαθεί.
function logUpdate(D, out, at) { let LOG = readLog(); const j0 = out.N - 1, btc = D.BTCUSDT.c[j0], ev = out.ev.filter(e => e.type !== "open");
  for (const e of ev) { if (e.type === "watch" && e.w === "ασθενές") continue; const key = e.type + e.dir + e.t; if (!LOG.find(x => x.key === key)) LOG.unshift({ key, ts: e.t + 3e5, dir: e.dir, type: e.type, t: e.label, px: e.px }) }
  LOG.sort((a, b) => b.ts - a.ts); LOG = LOG.slice(0, 300);
  for (const e of LOG) { if (e.p1 == null && at - e.ts >= 36e5 && at - e.ts < 36e5 + 6e5) e.p1 = btc / e.px - 1; if (e.p4 == null && at - e.ts >= 144e5 && at - e.ts < 144e5 + 6e5) e.p4 = btc / e.px - 1 }
  try { localStorage.setItem(KEY, JSON.stringify(LOG)) } catch (e) { } return LOG }
let TIMER = null;
async function run() { if (L.busy) return; if (document.hidden || !window.TGLOAD) { sched(); return } L.busy = true;
  try { const D = await fetchAll(), out = window.TGLOAD.run(D, LSYMS); L.D = D; L.out = out; L.at = Date.now(); L.LOG = logUpdate(D, out, L.at); L.err = null; L.runs++ } catch (e) { L.err = "Πρόβλημα φόρτωσης (Binance). Ξαναπροσπαθώ στο επόμενο 5λεπτο." } finally { L.busy = false }
  for (const f of L.listeners) try { f() } catch (e) { } sched() }
function sched() { const now = Date.now(), next = Math.ceil(now / 3e5) * 3e5 + 25e3; clearTimeout(TIMER); TIMER = setTimeout(run, next - now) }
document.addEventListener("visibilitychange", () => { if (document.hidden) { lqSave(); if (LQ.ws) { const w = LQ.ws; LQ.ws = null; try { w.close() } catch (e) { } } return } lqConnect(); if (Date.now() - L.at > 5.5 * 6e4) run() });
/* ---------- εμφάνιση (ίδιες πληροφορίες με την κάρτα της Classic, σε μορφή V2) ---------- */
const tA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const pc = (x, d) => !fin(x) ? "—" : (x > 0 ? "+" : "") + (x * 100).toFixed(d === undefined ? 2 : d) + "%";
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4);
function spark(a, w, h, col) { const v = a.filter(fin); if (v.length < 2) return ""; let mn = Math.min(...v), mx = Math.max(...v); if (mx === mn) mx = mn + 1e-9; const n = a.length;
  const pts = a.map((y, i) => fin(y) ? `${(i / (n - 1) * w).toFixed(1)},${(h - (y - mn) / (mx - mn) * (h - 2) - 1).toFixed(1)}` : null).filter(Boolean).join(" ");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.4"/></svg>` }
const usd = v => !fin(v) || v <= 0 ? "—" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "k" : Math.round(v) + "";
const DOT = { load: "🟢", absorbliq: "🟡", absorbliqS: "🟡", transfer: "🟡", absorb: "🟡", liq: "🔴", shorts: "⚡", cover: "⚪", none: "⚪" };
const STW = { load: ["↑ φορτώνει", "up"], absorbliq: ["⏸ απορρόφηση ρευστοποιήσεων longs", "wa"], absorbliqS: ["⏸ καίγονται shorts, δεν ανεβαίνει", "wa"], transfer: ["⏸ απορρόφηση · μεγάλοι από λιανική", "wa"], absorb: ["⏸ απορρόφηση · πωλητές χωρίς πτώση", "wa"], liq: ["↓ ρευστοποίηση", "dn"], shorts: ["⚡ shorts ανοίγουν", "wa"], cover: ["↑ κάλυψη", "mu"], none: ["·", "mu"] };
const ORD = { load: 0, absorbliq: 1, transfer: 2, absorb: 3, absorbliqS: 4, shorts: 5, none: 6, cover: 7, liq: 8 };
L.html = function () {
  if (!L.out) return `<div class="load">${L.err || "Φόρτωση 26 συμβόλων…"}</div>`;
  const D = L.D, out = L.out, at = L.at, N = out.N, jx = N - 1, T = D.BTCUSDT.t, S = out.SS[jx], m = out.M[jx], ev = out.ev.filter(e => e.type !== "open"), open = out.ev.filter(e => e.type === "open");
  const btcNow = D.BTCUSDT.c[jx], isEarly = o => o.ep.phase !== "move" && (o.ep.k === "xfer" || o.ep.k === "dist");
  const reg = open.filter(o => !isEarly(o)).sort((a, b) => (b.ep.phase === "move") - (a.ep.phase === "move") || b.ep.start - a.ep.start), earl = open.filter(isEarly), main = reg[0] || null, rest = reg.slice(1).concat(main ? earl : earl.slice(1));
  const fact = (t, v, c) => `<div><span>${t}</span><b class="${c || ""}">${v}</b></div>`, dN = o => o.ep.dir > 0 ? "LONG" : "SHORT", dC = o => o.ep.dir > 0 ? "up" : "dn", earlTxt = o => o.ep.k === "xfer" ? "μεγάλοι παίρνουν από τη λιανική" : "μεγάλοι δίνουν στη λιανική";
  let hero, cls = "Q";
  if (main) { const ep = main.ep; cls = ep.phase === "move" ? (ep.dir > 0 ? "L" : "S") : "W";
    if (ep.phase === "move") { const g = ep.dir * (btcNow / ep.epx - 1), pk = ep.dir * (ep.ext / ep.epx - 1);
      hero = `<div class="ldst ${dC(main)}">🎯 ΣΕ ΚΙΝΗΣΗ ${dN(main)}</div><div class="cap">είσοδος ${tA(T[ep.entry] + 3e5)} · έξοδος στο 🔴 ή στο ❌${ep.exh ? ` · <b class="dn">🔴 εξασθένηση ${tA(T[ep.exh] + 3e5)}</b>` : ""}</div><div class="kv n" style="margin-top:10px">${fact("Είσοδος BTC", px(ep.epx))}${fact("Τώρα", pc(g), g > 0 ? "up" : "dn")}${fact("Κορυφή", pc(pk), "up")}${fact("Άκρη · stop", px(ep.edge), "wa")}</div>` }
    else { const fb = btcNow / ep.base - 1;
      hero = `<div class="ldst"><span class="wa">🟡 ΠΑΡΑΚΟΛΟΥΘΗΣΗ</span> <span class="${dC(main)}">${dN(main)}</span></div><div class="cap">περιμένει σκούπισμα της άκρης & επιστροφή με νέο OI${ep.reentered ? " · μετά από stop" : ""}</div><div class="kv n" style="margin-top:10px">${fact("Φόρτωμα από", tA(T[ep.start] + 3e5) + (ep.re ? ` <span class="mu" style="font-size:12px">ξανά ×${ep.re}</span>` : ""))}${fact("Βάση BTC", px(ep.base))}${fact("BTC τώρα", px(btcNow))}${fact("Από τη βάση", pc(fb), fb > 0 ? "up" : "dn")}</div>` } }
  else if (earl.length) { const o = earl[0]; hero = `<div class="ldst" style="color:#c9b46a">◌ ΠΡΩΙΜΗ ΕΝΔΕΙΞΗ <span class="${dC(o)}">${dN(o)}</span></div><div class="cap">${earlTxt(o)} · από ${tA(T[o.ep.start] + 3e5)} · δεν έχει μετρηθεί, δεν δίνει είσοδο μόνη της</div><div class="kv n" style="margin-top:10px">${fact("BTC τώρα", px(btcNow))}${fact("Σύμβολα", (o.ep.syms || []).length)}</div>` }
  else hero = `<div class="ldst mu">— ΗΣΥΧΑ</div><div class="cap">κανένα φόρτωμα σε εξέλιξη</div><div class="kv n" style="margin-top:10px">${fact("BTC τώρα", px(btcNow))}</div>`;
  hero += rest.map(o => isEarly(o) ? `<div class="cap" style="margin-top:8px">↳ πρώιμη ένδειξη προς <b class="${dC(o)}">${dN(o)}</b> από ${tA(T[o.ep.start] + 3e5)} · ${earlTxt(o)} (${(o.ep.syms || []).length} σύμβολα) · δεν έχει μετρηθεί, δεν δίνει είσοδο μόνη της</div>` : `<div class="cap" style="margin-top:8px">↳ και παρακολούθηση <b class="${dC(o)}">${dN(o)}</b> από ${tA(T[o.ep.start] + 3e5)} · βάση BTC ${px(o.ep.base)}</div>`).join("");
  const rows = Object.entries(S).filter(([s]) => D[s]).sort((a, b) => { const A = a[1], B_ = b[1]; if (A.ex !== B_.ex) return A.ex ? 1 : -1; if (A.ex && B_.ex) return LSYMS.indexOf(a[0]) - LSYMS.indexOf(b[0]); if (fin(A.dO) !== fin(B_.dO)) return fin(A.dO) ? -1 : 1; const o = ORD[A.st] - ORD[B_.st]; if (o) return o; return Math.abs(B_.dO || 0) - Math.abs(A.dO || 0) });
  const cnt = {}; for (const [s, x] of rows) if (!x.ex) cnt[x.st] = (cnt[x.st] || 0) + 1; const absN = (cnt.absorb || 0) + (cnt.absorbliq || 0) + (cnt.transfer || 0);
  const kp = (t, v, c, z) => `<div style="${z ? "opacity:.5" : ""}"><span>${t}</span><b class="${c || ""}">${v}</b></div>`;
  const kpi = kp("↑ Φορτώνουν", cnt.load || 0, "up", !cnt.load) + kp("⏸ Απορρόφηση", absN, "wa", !absN) + kp("↓ Ρευστοποίηση", cnt.liq || 0, "dn", !cnt.liq) + kp("⚡ Shorts ανοίγουν", cnt.shorts || 0, "wa", !cnt.shorts) + kp("↑ Κάλυψη", cnt.cover || 0, "", !cnt.cover) + kp("OI αγοράς 30′", pc(m.moi), m.moi > 0 ? "up" : m.moi < 0 ? "dn" : "") + kp("Αγοραστές / πωλητές", fin(m.tk) ? m.tk.toFixed(2) : "—", m.tk > 1.05 ? "up" : m.tk < 0.95 ? "dn" : "") + kp("Έχει τρέξει 4ω", (fin(m.ext) ? m.ext.toFixed(2) : "—") + ' <span class="mu" style="font-size:12px">ATR</span>');
  const si = sessIdx(at), nx = nextOpen(at), mins = Math.round((nx[0] - at) / 6e4), hl = HIST.long[si], hs = HIST.short[si];
  const sess = `<div class="kv n"><div><span>Συνεδρία</span><b>${SESS[si][2]}</b></div><div><span>Επόμενο άνοιγμα</span><b>${nx[1]} <span class="wa" style="font-size:13px">σε ${mins >= 60 ? Math.floor(mins / 60) + "ω " + (mins % 60) + "′" : mins + "′"}</span></b></div></div><div class="cap" style="margin-top:6px">Ιστορική έρευνα · BTC 2021–26 · ±0,5% πρώτο σε 4ω: long <b>${hl[0]}%</b> με φόρτωμα / ${hl[1]}% σε τυχαίες στιγμές · short <b>${hs[0]}%</b> / ${hs[1]}%</div>`;
  const last12 = ev.filter(e => at - e.t <= 12 * 36e5);
  const seq = last12.length ? last12.slice(-14).reverse().map(e => { let sub = "";
    if (e.type === "watch") sub = `${e.n} σύμβολα · OI ${pc(e.m.moi)} σε 30′ · ${e.dir > 0 ? "αγοραστές" : "πωλητές"} ${(e.dir > 0 ? e.m.tk : 1 / e.m.tk).toFixed(2)}${e.w === "πρώιμο" ? " · <b>πρώιμο</b>, δεν έχει μετρηθεί" : e.w !== "ισχυρό" ? " · " + e.w : ""}`;
    if (e.type === "entry") sub = `άκρη ${px(e.edge)} · ${e.list.length} σύμβολα`;
    if (e.type === "exh" || e.type === "end") sub = `${pc(e.gain)}${e.peak !== undefined ? " · κορυφή " + pc(e.peak) : ""}`;
    return `<li><time class="n">${tA(e.t + 3e5)}<br><b class="${e.dir > 0 ? "up" : "dn"}" style="font-size:11px">${e.dir > 0 ? "LONG" : "SHORT"}</b></time><span>${e.label}${sub ? `<br><span class="mu" style="font-size:12.5px">${sub}</span>` : ""}${e.score ? `<br><span class="mu" style="font-size:12.5px">📊 ${e.score}</span>` : ""}<br><span class="mu n" style="font-size:12.5px">BTC ${px(e.px)}</span></span></li>` }).join("") : `<li><time>—</time><span class="mu">Τίποτα τις τελευταίες 12 ώρες.</span></li>`;
  const mv = open.find(o => o.ep.phase === "move"), ent = mv ? ev.filter(e => e.type === "entry" && e.dir === mv.ep.dir).pop() : null;
  const entry = ent ? `<div class="lbl" style="margin-top:14px">🎯 Σήματα εισόδου ${tA(ent.t + 3e5)} · ${ent.list.length} σύμβολα · όλα, με σειρά φορτώματος</div><div class="xs"><table class="ldtb"><thead><tr><th>#</th><th>Σύμβολο</th><th>Αναφορά</th><th>Άκρη (fake)</th><th>OI 30′ τότε</th><th>Τώρα</th></tr></thead><tbody>${ent.list.map((z, i) => { const d = D[z.s], now = d ? d.c[jx] : NaN, g = ent.dir * (now / z.ref - 1); return `<tr class="n"><td>${i + 1}</td><td><b>${z.s.replace("USDT", "")}</b></td><td>${px(z.ref)}</td><td>${px(z.edge)}</td><td class="up">${pc(z.dO)}</td><td class="${g > 0 ? "up" : "dn"}">${pc(g)}</td></tr>` }).join("")}</tbody></table></div>` : "";
  const arrow = (v, inv) => !fin(v) ? '<span class="mu">—</span>' : `<span class="${(inv ? -v : v) > 0.1 ? "up" : (inv ? -v : v) < -0.1 ? "dn" : "mu"}">${v > 0 ? "+" : ""}${v.toFixed(1)}</span>`, pctTxt = (s, k, x) => { const p = pctOf(L.PCT.v[s] && L.PCT.v[s][k], x); return fin(p) ? ` <span class="mu" style="font-size:11px">${p}ο</span>` : "" };
  let sep = false; const tbl = `<div class="xs"><table class="ldtb"><thead><tr><th>Σύμβολο</th><th>Τιμή 3ω</th><th>OI 3ω</th><th>Τιμή 30′</th><th>OI 30′</th><th>Αγ./πωλ.</th><th>Μεγάλοι 4ω</th><th>Λιανική 4ω</th><th>Ρευστ. 15′ L/S</th><th>Κατάσταση</th></tr></thead><tbody>` + rows.map(([s, x]) => { const d = D[s], cs = d.c.slice(-SPARK), os = d.oi.slice(-SPARK), [w0, cl] = STW[x.st], j_ = d.c.length - 1; let pre = ""; if (x.ex && !sep) { sep = true; pre = '<tr><td colspan="10" class="mu" style="text-align:left;font-size:12px">Εκτός συνόλων crypto · χρυσός & δείκτες ΗΠΑ</td></tr>' }
    return pre + `<tr class="n"><td>${DOT[x.st]} <b>${LNAME[s] || s.replace("USDT", "")}</b></td><td>${spark(cs, 72, 20, x.r30 > 0 ? "var(--mint)" : "var(--coral)")}</td><td>${spark(os, 72, 20, fin(x.dO) && x.dO > 0 ? "var(--in)" : "var(--mut)")}</td><td class="${x.r30 > 0 ? "up" : x.r30 < 0 ? "dn" : ""}"><b>${pc(x.r30)}</b></td><td class="${x.dO > 0 ? "up" : x.dO < 0 ? "dn" : ""}"><b>${pc(x.dO)}</b></td><td class="${x.tk > 1.1 ? "up" : x.tk < 0.9 ? "dn" : ""}">${fin(x.tk) ? x.tk.toFixed(2) : "—"}</td><td>${arrow(x.top4)}${pctTxt(s, "top", d.top[j_])}</td><td>${arrow(x.ret4, true)}${pctTxt(s, "ret", d.ret[j_])}</td><td>${L.lqHas ? `<span class="dn">${usd(x.lqL)}</span>/<span class="up">${usd(x.lqS)}</span>` : '<span class="mu">—</span>'}</td><td style="text-align:left">${x.st === "none" ? '<span class="mu">·</span>' : `<span class="${cl}">${w0}</span>`}</td></tr>` }).join("") + "</tbody></table></div>";
  const LOG = L.LOG || readLog(), f = (e, v) => v == null ? "<span class='mu'>…</span>" : `<span class="${e.dir * v > 0 ? "up" : "dn"}">${pc(v)}</span>`;
  const logT = LOG.length ? `<div class="xs"><table class="ldtb"><thead><tr><th>Πότε</th><th>Τι είπε</th><th>BTC</th><th>+1ω</th><th>+4ω</th></tr></thead><tbody>` + LOG.slice(0, 20).map(e => `<tr class="n"><td>${new Date(e.ts).toLocaleString("el-GR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" })}</td><td style="text-align:left;white-space:normal">${e.t}</td><td>${px(e.px)}</td><td>${f(e, e.p1)}</td><td>${f(e, e.p4)}</td></tr>`).join("") + "</tbody></table></div>" : '<div class="cap">Καμία καταγραφή ακόμα.</div>';
  return `<div class="gcard ldhero ${cls}" style="padding:15px">${hero}</div>
   <div class="kv n" style="margin-top:10px">${kpi}</div><div class="cap" style="margin-top:6px">${L.lqHas ? `ρευστοποιήσεις: <b>μερικά δεδομένα</b> — δείγμα της Binance και μόνο για όσο ήταν ανοιχτή η εφαρμογή (${LQ.a.length} στις τελευταίες 24ω). Αλλάζουν μόνο τις ετικέτες «απορρόφηση», όχι τα σήματα.` : "ρευστοποιήσεις: χωρίς δεδομένα ακόμα (γεμίζουν όσο η εφαρμογή είναι ανοιχτή)"}</div>
   <div class="gcard" style="padding:14px;margin-top:12px">${sess}</div>
   <div class="lbl" style="margin-top:16px">Ακολουθία · 12 ώρες</div><ul class="chg-list">${seq}</ul>${entry}
   <details class="lddet"><summary>Ανά σύμβολο (${rows.length})</summary>${tbl}</details>
   <details class="lddet"><summary>Ημερολόγιο (${LOG.length}) · αποτέλεσμα BTC +1ω / +4ω</summary>${logT}<div class="cap">Το +1ω/+4ω συμπληρώνεται μόνο αν η εφαρμογή είναι ανοιχτή εκείνη τη στιγμή (ίδιος κανόνας με την Classic).</div></details>
   <div class="cap" style="margin-top:8px">Ζωντανό ανά 5′ · έως ${tA(T[jx] + 3e5)} · μηχανή tgload.js (ίδια με Classic και ειδοποιήσεις Discord)${L.err ? ` · <span class="wa">${L.err}</span>` : ""}</div>` };
L.start = function () { if (L.started) return; L.started = true; lqLoad(); lqConnect(); setInterval(lqSave, 10000); setTimeout(run, 2500) };
})();

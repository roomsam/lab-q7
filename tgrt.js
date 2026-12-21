// TG Πρόβλεψη · Intel Φάση 2 (πειραματικό): μηχανή καταστάσεων Radar, Early Warning, Speed σε πραγματικό χρόνο, Trade Guardian, μέτρηση καθυστέρησης.
// Προσθετικό: διαβάζει μόνο τα δεδομένα της Intel (window.TGINTEL) και ένα WebSocket aggTrade. Καμία εντολή, κανένα αυτόματο στοπ, καμία αλλαγή σε υπάρχουσες καρτέλες/μοντέλα/paper trading.
// Οι ειδοποιήσεις λειτουργούν ΜΟΝΟ όσο είναι ανοιχτή η σελίδα (χωρίς backend). Κάθε setup/μετάβαση αποθηκεύεται τοπικά για μελλοντική αξιολόγηση.
(function () {
"use strict";
const $ = id => document.getElementById(id), fin = Number.isFinite, sum = a => a.reduce((s, x) => s + x, 0);
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch (e) { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } } };
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v.toLocaleString("el-GR", { maximumFractionDigits: v >= 100 ? 2 : 4 });
const nn = (v, d = 2) => !fin(v) ? "—" : (v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",");
const usd = v => !fin(v) ? "—" : (v < 0 ? "−" : v > 0 ? "+" : "") + (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1).replace(".", ",") + " εκ." : Math.round(Math.abs(v) / 1e3) + " χιλ.") + " $";
const hA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ST_COL = { WATCH: "#60a5fa", APPROACHING: "#f5b301", ARMED: "#fb923c", TRIGGERED: "#22c55e", ACTIVE: "#22c55e", INVALIDATED: "#ef4444", EXPIRED: "#7f8fa8", "TOO LATE": "#ef4444", COMPLETED: "#7f8fa8" };
const chip = st => { const c = ST_COL[st] || "#60a5fa"; return `<span class="st" style="color:${c};border-color:${c}66;background:${c}14">${st}</span>` };

// ---------------- 1. ροή συναλλαγών σε πραγματικό χρόνο + μέτρηση καθυστέρησης ----------------
const CACHE = { X: null, RD: null, RD2: null, step: 0 };
// Αλλαγή asset (20/12): κανένα βήμα μηχανής με κεριά που είχαν μείνει στη μνήμη από παλιότερη επίσκεψη στο ίδιο asset.
// Μετά από κάθε αλλαγή, η μηχανή περιμένει μέχρι τα δεδομένα του asset να είναι μέσα στα κανονικά όρια ανανέωσής τους (1′: 30″ · 5′/1ω: 5,5′).
// Δεν αλλάζει κανένας κανόνας/threshold: αλλάζει μόνο ΠΟΤΕ επιτρέπεται να τρέξει το βήμα μετά από αλλαγή asset.
const FRESH = { sym: null, ok: false, waits: 0 };
function freshOK(s) { const I = window.TGINTEL; if (FRESH.sym !== s) { FRESH.sym = s; FRESH.ok = false; CACHE.X = null; CACHE.RD = null; CACHE.RD2 = null } if (FRESH.ok) return true;
  const at = (I && I.E.at[s]) || {}, now = Date.now(); FRESH.ok = now - (at.m1 || 0) <= 30e3 && now - (at.m5 || 0) <= 330e3 && now - (at.h1 || 0) <= 330e3; if (!FRESH.ok) FRESH.waits++; return FRESH.ok }
const RT = { sym: null, ws: null, tr: [], lat: [], off: 0, offAt: 0, open: false, retries: 0, lastMsg: 0, det: [] };
async function clock() { // διαφορά ρολογιού συσκευής ↔ Binance (για σωστή μέτρηση καθυστέρησης)
  try { const t0 = Date.now(), r = await (await fetch("https://fapi.binance.com/fapi/v1/time")).json(), t1 = Date.now(); RT.off = r.serverTime - (t0 + t1) / 2; RT.rtt = t1 - t0; RT.offAt = t1 } catch (e) { }
}
function stream(sym) {
  if (RT.sym === sym && RT.ws && RT.ws.readyState <= 1) return;
  try { if (RT.ws) RT.ws.close() } catch (e) { }
  RT.sym = sym; RT.tr = []; RT.lat = []; RT.lastMsg = 0;
  const ws = new WebSocket(`wss://fstream.binance.com/market/ws/${sym.toLowerCase()}@aggTrade`); RT.ws = ws;
  ws.onopen = () => { RT.open = true; RT.retries = 0 };
  ws.onmessage = ev => { const now = Date.now(); let m; try { m = JSON.parse(ev.data) } catch (e) { return } if (!m || m.e !== "aggTrade") return;
    const t = { T: m.T, E: m.E, p: +m.p, q: +m.q, v: +m.p * +m.q, s: m.m ? -1 : 1, rx: now };
    RT.tr.push(t); RT.lastMsg = now; RT.lat.push(now + RT.off - m.E); if (RT.lat.length > 600) RT.lat.splice(0, 200);
    if (CACHE.X && CACHE.X.s === sym && window.TGINTEL.E.sym === sym && now - CACHE.step > 250) { CACHE.step = now; try { step(CACHE.X, CACHE.RD, CACHE.RD2) } catch (e) { } }
    const cut = now - 15 * 6e4; if (RT.tr.length > 6000 || (RT.tr[0] && RT.tr[0].T < cut - 6e4)) RT.tr = RT.tr.filter(x => x.T >= cut) };
  ws.onclose = () => { RT.open = false; if (RT.ws !== ws) return; const d = Math.min(30e3, 1000 * 2 ** RT.retries++); setTimeout(() => { if (RT.ws === ws && visible()) { RT.ws = null; stream(sym) } }, d) };
  ws.onerror = () => { try { ws.close() } catch (e) { } };
}
function flow(sec) { const now = Date.now() + RT.off, z = RT.tr.filter(x => x.T >= now - sec * 1e3); if (!z.length) return null; const b = sum(z.filter(x => x.s > 0).map(x => x.v)), s = sum(z.filter(x => x.s < 0).map(x => x.v)); return { b, s, d: b - s, n: z.length, p0: z[0].p, p1: z[z.length - 1].p, hi: Math.max(...z.map(x => x.p)), lo: Math.min(...z.map(x => x.p)) } }
const med = a => { const b = a.filter(fin).slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN };
const p95 = a => { const b = a.filter(fin).slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length * .95)] : NaN };

// ---------------- 2. μηχανή καταστάσεων setup ----------------
// Κανόνες (ντετερμινιστικοί, ορισμένοι ΠΡΙΝ από τα αποτελέσματα):
//  WATCH: υπάρχει ζώνη (από Radar) · APPROACHING: απόσταση ≤ 0,6 ATR · ARMED: τιμή στη ζώνη ±0,1 ATR
//  TRIGGERED: sweep (τιμή πέρασε το επίπεδο) ΚΑΙ reclaim (τρέχουσα τιμή ξανά από τη σωστή πλευρά) ΚΑΙ delta 30″ υπέρ — από τη ροή συναλλαγών (χωρίς αναμονή κεριού)
//  Είσοδος: η τιμή τη στιγμή του trigger · Stop: άκρο του sweep ∓ 0,05 ATR (ή η ακύρωση του Radar, ό,τι είναι πιο κοντά) · Στόχος: στόχος 1 του Radar
//  Αν R/R < 1,5 στη στιγμή του trigger → TOO LATE (καταγράφεται, δεν προτείνεται είσοδος)
//  ACTIVE → COMPLETED με αποτέλεσμα σε R (στόχος +R, στοπ −1R, λήξη στην τιμή) · INVALIDATED: η τιμή πέρασε την ακύρωση χωρίς trigger · EXPIRED: λήξη 4ω
const SM = { list: ls.get("tg.rt.setups", []), log: ls.get("tg.rt.log", []), alerts: ls.get("tg.rt.alerts", []), arch: ls.get("tg.rt.arch", []) };
// Ρύθμιση χρήστη για ελάχιστο R/R (1,5 / 2 / 3 / 4 / 5). Η στρατηγική SM-1 καταγράφεται ΠΑΝΤΑ με το αρχικό 1,5 για σύγκριση·
// η ρύθμιση του χρήστη αλλάζει μόνο το αν το trigger του προτείνεται ως είσοδος («περνά το φίλτρο σου»).
// Κοινό κλείδωμα μηχανής (Classic & V2, όλες οι καρτέλες της ίδιας συσκευής): ΜΙΑ μόνο ορατή σελίδα τρέχει τη μηχανή SM κάθε στιγμή,
// ώστε να μην υπάρχουν διπλές καταγραφές/ειδοποιήσεις. Δεν αλλάζει κανέναν κανόνα της στρατηγικής. Χωρίς Web Locks (παλιός browser): όπως πριν.
const LEAD = { on: !(navigator.locks && navigator.locks.request), req: false, rel: null, want: false };
function lead(want) {
  if (!(navigator.locks && navigator.locks.request)) return; LEAD.want = !!want;
  if (want && !LEAD.req) { LEAD.req = true;
    navigator.locks.request("tg-rt-engine", () => new Promise(res => {
      if (!LEAD.want) { LEAD.req = false; res(); return }
      SM.list = ls.get("tg.rt.setups", SM.list); SM.log = ls.get("tg.rt.log", SM.log); SM.alerts = ls.get("tg.rt.alerts", SM.alerts); SM.arch = ls.get("tg.rt.arch", SM.arch);   // παραλαβή: τρέχουσα κατάσταση από την αποθήκευση
      LEAD.on = true; LEAD.rel = () => { LEAD.on = false; LEAD.req = false; LEAD.rel = null; res() } })).catch(() => { LEAD.req = false; LEAD.on = false }) }
  else if (!want && LEAD.rel) LEAD.rel();
}
try { document.addEventListener("visibilitychange", () => { if (document.hidden) lead(false) }) } catch (e) { }
const RR_OPTS = [1.5, 2, 3, 4, 5]; let USER_RR = ls.get("tg.rt.minrr", 1.5);
const FINAL = ["COMPLETED", "INVALIDATED", "EXPIRED", "TOO LATE"];
const save = () => {
  const now = Date.now();
  // κανένα setup δεν φεύγει χωρίς τελική κατάσταση: ό,τι είναι παλιό και ανοιχτό κλείνει ως EXPIRED με καταγραφή
  for (const x of SM.list) if (!FINAL.includes(x.st) && now - x.created > 3 * 864e5) { x.st = "EXPIRED"; x.hist.push({ st: "EXPIRED", t: now, why: "αρχειοθέτηση: έληξε χωρίς παρακολούθηση" }); SM.log.push({ id: x.id, sym: x.sym, dir: x.dir, from: "?", to: "EXPIRED", t: now, why: "αρχειοθέτηση" }) }
  const keep = [], out = [];
  for (const x of SM.list) (FINAL.includes(x.st) && now - x.created > 3 * 864e5 ? out : keep).push(x);
  if (out.length) SM.arch = SM.arch.concat(out.map(x => ({ id: x.id, sym: x.sym, dir: x.dir, st: x.st, created: x.created, end: x.hist.length ? x.hist[x.hist.length - 1].t : null, R: x.R, R2: x.R2, rr: x.entry && x.entry.rr, rr2: x.entry && x.entry.rr2, cost: x.entry ? COST * x.entry.px / x.entry.risk : null, fundR: (x.fund || []).reduce((a, f) => a + (f.R || 0), 0), mfe: x.mfe, mae: x.mae, missed: !!x.missed, lateRR: x.lateRR, rrPlan: x.rrPlan, ver: x.ver || "SM-1", env: x.env || "test", ctx: x.ctx || null, lat: x.lat || null, gap: !!x.gap, trig: !!x.entry, rad: x.rad || "V1", farTP: !!x.farTP }))).slice(-1500);
  SM.list = keep; SM.log = SM.log.slice(-600); SM.alerts = SM.alerts.slice(-400);
  ls.set("tg.rt.setups", SM.list); ls.set("tg.rt.log", SM.log); ls.set("tg.rt.alerts", SM.alerts); ls.set("tg.rt.arch", SM.arch);
};
function snap(X, P) { const f = flow(30); return { px: P, d30: f ? Math.round(f.d) : null, oi60: fin(X.OI.c60) ? +X.OI.c60.toFixed(3) : null } }
function go(su, st, X, why, P) {
  if (su.st === st) return; const prev = su.st; su.st = st; const t = Date.now(); su.hist.push({ st, t, why, ...snap(X, P) });
  SM.log.push({ id: su.id, sym: su.sym, dir: su.dir, from: prev, to: st, t, why, px: P });
  if (["APPROACHING", "ARMED", "TRIGGERED", "INVALIDATED", "TOO LATE", "COMPLETED"].includes(st)) alert(su, st, why, X);
  if (st === "TRIGGERED" || st === "TOO LATE") setTimeout(() => { try { render() } catch (e) { } }, 0);
}
const fresh = () => RT.open && RT.tr.length > 0 && Date.now() - RT.lastMsg < 5000;   // ροή ζωντανή;
function catchUp(su, X) { // μετά από κενό (κλειστή σελίδα/αλλαγή νομίσματος/αποσύνδεση): ανοιχτό trade αξιολογείται συντηρητικά από κεριά 1′ — κανένα νέο trigger από το κενό
  const e = su.entry, d = su.dir, from = su.evalT || e.t;   // από το σημείο που ελέγχθηκε τελευταία η διαδρομή της τιμής (όχι από το τελευταίο «βήμα»)
  const D = window.TGINTEL.E.d[su.sym] || {}, k1 = D.m1 || [], useM5 = !k1.length || k1[0].t > from, tf = useM5 ? 3e5 : 6e4;   // αν τα κεριά 1′ (4ω) δεν φτάνουν πίσω, κεριά 5′
  const m1 = (useM5 ? D.m5 || [] : k1).filter(b => b.ct >= from && b.t >= Math.floor(e.t / tf) * tf + tf && b.ct < Date.now());
  for (const b of m1) { if (b.t >= e.t + 4 * 36e5) { const R = (b.o - e.px) * d / e.risk; if (!fin(su.R)) su.R = R; if (!fin(su.R2)) su.R2 = R; go(su, "COMPLETED", X, `λήξη 4ω (από κεριά ${useM5 ? "5′" : "1′"})`, b.o); return true }
    const hs = d > 0 ? b.l <= e.stop : b.h >= e.stop, ht = e.tp && (d > 0 ? b.h >= e.tp : b.l <= e.tp);
    if (hs) { if (!fin(su.R)) su.R = -1; if (!fin(su.R2)) su.R2 = -1; go(su, "COMPLETED", X, `στοπ κατά το κενό (από κεριά ${useM5 ? "5′" : "1′"}, συντηρητικά)`, e.stop); return true }
    if (ht && !fin(su.R)) { su.R = Math.abs(e.tp - e.px) / e.risk; su.hist.push({ st: "ACTIVE", t: Date.now(), why: "TP1 κατά το κενό (κεριά 1′)" }) }
    if (e.tp2 && (d > 0 ? b.h >= e.tp2 : b.l <= e.tp2) && fin(su.R)) { su.R2 = Math.abs(e.tp2 - e.px) / e.risk; go(su, "COMPLETED", X, "TP2 κατά το κενό (κεριά 1′)", e.tp2); return true }
    su.evalT = b.ct + 1 }
  return false;
}
// ======== ΠΡΟΚΑΘΟΡΙΣΜΕΝΟΙ ΚΑΝΟΝΕΣ (κλειδωμένοι 10/12/2026, πριν από κάθε forward test — δεν αλλάζουν εκ των υστέρων) ========
// SM-1 «sweep & reclaim»: sweep = συναλλαγή πέρα από το επίπεδο μετά τη δημιουργία· trigger = επιστροφή ≥0,02 ATR από τη σωστή πλευρά + delta 30″ υπέρ.
//       Stop = άκρο sweep ∓0,05 ATR (όχι πιο μακριά από την ακύρωση του Radar).
// SM-2 v1 «άμυνα ζώνης» (shadow): ΧΩΡΙΣ sweep (αν η τιμή περάσει το επίπεδο κατά >0,02 ATR → η SM-2 ακυρώνεται: είναι περίπτωση SM-1).
//       Απορρόφηση = μέσα στη ζώνη, delta 3′ κόντρα ≤ −0,5 × (διάμεσο |delta 15′| των 4ω) ΚΑΙ η τιμή στο ίδιο 3′ δεν κινήθηκε κόντρα >0,05 ATR.
//       Trigger (έως 15′ μετά την απορρόφηση) = συναλλαγή πέρα από το απέναντι όριο της ζώνης (LONG: πάνω από το άνω όριο) + delta 30″ υπέρ.
//       Stop = ακραία τιμή από την έναρξη της απορρόφησης ∓0,05 ATR.
// Κοινά: στόχος/έξοδος = TP1 (κύρια πολιτική· σε αυτόν κρίνεται το R/R ≥1,5). Σκιώδης πολιτική TP2: ίδια είσοδος/stop, έξοδος στο TP2.
//       Λήξη trade 4ω (στην τιμή). Κόστος: 0,10% της αξίας (taker 2×0,04% + slippage) αφαιρείται σε R στα στατιστικά.
const VERS = ["SM-1", "SM-2"];
const COST = 0.0012; // Binance USDT-M taker 0,05% × 2 + slippage 0,02% (εκτίμηση· funding δεν περιλαμβάνεται για ≤4ω)
const PROD = location.hostname === "roomsam.github.io" || window.TG_SERVER === true; // μόνο η ζωντανή σελίδα μετρά στα στατιστικά· preview/δοκιμές όχι
function step(X, RD, RD2) {
  if (!X) return; const now = Date.now(), A = X.A1;
  SM.list = ls.get("tg.rt.setups", SM.list);                       // συγχρονισμός αν είναι ανοιχτές δύο καρτέλες: χωρίς διπλά
  if (!LEAD.on) { SM.alerts = ls.get("tg.rt.alerts", SM.alerts); return }   // άλλη σελίδα (Classic ή V2) τρέχει τη μηχανή: εδώ μόνο εμφάνιση
  const live = fresh() && RT.sym === X.s, P = live ? RT.tr[RT.tr.length - 1].p : X.last;
  const TRc = window.TGINTEL.transition(X), sess = sessionOf(now);
  // Radar V1 (αρχική επιλογή ζωνών, αθόρυβη σύγκριση) και V2 (σταθερές ζώνες/IDs, 10/12). Οι κανόνες SM-1/SM-2 είναι ΙΔΙΟΙ και στις δύο.
  for (const [RDx, rad] of [[RD || [], "V1"], [RD2 || [], "V2"]]) for (const r of RDx) {
    if (!fin(r.rrPlan) || r.rrPlan < 1.5) continue;               // αρχικό κατώφλι 1,5 προς TP1 (σταθερό για σύγκριση)
    for (const ver of VERS) {
      const id = rad === "V1" ? `${ver}-${X.s}-${r.dir > 0 ? "L" : "S"}-${Math.round(r.z.p / (A * 0.15))}` : `${ver}-${X.s}-${r.dir > 0 ? "L" : "S"}-R2-${r.key}`;
      if (SM.list.some(x => x.id === id && (!FINAL.includes(x.st) || now - x.created < 2 * 36e5))) continue;   // ένα ανά επίπεδο, cooldown 2ω
      if (SM.list.some(x => x.ver === ver && (x.rad || "V1") === rad && x.sym === X.s && x.dir === r.dir && !FINAL.includes(x.st) && Math.abs(x.lvl - r.z.p) < 0.25 * A)) continue;
      const su = { id, ver, sym: X.s, dir: r.dir, lvl: r.z.p, zoneA: r.zoneA, zoneB: r.zoneB, inv: r.inv, t1: r.t1 ? r.t1.p : null, t2: r.t2 ? r.t2.p : null, labs: r.z.labs.slice(0, 2), rrPlan: r.rrPlan, rrPlan2: r.rrPlan2, created: now, exp: now + 4 * 36e5, st: null, hist: [], last: now, A, rad, farTP: !!r.farTP, t1far: r.t1far ? r.t1far.p : null,
        env: PROD ? "prod" : "test", ctx: { px: P, live, levelSince: r.since || null, phase: TRc.phase, tcode: TRc.code, regime: X.st1.dir > 0 ? "ανοδικό" : X.st1.dir < 0 ? "καθοδικό" : "εύρος", session: sess, warn: r.warn || "" } };
      SM.list.push(su); go(su, "WATCH", X, `νέα ζώνη από το Radar ${rad} (${ver})`, P);
    }
  }
  const f30 = live ? flow(30) : null, lastT = RT.tr[RT.tr.length - 1];
  for (const su of SM.list.filter(x => x.sym === X.s && !FINAL.includes(x.st))) {
    if (!su.ver) su.ver = "SM-1";
    const d = su.dir, gap = now - (su.last || su.created) > 120e3;
    if (su.st === "ACTIVE" || su.st === "TRIGGERED") {               // διαχείριση ανοιχτού trade: ΚΑΘΕ τιμή από την είσοδο ελέγχεται (ροή ή κεριά 1′)
      if (gap) su.gap = (su.gap || 0) + 1;
      const covered = live && RT.tr[0].T <= (su.evalT || su.entry.t) + 2000;   // η ροή καλύπτει όλο το διάστημα από τον τελευταίο έλεγχο;
      if (!covered && catchUp(su, X)) { su.last = now; continue }
      if (live) manage(su, X, P, now);
      su.last = now; continue }
    if (gap) { su.gap = (su.gap || 0) + 1; su.sweep = undefined; su.abs = undefined; su.watchFrom = now; if ((su.st === "ACTIVE" || su.st === "TRIGGERED") && catchUp(su, X)) { su.last = now; continue } }
    su.last = now;
    if (!live) continue;                                             // χωρίς ζωντανή ροή: καμία μετάβαση trigger (μόνο λήξεις)
    if (su.st === "ACTIVE" || su.st === "TRIGGERED") { manage(su, X, P, now); continue }
    if (now > su.exp) { go(su, "EXPIRED", X, "πέρασαν 4 ώρες χωρίς trigger", P); continue }
    if ((P - su.inv) * d < 0) { go(su, "INVALIDATED", X, "η τιμή πέρασε το επίπεδο ακύρωσης χωρίς trigger", P); continue }
    if (su.t1 && (P - su.t1) * d >= 0) { go(su, "TOO LATE", X, "η κίνηση έγινε χωρίς trigger — έφτασε στον στόχο 1 (χαμένη ευκαιρία, όχι trade)", P); su.missed = true; continue }
    const from = Math.max(su.created, su.watchFrom || 0), Z = RT.tr.filter(x => x.rx > from);
    const edgeA = (d > 0 ? P - su.zoneB : su.zoneA - P) / A, inZone = P >= su.zoneA && P <= su.zoneB;
    let fire = null;
    if (su.ver === "SM-1") {
      if (Z.length) { const ext = d > 0 ? Math.min(...Z.map(x => x.p)) : Math.max(...Z.map(x => x.p)); if ((ext - su.lvl) * d < 0) su.sweep = d > 0 ? Math.min(su.sweep ?? Infinity, ext) : Math.max(su.sweep ?? -Infinity, ext) }
      const reclaimed = (P - su.lvl) * d > 0.02 * A;
      if (su.sweep !== undefined && reclaimed && f30 && f30.d * d > 0 && lastT && now - lastT.rx < 3000) { const st0 = su.sweep - d * 0.05 * A; fire = { stop: d > 0 ? Math.max(st0, su.inv) : Math.min(st0, su.inv), why: `sweep ${px(su.sweep)} + reclaim + delta 30″ ${usd(f30.d)}` } }
      else if (inZone || (su.sweep !== undefined && !reclaimed)) go(su, "ARMED", X, su.sweep !== undefined ? "sweep έγινε — αναμονή reclaim με delta υπέρ" : "η τιμή μπήκε στη ζώνη", P);
    } else { // SM-2 v1
      const swept = Z.some(x => (x.p - su.lvl) * d < -0.02 * A);
      if (swept) { go(su, "INVALIDATED", X, "έγινε sweep του επιπέδου — δεν είναι άμυνα ζώνης (περίπτωση SM-1)", P); continue }
      const z3 = Z.filter(x => x.T >= now + RT.off - 180e3);
      if (inZone && z3.length && fin(X.unit)) { const dl = sum(z3.map(x => x.v * x.s)), mv = (z3[z3.length - 1].p - z3[0].p) * d / A;
        if (dl * d <= -0.5 * X.unit && mv > -0.05) { if (!su.abs) su.abs = { t: now, ext: d > 0 ? Math.min(...z3.map(x => x.p)) : Math.max(...z3.map(x => x.p)), dl }; go(su, "ARMED", X, `απορρόφηση: delta 3′ ${usd(dl)} χωρίς κίνηση κόντρα`, P) } }
      if (su.abs) { const zz = Z.filter(x => x.rx >= su.abs.t - 180e3); su.abs.ext = d > 0 ? Math.min(su.abs.ext, ...zz.map(x => x.p)) : Math.max(su.abs.ext, ...zz.map(x => x.p));
        if (now - su.abs.t > 15 * 6e4) { su.abs = undefined }
        else if ((d > 0 ? P > su.zoneB : P < su.zoneA) && f30 && f30.d * d > 0 && lastT && now - lastT.rx < 3000) fire = { stop: su.abs.ext - d * 0.05 * A, why: `άμυνα ζώνης: απορρόφηση ${usd(su.abs.dl)} + έξοδος πάνω από τη ζώνη + delta 30″ ${usd(f30.d)}` } }
      else if (inZone && su.st === "APPROACHING") go(su, "ARMED", X, "η τιμή μπήκε στη ζώνη — αναμονή απορρόφησης", P);
    }
    if (fire) {
      const risk = Math.abs(P - fire.stop), rr = su.t1 ? Math.abs(su.t1 - P) / risk : NaN, rr2 = su.t2 ? Math.abs(su.t2 - P) / risk : NaN;
      const lat = { exch: lastT.T, recv: lastT.rx, det: Date.now() };
      if (!(rr >= 1.5) || (su.t1 && (su.t1 - P) * d <= 0)) { su.lat = lat; su.lateRR = rr; go(su, "TOO LATE", X, `trigger αλλά R/R προς TP1 ${nn(rr, 2)} < 1,5 — μην κυνηγάς`, P); continue }
      su.entry = { px: P, stop: fire.stop, tp: su.t1, tp2: su.t2, risk, rr, rr2, t: now, userRR: USER_RR, passUser: rr >= USER_RR }; su.lat = lat;
      RT.det.push(lat.det + RT.off - lat.exch);
      go(su, "TRIGGERED", X, `${fire.why} · R/R TP1 ${nn(rr, 2)}${fin(rr2) ? " / TP2 " + nn(rr2, 2) : ""}${rr >= USER_RR ? "" : ` (κάτω από το φίλτρο σου 1:${nn(USER_RR, 1)})`}`, P); continue;
    }
    if (su.st === "WATCH" && edgeA > 0 && edgeA <= 0.6) go(su, "APPROACHING", X, `απόσταση από το όριο ${nn(edgeA, 2)} ATR`, P);
  }
  save();
}
function sessionOf(t) { const I = window.TGINTEL, S = I.sessions(t), live = S.filter(z => t >= z.a && t < z.b).map(z => z.k); return live.includes("ny") ? (live.includes("london") ? "London/NY" : "New York") : live.includes("london") ? "London" : live.includes("asia") ? "Asia" : "εκτός συνεδρίας" }
// διαχείριση υποθετικού trade: κύρια πολιτική TP1, σκιώδης TP2 (ίδια είσοδος/stop)
function manage(su, X, P, now) {
  const e = su.entry, d = su.dir; if (su.st === "TRIGGERED") go(su, "ACTIVE", X, "παρακολούθηση υποθετικού trade", P);
  // όλες οι συναλλαγές από τον τελευταίο έλεγχο, με τη ΣΕΙΡΑ που έγιναν: μετράει όποιο επίπεδο (SL ή TP) χτυπήθηκε πρώτο χρονικά.
  // (Η προτεραιότητα του SL ισχύει μόνο στα κεριά του catchUp, όπου η σειρά μέσα στο ίδιο κερί δεν είναι γνωστή.)
  const from = su.evalT || e.t, W = RT.tr.filter(t => t.T > from && t.T >= e.t).sort((x, y) => x.T - y.T), seq = W.length ? W.map(t => t.p) : [P];
  if (W.length) su.evalT = W[W.length - 1].T;
  for (const q of seq) { su.mfe = Math.max(su.mfe || 0, (q - e.px) * d / e.risk); su.mae = Math.min(su.mae || 0, (q - e.px) * d / e.risk);
    const s_ = (q - e.stop) * d <= 0;
    if (!fin(su.R)) { if (s_) su.R = -1; else if (e.tp && (q - e.tp) * d >= 0) su.R = Math.abs(e.tp - e.px) / e.risk }
    if (!fin(su.R2) && e.tp2) { if (s_) su.R2 = -1; else if ((q - e.tp2) * d >= 0) su.R2 = Math.abs(e.tp2 - e.px) / e.risk } }
  if (!e.tp2 && !fin(su.R2) && fin(su.R)) su.R2 = su.R;
  const exp = now > e.t + 4 * 36e5;
  if (exp) { if (!fin(su.R)) su.R = (P - e.px) * d / e.risk; if (!fin(su.R2)) su.R2 = (P - e.px) * d / e.risk }
  if (fin(su.R) && fin(su.R2)) go(su, "COMPLETED", X, `TP1: ${su.R >= 0 ? "+" : ""}${nn(su.R, 2)}R · TP2: ${su.R2 >= 0 ? "+" : ""}${nn(su.R2, 2)}R (πριν τα κόστη)`, P);
  else if (fin(su.R) && !su.r1noted) { su.r1noted = true; const w = `πολιτική TP1 έκλεισε ${nn(su.R, 2)}R — συνεχίζει μόνο η σκιώδης TP2`; su.hist.push({ st: "ACTIVE", t: now, why: w, px: P }); alert(su, su.R > 0 ? "TP1" : "STOP", w, X) }
}

// ---------------- 3. Early Warning (μόνο με ανοιχτή σελίδα · dedup · cooldown) ----------------
const AL = { enabled: ls.get("tg.rt.notify", false) };
// Notification Intelligence (10/12, Case #003): ΟΛΑ τα γεγονότα καταγράφονται αθόρυβα· ειδοποίηση (συσκευή/Discord) μόνο για
// τις καταστάσεις που επιλέγεις, μία ανά ζώνη (SM-1+SM-2 μαζί), από το Radar V2. Τα triggers/αποτελέσματα στέλνονται αμέσως (καμία αναμονή).
const NTF_ALL = ["APPROACHING", "ARMED", "TRIGGERED", "TP1", "STOP", "COMPLETED", "TOO LATE", "INVALIDATED", "EXPIRED"];
const NTF = { on: ls.get("tg.rt.ntfst", ["ARMED", "TRIGGERED", "TP1", "STOP", "COMPLETED"]) };
const TRADE_ST = ["TRIGGERED", "TP1", "STOP", "COMPLETED"];
function alert(su, st, why, X) {
  const key = su.id + "|" + st, now = Date.now(), A = (X && X.A1) || su.A || 0, ver = su.ver || "SM-1", rad = su.rad || "V1";
  if (SM.alerts.some(a => a.key === key && now - a.t < 30 * 6e4)) return;     // dedup 30′ ανά setup/κατάσταση (όπως πριν)
  const txt = `${su.sym.replace("USDT", "")} ${ver}${ver === "SM-2" ? " (shadow)" : ""} ${su.dir > 0 ? "LONG" : "SHORT"} ${px(su.zoneA)}–${px(su.zoneB)} → ${st}`;
  const trade = TRADE_ST.includes(st) && !!su.entry, legacy = !su.rad;
  let ntf = true, sup = "";
  if (rad === "V1" && !(legacy && trade)) { ntf = false; sup = "Radar V1 — μόνο σύγκριση" }
  else if (!NTF.on.includes(st)) { ntf = false; sup = "κατάσταση εκτός επιλογών σου" }
  else if (!trade) { const fam = SM.alerts.find(a => a.ntf && a.sym === su.sym && a.dir === su.dir && a.st === st && now - a.t < 30 * 6e4 && fin(a.lvl) && Math.abs(a.lvl - su.lvl) <= 0.25 * A);
    if (fam) { ntf = false; sup = `ίδια ζώνη με ειδοποίηση ${hA(fam.t).slice(0, 5)} (${fam.ver})` } }
  const prio = TRADE_ST.includes(st) ? 1 : st === "ARMED" ? 2 : 3;
  SM.alerts.push({ key, t: now, txt, why, sym: su.sym, dir: su.dir, lvl: su.lvl, st, ver, rad, ntf, sup, prio });
  if (su.lat && st === su.st && (st === "TRIGGERED" || st === "TOO LATE")) su.lat.alert = Date.now();
  if (!ntf) return;
  if (AL.enabled && document.visibilityState !== "hidden") {
    try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = prio === 1 ? 880 : 520; g.gain.value = .05; o.connect(g); g.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close() }, 220) } catch (e) { }
  }
  if (AL.enabled && "Notification" in window && Notification.permission === "granted") { try { new Notification("TG Intel · " + st, { body: txt + "\n" + why, tag: key }) } catch (e) { } }
}

// ---------------- 4. Trade Guardian (χειροκίνητη θέση του χρήστη · καμία εντολή) ----------------
const TG = { pos: ls.get("tg.rt.guard", null) };
function guardEval(X) {
  const g = TG.pos; if (!g || !X || g.sym !== X.s) return null; const d = g.side === "LONG" ? 1 : -1, P = RT.tr.length ? RT.tr[RT.tr.length - 1].p : X.last;
  const risk = Math.abs(g.entry - g.sl), R = (P - g.entry) * d / risk, toSL = Math.abs(P - g.sl) / P * 100, toTP = g.tp ? Math.abs(g.tp - P) / P * 100 : NaN;
  const TR = window.TGINTEL.transition(X), against = [], forit = [];
  if ((TR.col === "dn" && d > 0) || (TR.col === "up" && d < 0)) against.push(`Η συμπεριφορά της αγοράς είναι κόντρα: «${TR.phase}».`); else if (TR.col === (d > 0 ? "up" : "dn")) forit.push(`Η συμπεριφορά στηρίζει: «${TR.phase}».`);
  const w15 = X.B.w15; if (w15) { if (w15.delta * d < 0 && Math.abs(w15.delta) > X.unit) against.push(`Επιθετικός όγκος κόντρα τα τελευταία 15′ (${usd(w15.delta)}).`); else if (w15.delta * d > 0) forit.push(`Ο επιθετικός όγκος 15′ είναι υπέρ (${usd(w15.delta)}).`) }
  if (fin(X.OI.c60) && fin(X.p60)) { if (X.OI.c60 > 0.3 && X.p60 * d < 0) against.push(`Ανοίγουν νέες θέσεις κόντρα (OI ${nn(X.OI.c60)}% με τιμή κόντρα).`); if (X.OI.c60 < -0.3 && X.p60 * d > 0) forit.push("Η κίνηση υπέρ σου γίνεται με κλείσιμο θέσεων (πιθανό covering/unwinding) — μπορεί να είναι βραχύβια.") }
  const st1 = X.st1; if (st1 && st1.dir && st1.dir !== d) against.push(`Η δομή 1ω είναι ${st1.s}.`);
  const valid = against.length === 0 ? ["Η αρχική υπόθεση ισχύει", "up"] : against.length === 1 ? ["Μία αντίθετη ένδειξη — προσοχή", "wa"] : ["Πολλές αντίθετες ενδείξεις — επανεξέτασε την υπόθεση", "dn"];
  if ((P - g.sl) * d <= 0) valid.splice(0, 2, "Η τιμή είναι στο/πέρα από το στοπ σου", "dn");
  return { P, R, toSL, toTP, against, forit, valid, since: Date.now() - g.t };
}

// ---------------- 5. παρουσίαση ----------------
const CSS = `#inP2 .inBox{margin-top:12px}#inP2 .gform{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}
#inP2 .gform input,#inP2 .gform select{width:100%;box-sizing:border-box;background:#0a101b;border:1px solid var(--line);color:var(--tx);border-radius:10px;padding:9px 10px;font-size:15px}
#inP2 .btnx{background:linear-gradient(180deg,rgba(59,130,246,.35),rgba(59,130,246,.15));border:1px solid rgba(59,130,246,.6);color:#fff;border-radius:10px;padding:9px 14px;font-weight:800;cursor:pointer}
#inP2 .btnx.g{background:transparent;border-color:var(--line);color:#b7c3d6}#inP2 table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px}#inP2 td{padding:5px 4px;border-bottom:1px solid #131d30}
#inP2 .spd{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}#inP2 .spd div{border:1px solid var(--line);border-radius:10px;padding:7px;text-align:center;background:#0a101b}#inP2 .spd b{display:block;font-size:14px;margin-top:2px}`;
function card(title, tag, body, col) { return `<div class="inBox ${col ? "b" + col : ""}"><div class="inT"><span>${title}</span><span>${tag}</span></div>${body}</div>` }
function render() {
  const host = $("inP2"), I = window.TGINTEL; if (!host || !I) return; const s = I.E.sym; if (!freshOK(s)) { host.innerHTML = ""; return } const X = I.compute(s); if (!X) { host.innerHTML = ""; return }
  const LV = I.levels(X), TR = I.transition(X), RD = I.radar(X, LV, TR), RD2 = I.radar2 ? I.radar2(X, LV, TR) : []; CACHE.X = X; CACHE.RD = RD; CACHE.RD2 = RD2; step(X, RD, RD2);
  if (I.busy && I.busy()) return;   // ο χρήστης κυλά: η μηχανή (step) τρέχει κανονικά, μόνο η εμφάνιση περιμένει
  const v1n = SM.list.filter(x => x.sym === s && x.rad === "V1" && !FINAL.includes(x.st)).length, mine = SM.list.filter(x => x.sym === s && x.rad !== "V1"), act = mine.filter(x => !FINAL.includes(x.st)), done = mine.filter(x => FINAL.includes(x.st)).slice(-6).reverse();
  let h = "";
  // Radar state machine
  const row = su => `<div class="sc ${su.dir > 0 ? "l" : "s"}"><div class="row"><b class="${su.dir > 0 ? "up" : "dn"}"><span class="tag" style="color:#60a5fa;border-color:#60a5fa55;margin:0 6px 0 0">${su.ver || "SM-1"}${(su.ver || "SM-1") === "SM-2" ? " shadow" : ""}</span>${su.dir > 0 ? "LONG" : "SHORT"} · ${px(su.zoneA)}–${px(su.zoneB)}</b>${chip(su.st)}</div>
    <div class="inSm" style="margin-top:4px">${esc(su.labs.join(" + "))} · ακύρωση ${px(su.inv)} · στόχος ${px(su.t1)}${su.entry ? ` · <b>είσοδος ${px(su.entry.px)} / στοπ ${px(su.entry.stop)} / R/R ${nn(su.entry.rr, 1)}</b> ${su.entry.rr >= USER_RR ? '<span class="up">✔ περνά το φίλτρο σου 1:' + nn(USER_RR, 1) + '</span>' : '<span class="wa">✖ κάτω από το φίλτρο σου 1:' + nn(USER_RR, 1) + '</span>'}` : ""}${su.gap ? ' · <span class="wa">υπήρξε κενό παρακολούθησης</span>' : ''}${fin(su.R) ? ` · <b class="${su.R >= 0 ? "up" : "dn"}">${su.R >= 0 ? "+" : ""}${nn(su.R, 2)}R</b>` : ""}</div>
    <div class="inSm">${su.hist.slice(-4).map(x => `${hA(x.t).slice(0, 5)} ${x.st}`).join(" → ")} · τελευταίο: ${esc(su.hist[su.hist.length - 1].why)}</div></div>`;
  h += card("C · Radar · καταστάσεις setup", "SM-1 αναφορά · SM-2 shadow", `<div class="row" style="margin-top:6px"><span class="inSm">Ελάχιστο R/R για είσοδο (δικό σου φίλτρο)</span><span>${RR_OPTS.map(v => `<button class="btnx ${v === USER_RR ? "" : "g"}" style="padding:5px 9px;margin-left:4px" data-rr="${v}">1:${nn(v, v % 1 ? 1 : 0)}</button>`).join("")}</span></div><div class="inSm">Η στρατηγική SM-1 καταγράφεται πάντα με το αρχικό 1:1,5 για σύγκριση· το φίλτρο σου δείχνει μόνο αν ένα trigger αξίζει για σένα.</div>${act.length ? act.map(row).join("") : '<div class="inTx mut" style="margin-top:6px">Κανένα ενεργό setup με R/R ≥ 1,5 — NO TRADE.</div>'}
    ${v1n ? `<div class="inSm" style="margin-top:6px">+${v1n} ενεργά από το Radar V1 (αθόρυβα, μόνο για σύγκριση)</div>` : ""}${done.length ? sub("Ολοκληρωμένα / ακυρωμένα (αυτή η συσκευή)", done.map(row).join("")) : ""}
    <div class="exp">WATCH → APPROACHING → ARMED → TRIGGERED → ACTIVE → COMPLETED · ή INVALIDATED / EXPIRED / TOO LATE. Trigger = sweep + reclaim + delta 30″ υπέρ, από τη ροή συναλλαγών (χωρίς αναμονή κεριού). Υποθετικά trades: δεν εκτελείται τίποτα.</div>`);
  // Strategy Intelligence (Φάση 3)
  h += card("G · Strategy Intelligence", "forward test · από 10/12/2026", stratHTML(s));
  // Speed
  const F = [5, 15, 30, 60].map(x => [x, flow(x)]), up = RT.open && Date.now() - RT.lastMsg < 5000, ld = window.TGLOAD_LAST, ents = ld && ld.out && ld.out.ev ? ld.out.ev.filter(e => e.type === "entry").slice(-2) : [];
  h += card("D · Speed · ροή τώρα", up ? "● ζωντανό" : "σύνδεση…", `<div class="spd">${F.map(([sec, f]) => `<div><span class="inSm">${sec}″ delta</span><b class="${f && f.d > 0 ? "up" : "dn"}">${f ? usd(f.d) : "—"}</b><span class="inSm">${f ? f.n + " συναλλ." : ""}</span></div>`).join("")}</div>
    <div class="inSm" style="margin-top:8px">${(() => { const a = flow(15), b = flow(60); if (!a || !b) return "Αναμονή δεδομένων ροής…"; const rate = a.n / 15, base = b.n / 60, acc = base > 0 ? rate / base : NaN; return `Ρυθμός συναλλαγών ${nn(rate, 1)}/″ (${fin(acc) ? nn(acc, 1) + "× του λεπτού" : "—"}) · εύρος 15″ ${nn((a.hi - a.lo) / X.A1, 2)} ATR` })()}</div>
    ${ents.length ? `<div class="inSm" style="margin-top:6px">Speed Trade (Φόρτωμα) τελευταίες είσοδοι: ${ents.map(e => esc(e.label || "είσοδος")).join(" · ")}</div>` : ""}
    <div class="exp">Event-driven: το trigger του Radar ελέγχεται με κάθε νέα συναλλαγή (το πολύ 4 φορές/δευτερόλεπτο) (aggTrade WebSocket), όχι στο κλείσιμο κεριού. Το υπάρχον Speed Trade (καρτέλα Φόρτωμα) μένει ως έχει.</div>`);
  // Trade Guardian
  const G = guardEval(X), g = TG.pos;
  h += card("E · Trade Guardian · η θέση σου", "χειροκίνητο · καμία εντολή", g ? (G ? `<div class="row" style="margin-top:6px"><div class="inBig ${G.R >= 0 ? "up" : "dn"}">${G.R >= 0 ? "+" : ""}${nn(G.R, 2)}R</div><div class="inSm">${g.side} ${g.sym.replace("USDT", "")} από ${px(g.entry)} · τιμή ${px(G.P)}</div></div>
      <div class="kv"><div><span>Απόσταση από στοπ ${px(g.sl)}</span><b class="dn">${nn(G.toSL, 2)}%</b></div><div><span>Απόσταση από στόχο ${px(g.tp)}</span><b class="up">${fin(G.toTP) ? nn(G.toTP, 2) + "%" : "—"}</b></div></div>
      <div class="note"><b class="${G.valid[1]}">${G.valid[0]}.</b>${G.against.length ? `<ul class="inEv c">${G.against.map(x => `<li>${x}</li>`).join("")}</ul>` : ""}${G.forit.length ? `<ul class="inEv p">${G.forit.map(x => `<li>${x}</li>`).join("")}</ul>` : ""}</div>
      <div class="row" style="margin-top:8px"><span class="inSm">Ανοιχτή ${Math.round(G.since / 6e4)}′ · καμία αυτόματη αλλαγή στοπ</span><button class="btnx g" data-g="close">Κλείσιμο παρακολούθησης</button></div>` : `<div class="inSm" style="margin-top:6px">Η θέση σου είναι σε ${g.sym.replace("USDT", "")} — διάλεξε αυτό το νόμισμα επάνω. <button class="btnx g" data-g="close">Κλείσιμο</button></div>`)
      : `<div class="gform"><select id="gSide"><option>LONG</option><option>SHORT</option></select><input id="gEntry" inputmode="decimal" placeholder="Είσοδος"><input id="gSl" inputmode="decimal" placeholder="Stop loss"><input id="gTp" inputmode="decimal" placeholder="Take profit"></div><div class="row" style="margin-top:8px"><span class="inSm">Νόμισμα: ${s.replace("USDT", "") === "XAU" ? "Χρυσός" : s.replace("USDT", "")}</span><button class="btnx" data-g="add">Παρακολούθηση</button></div>`);
  // Early warning + καθυστέρηση
  const lat = RT.lat, al = SM.alerts.filter(a => a.ntf !== false).slice(-5).reverse();
  h += card("F · Early Warning & καθυστέρηση", "μόνο με ανοιχτή σελίδα", `<div class="row" style="margin-top:6px"><span class="inTx">Ειδοποιήσεις (ήχος/ειδοποίηση συσκευής · Discord από τον backend)</span><button class="btnx ${AL.enabled ? "" : "g"}" data-g="ntf">${AL.enabled ? "ΕΝΕΡΓΕΣ" : "Ενεργοποίηση"}</button></div>
    <div class="inSm" style="margin-top:6px">Ποιες καταστάσεις στέλνουν ειδοποίηση (οι υπόλοιπες καταγράφονται αθόρυβα για στατιστικά):</div><div style="margin-top:4px">${NTF_ALL.map(k => `<button class="btnx ${NTF.on.includes(k) ? "" : "g"}" style="padding:5px 9px;margin:0 4px 4px 0" data-ns="${k}">${k}</button>`).join("")}</div>
    <div class="inSm">Μία ειδοποίηση ανά ζώνη (SM-1 και SM-2 μαζί) · πάντα με τη στρατηγική · trigger/αποτελέσματα αμέσως. Σιωπηλά τελευταίας ώρας: ${SM.alerts.filter(a => a.ntf === false && Date.now() - a.t < 36e5).length}.</div>
    ${al.length ? `<div class="tl">${al.map(a => `<div style="--c:#f5b301"><b>${hA(a.t).slice(0, 5)}</b> — ${esc(a.txt)} <span class="inSm">(${esc(a.why)} · πριν ${Math.round((Date.now() - a.t) / 6e4)}′)</span></div>`).join("")}</div>` : '<div class="inSm" style="margin-top:6px">Καμία ειδοποίηση ακόμα.</div>'}
    <div class="kv"><div><span>Binance → συσκευή (διάμεσος / 95%)</span><b>${lat.length ? Math.round(med(lat)) + " / " + Math.round(p95(lat)) + " ms" : "—"}</b></div><div><span>Ρολόι συσκευής vs Binance</span><b>${RT.offAt ? (RT.off >= 0 ? "+" : "") + Math.round(RT.off) + " ms (RTT " + RT.rtt + ")" : "—"}</b></div>
    ${(() => { const L = SM.list.concat([]).map(x => x.lat).filter(Boolean), m = f => { const v = L.map(f).filter(fin); return v.length ? Math.round(med(v)) + " ms (n " + v.length + ")" : "— (κανένα trigger ακόμα)" };
      return `<div><span>1 · Λήψη δεδομένων (συναλλαγή → συσκευή)</span><b>${lat.length ? Math.round(med(lat)) + " ms" : "—"}</b></div><div><span>2 · Αναγνώριση trigger (λήψη → ανίχνευση)</span><b>${m(x => x.det - x.recv)}</b></div><div><span>3 · Εμφάνιση σήματος (ανίχνευση → οθόνη)</span><b>${m(x => x.shown - x.det)}</b></div><div><span>4 · Ειδοποίηση (ανίχνευση → αποστολή)</span><b>${m(x => x.alert - x.det)}</b></div>` })()}<div><span>Σύνδεση ροής</span><b class="${up ? "up" : "wa"}">${up ? "ζωντανή" : RT.open ? "σιωπή >5″" : "επανασύνδεση…"}</b></div></div>
    <div class="exp">Μετρημένα, όχι υπόσχεση: χρόνος από το timestamp της Binance μέχρι να φτάσει στη συσκευή, διορθωμένος για τη διαφορά ρολογιού. Χωρίς backend οι ειδοποιήσεις ΔΕΝ λειτουργούν με κλειστή σελίδα (Φάση 4, μετά από έγκριση κόστους).</div>`);
  if (I.patch) I.patch(host, h); else host.innerHTML = h;
  let ch = false; for (const su of SM.list) if (su.lat && !su.lat.shown && (su.st === "TRIGGERED" || su.st === "ACTIVE" || su.st === "TOO LATE")) { su.lat.shown = Date.now(); ch = true } if (ch) ls.set("tg.rt.setups", SM.list);
}
// ---------------- Strategy Intelligence: στατιστικά ανά στρατηγική (μόνο πραγματικό forward test) ----------------
function records() { const A = SM.arch.slice(), L = SM.list.filter(x => FINAL.includes(x.st)).map(x => ({ id: x.id, sym: x.sym, dir: x.dir, st: x.st, created: x.created, R: x.R, R2: x.R2, rr: x.entry && x.entry.rr, rr2: x.entry && x.entry.rr2, cost: x.entry ? COST * x.entry.px / x.entry.risk : null, fundR: (x.fund || []).reduce((a, f) => a + (f.R || 0), 0), mfe: x.mfe, mae: x.mae, missed: !!x.missed, lateRR: x.lateRR, ver: x.ver || "SM-1", env: x.env || "test", ctx: x.ctx || null, lat: x.lat || null, gap: !!x.gap, trig: !!x.entry, rad: x.rad || "V1", farTP: !!x.farTP })); const seen = new Set(), out = []; for (const r of A.concat(L)) { if (r.env !== "prod") continue; if (seen.has(r.id + r.created)) continue; seen.add(r.id + r.created); out.push(r) } return out }
function st(rs, key) { const v = rs.filter(r => fin(r[key])).sort((a, b) => a.created - b.created).map(r => r[key] - (r.cost || 0) + (r.fundR || 0)); if (!v.length) return null; const w = v.filter(x => x > 0), l = v.filter(x => x <= 0); let eq = 0, pk = 0, dd = 0; for (const x of v) { eq += x; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq) } return { n: v.length, win: w.length / v.length, exp: sum(v) / v.length, pf: l.length && sum(l) ? sum(w) / -sum(l) : Infinity, dd } }
function stratHTML(sym) {
  const RA = records(), R = RA.filter(r => r.rad !== "V1"), MINN = 30;   // κύρια: Radar V2 (+ παλιά πριν τις 10/12)· η V1 φαίνεται χωριστά για σύγκριση
  if (!R.length) return `<div class="inTx mut" style="margin-top:6px">Ανεπαρκή δεδομένα — δεν έχει ολοκληρωθεί κανένα setup ακόμα σε αυτή τη συσκευή.</div><div class="exp">Ιστορική δοκιμή (replay BTC): δεν έχει γίνει ακόμα — θα εμφανίζεται ΧΩΡΙΣΤΑ από το forward test. Οι σκιώδεις λογαριασμοί του 4H μένουν στην καρτέλα Μοντέλο (δεν διπλασιάζονται εδώ).</div>`;
  const f = (x, d = 2) => fin(x) ? nn(x, d) : "—", line = (lab, a) => a ? `<tr><td>${lab}</td><td>${a.n}</td><td>${Math.round(a.win * 100)}%</td><td class="${a.exp >= 0 ? "up" : "dn"}">${a.exp >= 0 ? "+" : ""}${f(a.exp)}R</td><td>${a.pf === Infinity ? "∞" : f(a.pf)}</td><td>${f(a.dd, 1)}R</td></tr>` : `<tr><td>${lab}</td><td colspan="5" class="mut">—</td></tr>`;
  let h = "";
  for (const v of VERS) {
    const rs = R.filter(r => r.ver === v), tr = rs.filter(r => r.trig), late = rs.filter(r => r.st === "TOO LATE"), mis = rs.filter(r => r.missed);
    const s1 = st(tr, "R"), s2 = st(tr, "R2"), lat = tr.map(r => r.lat).filter(Boolean), md = g => { const a = lat.map(g).filter(fin); return a.length ? Math.round(med(a)) + " ms" : "—" };
    const small = !s1 || s1.n < MINN;
    h += `<div class="lbl">${v}${v === "SM-2" ? " · shadow (άμυνα ζώνης)" : " · αναφορά (sweep & reclaim)"}</div>
      <div class="inSm">Setups ${rs.length} · triggers ${tr.length} · TOO LATE ${late.length} (${rs.length ? Math.round(late.length / rs.length * 100) : 0}%, από αυτά χαμένες κινήσεις ${mis.length}) · ακυρώσεις ${rs.filter(r => r.st === "INVALIDATED").length} · λήξεις ${rs.filter(r => r.st === "EXPIRED").length}</div>
      <table><tr class="mut"><td>Πολιτική</td><td>n</td><td>win</td><td>Exp. μετά κόστη</td><td>PF</td><td>Max DD</td></tr>${line("TP1 (κύρια)", s1)}${line("TP2 (σκιώδης)", s2)}</table>
      <div class="inSm">MFE/MAE μέσος: ${f(tr.length ? sum(tr.map(r => r.mfe || 0)) / tr.length : NaN)}R / ${f(tr.length ? sum(tr.map(r => r.mae || 0)) / tr.length : NaN)}R · αναγνώριση ${md(x => x.det - x.recv)} · ειδοποίηση ${md(x => x.alert - x.det)}</div>
      ${small ? `<div class="note">Ανεπαρκή δεδομένα (${s1 ? s1.n : 0} από ${MINN} trades) — τα νούμερα δεν είναι ακόμα συμπέρασμα.</div>` : ""}
      ${tr.length ? sub(`Φίλτρα R/R, assets, συνεδρίες, καθεστώς (${v})`, `<table><tr class="mut"><td>Φίλτρο R/R (TP1)</td><td>n</td><td>win</td><td>Exp.</td><td>PF</td><td>DD</td></tr>${RR_OPTS.map(x => line("≥1:" + nn(x, x % 1 ? 1 : 0), st(tr.filter(r => r.rr >= x), "R"))).join("")}</table>
        ${["sym", "session", "regime"].map(k => { const g = {}; for (const r of tr) { const key = k === "sym" ? r.sym.replace("USDT", "") : (r.ctx && r.ctx[k]) || "—"; (g[key] = g[key] || []).push(r) } return `<table><tr class="mut"><td>${k === "sym" ? "Asset" : k === "session" ? "Συνεδρία" : "Καθεστώς 1ω"}</td><td>n</td><td>win</td><td>Exp.</td><td>PF</td><td>DD</td></tr>${Object.keys(g).map(x => line(x, st(g[x], "R"))).join("")}</table>` }).join("")}`) : ""}`;
  }
  h += `<div class="exp">Μόνο πραγματικό forward test σε αυτή τη συσκευή (μέχρι να λειτουργήσει ο backend, που θα κρατά κεντρικά όλα τα δεδομένα). Ιστορική δοκιμή (replay BTC): δεν έχει γίνει — θα εμφανιστεί ξεχωριστά. Κόστος 0,12% ανά trade αφαιρείται (taker 0,05%×2 + slippage 0,02%, εκτίμηση). Μετρούν μόνο setups της ζωντανής σελίδας — preview και δοκιμές αποκλείονται. TP1 και TP2 κρίνονται στα ίδια trades (ίδιο φίλτρο εισόδου: R/R προς TP1 ≥ 1,5). Οι σκιώδεις λογαριασμοί 4H μένουν στην καρτέλα Μοντέλο.</div>`;
  { const v1 = RA.filter(r => r.rad === "V1" && r.trig), a = st(v1, "R"), b = st(R.filter(r => r.rad === "V2" && r.trig), "R"), nf = R.filter(r => r.trig && r.farTP).length;
    h += `<div class="inSm" style="margin-top:8px"><b>Επιλογή ζωνών V1 vs V2</b> (ίδιοι κανόνες SM): V1 ${a ? a.n + " trades · " + (a.exp >= 0 ? "+" : "") + nn(a.exp, 2) + "R" : "—"} · V2 ${b ? b.n + " trades · " + (b.exp >= 0 ? "+" : "") + nn(b.exp, 2) + "R" : "—"}${nf ? ` · με μακρινό TP1 (>2 ATR): ${nf}` : ""}. Χρειάζονται ≥30 ανά πλευρά πριν από συμπέρασμα.</div>` }
  return h;
}
function sub(t, b) { return `<details class="sub"><summary>${t}</summary>${b}</details>` }
const visible = () => { const c = $("inCard"); return !!c && !c.classList.contains("tgHide") && !document.hidden };
function boot() {
  const card = $("inCard"), body = $("inBody"); if (!card || !body || !window.TGINTEL) return false; if ($("inP2")) return true;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const host = document.createElement("div"); host.id = "inP2"; body.insertAdjacentElement("afterend", host);
  host.addEventListener("click", e => {
    const rb = e.target.closest("[data-rr]"); if (rb) { USER_RR = +rb.dataset.rr; ls.set("tg.rt.minrr", USER_RR); render(); try { window.TGINTEL && document.getElementById("inBody") && window.dispatchEvent(new Event("tg-rr")) } catch (x) { } return }
    const nb = e.target.closest("[data-ns]"); if (nb) { const k = nb.dataset.ns; NTF.on = NTF.on.includes(k) ? NTF.on.filter(x => x !== k) : NTF.on.concat(k); ls.set("tg.rt.ntfst", NTF.on); render(); return }
    const b = e.target.closest("[data-g]"); if (!b) return; const k = b.dataset.g;
    if (k === "ntf") { AL.enabled = !AL.enabled; ls.set("tg.rt.notify", AL.enabled); if (AL.enabled && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => { }); render() }
    if (k === "close") { TG.pos = null; ls.set("tg.rt.guard", null); render() }
    if (k === "add") { const num = id => parseFloat(String($(id).value).replace(/\./g, "").replace(",", ".")); const side = $("gSide").value, en = num("gEntry"), sl = num("gSl"), tp = num("gTp");
      if (!(en > 0 && sl > 0) || (side === "LONG" ? sl >= en : sl <= en)) { b.textContent = "Έλεγξε είσοδο/στοπ"; return }
      TG.pos = { sym: window.TGINTEL.E.sym, side, entry: en, sl, tp: tp > 0 ? tp : null, t: Date.now() }; ls.set("tg.rt.guard", TG.pos); render() }
  });
  clock(); setInterval(clock, 10 * 6e4);
  setInterval(() => { lead(visible()); if (!visible()) { if (RT.ws && document.hidden) { try { RT.ws.close() } catch (e) { } RT.ws = null } return } stream(window.TGINTEL.E.sym); if (!host.contains(document.activeElement)) render() }, 1000);
  return true;
}
const iv = setInterval(() => { if (boot()) clearInterval(iv) }, 700);
// ρυθμίσεις από τη V2: ίδιες ενέργειες με τα κουμπιά της Classic (ίδια κλειδιά, ίδιες τιμές)
function setRR(v) { if (!RR_OPTS.includes(+v)) return USER_RR; USER_RR = +v; ls.set("tg.rt.minrr", USER_RR); try { if ($("inP2")) render(); window.dispatchEvent(new Event("tg-rr")) } catch (e) { } return USER_RR }
function setNotify(on) { AL.enabled = !!on; ls.set("tg.rt.notify", AL.enabled); if (AL.enabled && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => { }); try { if ($("inP2")) render() } catch (e) { } return AL.enabled }
window.TGRT = { FRESH, LEAD, lead, setRR, setNotify, stat: st, RR_OPTS, userRR: () => USER_RR, notifyOn: () => AL.enabled, FINAL, RT, SM, TG, step, flow, stream, clock, records, feed: (X, RD, RD2) => { CACHE.X = X; CACHE.RD = RD; CACHE.RD2 = RD2 || []; step(X, RD, RD2) }, NTF, _alert: alert };
})();

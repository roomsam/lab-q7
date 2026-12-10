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
const CACHE = { X: null, RD: null, step: 0 };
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
    if (CACHE.X && now - CACHE.step > 250) { CACHE.step = now; try { step(CACHE.X, CACHE.RD) } catch (e) { } }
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
const RR_OPTS = [1.5, 2, 3, 4, 5]; let USER_RR = ls.get("tg.rt.minrr", 1.5);
const FINAL = ["COMPLETED", "INVALIDATED", "EXPIRED", "TOO LATE"];
const save = () => {
  const now = Date.now();
  // κανένα setup δεν φεύγει χωρίς τελική κατάσταση: ό,τι είναι παλιό και ανοιχτό κλείνει ως EXPIRED με καταγραφή
  for (const x of SM.list) if (!FINAL.includes(x.st) && now - x.created > 3 * 864e5) { x.st = "EXPIRED"; x.hist.push({ st: "EXPIRED", t: now, why: "αρχειοθέτηση: έληξε χωρίς παρακολούθηση" }); SM.log.push({ id: x.id, sym: x.sym, dir: x.dir, from: "?", to: "EXPIRED", t: now, why: "αρχειοθέτηση" }) }
  const keep = [], out = [];
  for (const x of SM.list) (FINAL.includes(x.st) && now - x.created > 3 * 864e5 ? out : keep).push(x);
  if (out.length) SM.arch = SM.arch.concat(out.map(x => ({ id: x.id, sym: x.sym, dir: x.dir, st: x.st, created: x.created, end: x.hist.length ? x.hist[x.hist.length - 1].t : null, R: x.R, rr: x.entry && x.entry.rr, rrPlan: x.rrPlan, ver: x.ver, lat: x.lat || null, gap: !!x.gap }))).slice(-1500);
  SM.list = keep; SM.log = SM.log.slice(-600); SM.alerts = SM.alerts.slice(-80);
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
  const m1 = ((window.TGINTEL.E.d[su.sym] || {}).m1 || []).filter(b => b.t >= su.last && b.ct < Date.now()); const e = su.entry, d = su.dir;
  for (const b of m1) { const hs = d > 0 ? b.l <= e.stop : b.h >= e.stop, ht = e.tp && (d > 0 ? b.h >= e.tp : b.l <= e.tp);
    if (hs) { su.R = -1; go(su, "COMPLETED", X, "στοπ κατά το κενό (από κεριά 1′, συντηρητικά)", e.stop); return true }
    if (ht) { su.R = Math.abs(e.tp - e.px) / e.risk; go(su, "COMPLETED", X, `στόχος κατά το κενό (από κεριά 1′) +${nn(su.R, 1)}R`, e.tp); return true } }
  return false;
}
function step(X, RD) {
  if (!X) return; const now = Date.now(), A = X.A1;
  SM.list = ls.get("tg.rt.setups", SM.list);                       // συγχρονισμός αν είναι ανοιχτές δύο καρτέλες: χωρίς διπλά
  const live = fresh() && RT.sym === X.s, P = live ? RT.tr[RT.tr.length - 1].p : X.last;
  for (const r of RD) {
    if (!fin(r.rrPlan) || r.rrPlan < 1.5) continue;               // SM-1: αρχικό κατώφλι 1,5 (σταθερό για σύγκριση)
    const id = `${X.s}-${r.dir > 0 ? "L" : "S"}-${Math.round(r.z.p / (A * 0.15))}`;
    if (SM.list.some(x => x.id === id && (!FINAL.includes(x.st) || now - x.created < 2 * 36e5))) continue;   // ένα ανά επίπεδο, cooldown 2ω
    if (SM.list.some(x => x.sym === X.s && x.dir === r.dir && !FINAL.includes(x.st) && Math.abs(x.lvl - r.z.p) < 0.25 * A)) continue; // όχι διπλό σε σχεδόν ίδιο επίπεδο
    const su = { id, sym: X.s, dir: r.dir, lvl: r.z.p, zoneA: r.zoneA, zoneB: r.zoneB, inv: r.inv, t1: r.t1 ? r.t1.p : null, t2: r.t2 ? r.t2.p : null, labs: r.z.labs.slice(0, 2), rrPlan: r.rrPlan, created: now, exp: now + 4 * 36e5, st: null, hist: [], ver: "SM-1", last: now, A };
    SM.list.push(su); go(su, "WATCH", X, "νέα ζώνη από το Radar", P);
  }
  const f30 = live ? flow(30) : null;
  for (const su of SM.list.filter(x => x.sym === X.s && !FINAL.includes(x.st))) {
    const d = su.dir, gap = now - (su.last || su.created) > 120e3;
    if (gap) { su.gap = (su.gap || 0) + 1; su.sweep = undefined; su.watchFrom = now; if ((su.st === "ACTIVE" || su.st === "TRIGGERED") && catchUp(su, X)) { su.last = now; continue } }
    su.last = now;
    if (!live) continue;                                             // χωρίς ζωντανή ροή: καμία μετάβαση trigger (μόνο λήξεις)
    const distA = (P - su.lvl) * d / A;
    if (su.st === "ACTIVE" || su.st === "TRIGGERED") {
      const e = su.entry; if (su.st === "TRIGGERED") go(su, "ACTIVE", X, "παρακολούθηση υποθετικού trade", P);
      const hitS = d > 0 ? P <= e.stop : P >= e.stop, hitT = e.tp && (d > 0 ? P >= e.tp : P <= e.tp);
      su.mfe = Math.max(su.mfe || 0, (P - e.px) * d / e.risk); su.mae = Math.min(su.mae || 0, (P - e.px) * d / e.risk);
      if (hitS) { su.R = -1; go(su, "COMPLETED", X, "χτύπησε στοπ (−1R)", P) }
      else if (hitT) { su.R = Math.abs(e.tp - e.px) / e.risk; go(su, "COMPLETED", X, `στόχος (+${nn(su.R, 1)}R)`, P) }
      else if (now > e.t + 4 * 36e5) { su.R = (P - e.px) * d / e.risk; go(su, "COMPLETED", X, `λήξη 4ω (${nn(su.R, 2)}R)`, P) }
      continue;
    }
    if (now > su.exp) { go(su, "EXPIRED", X, "πέρασαν 4 ώρες χωρίς trigger", P); continue }
    if ((P - su.inv) * d < 0) { go(su, "INVALIDATED", X, "η τιμή πέρασε το επίπεδο ακύρωσης χωρίς trigger", P); continue }
    if (su.t1 && (P - su.t1) * d >= 0) { go(su, "TOO LATE", X, "η κίνηση έγινε χωρίς trigger — έφτασε στον στόχο 1 (χαμένη ευκαιρία, όχι trade)", P); continue }
    // sweep: ΜΟΝΟ από συναλλαγές μετά τη δημιουργία του setup και μετά από κάθε κενό (όχι εκπρόθεσμα triggers)
    const from = Math.max(su.created, su.watchFrom || 0), Z = RT.tr.filter(x => x.rx > from);
    if (Z.length) { const ext = d > 0 ? Math.min(...Z.map(x => x.p)) : Math.max(...Z.map(x => x.p)); if ((ext - su.lvl) * d < 0) su.sweep = d > 0 ? Math.min(su.sweep ?? Infinity, ext) : Math.max(su.sweep ?? -Infinity, ext) }
    const reclaimed = (P - su.lvl) * d > 0.02 * A, lastT = RT.tr[RT.tr.length - 1];
    if (su.sweep !== undefined && reclaimed && f30 && f30.d * d > 0 && lastT && now - lastT.rx < 3000) {
      const stop0 = su.sweep - d * 0.05 * A, stop = d > 0 ? Math.max(stop0, su.inv) : Math.min(stop0, su.inv), risk = Math.abs(P - stop), rr = su.t1 ? Math.abs(su.t1 - P) / risk : NaN;
      const lat = { exch: lastT.T, recv: lastT.rx, det: Date.now() };   // χρόνοι: συναλλαγή στη Binance → λήψη → ανίχνευση
      if (!(rr >= 1.5)) { su.lat = lat; go(su, "TOO LATE", X, `trigger αλλά R/R ${nn(rr, 1)} < 1,5 — μην κυνηγάς`, P); continue }
      su.entry = { px: P, stop, tp: su.t1, risk, rr, t: now, userRR: USER_RR, passUser: rr >= USER_RR }; su.lat = lat;
      RT.det.push(lat.det + RT.off - lat.exch);
      go(su, "TRIGGERED", X, `sweep ${px(su.sweep)} + reclaim + delta 30″ ${usd(f30.d)} · R/R ${nn(rr, 1)}${rr >= USER_RR ? "" : ` (κάτω από το φίλτρο σου 1:${nn(USER_RR, 1)})`}`, P); continue;
    }
    if (Math.abs(distA) <= 0.1 || (su.sweep !== undefined && !reclaimed)) go(su, "ARMED", X, su.sweep !== undefined ? "sweep έγινε — αναμονή reclaim με delta υπέρ" : "η τιμή μπήκε στη ζώνη", P);
    else if (distA > 0 && distA <= 0.6 && su.st === "WATCH") go(su, "APPROACHING", X, `απόσταση ${nn(distA, 2)} ATR`, P);
  }
  save();
}

// ---------------- 3. Early Warning (μόνο με ανοιχτή σελίδα · dedup · cooldown) ----------------
const AL = { enabled: ls.get("tg.rt.notify", false) };
function alert(su, st, why, X) {
  const key = su.id + "|" + st, now = Date.now();
  if (SM.alerts.some(a => a.key === key && now - a.t < 30 * 6e4)) return;     // dedup 30′
  const txt = `${su.sym.replace("USDT", "")} ${su.dir > 0 ? "LONG" : "SHORT"} ${px(su.zoneA)}–${px(su.zoneB)} → ${st}`;
  SM.alerts.push({ key, t: now, txt, why });
  if (su.lat && st === su.st && (st === "TRIGGERED" || st === "TOO LATE")) su.lat.alert = Date.now();
  if (AL.enabled && document.visibilityState !== "hidden") {
    try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = st === "TRIGGERED" ? 880 : 520; g.gain.value = .05; o.connect(g); g.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close() }, 220) } catch (e) { }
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
  const host = $("inP2"), I = window.TGINTEL; if (!host || !I) return; const s = I.E.sym, X = I.compute(s); if (!X) { host.innerHTML = ""; return }
  const LV = I.levels(X), TR = I.transition(X), RD = I.radar(X, LV, TR); CACHE.X = X; CACHE.RD = RD; step(X, RD);
  const mine = SM.list.filter(x => x.sym === s), act = mine.filter(x => !FINAL.includes(x.st)), done = mine.filter(x => FINAL.includes(x.st)).slice(-6).reverse();
  let h = "";
  // Radar state machine
  const row = su => `<div class="sc ${su.dir > 0 ? "l" : "s"}"><div class="row"><b class="${su.dir > 0 ? "up" : "dn"}">${su.dir > 0 ? "LONG" : "SHORT"} · ${px(su.zoneA)}–${px(su.zoneB)}</b>${chip(su.st)}</div>
    <div class="inSm" style="margin-top:4px">${esc(su.labs.join(" + "))} · ακύρωση ${px(su.inv)} · στόχος ${px(su.t1)}${su.entry ? ` · <b>είσοδος ${px(su.entry.px)} / στοπ ${px(su.entry.stop)} / R/R ${nn(su.entry.rr, 1)}</b> ${su.entry.rr >= USER_RR ? '<span class="up">✔ περνά το φίλτρο σου 1:' + nn(USER_RR, 1) + '</span>' : '<span class="wa">✖ κάτω από το φίλτρο σου 1:' + nn(USER_RR, 1) + '</span>'}` : ""}${su.gap ? ' · <span class="wa">υπήρξε κενό παρακολούθησης</span>' : ''}${fin(su.R) ? ` · <b class="${su.R >= 0 ? "up" : "dn"}">${su.R >= 0 ? "+" : ""}${nn(su.R, 2)}R</b>` : ""}</div>
    <div class="inSm">${su.hist.slice(-4).map(x => `${hA(x.t).slice(0, 5)} ${x.st}`).join(" → ")} · τελευταίο: ${esc(su.hist[su.hist.length - 1].why)}</div></div>`;
  h += card("C · Radar · καταστάσεις setup", "πειραματικό · SM-1", `<div class="row" style="margin-top:6px"><span class="inSm">Ελάχιστο R/R για είσοδο (δικό σου φίλτρο)</span><span>${RR_OPTS.map(v => `<button class="btnx ${v === USER_RR ? "" : "g"}" style="padding:5px 9px;margin-left:4px" data-rr="${v}">1:${nn(v, v % 1 ? 1 : 0)}</button>`).join("")}</span></div><div class="inSm">Η στρατηγική SM-1 καταγράφεται πάντα με το αρχικό 1:1,5 για σύγκριση· το φίλτρο σου δείχνει μόνο αν ένα trigger αξίζει για σένα.</div>${act.length ? act.map(row).join("") : '<div class="inTx mut" style="margin-top:6px">Κανένα ενεργό setup με R/R ≥ 1,5 — NO TRADE.</div>'}
    ${done.length ? sub("Ολοκληρωμένα / ακυρωμένα (αυτή η συσκευή)", done.map(row).join("")) : ""}
    <div class="exp">WATCH → APPROACHING → ARMED → TRIGGERED → ACTIVE → COMPLETED · ή INVALIDATED / EXPIRED / TOO LATE. Trigger = sweep + reclaim + delta 30″ υπέρ, από τη ροή συναλλαγών (χωρίς αναμονή κεριού). Υποθετικά trades: δεν εκτελείται τίποτα.</div>`);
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
  const lat = RT.lat, al = SM.alerts.slice(-5).reverse();
  h += card("F · Early Warning & καθυστέρηση", "μόνο με ανοιχτή σελίδα", `<div class="row" style="margin-top:6px"><span class="inTx">Ειδοποιήσεις (ήχος/ειδοποίηση συσκευής) για APPROACHING, ARMED, TRIGGERED, INVALIDATED, TOO LATE</span><button class="btnx ${AL.enabled ? "" : "g"}" data-g="ntf">${AL.enabled ? "ΕΝΕΡΓΕΣ" : "Ενεργοποίηση"}</button></div>
    ${al.length ? `<div class="tl">${al.map(a => `<div style="--c:#f5b301"><b>${hA(a.t).slice(0, 5)}</b> — ${esc(a.txt)} <span class="inSm">(${esc(a.why)} · πριν ${Math.round((Date.now() - a.t) / 6e4)}′)</span></div>`).join("")}</div>` : '<div class="inSm" style="margin-top:6px">Καμία ειδοποίηση ακόμα.</div>'}
    <div class="kv"><div><span>Binance → συσκευή (διάμεσος / 95%)</span><b>${lat.length ? Math.round(med(lat)) + " / " + Math.round(p95(lat)) + " ms" : "—"}</b></div><div><span>Ρολόι συσκευής vs Binance</span><b>${RT.offAt ? (RT.off >= 0 ? "+" : "") + Math.round(RT.off) + " ms (RTT " + RT.rtt + ")" : "—"}</b></div>
    ${(() => { const L = SM.list.concat([]).map(x => x.lat).filter(Boolean), m = f => { const v = L.map(f).filter(fin); return v.length ? Math.round(med(v)) + " ms (n " + v.length + ")" : "— (κανένα trigger ακόμα)" };
      return `<div><span>1 · Λήψη δεδομένων (συναλλαγή → συσκευή)</span><b>${lat.length ? Math.round(med(lat)) + " ms" : "—"}</b></div><div><span>2 · Αναγνώριση trigger (λήψη → ανίχνευση)</span><b>${m(x => x.det - x.recv)}</b></div><div><span>3 · Εμφάνιση σήματος (ανίχνευση → οθόνη)</span><b>${m(x => x.shown - x.det)}</b></div><div><span>4 · Ειδοποίηση (ανίχνευση → αποστολή)</span><b>${m(x => x.alert - x.det)}</b></div>` })()}<div><span>Σύνδεση ροής</span><b class="${up ? "up" : "wa"}">${up ? "ζωντανή" : RT.open ? "σιωπή >5″" : "επανασύνδεση…"}</b></div></div>
    <div class="exp">Μετρημένα, όχι υπόσχεση: χρόνος από το timestamp της Binance μέχρι να φτάσει στη συσκευή, διορθωμένος για τη διαφορά ρολογιού. Χωρίς backend οι ειδοποιήσεις ΔΕΝ λειτουργούν με κλειστή σελίδα (Φάση 4, μετά από έγκριση κόστους).</div>`);
  const op = [...host.querySelectorAll("details.sub[open]")].map(x => x.querySelector("summary").textContent);
  host.innerHTML = h;
  let ch = false; for (const su of SM.list) if (su.lat && !su.lat.shown && (su.st === "TRIGGERED" || su.st === "ACTIVE" || su.st === "TOO LATE")) { su.lat.shown = Date.now(); ch = true } if (ch) ls.set("tg.rt.setups", SM.list);
  for (const x of host.querySelectorAll("details.sub")) if (op.includes(x.querySelector("summary").textContent)) x.open = true;
}
function sub(t, b) { return `<details class="sub"><summary>${t}</summary>${b}</details>` }
const visible = () => { const c = $("inCard"); return !!c && !c.classList.contains("tgHide") && !document.hidden };
function boot() {
  const card = $("inCard"), body = $("inBody"); if (!card || !body || !window.TGINTEL) return false; if ($("inP2")) return true;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const host = document.createElement("div"); host.id = "inP2"; body.insertAdjacentElement("afterend", host);
  host.addEventListener("click", e => {
    const rb = e.target.closest("[data-rr]"); if (rb) { USER_RR = +rb.dataset.rr; ls.set("tg.rt.minrr", USER_RR); render(); try { window.TGINTEL && document.getElementById("inBody") && window.dispatchEvent(new Event("tg-rr")) } catch (x) { } return }
    const b = e.target.closest("[data-g]"); if (!b) return; const k = b.dataset.g;
    if (k === "ntf") { AL.enabled = !AL.enabled; ls.set("tg.rt.notify", AL.enabled); if (AL.enabled && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => { }); render() }
    if (k === "close") { TG.pos = null; ls.set("tg.rt.guard", null); render() }
    if (k === "add") { const num = id => parseFloat(String($(id).value).replace(/\./g, "").replace(",", ".")); const side = $("gSide").value, en = num("gEntry"), sl = num("gSl"), tp = num("gTp");
      if (!(en > 0 && sl > 0) || (side === "LONG" ? sl >= en : sl <= en)) { b.textContent = "Έλεγξε είσοδο/στοπ"; return }
      TG.pos = { sym: window.TGINTEL.E.sym, side, entry: en, sl, tp: tp > 0 ? tp : null, t: Date.now() }; ls.set("tg.rt.guard", TG.pos); render() }
  });
  clock(); setInterval(clock, 10 * 6e4);
  setInterval(() => { if (!visible()) { if (RT.ws && document.hidden) { try { RT.ws.close() } catch (e) { } RT.ws = null } return } stream(window.TGINTEL.E.sym); if (!host.contains(document.activeElement)) render() }, 1000);
  return true;
}
const iv = setInterval(() => { if (boot()) clearInterval(iv) }, 700);
window.TGRT = { RT, SM, TG, step, flow };
})();

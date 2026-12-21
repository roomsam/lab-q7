/* TradingGym V2 — Order Flow: οδηγός ζωντανών ροών Binance Futures + οθόνη (heatmap / footprint / CVD / profile / bubbles).
   · Δεδομένα: ΜΟΝΟ δημόσιες ροές Binance (βάθος: /public · συναλλαγές και ρευστοποιήσεις: /market) και το snapshot βάθους μέσω fetch → tgnet (όρια).
   · Η καταγραφή ξεκινά όταν ανοίξει πρώτη φορά η καρτέλα και συνεχίζει όσο η σελίδα είναι ορατή. Ό,τι δεν καταγράφηκε εμφανίζεται ως ΚΕΝΟ.
   · Καμία σύνδεση με Radar, Φόρτωμα, μοντέλα, triggers ή signals. Δεν γράφει στην αποθήκη εκτός από τις προτιμήσεις προβολής (tg2.of). */
(function () {
"use strict";
const OF = window.TG2OF, CORE = window.TG2; if (!OF || !CORE) return;
const $ = id => document.getElementById(id), fin = Number.isFinite;
const WS_PUB = "wss://fstream.binance.com/public/stream?streams=", WS_MKT = "wss://fstream.binance.com/market/stream?streams=", FAPI = "https://fapi.binance.com";
const PREF = Object.assign({ mode: "heat", tf: "1m", speed: "500ms", minUsd: 0, stepMul: 1, L: { depth: 1, candles: 1, bubbles: 1, vp: 1, liq: 1, marks: 1, change: 0 } }, (() => { try { return JSON.parse(localStorage.getItem("tg2.of") || "{}") } catch (e) { return {} } })());
const savePref = () => { try { localStorage.setItem("tg2.of", JSON.stringify(PREF)) } catch (e) { } };
const TFMS = { "1m": 6e4, "5m": 3e5, "15m": 9e5 };

/* ---------------- οδηγός ροών ---------------- */
const D = { on: false, sym: null, ses: new Map(), wsP: null, wsM: null, gen: 0, snapAt: 0, snapBusy: false, snapFail: 0, topAt: 0, stP: "off", stM: "off", lastP: 0, lastM: 0, retryP: 1000, retryM: 1000, timer: 0, msgs: 0, bytes: 0, parseMs: 0, err: [], snaps: 0, lagMs: NaN };
const note = m => { D.err.push({ t: Date.now(), m: String(m).slice(0, 140) }); if (D.err.length > 40) D.err.shift() };
const S = () => D.ses.get(D.sym) || null;
/* Ανά asset: 2 ώρες βάθους (3.600 στήλες × 400 επίπεδα ≈ 6MB) και έως 1.000.000 συναλλαγές (≈21MB). */
function session(sym) { let s = D.ses.get(sym); if (!s) { s = new OF.Session(sym, { hours: 2, colMs: 2000, rows: 400, tradeCap: 1000000 }); D.ses.set(sym, s) } return s }
function closeWs() { for (const k of ["wsP", "wsM"]) { const w = D[k]; D[k] = null; if (w) { w.onclose = w.onmessage = w.onerror = null; try { w.close() } catch (e) { } } } D.stP = D.stM = "off" }
function openPub() {
  const sym = D.sym, g = D.gen, s = sym.toLowerCase(), ws = new WebSocket(WS_PUB + s + "@depth@" + PREF.speed); D.wsP = ws; D.stP = "conn";
  ws.onopen = () => { if (D.wsP !== ws) return; D.stP = "live"; D.retryP = 1000; D.lastP = Date.now() };
  ws.onmessage = e => {
    if (D.wsP !== ws || g !== D.gen) return; const t0 = performance.now(); let m; try { m = JSON.parse(e.data) } catch (x) { return } const ev = m.data || m; if (!ev || ev.e !== "depthUpdate") return;
    D.msgs++; D.bytes += e.data.length; D.lastP = Date.now(); if (fin(+ev.E)) D.lagMs = Date.now() - ev.E;
    const ses = session(sym), r = ses.onDepth(ev, Date.now()); if (r === "gap" || r === "stale") note("βάθος: " + r + " — νέο snapshot");
    D.parseMs += performance.now() - t0; if (ses.book.needSnapshot()) snapshot(false);
  };
  ws.onerror = () => { }; ws.onclose = () => { if (D.wsP !== ws) return; D.stP = "off"; note("η ροή βάθους έκλεισε — επανασύνδεση"); const ses = S(); if (ses) ses.depthLost(Date.now(), "αποσύνδεση ροής βάθους"); if (D.on && !document.hidden) setTimeout(() => { if (D.on && D.wsP === ws) openPub() }, D.retryP); D.retryP = Math.min(30e3, D.retryP * 2) };
}
function openMkt() {
  const sym = D.sym, g = D.gen, s = sym.toLowerCase(), ws = new WebSocket(WS_MKT + s + "@aggTrade/" + s + "@forceOrder"); D.wsM = ws; D.stM = "conn";
  ws.onopen = () => { if (D.wsM !== ws) return; D.stM = "live"; D.retryM = 1000; D.lastM = Date.now(); const ses = S(); if (ses) ses.closeGap("trades-conn", Date.now()) };
  ws.onmessage = e => {
    if (D.wsM !== ws || g !== D.gen) return; let m; try { m = JSON.parse(e.data) } catch (x) { return } const ev = m.data || m; if (!ev) return; D.msgs++; D.bytes += e.data.length; D.lastM = Date.now();
    const ses = session(sym); if (ev.e === "aggTrade") ses.onTrade(ev); else if (ev.e === "forceOrder") ses.onLiq(ev);
  };
  ws.onerror = () => { }; ws.onclose = () => { if (D.wsM !== ws) return; D.stM = "off"; note("η ροή συναλλαγών έκλεισε — επανασύνδεση"); const ses = S(); if (ses) { ses.openGap("trades-conn", Date.now(), "αποσύνδεση ροής συναλλαγών"); ses.trades.lastA = null } if (D.on && !document.hidden) setTimeout(() => { if (D.on && D.wsM === ws) openMkt() }, D.retryM); D.retryM = Math.min(30e3, D.retryM * 2) };
}
/* Snapshot βάθους (1000 επίπεδα ανά πλευρά, βάρος 20) — περνά από τον κοινό διαχειριστή ορίων. top=true: συμπλήρωση εύρους σε συνεχή ακολουθία. */
async function snapshot(top) {
  const now = Date.now(), sym = D.sym, g = D.gen, ses = S(); if (!ses || D.snapBusy || D.stP !== "live") return;
  if (now - D.snapAt < Math.min(60e3, 2500 * Math.pow(2, D.snapFail))) return;
  if (!top && !ses.book.buf.length) return;                       // πρώτα πρέπει να έχει φτάσει τουλάχιστον μία ενημέρωση της ροής
  D.snapBusy = true; D.snapAt = now;
  try {
    const r = await fetch(`${FAPI}/fapi/v1/depth?symbol=${sym}&limit=1000`); if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json(); if (g !== D.gen || sym !== D.sym) return;   // άλλαξε asset στο μεταξύ: η απάντηση αγνοείται
    const res = ses.onSnapshot(j, sym, top ? { keepOutside: true } : null, Date.now()); D.snaps++; D.snapFail = res === "stale" || res === "older" ? D.snapFail + 1 : 0;
    if (res === "stale") note("snapshot παλαιότερο από τη ροή — επανάληψη");
  } catch (e) { D.snapFail++; note("snapshot: " + e.message) } finally { D.snapBusy = false }
}
function drive() {
  const ses = S(), now = Date.now(); if (!ses || !D.on) return;
  if (!document.hidden) ses.tick(now);
  if (ses.book.needSnapshot() && D.stP === "live") snapshot(false);
  else if (ses.book.state === "live" && ses.book.known && now - D.topAt > 20e3) {      // η τιμή πλησιάζει την άκρη του πλήρως γνωστού εύρους → συμπλήρωση
    const { bid, ask } = ses.book.best(), k = ses.book.known, w = k.hi - k.lo;
    if (fin(bid) && (bid - k.lo < 0.25 * w || k.hi - ask < 0.25 * w)) { D.topAt = now; snapshot(true) }
  }
  if (D.stP === "live" && now - D.lastP > 15e3) { note("ροή βάθους σιωπηλή >15″ — επανασύνδεση"); try { D.wsP.close() } catch (e) { } }
  if (D.stM === "live" && now - D.lastM > 60e3) { try { D.wsM.close() } catch (e) { } }
}
function start(sym) {
  if (D.on && D.sym === sym) return; stop("αλλαγή asset");
  D.on = true; D.sym = sym; D.gen++; D.snapFail = 0; D.snapAt = 0; const ses = session(sym); if (ses.started !== null) ses.resume(Date.now());
  D.order = (D.order || []).filter(x => x !== sym); D.order.push(sym); while (D.order.length > 2) { const old = D.order.shift(); D.ses.delete(old) }   // μνήμη: κρατιέται το ιστορικό του τρέχοντος και του προηγούμενου asset μόνο
  openPub(); openMkt(); clearInterval(D.timer); D.timer = setInterval(drive, 250);
}
function stop(why) { if (!D.on) return; const ses = S(); if (ses) ses.interrupt(Date.now(), why || "διακοπή"); D.on = false; D.gen++; clearInterval(D.timer); closeWs() }
document.addEventListener("visibilitychange", () => { if (!D.sym || !UI.armed) return; if (document.hidden) { const sym = D.sym; stop("σελίδα στο παρασκήνιο"); D.sym = sym } else { const sym = D.sym; D.sym = null; start(sym) } });
addEventListener("online", () => { if (D.on) { try { D.wsP && D.wsP.close() } catch (e) { } try { D.wsM && D.wsM.close() } catch (e) { } } });

/* ---------------- οθόνη ---------------- */
const UI = { armed: false, view: { t1: null, span: null, pc: null, pspan: null }, dirty: true, raf: 0, last: 0, cross: null, ptr: new Map(), pinch: null, fs: false, marks: null, marksAt: 0, norm: 1, normAt: 0, hit: [] };
const css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
const hm = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false }), hms = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const dec = () => { const s = S(); if (!s || !s.step) return 2; const st = s.step; return st >= 1 ? (st >= 5 ? 0 : 1) : Math.min(4, Math.ceil(-Math.log10(st)) + 1) };
const P = v => fin(v) ? v.toLocaleString("en-US", { minimumFractionDigits: dec(), maximumFractionDigits: dec() }) : "—";
const Q = v => !fin(v) ? "—" : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + "k" : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2);
const USD = v => !fin(v) ? "—" : "$" + (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(0) + "k" : v.toFixed(0));
const rgbOf = name => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = css(name) || "#7defff"; const h = c.fillStyle; return /^#/.test(h) ? [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] : (h.match(/\d+/g) || [125, 239, 255]).slice(0, 3).map(Number) };
let LUT = null, LUTKEY = "";
function lut() {
  /* Χρωματική κλίμακα ανά θέμα asset. Σκοπός: η συνηθισμένη ρευστότητα να μένει ΣΚΟΥΡΑ και να ξεχωρίζουν μόνο οι πραγματικά μεγάλες συγκεντρώσεις.
     0–55%: σχεδόν μαύρο → σκούρος τόνος του θέματος · 55–85%: τόνος θέματος · 85–96%: φωτεινός τόνος · 96–100%: ζεστό λευκό (μόνο οι κορυφαίες). */
  const key = document.body.dataset.asset || ""; if (LUT && LUTKEY === key) return LUT; LUTKEY = key;
  const a = rgbOf("--vi"), b = rgbOf("--vi2"), hot = [255, 240, 190], L = new Uint8ClampedArray(256 * 4), mix = (x, y, t) => x + (y - x) * t, dk = a.map(v => v * 0.22), md = a.map(v => v * 0.6);
  for (let i = 0; i < 256; i++) { const t = i / 255; let c; if (t < 0.55) { const u = t / 0.55; c = [mix(5, dk[0], u), mix(7, dk[1], u), mix(11, dk[2], u)] } else if (t < 0.85) { const u = (t - 0.55) / 0.3; c = [mix(dk[0], md[0], u), mix(dk[1], md[1], u), mix(dk[2], md[2], u)] } else if (t < 0.96) { const u = (t - 0.85) / 0.11; c = [mix(md[0], b[0], u), mix(md[1], b[1], u), mix(md[2], b[2], u)] } else { const u = (t - 0.96) / 0.04; c = [mix(b[0], hot[0], u), mix(b[1], hot[1], u), mix(b[2], hot[2], u)] } L[i * 4] = c[0]; L[i * 4 + 1] = c[1]; L[i * 4 + 2] = c[2]; L[i * 4 + 3] = 255 }
  return LUT = L;
}
function html() {
  return `<div class="ofbar">
    <div class="seg" id="ofMode"><button data-v="heat">Heatmap</button><button data-v="foot">Footprint</button></div>
    <div class="seg" id="ofTf"><button data-v="1m">1′</button><button data-v="5m">5′</button><button data-v="15m">15′</button></div>
    <div class="ofst" id="ofSt"><i></i><span>—</span></div>
    <button class="ofbtn" id="ofFollow" title="Επιστροφή στο τώρα">⟲ Τώρα</button><button class="ofbtn" id="ofFs" title="Πλήρης οθόνη">⛶</button>
  </div>
  <div class="oflay" id="ofLay"></div>
  <div class="ofwrap" id="ofWrap"><canvas id="ofC"></canvas><div class="ofinfo" id="ofInfo"><button id="ofInfoX" aria-label="Κλείσιμο">✕</button><div id="ofInfoB"></div></div></div>
  <div class="ofsubh"><b>CVD &amp; Delta</b> <small id="ofCvdFrom">—</small></div>
  <div class="ofwrap sub"><canvas id="ofC2"></canvas></div>
  <div class="ofhint">Πάτα πάνω σε οποιοδήποτε σύμβολο (κύκλο, ρόμβο, Α, Ε, απόκλιση, ετικέτα VAH/POC/VAL, υποσέλιδο κεριού) για να δεις τι σημαίνει και τα δεδομένα του. Το παράθυρο μένει ανοιχτό μέχρι να το κλείσεις.</div>
  <div class="ofcov" id="ofCov"></div>
  <div class="ofgrid"><div class="ofcard"><h3>Πιθανές ερμηνείες <small>απορρόφηση · εξάντληση</small></h3><div id="ofAE"></div></div>
  <div class="ofcard"><h3>Ρευστοποιήσεις <small>μερικό δείγμα Binance</small></h3><div id="ofLiq"></div></div></div>
  <details class="ofnotes" id="ofLegBox"><summary>Υπόμνημα συμβόλων και χρωμάτων</summary><div id="ofLeg"></div></details>
  <details class="ofnotes"><summary>Τι δείχνει και τι ΔΕΝ δείχνει</summary><div id="ofNotes"></div></details>`;
}

/* Υπόμνημα: ένα δείγμα ανά σύμβολο/χρώμα με την ακριβή σημασία του (ίδια κείμενα με το παράθυρο λεπτομερειών). */
function legend() {
  const up = css("--mint") || "#2ff5c0", dn = css("--coral") || "#ff5b6e", vi = css("--vi2") || "#7defff", sw = (h, t) => `<div class="lg"><span class="lgi">${h}</span><div>${t}</div></div>`, sv = b => `<svg viewBox="0 0 26 18" width="26" height="18">${b}</svg>`;
  $("ofLeg").innerHTML = `<h4>Heatmap (εκκρεμείς εντολές)</h4>` +
    sw(`<i class="lgbar"></i>`, `<b>Ένταση χρώματος</b> = ορατή ποσότητα εντολών σε κάθε επίπεδο τιμής, ανά 2″. Σκούρο = λίγη ρευστότητα· χρώμα θέματος = αρκετή· <b>ζεστό λευκό-κίτρινο = οι πολύ μεγάλες συγκεντρώσεις</b> (πάνω από ~92% της μεγαλύτερης ορατής). Η κλίμακα προσαρμόζεται στο ορατό διάστημα.`) +
    sw(sv(`<rect width="26" height="18" fill="#0b1118"/><path d="M0 9h26" stroke="#fff" stroke-opacity=".4" stroke-dasharray="2 4"/>`), `<b>Πιο σκούρη περιοχή πέρα από τη διακεκομμένη γραμμή</b>: εκεί το βιβλίο είναι γνωστό μόνο εν μέρει (το Binance δίνει 1.000 επίπεδα ανά πλευρά στην αρχή).`) +
    sw(sv(`<rect width="26" height="18" fill="rgba(255,180,80,.18)" stroke="#ffb450" stroke-dasharray="3 3"/>`), `<b>Πορτοκαλί ζώνη «κενό»</b>: διάστημα χωρίς καταγραφή (αποσύνδεση, αλλαγή asset, παρασκήνιο ή σελίδα που δεν έτρεχε). Δεν συμπληρώνεται.`) +
    sw(sv(`<rect x="2" y="3" width="10" height="12" fill="rgba(120,255,190,.6)"/><rect x="14" y="3" width="10" height="12" fill="rgba(255,120,120,.65)"/>`), `<b>Πράσινο / κόκκινο τετράγωνο</b> (επίπεδο «Προσθ./Απόσ.»): μεγάλη καθαρή <b>προσθήκη</b> / <b>απόσυρση</b> εντολών σε ένα επίπεδο μέσα σε μία στήλη 2″, αφού αφαιρεθεί ό,τι εκτελέστηκε. Δεν αποδεικνύει πρόθεση.`) +
    `<h4>Τιμή και εκτελέσεις</h4>` +
    sw(sv(`<rect x="4" y="4" width="6" height="10" fill="${up}" stroke="#020408" stroke-width="1.5"/><rect x="16" y="4" width="6" height="10" fill="${dn}" stroke="#020408" stroke-width="1.5"/>`), `<b>Κεριά</b> από τις εκτελεσμένες συναλλαγές της καταγραφής (1′/5′/15′). Πράσινο = κλείσιμο πάνω από το άνοιγμα, κόκκινο = κάτω. Το τελευταίο κερί αλλάζει ζωντανά.`) +
    sw(sv(`<path d="M0 9h26" stroke="#fff" stroke-dasharray="2 3"/><rect x="14" y="3" width="12" height="12" fill="${vi}"/>`), `<b>Λευκή διακεκομμένη γραμμή + ετικέτα</b>: η τελευταία εκτελεσμένη τιμή.`) +
    sw(sv(`<circle cx="7" cy="9" r="6" fill="${up}" fill-opacity=".2" stroke="${up}"/><circle cx="19" cy="9" r="4" fill="${dn}" fill-opacity=".2" stroke="${dn}"/>`), `<b>Κύκλοι (bubbles)</b>: επιθετικές εκτελέσεις στο ίδιο επίπεδο τιμής και χρονικό κάδο (1″, 3″ ή 10″ ανάλογα με το zoom). <b>Πράσινος</b> = αγοραστές που χτύπησαν το ask· <b>κόκκινος</b> = πωλητές που χτύπησαν το bid. Μέγεθος = αξία σε USDT.`) +
    sw(sv(`<path d="M7 2l6 7-6 7-6-7z" fill="rgba(255,90,110,.92)" stroke="#fff"/><path d="M19 2l6 7-6 7-6-7z" fill="rgba(60,240,190,.92)" stroke="#fff"/>`), `<b>Ρόμβος</b>: ρευστοποίηση από τη ροή του Binance. <b>Κόκκινος</b> = ρευστοποιήθηκε long (αναγκαστική πώληση)· <b>πράσινος</b> = ρευστοποιήθηκε short (αναγκαστική αγορά). Μέγεθος = αξία. Μερικό δείγμα.`) +
    `<h4>Σημάνσεις (πιθανές ερμηνείες, όχι σήματα)</h4>` +
    sw(`<i class="lgc a">Α</i>`, `<b>Α — πιθανή απορρόφηση</b>: σε παράθυρο 15″ ο καθαρός επιθετικός όγκος ήταν από τους μεγαλύτερους (≥ 90ό εκατοστημόριο των προηγούμενων έως 120 παραθύρων) αλλά η τιμή κινήθηκε προς την πλευρά του το πολύ 25% της τυπικής κίνησης για τόσο όγκο. Πάνω από την τιμή = απορρόφηση αγορών, κάτω = πωλήσεων.`) +
    sw(`<i class="lgc e">Ε</i>`, `<b>Ε — πιθανή εξάντληση</b>: νέο υψηλό/χαμηλό των τελευταίων 40 παραθύρων 15″, με επιθετικό όγκο προς την ίδια κατεύθυνση ≤ 40% του μέσου όγκου των προηγούμενων ωθήσεων (χρειάζονται τουλάχιστον 2).`) +
    sw(`<span style="color:${dn};font-weight:800">▼</span><span style="color:${up};font-weight:800">▲</span>`, `<b>▼ / ▲ απόκλιση</b> (στο CVD): ▼ = η τιμή έκανε υψηλότερο υψηλό ενώ το CVD χαμηλότερο· ▲ = η τιμή χαμηλότερο χαμηλό ενώ το CVD υψηλότερο. Συγκρίνονται διαδοχικά τοπικά άκρα.`) +
    `<h4>Volume Profile · CVD</h4>` +
    sw(sv(`<rect x="0" y="2" width="16" height="4" fill="${up}"/><rect x="16" y="2" width="8" height="4" fill="${dn}"/><rect x="0" y="8" width="9" height="4" fill="${up}"/><rect x="9" y="8" width="6" height="4" fill="${dn}"/>`), `<b>Μπάρες δεξιά</b>: εκτελεσμένος όγκος ανά επίπεδο από την αρχή της καταγραφής (πράσινο = αγοραστές, κόκκινο = πωλητές). Πιο έντονες μέσα στη Value Area.`) +
    sw(sv(`<path d="M0 4h26M0 14h26" stroke="#cfe6ff" stroke-dasharray="4 3"/><path d="M0 9h26" stroke="#ffe9a8" stroke-dasharray="4 3"/>`), `<b>POC</b> (κίτρινη) = επίπεδο με τον μεγαλύτερο όγκο. <b>VAH / VAL</b> (γαλάζιες) = όρια της ζώνης που περιέχει το 70% του όγκου γύρω από το POC.`) +
    sw(sv(`<path d="M0 14l6-5 5 3 7-8 8 4" fill="none" stroke="${vi}" stroke-width="1.6"/><rect x="3" y="12" width="3" height="5" fill="${up}" fill-opacity=".6"/><rect x="12" y="12" width="3" height="4" fill="${dn}" fill-opacity=".6"/>`), `<b>Γραμμή CVD</b> = σωρευτικό (αγορές − πωλήσεις) από την ώρα έναρξης που γράφεται δίπλα στον τίτλο. <b>Μπάρες</b> = delta ανά κάδο χρόνου.`) +
    `<h4>Footprint</h4>` +
    sw(`<span class="lgfp">12 × 27</span>`, `<b>Πωλητές × Αγοραστές</b> ανά επίπεδο: αριστερά ο όγκος που εκτελέστηκε στο bid, δεξιά στο ask. Το χρώμα του κελιού δείχνει ποια πλευρά υπερίσχυσε.`) +
    sw(`<span class="lgfp"><b style="color:#5dffbd">40</b> · <b style="color:#ff7f90">18</b></span>`, `<b>Έντονο πράσινο / κόκκινο ψηφίο</b> = imbalance: οι αγοραστές ενός επιπέδου είναι ≥ 3× οι πωλητές του αμέσως χαμηλότερου (ή αντίστροφα), με όγκο τουλάχιστον όσο ο μέσος όγκος επιπέδου του κεριού.`) +
    sw(sv(`<rect x="2" y="1" width="22" height="16" fill="none" stroke="#ffe08a" stroke-width="1.6"/><rect x="20" y="1" width="4" height="16" fill="#5dffbd"/>`), `<b>Κίτρινο πλαίσιο</b> = POC του κεριού. <b>Κάθετη λωρίδα στο πλάι</b> = stacked imbalance (3 ή περισσότερα συνεχόμενα επίπεδα ίδιας πλευράς).`) +
    sw(`<span class="lgfp">Δ · V</span>`, `<b>Υποσέλιδο κεριού</b>: ώρα, Delta (αγορές − πωλήσεις) και συνολικός όγκος.`);
}
/* Παράθυρο λεπτομερειών: σημασία, ώρα, τιμή και τα πραγματικά δεδομένα που προκάλεσαν την ένδειξη. Μένει ανοιχτό μέχρι να κλείσει ο χρήστης. */
function detail(h, s) {
  const d = h.d, row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`, T = (t, h2) => `<b class="t">${t}</b><table>${h2}</table>`;
  if (h.kind === "bubble") return T(d.side > 0 ? "Επιθετικές αγορές (χτύπησαν το ask)" : "Επιθετικές πωλήσεις (χτύπησαν το bid)", row("Χρονικός κάδος", `${hms(d.t - h.bucket / 2)} – ${hms(d.t + h.bucket / 2)} (${h.bucket / 1000}″)`) + row("Μέση τιμή", P(d.p)) + row("Αξία", USD(d.usd)) + row("Ποσότητα", Q(d.q)) + row("Εκτελέσεις", d.n) + row("Πότε εμφανίζεται", "ζωντανά· μεγαλώνει μέχρι να κλείσει ο κάδος, μετά δεν αλλάζει"));
  if (h.kind === "liq") return T(d.side < 0 ? "Ρευστοποίηση long (αναγκαστική πώληση)" : "Ρευστοποίηση short (αναγκαστική αγορά)", row("Ώρα", hms(d.t)) + row("Τιμή", P(d.p)) + row("Ποσότητα", Q(d.q)) + row("Αξία", USD(d.usd)) + row("Πηγή", "ροή forceOrder του Binance — μερικό δείγμα (το πολύ μία ανά ~1″)") + row("Πότε εμφανίζεται", "τη στιγμή που φτάνει το γεγονός· δεν μετακινείται"));
  if (h.kind === "absorption") return T(`Α — Πιθανή απορρόφηση ${d.side > 0 ? "αγορών" : "πωλήσεων"}`, row("Παράθυρο", `${hms(d.t)} – ${hms(d.t1)} (15″)`) + row("Εύρος τιμής παραθύρου", `${P(d.lo)} – ${P(d.hi)}`) + row("Καθαρός επιθετικός όγκος", `${d.delta > 0 ? "+" : "−"}${Q(Math.abs(d.delta))} (σύνολο ${Q(d.vol)})`) + row("Όριο «μεγάλου» όγκου", `${Q(d.thr)} = 90ό εκατοστημόριο των ${d.refN} προηγούμενων παραθύρων`) + row("Κίνηση προς την πλευρά του", `${d.along >= 0 ? "+" : "−"}${P(Math.abs(d.along))}`) + row("Τυπική κίνηση για τόσο όγκο", `${P(d.typ)} · όριο 25% = ${P(d.typ * 0.25)}`) + row("Πότε εμφανίζεται", "όταν ΚΛΕΙΣΕΙ το παράθυρο των 15″ (έως ~5″ αργότερα)· τοποθετείται στο μέσο του παραθύρου και δεν αλλάζει μετά"));
  if (h.kind === "exhaustion") return T(`Ε — Πιθανή εξάντληση ${d.side > 0 ? "αγοραστών" : "πωλητών"}`, row("Παράθυρο", `${hms(d.t)} – ${hms(d.t1)} (15″)`) + row(d.side > 0 ? "Νέο υψηλό" : "Νέο χαμηλό", `${P(d.price)} (των τελευταίων 40 παραθύρων)`) + row("Επιθετικός όγκος στην κατεύθυνση", Q(d.vol)) + row("Μέσος όγκος προηγούμενων ωθήσεων", `${Q(d.avgPrev)} (${d.pushes} ωθήσεις)`) + row("Ποσοστό", `${(d.share * 100).toFixed(0)}% · όριο ≤ 40%`) + row("Πότε εμφανίζεται", "όταν ΚΛΕΙΣΕΙ το παράθυρο των 15″ (έως ~5″ αργότερα)· δεν αλλάζει μετά"));
  if (h.kind === "div") return T(d.kind === "bear" ? "▼ Πτωτική απόκλιση τιμής–CVD" : "▲ Ανοδική απόκλιση τιμής–CVD", row("Από – έως", `${hms(d.from)} → ${hms(d.t)}`) + row("Τιμή", `${P(d.p0)} → ${P(d.p1)} (${d.kind === "bear" ? "υψηλότερο υψηλό" : "χαμηλότερο χαμηλό"})`) + row("CVD", `${Q(d.c0)} → ${Q(d.c1)} (${d.kind === "bear" ? "χαμηλότερο" : "υψηλότερο"})`) + row("Κάδος", `${h.bucket / 1000}″ · άκρο = 4 κάδοι εκατέρωθεν`) + row("Πότε εμφανίζεται", `αφού περάσουν 4 κάδοι (${4 * h.bucket / 1000}″) μετά το άκρο· τοποθετείται ΑΝΑΔΡΟΜΙΚΑ πάνω στο άκρο. Ο κάδος αλλάζει με το zoom, άρα σε άλλο zoom μπορεί να εμφανιστούν διαφορετικές αποκλίσεις`));
  if (h.kind === "vp") { const Pf = d.Pf; return T(d.lab === "POC" ? "POC — επίπεδο με τον μεγαλύτερο όγκο" : d.lab === "VAH" ? "VAH — πάνω όριο της Value Area" : "VAL — κάτω όριο της Value Area", row("Τιμή", P(d.p)) + row("POC / VAH / VAL", `${P(Pf.poc)} / ${P(Pf.vah)} / ${P(Pf.val)}`) + row("Όγκος Value Area", `${Q(Pf.vaVol)} από ${Q(Pf.total)} (${(Pf.vaVol / Pf.total * 100).toFixed(0)}%)`) + row("Διάστημα", `από ${hms(Pf.t0)} έως τώρα (όλη η καταγραφή)`) + row("Πότε αλλάζει", "ζωντανά, με κάθε νέα εκτέλεση")) }
  if (h.kind === "candle") return T(`Κερί ${hm(d.t)} (${h.tf / 6e4}′)`, row("O / H / L / C", `${P(d.o)} / ${P(d.h)} / ${P(d.l)} / ${P(d.c)}`) + row("Αγοραστές / Πωλητές", `${Q(d.buy)} / ${Q(d.sell)}`) + row("Delta · Όγκος", `${d.delta >= 0 ? "+" : "−"}${Q(Math.abs(d.delta))} · ${Q(d.vol)}`) + row("POC κεριού", `${P(d.poc)} (${Q(d.pocVol)})`) + row("Imbalances", `${d.rows.filter(r => r.imb > 0).length} αγοραστών · ${d.rows.filter(r => r.imb < 0).length} πωλητών`) + row("Stacked", d.stacks.length ? d.stacks.map(x => `${x.side > 0 ? "αγοραστών" : "πωλητών"} ${P(x.from)}–${P(x.to)} (${x.n})`).join(" · ") : "κανένα") + row("Επίπεδο", String(h.step).replace(".", ",")) + row("Πότε αλλάζει", "ζωντανά όσο το κερί είναι ανοιχτό· μετά το κλείσιμο μένει σταθερό"));
  return "";
}
function showInfo(html2) { const el = $("ofInfo"); if (!el) return; $("ofInfoB").innerHTML = html2; el.style.display = "block" }
function hideInfo() { const el = $("ofInfo"); if (el) el.style.display = "none"; UI.cross = null; UI.dirty = true }
function pickHit(list, p, dpr) { let best = null; for (const h of list || []) { const dd = Math.hypot(h.x - p.x, h.y - p.y), lim = Math.max(h.r, 14 * dpr); if (dd <= lim && (!best || (h.pri || 1) > (best.pri || 1) || ((h.pri || 1) === (best.pri || 1) && dd < best.dd))) { best = h; best.dd = dd } } return best }
const LAYERS = [["depth", "Βάθος"], ["candles", "Κεριά"], ["bubbles", "Bubbles"], ["vp", "Profile"], ["liq", "Ρευστ."], ["marks", "Σημάνσεις"], ["change", "Προσθ./Απόσ."]];
function controls() {
  for (const [id, key] of [["ofMode", "mode"], ["ofTf", "tf"]]) for (const b of $(id).children) b.classList.toggle("on", b.dataset.v === PREF[key]);
  $("ofLay").innerHTML = LAYERS.map(([k, t]) => `<button data-k="${k}" class="${PREF.L[k] ? "on" : ""}">${t}</button>`).join("") +
    `<span class="sp"></span><label>Bubbles ≥ <select id="ofMin">${[0, 10e3, 50e3, 100e3, 250e3, 1e6].map(v => `<option value="${v}" ${v === PREF.minUsd ? "selected" : ""}>${v ? USD(v) : "όλα"}</option>`).join("")}</select></label>` +
    `<label>Επίπεδο <select id="ofStep">${[0.5, 1, 2, 5, 10].map(v => `<option value="${v}" ${v === PREF.stepMul ? "selected" : ""}>×${String(v).replace(".", ",")}</option>`).join("")}</select></label>` +
    `<label>Βιβλίο <select id="ofSpeed">${["500ms", "100ms"].map(v => `<option ${v === PREF.speed ? "selected" : ""}>${v}</option>`).join("")}</select></label>`;
}
function mount() {
  const host = $("ofBody"); if (!host || host.dataset.m) return; host.dataset.m = "1"; host.innerHTML = html(); controls();
  $("ofMode").onclick = e => { const b = e.target.closest("button"); if (!b) return; PREF.mode = b.dataset.v; savePref(); controls(); UI.dirty = true };
  $("ofTf").onclick = e => { const b = e.target.closest("button"); if (!b) return; PREF.tf = b.dataset.v; savePref(); controls(); UI.dirty = true };
  $("ofLay").onclick = e => { const b = e.target.closest("button"); if (!b) return; PREF.L[b.dataset.k] = PREF.L[b.dataset.k] ? 0 : 1; savePref(); controls(); UI.dirty = true };
  $("ofLay").onchange = e => { if (e.target.id === "ofMin") PREF.minUsd = +e.target.value; if (e.target.id === "ofStep") PREF.stepMul = +e.target.value; if (e.target.id === "ofSpeed") { PREF.speed = e.target.value; if (D.on) { const s = S(); if (s) s.depthLost(Date.now(), "αλλαγή ταχύτητας βιβλίου"); try { D.wsP.onclose = null; D.wsP.close() } catch (x) { } openPub() } } savePref(); UI.dirty = true };
  $("ofFollow").onclick = () => { UI.view.t1 = null; UI.view.pc = null; UI.view.pspan = null; UI.view.span = null; UI.dirty = true };
  $("ofFs").onclick = () => { UI.fs = !UI.fs; document.body.classList.toggle("of-fs", UI.fs); $("ofFs").textContent = UI.fs ? "✕" : "⛶"; setTimeout(() => { UI.dirty = true }, 60) };
  gestures($("ofC")); legend(); $("ofInfoX").onclick = e => { e.stopPropagation(); hideInfo() };
  $("ofC2").addEventListener("click", e => { const c = $("ofC2"), r = c.getBoundingClientRect(), k = c.width / r.width, h = pickHit(UI.hit2, { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }, k); const s = S(); if (h && s) showInfo(detail(h, s)) });
  $("ofNotes").innerHTML = `<p><b>Εκτελεσμένες συναλλαγές</b> (κεριά, bubbles, footprint, CVD, profile): πραγματικές εκτελέσεις από τη ροή aggTrade του Binance Futures, μόνο για το διάστημα που καταγράφηκε σε αυτή τη συσκευή.</p>
  <p><b>Εκκρεμείς εντολές</b> (heatmap): ορατό βάθος βιβλίου. Το Binance δίνει 1.000 επίπεδα ανά πλευρά στην αρχή· πέρα από αυτά το βιβλίο γίνεται γνωστό μόνο όπου αλλάξει κάτι. Η περιοχή εκτός πλήρως γνωστού εύρους εμφανίζεται πιο σκούρα, με διακεκομμένο όριο.</p>
  <p><b>Προσθήκη / απόσυρση</b>: καθαρή μεταβολή ρευστότητας ανά στήλη, αφού αφαιρεθεί ό,τι εκτελέστηκε. Η απόσυρση εντολών <u>δεν</u> αποδεικνύει πρόθεση παραπλάνησης.</p>
  <p><b>Απορρόφηση / εξάντληση</b>: πιθανές ερμηνείες με μετρήσιμα κριτήρια (φαίνονται σε κάθε εύρημα). Δεν είναι σήματα και δεν προβλέπουν.</p>
  <p><b>Ρευστοποιήσεις</b>: το Binance στέλνει το πολύ μία ανά σύμβολο ανά ~1″. Είναι μερικό δείγμα.</p>
  <p><b>Κενά</b>: αποσύνδεση, αλλαγή asset ή σελίδα στο παρασκήνιο αφήνουν κενό, που σημειώνεται στο γράφημα. Δεν συμπληρώνεται με εκτιμήσεις. Χωρίς server, το ιστορικό υπάρχει μόνο όσο είναι ανοιχτή η σελίδα.</p>`;
}
/* --- γεωμετρία --- */
function geom(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), r = c.getBoundingClientRect(), W = Math.max(50, Math.round(r.width * dpr)), H = Math.max(50, Math.round(r.height * dpr));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
  const s = S(), now = Date.now(), v = UI.view, t1 = v.t1 === null ? now : v.t1, old = s ? s.trades.oldest() : null, span = v.span !== null ? v.span : Math.max(3 * 6e4, Math.min(15 * 6e4, old === null ? 0 : (now - old) * 1.15)), t0 = t1 - span, axW = Math.round(58 * dpr), vpW = PREF.L.vp && PREF.mode !== "foot" ? Math.round(Math.min(110, r.width * 0.16) * dpr) : 0, axH = Math.round(18 * dpr), pw = W - axW - vpW, ph = H - axH;
  let pc = v.pc, ps = v.pspan; const step = s && s.step ? s.step : NaN;
  if (s && fin(step)) { const b = s.book.best(), mid = fin(b.bid) && fin(b.ask) ? (b.bid + b.ask) / 2 : (s.trades.n ? s.trades.p[s.trades.idx(s.trades.n - 1)] : NaN); if (pc === null) pc = mid; if (ps === null) ps = step * 160 }
  return { dpr, W, H, span, t0, t1, axW, vpW, axH, pw, ph, pc, ps, step, x: t => (t - t0) / (t1 - t0) * pw, y: p => ph * (0.5 - (p - pc) / ps), pAt: y => pc + (0.5 - y / ph) * ps, tAt: x => t0 + x / pw * (t1 - t0) };
}
/* --- heatmap --- */
/* Σχεδιάζεται στην ανάλυση των ΔΕΔΟΜΕΝΩΝ (1 εικονοστοιχείο ανά στήλη χρόνου × ανά επίπεδο τιμής) σε βοηθητικό καμβά και μεγεθύνεται χωρίς εξομάλυνση:
   καμία παρεμβολή ανάμεσα σε μετρήσεις, και πολύ λιγότερη δουλειά ανά καρέ (σημαντικό σε iPad/iPhone). */
let HC = null;
function drawHeat(ctx, g, s) {
  const H = s.heat, L = lut(), colMs = H.colMs, n = H.n, step = H.step; ctx.fillStyle = "#08090d"; ctx.fillRect(0, 0, g.pw, g.ph); if (!n) return;
  const tFirst = H.t[H.idx(0)], k0 = Math.max(0, Math.floor((g.t0 - tFirst) / colMs)), k1 = Math.min(n - 1, Math.floor((g.t1 - tFirst) / colMs)); if (k1 < k0) return;
  const bLo = OF.binOf(g.pc - g.ps / 2, step), bHi = OF.binOf(g.pc + g.ps / 2, step), nb = bHi - bLo + 1, stride = Math.max(1, Math.ceil((k1 - k0 + 1) / 1400)), nc = Math.floor((k1 - k0) / stride) + 1;
  if (Date.now() - UI.normAt > 1500) {       // κλίμακα έντασης: 97ο εκατοστημόριο των ορατών μη μηδενικών τιμών (δείγμα)
    const smp = [], st2 = Math.max(1, Math.floor((k1 - k0 + 1) / 60)); for (let k = k0; k <= k1; k += st2) { const c = H.col(k); if (!c.ok) continue; for (let b = bLo; b <= bHi; b += 2) { const r = b - c.base; if (r >= 0 && r < H.rows) { const q = c.q[r]; if (q > 0) smp.push(q) } } }
    if (smp.length > 20) { smp.sort((a, b) => a - b); UI.norm = OF.quantile(smp, 0.995) || 1 } UI.normAt = Date.now();
  }
  if (!HC) HC = document.createElement("canvas"); if (HC.width !== nc || HC.height !== nb) { HC.width = nc; HC.height = nb }
  const hx = HC.getContext("2d"), img = hx.createImageData(nc, nb), px = img.data, norm = UI.norm, lg = Math.log(1 + 8);
  for (let ci = 0; ci < nc; ci++) {
    const c = H.col(k0 + ci * stride);
    for (let bi = 0; bi < nb; bi++) {
      const b = bHi - bi, o = (bi * nc + ci) * 4; px[o + 3] = 255;
      if (!c.ok) { px[o] = 20; px[o + 1] = 16; px[o + 2] = 12; continue }                                   // ΚΕΝΟ καταγραφής: ξεχωριστό ουδέτερο χρώμα, ποτέ χρώμα δεδομένων
      const r = b - c.base; if (r < 0 || r >= H.rows) { px[o] = 8; px[o + 1] = 9; px[o + 2] = 13; continue }   // εκτός παραθύρου καταγραφής
      const q = c.q[r], t = q > 0 ? Math.min(1, Math.sqrt(q / norm)) : 0, i = (t * 255) | 0, p = b * step, known = p >= c.klo && p <= c.khi, d = known ? 1 : 0.42;   // εκτός πλήρως γνωστού εύρους: σκούρο
      px[o] = L[i * 4] * d; px[o + 1] = L[i * 4 + 1] * d; px[o + 2] = L[i * 4 + 2] * d;
    }
  }
  hx.putImageData(img, 0, 0); ctx.imageSmoothingEnabled = false;
  const x0 = g.x(tFirst + k0 * colMs), x1 = g.x(tFirst + (k0 + nc * stride) * colMs), y0 = g.y((bHi + 1) * step), y1 = g.y(bLo * step);
  ctx.drawImage(HC, x0, y0, x1 - x0, y1 - y0); ctx.imageSmoothingEnabled = true;
  // όριο πλήρως γνωστού εύρους του βιβλίου (τελευταία στήλη): διακεκομμένη γραμμή με ετικέτα
  const last = H.col(n - 1); if (last.ok && fin(last.klo)) { ctx.strokeStyle = "rgba(255,255,255,.28)"; ctx.setLineDash([2 * g.dpr, 5 * g.dpr]); ctx.lineWidth = g.dpr; ctx.font = `${9.5 * g.dpr}px system-ui`; ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.textBaseline = "bottom"; for (const [p, lab] of [[last.khi, "πέρα από εδώ: μερική γνώση βιβλίου"], [last.klo, "πέρα από εδώ: μερική γνώση βιβλίου"]]) { const y = g.y(p); if (y > 12 * g.dpr && y < g.ph - 4) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(g.pw, y); ctx.stroke(); ctx.fillText(lab, 6 * g.dpr, p === last.khi ? y - 2 * g.dpr : y + 12 * g.dpr) } } ctx.setLineDash([]) }
}
function drawChange(ctx, g, s) {      // καθαρή προσθήκη (+) / απόσυρση (−) ανά στήλη, μείον εκτελέσεις — μόνο οι μεγάλες
  const H = s.heat, n = H.n; if (n < 2) return; const tFirst = H.t[H.idx(0)], k0 = Math.max(1, Math.floor((g.t0 - tFirst) / H.colMs)), k1 = Math.min(n - 1, Math.ceil((g.t1 - tFirst) / H.colMs)), thr = UI.norm * 0.35, w = Math.max(2, g.pw * H.colMs / (g.t1 - g.t0)), hgt = Math.max(2, g.ph * H.step / g.ps);
  if (k1 - k0 > 500) return;
  for (let k = k0; k <= k1; k++) { const ch = H.change(k, s.trades); if (!ch) continue; const x = g.x(H.t[H.idx(k)]); for (const c of ch) { if (Math.abs(c.adj) < thr) continue; const y = g.y(c.p + H.step); if (y < -hgt || y > g.ph) continue; ctx.fillStyle = c.adj > 0 ? "rgba(120,255,190,.55)" : "rgba(255,120,120,.6)"; ctx.fillRect(x, y, w, hgt) } }
}
/* --- σταδιακές συγκεντρώσεις: ό,τι έχει κλείσει υπολογίζεται ΜΙΑ φορά· σε κάθε καρέ ξαναϋπολογίζεται μόνο το τρέχον (ανοιχτό) κομμάτι --- */
const AG = { ses: null, base: null, cand: new Map(), bub: new Map(), prof: new Map() };
// «κλειστό» θεωρείται ό,τι είναι παλαιότερο από 3″: μια συναλλαγή φτάνει με μικρή καθυστέρηση και δεν πρέπει να χαθεί από κομμάτι που έκλεισε νωρίς
const settled = () => Date.now() - 3000;
function ag(s) { if (AG.ses !== s) { AG.ses = s; AG.base = null; AG.cand.clear(); AG.bub.clear(); AG.prof.clear() } return AG }
/* βάση 2″: delta, όγκος, τελευταία τιμή ανά 2″ από την έναρξη καταγραφής */
function base2(s) {
  const A = ag(s), B = 2000, old = s.trades.oldest(); if (old === null) return null; if (!A.base) { const t0 = Math.floor(old / B) * B; A.base = { t0, done: t0, d: [], v: [], c: [] } }
  const b = A.base, end = Math.max(b.done, Math.floor(settled() / B) * B); if (end > b.done) { const r = OF.cvd(s.trades, b.done, end, B); for (let i = 0; i < r.n; i++) { b.d.push(r.delta[i]); b.v.push(r.vol[i]); b.c.push(r.close[i]) } b.done = end }
  b.tail = OF.cvd(s.trades, end, Math.floor(Date.now() / B) * B + B, B); return b;
}
/* σειρά CVD/delta με κάδο bucket (πολλαπλάσιο των 2″), ίδια μορφή με το OF.cvd */
function cvdSeries(s, bucket) {
  const b = base2(s); if (!b) return null; const m = bucket / 2000, tA = Math.floor(b.t0 / bucket) * bucket, off = (b.t0 - tA) / 2000, nd = b.d.length, tot = nd + b.tail.n, n = Math.ceil((off + tot) / m), d = new Float64Array(n), v = new Float64Array(n), c = new Float64Array(n).fill(NaN), cv = new Float64Array(n);
  for (let i = 0; i < tot; i++) { const k = Math.floor((off + i) / m), dd = i < nd ? b.d[i] : b.tail.delta[i - nd], vv = i < nd ? b.v[i] : b.tail.vol[i - nd], cc = i < nd ? b.c[i] : b.tail.close[i - nd]; d[k] += dd; v[k] += vv; if (fin(cc)) c[k] = cc }
  let acc = 0; for (let k = 0; k < n; k++) { acc += d[k]; cv[k] = acc } return { t0: tA, bucketMs: bucket, n, delta: d, vol: v, cvd: cv, close: c };
}
/* κεριά/footprint ανά (tf, βήμα): τα κλειστά κρατιούνται, το ανοιχτό ξαναϋπολογίζεται */
function candlesInc(s, tf, step) {
  const A = ag(s), key = tf + "|" + step, old = s.trades.oldest(); if (old === null) return []; let c = A.cand.get(key); if (!c) { c = { done: Math.floor(old / tf) * tf, list: [] }; A.cand.set(key, c); if (A.cand.size > 8) A.cand.delete(A.cand.keys().next().value) }
  const end = Math.max(c.done, Math.floor(settled() / tf) * tf); if (end > c.done) { for (const x of OF.footprint(s.trades, c.done, tf, step, end)) c.list.push(x); c.done = end; const lim = Math.ceil(2.2 * 36e5 / tf); if (c.list.length > lim) c.list.splice(0, c.list.length - lim) }
  return c.list.concat(OF.footprint(s.trades, end, tf, step, Infinity));
}
/* bubbles για μεγάλους κάδους χρόνου (≥3″): τα κλειστά κρατιούνται */
function bubblesInc(s, t0, t1, bucket, step, minUsd) {
  if (bucket < 3000) return OF.bubbles(s.trades, t0, t1, bucket, step, minUsd);
  const A = ag(s), key = bucket + "|" + step, old = s.trades.oldest(); if (old === null) return []; let c = A.bub.get(key); if (!c) { c = { done: Math.floor(old / bucket) * bucket, list: [] }; A.bub.set(key, c); if (A.bub.size > 4) A.bub.delete(A.bub.keys().next().value) }
  const end = Math.max(c.done, Math.floor(settled() / bucket) * bucket); if (end > c.done) { for (const x of OF.bubbles(s.trades, c.done, end, bucket, step, 0)) c.list.push(x); c.done = end; const cut = Date.now() - 2.2 * 36e5; let k = 0; while (k < c.list.length && c.list[k].t < cut) k++; if (k) c.list.splice(0, k) }
  const out = []; for (const b of c.list) if (b.t >= t0 && b.t <= t1 && b.usd >= minUsd) out.push(b); for (const b of OF.bubbles(s.trades, end, Infinity, bucket, step, minUsd)) if (b.t >= t0 && b.t <= t1) out.push(b); return out;
}
/* profile όλης της καταγραφής ανά βήμα: σταδιακή άθροιση· POC/VAH/VAL με τον ίδιο κανόνα της μηχανής (OF.profile) */
function profileInc(s, step) {
  const A = ag(s), old = s.trades.oldest(); if (old === null) return null; let c = A.prof.get(step); if (!c) { c = { done: old, m: new Map() }; A.prof.set(step, c); if (A.prof.size > 3) A.prof.delete(A.prof.keys().next().value) }
  const end = Math.max(c.done, Math.floor(settled() / 2000) * 2000), addTo = (m, a, b) => s.trades.each(a, b, (t, p, q, sd) => { const k = OF.binOf(p, step); let L = m.get(k); if (!L) { L = [0, 0]; m.set(k, L) } if (sd > 0) L[1] += q; else L[0] += q });
  if (end > c.done) { addTo(c.m, c.done, end); c.done = end } const m = new Map(); for (const [k, L] of c.m) m.set(k, [L[0], L[1]]); addTo(m, end, Infinity); if (!m.size) return null;
  const rows = [...m.entries()].sort((x, y) => x[0] - y[0]).map(([b, L]) => ({ b, p: +(b * step).toPrecision(12), sell: L[0], buy: L[1], vol: L[0] + L[1] })), tot = rows.reduce((a, r) => a + r.vol, 0); let pi = 0; for (let i = 1; i < rows.length; i++) if (rows[i].vol > rows[pi].vol) pi = i;
  let lo = pi, hi = pi, acc = rows[pi].vol; const target = tot * 0.7; while (acc < target && (lo > 0 || hi < rows.length - 1)) { const up = hi < rows.length - 1 ? rows[hi + 1].vol : -1, dn = lo > 0 ? rows[lo - 1].vol : -1; if (up >= dn) { hi++; acc += rows[hi].vol } else { lo--; acc += rows[lo].vol } }
  return { rows, total: tot, poc: rows[pi].p, vah: +(rows[hi].p + step).toPrecision(12), val: rows[lo].p, vaVol: acc, step, t0: old };
}
/* --- κεριά, bubbles, profile, ρευστοποιήσεις, σημάνσεις --- */
function candles(s, g, tf) { return candlesInc(s, tf, s.step * PREF.stepMul * (tf >= 9e5 ? 5 : tf >= 3e5 ? 2 : 1)).filter(c => c.t + tf >= g.t0 && c.t <= g.t1) }
function drawCandles(ctx, g, C, tf, alpha) {
  // πάνω από το heatmap: γεμάτο σώμα με σκούρο περίγραμμα, ώστε τα κεριά να διαβάζονται καθαρά σε κάθε φόντο
  const w = Math.max(2 * g.dpr, g.pw * tf / (g.t1 - g.t0) * 0.62), up = css("--mint") || "#2ff5c0", dn = css("--coral") || "#ff5b6e"; ctx.globalAlpha = alpha; ctx.lineJoin = "round";
  for (const c of C) { const x = g.x(c.t + tf / 2), col = c.c >= c.o ? up : dn, y0 = g.y(Math.max(c.o, c.c)), y1 = g.y(Math.min(c.o, c.c)), h = Math.max(1.5 * g.dpr, y1 - y0);
    ctx.strokeStyle = "rgba(2,4,8,.9)"; ctx.lineWidth = 3.4 * g.dpr; ctx.beginPath(); ctx.moveTo(x, g.y(c.h)); ctx.lineTo(x, g.y(c.l)); ctx.stroke(); ctx.strokeRect(x - w / 2, y0, w, h);
    ctx.strokeStyle = col; ctx.lineWidth = 1.4 * g.dpr; ctx.beginPath(); ctx.moveTo(x, g.y(c.h)); ctx.lineTo(x, g.y(c.l)); ctx.stroke(); ctx.fillStyle = col; ctx.fillRect(x - w / 2, y0, w, h) }
  ctx.globalAlpha = 1;
}
function drawBubbles(ctx, g, s) {
  const span = g.t1 - g.t0, bucket = span <= 10 * 6e4 ? 1000 : span <= 40 * 6e4 ? 3000 : 10000, B = bubblesInc(s, g.t0, g.t1, bucket, s.step, PREF.minUsd); if (!B.length) return;
  const srt = B.map(b => b.usd).sort((a, b) => a - b), ref = Math.max(OF.quantile(srt, 0.995), 1), top = B.length > 900 ? OF.quantile(srt, 1 - 900 / B.length) : 0, up = rgbOf("--mint"), dn = rgbOf("--coral");
  for (const b of B) { if (b.usd < top) continue; const r = Math.max(1.5 * g.dpr, Math.sqrt(b.usd / ref) * 13 * g.dpr), x = g.x(b.t), y = g.y(b.p); if (y < -r || y > g.ph + r) continue; const c = b.side > 0 ? up : dn; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},.16)`; ctx.fill(); ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},.9)`; ctx.lineWidth = g.dpr; ctx.stroke(); if (r > 3.5 * g.dpr) UI.hit.push({ x, y, r, kind: "bubble", d: b, bucket }) }
}
function drawProfile(ctx, g, s) {
  const Pf = profileInc(s, s.step * PREF.stepMul); if (!Pf) return null;
  const x0 = g.pw, mx = Math.max(...Pf.rows.map(r => r.vol)), hgt = Math.max(1, g.ph * Pf.step / g.ps), up = rgbOf("--mint"), dn = rgbOf("--coral");
  ctx.fillStyle = "rgba(6,8,14,.82)"; ctx.fillRect(x0, 0, g.vpW, g.ph);
  for (const r of Pf.rows) { const y = g.y(r.p + Pf.step); if (y < -hgt || y > g.ph) continue; const w = r.vol / mx * (g.vpW - 4), wb = w * (r.buy / (r.vol || 1)); ctx.fillStyle = `rgba(${up[0]},${up[1]},${up[2]},${r.p >= Pf.val && r.p < Pf.vah ? .8 : .35})`; ctx.fillRect(x0 + 2, y, wb, Math.max(1, hgt - 1)); ctx.fillStyle = `rgba(${dn[0]},${dn[1]},${dn[2]},${r.p >= Pf.val && r.p < Pf.vah ? .8 : .35})`; ctx.fillRect(x0 + 2 + wb, y, w - wb, Math.max(1, hgt - 1)) }
  // γραμμές VAH / POC / VAL· οι ετικέτες (με την τιμή τους) απωθούνται μεταξύ τους ώστε να μην επικαλύπτονται ποτέ, και δείχνουν με γραμμή-οδηγό τη δική τους στάθμη
  const fs = 10.5 * g.dpr, gap = fs + 5 * g.dpr, items = [["VAH", Pf.vah, "#cfe6ff"], ["POC", Pf.poc + Pf.step / 2, "#ffe9a8"], ["VAL", Pf.val, "#cfe6ff"]].map(([lab, p, col]) => ({ lab, p, col, y: g.y(p) })).filter(o => o.y >= 0 && o.y <= g.ph).sort((a, b) => a.y - b.y);
  for (const o of items) { ctx.strokeStyle = o.col; ctx.globalAlpha = .7; ctx.setLineDash([5 * g.dpr, 4 * g.dpr]); ctx.lineWidth = g.dpr; ctx.beginPath(); ctx.moveTo(0, o.y); ctx.lineTo(g.pw + g.vpW, o.y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; o.ly = o.y }
  for (let k = 0; k < 4; k++) { for (let i = 1; i < items.length; i++) { const d = items[i].ly - items[i - 1].ly; if (d < gap) { const m = (gap - d) / 2; items[i - 1].ly -= m; items[i].ly += m } } for (const o of items) o.ly = Math.max(gap / 2 + 2, Math.min(g.ph - gap / 2 - 2, o.ly)) }
  for (let i = 1; i < items.length; i++) if (items[i].ly - items[i - 1].ly < gap) items[i].ly = items[i - 1].ly + gap;
  ctx.font = `600 ${fs}px system-ui`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  for (const o of items) { const txt = `${o.lab} ${P(o.lab === "POC" ? Pf.poc : o.p)}`, w = ctx.measureText(txt).width + 10 * g.dpr, x = 6 * g.dpr; if (Math.abs(o.ly - o.y) > 1) { ctx.strokeStyle = o.col; ctx.globalAlpha = .6; ctx.lineWidth = g.dpr; ctx.beginPath(); ctx.moveTo(x + w, o.ly); ctx.lineTo(x + w + 10 * g.dpr, o.y); ctx.stroke(); ctx.globalAlpha = 1 }
    ctx.fillStyle = "rgba(6,8,14,.88)"; ctx.fillRect(x, o.ly - gap / 2 + 1, w, gap - 2); ctx.strokeStyle = o.col; ctx.lineWidth = g.dpr; ctx.strokeRect(x, o.ly - gap / 2 + 1, w, gap - 2); ctx.fillStyle = o.col; ctx.fillText(txt, x + 5 * g.dpr, o.ly + g.dpr); UI.hit.push({ x: x + w / 2, y: o.ly, r: Math.max(w / 2, gap), kind: "vp", d: { lab: o.lab, p: o.lab === "POC" ? Pf.poc : o.p, Pf } }) }
  return Pf;
}
function drawLiqs(ctx, g, s) { const L = s.liqs.list; if (!L.length) return; const srt = L.map(x => x.usd).sort((a, b) => a - b), ref = Math.max(OF.quantile(srt, 0.95), 1); for (const l of L) { if (l.t < g.t0 || l.t > g.t1) continue; const x = g.x(l.t), y = g.y(l.p), r = Math.max(4, Math.min(12, Math.sqrt(l.usd / ref) * 8)) * g.dpr; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fillStyle = l.side < 0 ? "rgba(255,90,110,.92)" : "rgba(60,240,190,.92)"; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = g.dpr; ctx.stroke(); UI.hit.push({ x, y, r: r + 3 * g.dpr, kind: "liq", d: l, pri: 2 }) } }
function marks(s) { const now = Date.now(); if (UI.marks && now - UI.marksAt < 5000 && UI.marks.sym === s.sym) return UI.marks; const t0 = s.trades.oldest(); UI.marksAt = now; if (t0 === null) return UI.marks = { sym: s.sym, list: [], windows: 0, opt: null }; const r = OF.absorptionExhaustion(s.trades, Math.ceil(t0 / 15000) * 15000, now); r.sym = s.sym; return UI.marks = r }
function drawMarks(ctx, g, s) { const M = marks(s); ctx.font = `700 ${10 * g.dpr}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; for (const m of M.list) { const t = m.t + 7500; if (t < g.t0 || t > g.t1) continue; const x = g.x(t), p = m.kind === "absorption" ? (m.side > 0 ? m.hi : m.lo) : m.price, y = g.y(p) + (m.side > 0 ? -13 : 13) * g.dpr, r = 8.5 * g.dpr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = m.kind === "absorption" ? "rgba(255,200,90,.97)" : "rgba(200,170,255,.97)"; ctx.fill(); ctx.strokeStyle = "rgba(2,4,8,.9)"; ctx.lineWidth = 1.5 * g.dpr; ctx.stroke(); ctx.fillStyle = "#101018"; ctx.fillText(m.kind === "absorption" ? "Α" : "Ε", x, y + g.dpr); UI.hit.push({ x, y, r: r + 4 * g.dpr, kind: m.kind, d: m, p, pri: 3 }) } ctx.textAlign = "left" }
function drawGaps(ctx, g, s) { const now = Date.now(); ctx.font = `${10 * g.dpr}px system-ui`; ctx.textBaseline = "top"; for (const gp of s.gaps) { if (gp.kind === "trades") continue; const a = Math.max(gp.from, g.t0), b = Math.min(gp.to === null ? now : gp.to, g.t1); if (b <= a) continue; const x0 = g.x(a), x1 = Math.max(x0 + 2, g.x(b)); ctx.fillStyle = "rgba(255,180,80,.10)"; ctx.fillRect(x0, 0, x1 - x0, g.ph); ctx.strokeStyle = "rgba(255,180,80,.7)"; ctx.lineWidth = g.dpr; ctx.setLineDash([3 * g.dpr, 3 * g.dpr]); ctx.strokeRect(x0, 0, x1 - x0, g.ph); ctx.setLineDash([]); if (x1 - x0 > 26 * g.dpr) { ctx.fillStyle = "rgba(255,200,120,.95)"; ctx.fillText("κενό", x0 + 3 * g.dpr, 3 * g.dpr) } } }
function axes(ctx, g, s) {
  ctx.fillStyle = "rgba(6,8,14,.9)"; ctx.fillRect(g.pw + g.vpW, 0, g.axW, g.H); ctx.fillRect(0, g.ph, g.W, g.axH); ctx.font = `${10.5 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.fillStyle = "#9fb2c8"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  const stp = OF.nice(g.ps / 7); for (let p = Math.ceil((g.pc - g.ps / 2) / stp) * stp; p < g.pc + g.ps / 2; p += stp) { const y = g.y(p); ctx.fillText(P(p), g.pw + g.vpW + 4 * g.dpr, y); ctx.fillStyle = "rgba(255,255,255,.05)"; ctx.fillRect(0, y, g.pw, 1); ctx.fillStyle = "#9fb2c8" }
  const span = g.t1 - g.t0, ts = [1e4, 3e4, 6e4, 12e4, 3e5, 6e5, 9e5, 18e5].find(x => span / x <= 7) || 36e5; ctx.textAlign = "center"; for (let t = Math.ceil(g.t0 / ts) * ts; t < g.t1; t += ts) ctx.fillText(ts < 6e4 ? hms(t) : hm(t), g.x(t), g.ph + g.axH / 2);
  const b = s.book.best(), last = s.trades.n ? s.trades.p[s.trades.idx(s.trades.n - 1)] : NaN; if (fin(last)) { const y = g.y(last); if (y > 0 && y < g.ph) { ctx.strokeStyle = "rgba(2,4,8,.85)"; ctx.lineWidth = 3 * g.dpr; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(g.pw, y); ctx.stroke(); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.2 * g.dpr; ctx.setLineDash([2 * g.dpr, 3 * g.dpr]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(g.pw, y); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = css("--vi2") || "#7defff"; ctx.fillRect(g.pw + g.vpW, y - 9 * g.dpr, g.axW, 18 * g.dpr); ctx.font = `700 ${11 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.fillStyle = "#06101a"; ctx.textAlign = "left"; ctx.fillText(P(last), g.pw + g.vpW + 4 * g.dpr, y) } } ctx.textAlign = "left";
}
/* --- footprint --- */
function drawFoot(ctx, g, s) {
  /* Αναγνωσιμότητα πρώτα: λίγα, φαρδιά κεριά· μεγάλα ψηφία με σκούρο περίγραμμα· το χρώμα του κελιού είναι διακριτικό για να μη «πνίγει» τους αριθμούς.
     Κάθε κελί: πωλητές (bid) × αγοραστές (ask). Έντονο χρωματιστό ψηφίο = imbalance 3:1 (διαγώνια). Κίτρινο πλαίσιο = POC του κεριού. Κάθετη λωρίδα στο πλάι = stacked imbalance. */
  const tf = TFMS[PREF.tf], step = s.step * PREF.stepMul * (tf >= 9e5 ? 5 : tf >= 3e5 ? 2 : 1), narrow = g.W / g.dpr < 520, cellW = (narrow ? 104 : 124) * g.dpr, maxC = Math.max(2, Math.floor(g.pw / cellW)), t1 = UI.view.t1 === null ? Date.now() : UI.view.t1, tEnd = Math.floor(t1 / tf) * tf + tf, tStart = tEnd - maxC * tf;
  const C = candlesInc(s, tf, step).filter(c => c.t >= tStart && c.t < tEnd); ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, g.pw, g.ph); if (!C.length) return { C, step };
  const footH = 44 * g.dpr, rowH = (narrow ? 21 : 22) * g.dpr, fs = (narrow ? 12.5 : 13) * g.dpr, last = C[C.length - 1].c, pc = UI.view.pc === null ? last : UI.view.pc, bC = OF.binOf(pc, step), yOf = b => (g.ph - footH) / 2 - (b - bC + 0.5) * rowH, mxV = Math.max(...C.flatMap(c => c.rows.map(r => Math.max(r.buy, r.sell))), 1e-9), up = rgbOf("--mint"), dn = rgbOf("--coral"), colW = g.pw / maxC, font = b => `${b ? "800" : "600"} ${fs}px ui-monospace,Menlo,monospace`;
  const num = (txt, x, y, align, col, bold) => { ctx.font = font(bold); ctx.textAlign = align; ctx.lineWidth = 3 * g.dpr; ctx.strokeStyle = "rgba(3,5,10,.92)"; ctx.strokeText(txt, x, y); ctx.fillStyle = col; ctx.fillText(txt, x, y) };
  ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.save(); ctx.beginPath(); ctx.rect(0, 0, g.pw, g.ph - footH); ctx.clip();
  for (const c of C) { const x0 = (c.t - tStart) / tf * colW + 2 * g.dpr, w = colW - 6 * g.dpr, mid = x0 + w / 2;
    for (const r of c.rows) { const y = yOf(r.b); if (y < -rowH || y > g.ph) continue; const d = r.buy - r.sell, a = 0.08 + 0.34 * Math.max(r.buy, r.sell) / mxV, col = d >= 0 ? up : dn; ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a})`; ctx.fillRect(x0, y + 1, w, rowH - 2);
      if (r.p === c.poc) { ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 1.6 * g.dpr; ctx.strokeRect(x0 + 1, y + 1.5, w - 2, rowH - 3) }
      num(Q(r.sell), mid - 7 * g.dpr, y + rowH / 2, "right", r.imb < 0 ? "#ff7f90" : "#e4ecf5", r.imb < 0); num(Q(r.buy), mid + 7 * g.dpr, y + rowH / 2, "left", r.imb > 0 ? "#5dffbd" : "#e4ecf5", r.imb > 0);
      ctx.font = font(false); ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.textAlign = "center"; ctx.fillText("×", mid, y + rowH / 2) }
    for (const st of c.stacks) { const yA = yOf(OF.binOf(st.to + step * 0.01, step)), yB = yOf(OF.binOf(st.from + step * 0.01, step)) + rowH; ctx.fillStyle = st.side > 0 ? "#5dffbd" : "#ff7f90"; ctx.fillRect(st.side > 0 ? x0 + w - 4 * g.dpr : x0, yA, 4 * g.dpr, yB - yA) } }
  ctx.restore();
  // υποσέλιδο κάθε κεριού σε τρεις χωριστές γραμμές (ώρα · Delta · Όγκος): δεν ακουμπά ποτέ τους αριθμούς των επιπέδων ούτε τα διπλανά κεριά
  for (const c of C) { const x0 = (c.t - tStart) / tf * colW + 2 * g.dpr, w = colW - 6 * g.dpr, mid = x0 + w / 2, fy = g.ph - footH; ctx.fillStyle = "rgba(10,13,22,.98)"; ctx.fillRect(x0, fy, w, footH); ctx.strokeStyle = "rgba(255,255,255,.1)"; ctx.lineWidth = g.dpr; ctx.strokeRect(x0, fy, w, footH); ctx.textAlign = "center"; ctx.font = `600 ${10.5 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.fillStyle = "#9fb2c8"; ctx.fillText(hm(c.t), mid, fy + 8 * g.dpr); ctx.font = `700 ${11.5 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.fillStyle = c.delta >= 0 ? "#5dffbd" : "#ff7f90"; ctx.fillText("Δ " + (c.delta >= 0 ? "+" : "−") + Q(Math.abs(c.delta)), mid, fy + 22 * g.dpr); ctx.fillStyle = "#e4ecf5"; ctx.font = `600 ${11 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.fillText("V " + Q(c.vol), mid, fy + 35 * g.dpr); UI.hit.push({ x: mid, y: fy + footH / 2, r: Math.max(w / 2, footH / 2), kind: "candle", d: c, tf, step }) }
  // άξονας τιμών: μία ετικέτα ανά επίπεδο (ή ανά 2 αν δεν χωρά), με επισήμανση της τελευταίας τιμής
  ctx.fillStyle = "rgba(6,8,14,.96)"; ctx.fillRect(g.pw, 0, g.W - g.pw, g.H); ctx.textAlign = "left"; ctx.font = `${11 * g.dpr}px ui-monospace,Menlo,monospace`; const bL = OF.binOf(last, step);
  for (let b = bC - 60; b <= bC + 60; b++) { const y = yOf(b) + rowH / 2; if (y < 8 * g.dpr || y > g.ph - footH - 6 * g.dpr) continue; if (b === bL) { ctx.fillStyle = css("--vi2") || "#7defff"; ctx.fillRect(g.pw, y - rowH / 2 + 1, g.W - g.pw, rowH - 2); ctx.fillStyle = "#06101a" } else ctx.fillStyle = "#9fb2c8"; ctx.fillText(P(b * step), g.pw + 5 * g.dpr, y) }
  UI.foot = { rowH, bC, step, yOf }; return { C, step };
}
/* --- CVD / delta --- */
function drawCvd(s, g0) {
  const c = $("ofC2"); if (!c) return; const g = geom(c), ctx = c.getContext("2d"); ctx.clearRect(0, 0, g.W, g.H); ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, g.W, g.H);
  const start = s.trades.oldest(); $("ofCvdFrom").textContent = start === null ? "περιμένει συναλλαγές" : `σωρευτικό από ${hms(start)} (έναρξη καταγραφής σε αυτή τη συσκευή)`; if (start === null) return;
  const pw = g0.pw * (g.W / g0.W), span = g0.t1 - g0.t0, bucket = span <= 10 * 6e4 ? 2000 : span <= 40 * 6e4 ? 10000 : 30000, all = cvdSeries(s, bucket), tA = all.t0, X = t => (t - g0.t0) / span * pw, H = g.H - 16 * g.dpr;
  let lo = Infinity, hi = -Infinity, md = 0, i0 = Math.max(0, Math.floor((g0.t0 - tA) / bucket)), i1 = Math.min(all.n - 1, Math.ceil((g0.t1 - tA) / bucket)); for (let i = i0; i <= i1; i++) { if (all.cvd[i] < lo) lo = all.cvd[i]; if (all.cvd[i] > hi) hi = all.cvd[i]; if (Math.abs(all.delta[i]) > md) md = Math.abs(all.delta[i]) } if (!fin(lo)) return; if (hi - lo < 1e-9) { hi += 1; lo -= 1 }
  const up = rgbOf("--mint"), dn = rgbOf("--coral"), bw = Math.max(1, pw * bucket / span - 1);
  for (let i = i0; i <= i1; i++) { const d = all.delta[i]; if (!d) continue; const h = Math.abs(d) / md * H * 0.42, x = X(tA + i * bucket); ctx.fillStyle = d > 0 ? `rgba(${up[0]},${up[1]},${up[2]},.5)` : `rgba(${dn[0]},${dn[1]},${dn[2]},.5)`; ctx.fillRect(x, d > 0 ? H / 2 - h : H / 2, bw, h) }
  ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(pw, H / 2); ctx.stroke();
  ctx.strokeStyle = css("--vi2") || "#7defff"; ctx.lineWidth = 1.6 * g.dpr; ctx.beginPath(); let st = false; for (let i = i0; i <= i1; i++) { const x = X(tA + (i + 1) * bucket), y = H - 4 - (all.cvd[i] - lo) / (hi - lo) * (H - 8); if (st) ctx.lineTo(x, y); else { ctx.moveTo(x, y); st = true } } ctx.stroke();
  // κενά και αποκλίσεις
  for (const gp of s.gaps) { if (gp.kind === "trades") continue; const a = Math.max(gp.from, g0.t0), b = Math.min(gp.to === null ? Date.now() : gp.to, g0.t1); if (b > a) { ctx.fillStyle = "rgba(255,180,80,.12)"; ctx.fillRect(X(a), 0, Math.max(2, X(b) - X(a)), H) } }
  if (PREF.L.marks) { const dv = OF.divergences(all, 4, 0.02); ctx.font = `700 ${10 * g.dpr}px system-ui`; ctx.textAlign = "center"; for (const d of dv) { if (d.t < g0.t0 || d.t > g0.t1) continue; const i = Math.round((d.t - tA) / bucket), x = X(d.t + bucket), y = H - 4 - (all.cvd[i] - lo) / (hi - lo) * (H - 8); ctx.fillStyle = d.kind === "bear" ? "#ff8f9c" : "#7dffc8"; const yy = Math.max(10 * g.dpr, Math.min(H - 8 * g.dpr, y + (d.kind === "bear" ? -10 : 12) * g.dpr)); ctx.fillText(d.kind === "bear" ? "▼ απόκλιση" : "▲ απόκλιση", x, yy); UI.hit2.push({ x, y: yy, r: 34 * g.dpr, kind: "div", d, bucket }) } ctx.textAlign = "left" }
  ctx.fillStyle = "#9fb2c8"; ctx.font = `${10.5 * g.dpr}px ui-monospace,Menlo,monospace`; ctx.textBaseline = "middle"; ctx.fillText("CVD " + (all.cvd[i1] >= 0 ? "+" : "") + Q(all.cvd[i1]), pw + 4 * g.dpr, 10 * g.dpr); ctx.fillText("Δ max " + Q(md), pw + 4 * g.dpr, H - 8 * g.dpr);
}
/* --- κύρια σχεδίαση --- */
function render() {
  const s = S(), c = $("ofC"); if (!c || !$("p-of").classList.contains("on")) return; const g = geom(c), ctx = c.getContext("2d"); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, g.W, g.H);
  status(s); UI.hit = []; UI.hit2 = [];
  if (!s || !s.step || !s.heat || !fin(g.pc)) { ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, g.W, g.H); ctx.fillStyle = "#9fb2c8"; ctx.font = `${13 * g.dpr}px system-ui`; ctx.textAlign = "center"; ctx.fillText(D.on ? "Σύνδεση με τις ροές Binance…" : "Η καταγραφή δεν έχει ξεκινήσει", g.W / 2, g.H / 2); ctx.textAlign = "left"; return }
  if (PREF.mode === "foot") { drawFoot(ctx, g, s); drawCvd(s, g); side(s, null); return }
  if (PREF.L.depth) drawHeat(ctx, g, s); else { ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, g.pw, g.ph) }
  if (PREF.L.change) drawChange(ctx, g, s);
  drawGaps(ctx, g, s);
  if (PREF.L.candles) drawCandles(ctx, g, candles(s, g, TFMS[PREF.tf]), TFMS[PREF.tf], PREF.L.depth ? .9 : 1);
  if (PREF.L.bubbles) drawBubbles(ctx, g, s);
  if (PREF.L.liq) drawLiqs(ctx, g, s);
  if (PREF.L.marks) drawMarks(ctx, g, s);
  const Pf = PREF.L.vp ? drawProfile(ctx, g, s) : null; axes(ctx, g, s);
  if (UI.cross) crossDraw(ctx, g, s);
  drawCvd(s, g); side(s, Pf);
}
function crossDraw(ctx, g, s) {
  const { x, y } = UI.cross; if (x > g.pw || y > g.ph) return; ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = g.dpr; ctx.setLineDash([4 * g.dpr, 4 * g.dpr]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, g.ph); ctx.moveTo(0, y); ctx.lineTo(g.pw, y); ctx.stroke(); ctx.setLineDash([]);
  const t = g.tAt(x), p = g.pAt(y), H = s.heat, k = H.n ? Math.floor((t - H.t[H.idx(0)]) / H.colMs) : -1, q = k >= 0 && k < H.n ? H.at(k, OF.binOf(p, H.step)) : NaN, hit = null;
  if (UI.crossNew) { UI.crossNew = false; showInfo(`<b class="t">Σημείο γραφήματος</b><table><tr><td>Ώρα</td><td>${hms(t)}</td></tr><tr><td>Τιμή</td><td>${P(p)}</td></tr><tr><td>Βάθος στο επίπεδο εκείνη τη στιγμή</td><td>${fin(q) ? Q(q) + " (" + USD(q * p) + ")" : "άγνωστο (κενό ή εκτός καταγραφής)"}</td></tr></table>`) }
}
function status(s) {
  const el = $("ofSt"); if (!el) return; let k = "off", t = "Εκτός"; if (D.on && s) { const b = s.book.state; if (D.stP !== "live" || D.stM !== "live") { k = "st"; t = "Σύνδεση…" } else if (b === "live") { k = "live"; t = "LIVE" } else { k = "st"; t = "Συγχρονισμός βιβλίου" } }
  const P2 = window.TGNET && TGNET.pause(); if (P2) { k = "st"; t = "Αναμονή ορίου Binance" } el.className = "ofst " + k; el.lastChild.textContent = t;
}
function side(s, Pf) {
  const now = Date.now(), cov = s.coverage(now), M = marks(s), b = s.book, k = b.known, gaps = s.gaps.filter(g => g.kind !== "trades");
  $("ofCov").innerHTML = `Καταγραφή από <b>${cov.oldestTrade ? hms(cov.oldestTrade) : "—"}</b> · διάρκεια ${cov.oldestTrade ? Math.round((now - cov.oldestTrade) / 6e4) + "′" : "—"} · κενά: <b>${cov.gapN}</b>${cov.gapMs ? " (" + Math.round(cov.gapMs / 1000) + "″)" : ""}${s.trades.missing ? ` · χαμένες συναλλαγές: <b>${s.trades.missing}</b>` : ""} · βιβλίο: ${b.state === "live" ? "συνεχές" : "σε συγχρονισμό"}${k ? ` · πλήρως γνωστό εύρος ${P(k.lo)}–${P(k.hi)}` : ""} · επίπεδο ${String(s.step * PREF.stepMul).replace(".", ",")}${Pf ? ` · <span class="pf">POC ${P(Pf.poc)} · VAH ${P(Pf.vah)} · VAL ${P(Pf.val)}</span>` : ""}`;
  const L = M.list.slice(-6).reverse();
  $("ofAE").innerHTML = L.length ? L.map(m => m.kind === "absorption"
    ? `<div class="aeit"><i class="a">Α</i><div><b>Πιθανή απορρόφηση ${m.side > 0 ? "αγορών" : "πωλήσεων"}</b> · ${hms(m.t)}<small>καθαρός επιθετικός όγκος ${Q(Math.abs(m.delta))} (όριο 90ού εκατοστημορίου: ${Q(m.thr)}) · η τιμή κινήθηκε ${m.along >= 0 ? "+" : "−"}${P(Math.abs(m.along))} προς την πλευρά του, έναντι τυπικής κίνησης ${P(m.typ)} για τόσο όγκο · ${m.refN} παράθυρα αναφοράς 15″</small></div></div>`
    : `<div class="aeit"><i class="e">Ε</i><div><b>Πιθανή εξάντληση ${m.side > 0 ? "αγοραστών" : "πωλητών"}</b> · ${hms(m.t)}<small>νέο ${m.side > 0 ? "υψηλό" : "χαμηλό"} ${P(m.price)} με επιθετικό όγκο ${Q(m.vol)} = ${(m.share * 100).toFixed(0)}% του μέσου (${Q(m.avgPrev)}) των ${m.pushes} προηγούμενων ωθήσεων</small></div></div>`).join("")
    : `<div class="mu">${M.windows < 41 ? `Χρειάζονται τουλάχιστον 40 παράθυρα 15″ αναφοράς (≈10′ καταγραφής)· υπάρχουν ${M.windows}.` : "Κανένα εύρημα με τα κριτήρια αυτή τη στιγμή."}</div>`;
  const lq = s.liqs.list.slice(-6).reverse(), sum = s.liqs.list.reduce((a, x) => { a[x.side < 0 ? 0 : 1] += x.usd; return a }, [0, 0]);
  $("ofLiq").innerHTML = `<div class="mu">Από την έναρξη καταγραφής: long ${USD(sum[0])} · short ${USD(sum[1])} · ${s.liqs.list.length} γεγονότα</div>` + lq.map(l => `<div class="lqit"><span class="${l.side < 0 ? "dn" : "up"}">${l.side < 0 ? "Long" : "Short"}</span> ${USD(l.usd)} @ ${P(l.p)} <small>${hms(l.t)}</small></div>`).join("");
}
/* --- αφή: σύρσιμο (χρόνος+τιμή), τσίμπημα (zoom), διπλό άγγιγμα (επαναφορά), ροδέλα --- */
function gestures(c) {
  const pos = e => { const r = c.getBoundingClientRect(), d = c.width / r.width; return { x: (e.clientX - r.left) * d, y: (e.clientY - r.top) * d } }; let lastTap = 0, moved = false;
  c.style.touchAction = "none";
  c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); UI.ptr.set(e.pointerId, pos(e)); moved = false; if (UI.ptr.size === 2) { const [a, b] = [...UI.ptr.values()]; const g0 = geom(c); UI.pinch = { dx: Math.abs(a.x - b.x) || 1, dy: Math.abs(a.y - b.y) || 1, span: g0.span, ps: g0.ps } } });
  c.addEventListener("pointermove", e => {
    const p = pos(e); if (!UI.ptr.has(e.pointerId)) return; const o = UI.ptr.get(e.pointerId), g = geom(c); UI.ptr.set(e.pointerId, p);
    if (UI.ptr.size === 2 && UI.pinch) { const [a, b] = [...UI.ptr.values()], dx = Math.abs(a.x - b.x) || 1, dy = Math.abs(a.y - b.y) || 1; if (dx > dy) UI.view.span = Math.max(6e4, Math.min(2 * 36e5, UI.pinch.span * UI.pinch.dx / dx)); else UI.view.pspan = Math.max(g.step * 12, Math.min(g.step * 390, UI.pinch.ps * UI.pinch.dy / dy)); UI.dirty = true; moved = true; return }
    const ddx = p.x - o.x, ddy = p.y - o.y; if (Math.abs(ddx) + Math.abs(ddy) > 2) moved = true;
    const dt = -ddx / g.pw * (g.t1 - g.t0), now = Date.now(); let t1 = (UI.view.t1 === null ? now : UI.view.t1) + dt; if (t1 >= now) t1 = null; else { const s = S(), old = s && s.trades.oldest(); if (old !== null && fin(old) && t1 < old + g.span * 0.2) t1 = old + g.span * 0.2; if (t1 >= now) t1 = null } UI.view.t1 = t1; if (UI.view.span === null) UI.view.span = g.span;
    if (PREF.mode === "foot" && UI.foot) UI.view.pc = (UI.view.pc === null ? g.pc : UI.view.pc) + ddy / UI.foot.rowH * UI.foot.step; else { UI.view.pc = g.pc + ddy / g.ph * g.ps; UI.view.pspan = g.ps } UI.dirty = true;
  });
  const up = e => { const p = UI.ptr.get(e.pointerId); UI.ptr.delete(e.pointerId); if (UI.ptr.size < 2) UI.pinch = null; if (!moved && p) { const now = Date.now(); if (now - lastTap < 320) { $("ofFollow").click(); UI.cross = null } else { const s = S(), h = s && pickHit(UI.hit, p, c.width / c.getBoundingClientRect().width); if (h) { UI.cross = null; showInfo(detail(h, s)) } else if (PREF.mode !== "foot") { UI.cross = p; UI.crossNew = true } } lastTap = now; UI.dirty = true } };
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up); 
  c.addEventListener("wheel", e => { e.preventDefault(); const g = geom(c), k = Math.exp(e.deltaY * 0.0015); if (e.shiftKey || e.ctrlKey) UI.view.pspan = Math.max(g.step * 12, Math.min(g.step * 390, g.ps * k)); else UI.view.span = Math.max(6e4, Math.min(2 * 36e5, g.span * k)); UI.dirty = true }, { passive: false });
}
/* --- βρόχος --- */
function loop() {
  UI.raf = requestAnimationFrame(loop); const now = performance.now(), act = $("p-of") && $("p-of").classList.contains("on"); if (!act || document.hidden) return;
  const every = UI.ptr.size ? 60 : UI.view.t1 === null ? 500 : 1500; if (!UI.dirty && now - UI.last < every) return; UI.last = now; UI.dirty = false;
  const t0 = performance.now(); try { render() } catch (e) { note("render: " + e.message) } UI.renderMs = performance.now() - t0;
}
/* Άνοιγμα καρτέλας: ξεκινά (ή συνεχίζει) την καταγραφή για το επιλεγμένο asset. */
function show() { mount(); UI.armed = true; const sym = CORE.ASSETS[CORE.C.asset].s; if (!D.on || D.sym !== sym) { start(sym); UI.view = { t1: null, span: null, pc: null, pspan: null }; UI.marks = null } UI.dirty = true; if (!UI.raf) loop() }
/* Αλλαγή asset από την εφαρμογή: αν η καταγραφή έχει ενεργοποιηθεί, μεταφέρεται στο νέο asset (το παλιό κρατά το ιστορικό του με κενό). */
function asset(a) { if (!UI.armed) return; const sym = CORE.ASSETS[a].s; if (sym === D.sym && D.on) return; start(sym); UI.view = { t1: null, span: null, pc: null, pspan: null }; UI.marks = null; UI.cross = null; LUT = null; AG.ses = null; UI.normAt = 0; UI.dirty = true }
addEventListener("resize", () => { UI.dirty = true });
/* ποια καρτέλα είναι ανοιχτή (για συμπαγή κεφαλίδα στο κινητό όταν φαίνεται το Order Flow) */
const navEl = $("nav"); if (navEl) navEl.addEventListener("click", e => { const b = e.target.closest("button"); if (b) { document.body.dataset.tab = b.dataset.k; if (b.dataset.k !== "of" && UI.fs) { UI.fs = false; document.body.classList.remove("of-fs") } } });
/* Σημείο σύνδεσης για μελλοντικό server: τα ίδια γεγονότα (με το σύμβολό τους) μπορούν να δοθούν από άλλη πηγή αντί για τις απευθείας ροές του Binance. */
const feed = { depth: ev => session(ev.s).onDepth(ev, Date.now()), trade: ev => session(ev.s).onTrade(ev), liq: ev => ev && ev.o ? session(ev.o.s).onLiq(ev) : "reject", snapshot: (j, sym, top) => session(sym).onSnapshot(j, sym, top ? { keepOutside: true } : null, Date.now()) };
window.TG2OFUI = { D, UI, PREF, S, feed, inc: { cvdSeries, candlesInc, bubblesInc, profileInc }, show, asset, start, stop, render, session, stat: () => { const s = S(); return { on: D.on, sym: D.sym, pub: D.stP, mkt: D.stM, book: s && s.book.state, known: s && s.book.known, bookStats: s && s.book.stats, levels: s && [s.book.b.size, s.book.a.size], trades: s && s.trades.n, dups: s && s.trades.dups, missing: s && s.trades.missing, gaps: s && s.gaps.slice(-8), liqs: s && s.liqs.list.length, heat: s && s.heat && { n: s.heat.n, ok: s.heat.ok.reduce((a, x) => a + x, 0) }, step: s && s.step, msgs: D.msgs, bytes: D.bytes, parseMs: Math.round(D.parseMs), snaps: D.snaps, lagMs: D.lagMs, renderMs: UI.renderMs, rejected: s && s.rejected, err: D.err.slice(-6) } } };
})();

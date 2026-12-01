// TG Πρόβλεψη · «🔎 Ζωντανό»: πλήρης εικόνα ενός νομίσματος σε μία οθόνη, για δίπλα στο TradingView.
// Μόνο ανάγνωση (Binance δημόσια δεδομένα). Δεν αλλάζει μοντέλα, σήματα ή άλλες καρτέλες.
(function () {
"use strict";
const API = "https://fapi.binance.com";
const SY = ["BTCUSDT","ETHUSDT","SOLUSDT","XAUUSDT","XRPUSDT","BNBUSDT","DOGEUSDT","ADAUSDT","AVAXUSDT","LINKUSDT","SUIUSDT","LTCUSDT","HYPEUSDT","AAVEUSDT","BCHUSDT","DOTUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","TONUSDT","TRXUSDT","XMRUSDT","ZECUSDT"];
const NM = { XAUUSDT: "Χρυσός (XAU)" }, nm = s => NM[s] || s.replace("USDT", "");
const $ = id => document.getElementById(id), fin = Number.isFinite;
const ls = { get(k) { try { return localStorage.getItem(k) } catch (e) { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } } };
const J = async u => { const r = await fetch(u); if (!r.ok) throw new Error("HTTP " + r.status); return r.json() };
const JS = async u => { try { return await J(u) } catch (e) { return null } };
const tA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4);
const pc = (v, d = 2) => !fin(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + "%";
const cl = v => v > 0 ? "up" : v < 0 ? "dn" : "mut";
const usd = v => !fin(v) ? "—" : (v < 0 ? "−" : "+") + (Math.abs(v) >= 1e9 ? (Math.abs(v) / 1e9).toFixed(2) + " δισ." : Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1) + " εκ." : Math.round(Math.abs(v) / 1e3) + " χιλ.") + " $";
const S = { sym: ls.get("tg.lv.sym") || "BTCUSDT", m1: null, m15: null, d1: null, h4: null, oih: null, oiNow: NaN, prem: null, top: null, T: {}, log: [], last: {}, err: null, at: 0 };
if (!SY.includes(S.sym)) S.sym = "BTCUSDT";
try { S.log = JSON.parse(ls.get("tg.lv.log." + S.sym) || "[]") } catch (e) { S.log = [] }

// ---------- προφίλ όγκου (ίδια λογική με τα AMT του μοντέλου) ----------
function prof(B) {
  if (!B || B.length < 4) return null; let lo = Infinity, hi = -Infinity;
  for (const b of B) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h) }
  if (!(hi > lo)) return null; const NB = 48, w = (hi - lo) / NB, bin = new Array(NB).fill(0);
  for (const b of B) { const a = Math.max(0, Math.floor((b.l - lo) / w)), z = Math.min(NB - 1, Math.floor((b.h - lo) / w)); for (let k = a; k <= z; k++) bin[k] += b.q / (z - a + 1) }
  let p = 0; for (let k = 1; k < NB; k++) if (bin[k] > bin[p]) p = k; const tot = bin.reduce((x, y) => x + y, 0); let a = p, z = p, acc = bin[p];
  while (acc < .7 * tot && (a > 0 || z < NB - 1)) { const dn = a > 0 ? bin[a - 1] : -1, up = z < NB - 1 ? bin[z + 1] : -1; if (up >= dn) { z++; acc += bin[z] } else { a--; acc += bin[a] } }
  return { poc: lo + (p + .5) * w, val: lo + a * w, vah: lo + (z + 1) * w, hi, lo };
}
// ---------- ώρες ανοιγμάτων (ώρα τοπική της κάθε αγοράς → UTC) ----------
function zoned(zone, h, m, dayOff) {
  const now = Date.now() + dayOff * 864e5;
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(now)).reduce((a, x) => (a[x.type] = x.value, a), {});
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute); const off = asUTC - Math.floor(now / 6e4) * 6e4;
  return Date.UTC(+p.year, +p.month - 1, +p.day, h, m) - off;
}
const OPENS = [["Ημέρα / Ασία", null], ["Λονδίνο", ["Europe/London", 8, 0]], ["Ν. Υόρκη", ["America/New_York", 9, 30]], ["Εβδομάδα", "W"]];
function openT(o) { if (!o) { const d = Math.floor(Date.now() / 864e5) * 864e5; return d } if (o === "W") { const d = Math.floor(Date.now() / 864e5); return (d - ((d + 3) % 7)) * 864e5 } for (const k of [0, -1]) { const t = zoned(o[0], o[1], o[2], k); if (t <= Date.now()) return t } return NaN }

// ---------- φάση: τιμή + OI (+ delta) ----------
function phase(p, oi, d, tp, to) {
  if (!fin(p) || !fin(oi)) return ["mut", "—"];
  if (p >= tp && oi >= to) return ["up", d >= 0 ? "νέα long (αγοράζουν με νέα λεφτά)" : "άνοδος με νέες θέσεις, χωρίς επιθετικούς αγοραστές"];
  if (p <= -tp && oi >= to) return ["dn", "νέα short (πουλάνε με νέα λεφτά)"];
  if (p >= tp && oi <= -to) return ["wa", "κλείνουν short (κάλυψη — συχνά βραχύβιο)"];
  if (p <= -tp && oi <= -to) return ["wa", "καθάρισμα long (stops/ρευστοποιήσεις)"];
  if (Math.abs(p) < tp && oi >= to) return ["wa", "μπαίνουν θέσεις, η τιμή δεν κουνιέται (φόρτωμα)"];
  if (Math.abs(p) < tp && oi <= -to) return ["mut", "βγαίνουν θέσεις, η τιμή δεν κουνιέται"];
  if (p >= tp) return ["up", "άνοδος χωρίς νέες θέσεις"]; if (p <= -tp) return ["dn", "πτώση χωρίς νέες θέσεις"];
  return ["mut", "ησυχία — κανείς δεν δεσμεύεται"];
}
const WIN = [["5′", 5, .05, .05], ["15′", 15, .10, .08], ["30′", 30, .15, .12], ["1ω", 60, .25, .2], ["4ω", 240, .5, .4]];
function oiAt(t) { let b = null; for (const x of S.oih || []) if (x.t <= t && (!b || x.t > b.t)) b = x; return b ? b.v : NaN }
function win(min) {
  const m1 = S.m1; if (!m1 || !m1.length) return null; const now = m1[m1.length - 1].t + 6e4, t0 = now - min * 6e4;
  const seg = m1.filter(b => b.t >= t0); if (!seg.length) return null;
  const p = (seg[seg.length - 1].c - seg[0].o) / seg[0].o * 100, d = seg.reduce((a, b) => a + b.d, 0), o0 = oiAt(t0);
  const oi = fin(o0) && fin(S.oiNow) ? (S.oiNow - o0) / o0 * 100 : NaN; return { p, d, oi };
}
// ---------- φόρτωση ----------
async function loadFast() {
  const s = S.sym; const [k, oi] = await Promise.all([J(`${API}/fapi/v1/klines?symbol=${s}&interval=1m&limit=300`), JS(`${API}/fapi/v1/openInterest?symbol=${s}`)]);
  if (s !== S.sym) return; S.m1 = k.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], q: +x[7], d: 2 * +x[10] - +x[7] })).filter(b => b.t + 6e4 <= Date.now() + 5e3 || true);
  if (oi) S.oiNow = +oi.openInterest; S.at = Date.now();
}
async function loadSlow() {
  const s = S.sym; const [m15, d1, h4, oih, prem, top] = await Promise.all([
    J(`${API}/fapi/v1/klines?symbol=${s}&interval=15m&limit=1000`), JS(`${API}/fapi/v1/klines?symbol=${s}&interval=1d&limit=120`),
    JS(`${API}/fapi/v1/klines?symbol=${s}&interval=4h&limit=120`), JS(`${API}/futures/data/openInterestHist?symbol=${s}&period=5m&limit=60`),
    JS(`${API}/fapi/v1/premiumIndex?symbol=${s}`), JS(`${API}/futures/data/topLongShortPositionRatio?symbol=${s}&period=5m&limit=2`)]);
  if (s !== S.sym) return; const map = x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], q: +x[7] });
  S.m15 = m15.map(map); S.d1 = d1 ? d1.map(map) : null; S.h4 = h4 ? h4.map(map) : null;
  S.oih = (oih || []).map(x => ({ t: +x.timestamp, v: +x.sumOpenInterest })); S.prem = prem; S.top = top && top.length ? +top[top.length - 1].longShortRatio : NaN;
}
// ---------- υπολογισμοί ----------
function picture() {
  const m15 = S.m15, m1 = S.m1; if (!m15 || !m1 || !m1.length) return null;
  const P = m1[m1.length - 1].c, DAY = 864e5, d0 = Math.floor(Date.now() / DAY) * DAY;
  const today = m15.filter(b => b.t >= d0), yest = m15.filter(b => b.t >= d0 - DAY && b.t < d0), week = m15.filter(b => b.t >= d0 - 7 * DAY && b.t < d0);
  const Y = prof(yest), T = prof(today), W = prof(week);
  const hiT = today.length ? Math.max(...today.map(b => b.h), ...m1.filter(b => b.t >= d0).map(b => b.h)) : NaN;
  const loT = today.length ? Math.min(...today.map(b => b.l), ...m1.filter(b => b.t >= d0).map(b => b.l)) : NaN;
  const opens = OPENS.map(([n, o]) => { const t = openT(o); const b = m15.find(x => x.t >= t) || m1.find(x => x.t >= t); const nx = Array.isArray(o) ? zoned(o[0], o[1], o[2], 0) : NaN; return { n, t, px: b ? b.o : NaN, ch: b ? (P - b.o) / b.o * 100 : NaN, fut: nx > Date.now(), nx, ses: o !== "W" } });
  { const live = opens.filter(o => o.ses && !o.fut).sort((a, b) => b.t - a.t)[0]; for (const o of opens) o.st = !o.ses ? "" : o.fut ? "fut" : o === live ? "now" : "past" }
  // θέση ως προς τη χθεσινή αξία + αποδοχή (κλεισίματα 15′ σήμερα έξω)
  let where = ["mut", "—"];
  if (Y) {
    const out = today.slice(-4); const nUp = out.filter(b => b.c > Y.vah).length, nDn = out.filter(b => b.c < Y.val).length;
    if (P > Y.vah) where = nUp >= 2 ? ["up", "Πάνω από το χθεσινό VAH — <b>γίνεται δεκτή</b> (κλεισίματα 15′ από πάνω)"] : ["wa", "Πάνω από το χθεσινό VAH — <b>δοκιμή</b>, όχι ακόμα αποδοχή"];
    else if (P < Y.val) where = nDn >= 2 ? ["dn", "Κάτω από το χθεσινό VAL — <b>γίνεται δεκτή</b> (κλεισίματα 15′ από κάτω)"] : ["wa", "Κάτω από το χθεσινό VAL — <b>δοκιμή</b>, όχι ακόμα αποδοχή"];
    else where = ["mut", `Μέσα στη χθεσινή αξία · ${P > Y.poc ? "πάνω" : "κάτω"} από το POC`];
  }
  const sweeps = [];
  if (Y && today.length) {
    const tH = Math.max(...today.map(b => b.h)), tL = Math.min(...today.map(b => b.l));
    if (tH > Y.hi) sweeps.push(P < Y.hi ? ["dn", `Πήρε το χθεσινό υψηλό ${px(Y.hi)} και <b>γύρισε κάτω</b> (sweep)`] : ["up", `Έσπασε το χθεσινό υψηλό ${px(Y.hi)} και <b>κρατάει πάνω</b>`]);
    if (tL < Y.lo) sweeps.push(P > Y.lo ? ["up", `Πήρε το χθεσινό χαμηλό ${px(Y.lo)} και <b>γύρισε πάνω</b> (sweep)`] : ["dn", `Έσπασε το χθεσινό χαμηλό ${px(Y.lo)} και <b>κρατάει κάτω</b>`]);
  }
  // επίπεδα: πιο κοντινά πάνω/κάτω
  const L = [];
  if (Y) L.push(["χθες VAH", Y.vah], ["χθες POC", Y.poc], ["χθες VAL", Y.val], ["χθες υψηλό", Y.hi], ["χθες χαμηλό", Y.lo]);
  if (W) L.push(["εβδ. VAH", W.vah], ["εβδ. POC", W.poc], ["εβδ. VAL", W.val]);
  if (T) L.push(["σήμερα POC", T.poc]);
  for (const o of opens) if (fin(o.px)) L.push(["άνοιγμα " + o.n + (o.fut ? " (χθες)" : ""), o.px]);
  // naked POC (τελευταίες 10 μέρες, δεν ξαναγγίχτηκε)
  for (let k = 2; k <= 10; k++) {
    const B = m15.filter(b => b.t >= d0 - k * DAY && b.t < d0 - (k - 1) * DAY); const Pk = prof(B); if (!Pk) continue;
    const after = m15.filter(b => b.t >= d0 - (k - 1) * DAY).concat(m1.filter(b => b.t > m15[m15.length - 1].t));
    if (!after.some(b => b.l <= Pk.poc && b.h >= Pk.poc)) L.push([`naked POC (${k} μέρες πριν)`, Pk.poc]);
  }
  const up = L.filter(x => x[1] > P).sort((a, b) => a[1] - b[1]).slice(0, 4), dn = L.filter(x => x[1] < P).sort((a, b) => b[1] - a[1]).slice(0, 4);
  // τάση: ημερήσιο (EMA20/50) και 4ωρο (δομή)
  let tD = null, t4 = null;
  if (S.d1 && S.d1.length > 50) { const c = S.d1.map(b => b.c); const ema = (n) => { let e = c[0]; const a = 2 / (n + 1); for (const x of c) e = a * x + (1 - a) * e; return e }; const e20 = ema(20), e50 = ema(50); tD = P > e20 && e20 > e50 ? ["up", "ανοδική"] : P < e20 && e20 < e50 ? ["dn", "καθοδική"] : ["wa", "χωρίς καθαρή κατεύθυνση"] }
  if (S.h4 && S.h4.length > 48) { const H = S.h4.slice(0, -1); const h1 = Math.max(...H.slice(-24).map(b => b.h)), h0 = Math.max(...H.slice(-48, -24).map(b => b.h)), l1 = Math.min(...H.slice(-24).map(b => b.l)), l0 = Math.min(...H.slice(-48, -24).map(b => b.l)); t4 = h1 > h0 && l1 > l0 ? ["up", "ανώτερα υψηλά & χαμηλά"] : h1 < h0 && l1 < l0 ? ["dn", "κατώτερα υψηλά & χαμηλά"] : ["wa", "μικτή δομή (εύρος)"] }
  return { P, Y, T, W, hiT, loT, opens, where, sweeps, up, dn, tD, t4 };
}
// ---------- ημερολόγιο αλλαγών ----------
function note(k, txt, c) { if (S.last[k] === txt) return; const first = S.last[k] === undefined; S.last[k] = txt; if (first) return; S.log.unshift({ t: Date.now(), txt, c }); S.log = S.log.slice(0, 30); ls.set("tg.lv.log." + S.sym, JSON.stringify(S.log)) }
// ---------- απεικόνιση ----------
const box = (t, v, c, sub) => `<div class="ldF"><div class="t">${t}</div><div class="v ${c || ""}">${v}</div>${sub ? `<div class="sm mut" style="margin-top:2px;white-space:normal">${sub}</div>` : ""}</div>`;
const chip = (c, t) => `<span class="ldChip c-${c === "mut" ? "mut" : c}">${t}</span>`;
function model() {
  try {
    const tf = (typeof MODELS !== "undefined" && MODELS["4h3"]) ? "4h3" : "4h"; const C = typeof CACHE !== "undefined" ? CACHE[tf] : null; const r = C && C.rows ? C.rows[S.sym] : null;
    const next = Math.ceil(Date.now() / 144e5) * 144e5, mins = Math.round((next - Date.now()) / 6e4);
    const lab = tf === "4h3" ? "4H v3" : "4H";
    if (!r) return `${lab}: δεν έχει υπολογιστεί ακόμα (άνοιξε μία φορά την καρτέλα 🧠 Μοντέλο) · επόμενο κλείσιμο 4ωρου σε ${Math.floor(mins / 60)}ω ${mins % 60}′`;
    const p = r.p, s = r.sig > 0 ? chip("up", "ΑΓΟΡΑ") : r.sig < 0 ? chip("dn", "ΠΩΛΗΣΗ") : chip("mut", "δεν ξέρω");
    return `${lab}: ${s} · πιθανότητα ανόδου ${Math.round(p * 100)}% · ξαναϋπολογίζει στο κλείσιμο του 4ωρου σε <b>${Math.floor(mins / 60)}ω ${mins % 60}′</b> (${tA(next)})`;
  } catch (e) { return "—" }
}
function spark(B, w, h) {
  if (!B || B.length < 2) return ""; const c = B.map(b => b.c), lo = Math.min(...c), hi = Math.max(...c), r = hi - lo || 1;
  const pts = c.map((v, i) => `${(i / (c.length - 1) * w).toFixed(1)},${(h - 4 - (v - lo) / r * (h - 8)).toFixed(1)}`).join(" ");
  const up = c[c.length - 1] >= c[0], col = up ? "var(--up)" : "var(--dn)";
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="lvSpark"><defs><linearGradient id="lvG" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${up ? "#22c55e" : "#ef4444"}" stop-opacity=".35"/><stop offset="1" stop-color="${up ? "#22c55e" : "#ef4444"}" stop-opacity="0"/></linearGradient></defs><polygon points="0,${h} ${pts} ${w},${h}" fill="url(#lvG)"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
// ζώνη αξίας: VAL–VAH, POC και τιμή, σε κοινή κλίμακα
function vband(lab, A, P, lo, hi, sub) {
  if (!A) return `<div class="lvVA"><div class="lvVAh"><span>${lab}</span><span class="mut">—</span></div></div>`;
  const x = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
  const pos = P > A.vah ? ["up", "πάνω από VAH"] : P < A.val ? ["dn", "κάτω από VAL"] : ["mut", P > A.poc ? "μέσα · πάνω από POC" : "μέσα · κάτω από POC"];
  return `<div class="lvVA"><div class="lvVAh"><span>${lab}</span><span class="${pos[0]}">${pos[1]}</span></div>
    <div class="lvTrack"><div class="lvBand" style="left:${x(A.val)}%;width:${x(A.vah) - x(A.val)}%"></div><div class="lvPoc" style="left:${x(A.poc)}%"></div><div class="lvDot ${pos[0]}" style="left:${x(P)}%"></div></div>
    <div class="lvVAn"><span style="left:${x(A.val)}%">VAL ${px(A.val)}</span><span class="pc" style="left:${x(A.poc)}%">POC ${px(A.poc)}</span><span style="left:${x(A.vah)}%">VAH ${px(A.vah)}</span></div>${sub ? `<div class="lvVAs">${sub}</div>` : ""}</div>`;
}
const PHC = { up: "#22c55e", dn: "#ef4444", wa: "#f5b301", mut: "#4b5872" };
const short = t => t.replace(/ \(.*\)/, "").replace("αγοράζουν με νέα λεφτά", "").trim();
function render() {
  const el = $("lvBody"); if (!el) return; const P = picture();
  if (!P) { el.innerHTML = `<div class="lvLoad">${S.err || "Φόρτωση…"}</div>`; return }
  const W = WIN.map(([n, m, tp, to]) => { const w = win(m); const ph = w ? phase(w.p, w.oi, w.d, tp, to) : ["mut", "—"]; return { n, w, ph } });
  note("ph5", W[0].ph[1], W[0].ph[0]); note("ph30", "30′: " + W[2].ph[1], W[2].ph[0]); note("where", P.where[1].replace(/<[^>]+>/g, ""), P.where[0]);
  for (const s of P.sweeps) note("sw" + s[1].slice(0, 30), s[1].replace(/<[^>]+>/g, ""), s[0]);
  const fund = S.prem ? +S.prem.lastFundingRate * 100 : NaN;
  const m1 = S.m1, end = Math.floor((m1[m1.length - 1].t + 6e4) / 3e5) * 3e5, blocks = [];
  for (let k = 11; k >= 0; k--) {
    const a = end - (k + 1) * 3e5, b = end - k * 3e5, seg = m1.filter(x => x.t >= a && x.t < b); if (!seg.length) continue;
    const p = (seg[seg.length - 1].c - seg[0].o) / seg[0].o * 100, d = seg.reduce((s, x) => s + x.d, 0), o0 = oiAt(a), o1 = k === 0 ? S.oiNow : oiAt(b);
    const oi = fin(o0) && fin(o1) ? (o1 - o0) / o0 * 100 : NaN; const ph = phase(p, oi, d, .05, .05);
    blocks.push(`<div class="lvBlk" style="--c:${PHC[ph[0]]}" title="${tA(a)} · τιμή ${pc(p)} · OI ${pc(oi)} · delta ${usd(d)} · ${ph[1]}"><div class="bar" style="height:${Math.min(100, 18 + Math.abs(p) * 220)}%"></div><div class="tm">${tA(a)}</div><div class="v ${cl(p)}">${pc(p, 2)}</div><div class="o ${cl(oi)}">OI ${pc(oi, 2)}</div></div>`);
  }
  const allV = [P.Y, P.T, P.W].filter(Boolean).flatMap(A => [A.val, A.vah]).concat([P.P]); const lo = Math.min(...allV), hi = Math.max(...allV), pad = (hi - lo) * .06;
  const lvl = (a, dir) => a.map(([n, v]) => { const d = (v - P.P) / P.P * 100; return `<div class="lvLv"><span class="n">${n}</span><span class="p">${px(v)}</span><span class="d ${dir}">${pc(d)}</span><i style="width:${Math.min(100, Math.abs(d) * 40)}%;background:${dir === "up" ? "rgba(34,197,94,.25)" : "rgba(239,68,68,.25)"}"></i></div>` }).join("") || '<div class="mut sm">—</div>';
  const o0 = P.opens[0];
  el.innerHTML = `
  <div class="lvHero">
    <div class="lvHL"><div class="lvSym">${nm(S.sym)}<span>PERP · Binance</span></div>
      <div class="lvPx">${px(P.P)}</div>
      <div class="lvCh ${cl(o0.ch)}">${o0.ch >= 0 ? "▲" : "▼"} ${pc(o0.ch)} <span>από το άνοιγμα της ημέρας</span></div>
      <div class="lvHiLo"><span>Χ ${px(P.loT)}</span><div class="lvRng"><i style="left:${fin(P.hiT) && P.hiT > P.loT ? (P.P - P.loT) / (P.hiT - P.loT) * 100 : 50}%"></i></div><span>Υ ${px(P.hiT)}</span></div></div>
    <div class="lvHR">${spark(m1.slice(-90), 300, 110)}<div class="sm mut" style="text-align:right">τελευταίο 90′</div></div>
  </div>
  <div class="lvRead">
    <div class="lvPill c-${P.where[0]}">${P.where[1]}</div>
    ${P.sweeps.map(x => `<div class="lvPill c-${x[0]}">${x[1]}</div>`).join("")}
  </div>
  <div class="lvGrid2">
    <div class="lvCard2"><div class="lvT">Τώρα · 5′</div><div class="lvBig" style="color:${PHC[W[0].ph[0]]}">${W[0].ph[1]}</div></div>
    <div class="lvCard2"><div class="lvT">Τελευταίο 30′</div><div class="lvBig" style="color:${PHC[W[2].ph[0]]}">${W[2].ph[1]}</div></div>
  </div>
  <div class="lvH">Ανοίγματα</div>
  <div class="lvOpens">${P.opens.map(o => { const tag = o.st === "now" ? ' <span class="up">● ανοιχτή τώρα</span>' : o.st === "past" ? ' <span class="mut">· έκλεισε</span>' : "";
    if (o.fut) { const m = Math.max(0, Math.round((o.nx - Date.now()) / 6e4)); return `<div class="lvOp" style="opacity:.6"><div class="lvT">${o.n} · ${tA(o.nx)}</div><div class="lvV mut" style="font-size:17px">ανοίγει σε ${m >= 60 ? Math.floor(m / 60) + "ω " : ""}${m % 60}′</div><div class="sm mut">χθεσινό άνοιγμα ${px(o.px)} · ${o.ch >= 0 ? "▲" : "▼"} ${pc(o.ch)}</div></div>` }
    return `<div class="lvOp"${o.st === "past" ? ' style="opacity:.75"' : ""}><div class="lvT">${o.n}${fin(o.t) ? ` · ${tA(o.t)}` : ""}${tag}</div><div class="lvV ${cl(o.ch)}">${o.ch >= 0 ? "▲" : "▼"} ${pc(o.ch)}</div><div class="sm mut">από ${px(o.px)}${o.st === "past" ? " · σήμερα" : ""}</div></div>` }).join("")}</div>
  <div class="lvH">Αξία · AMT</div>
  <div class="lvCard2">${vband("Χθες", P.Y, P.P, lo - pad, hi + pad)}${vband("Σήμερα · σε εξέλιξη", P.T, P.P, lo - pad, hi + pad, P.T && P.Y ? (P.T.poc > P.Y.poc ? "η αξία <b class='up'>ανεβαίνει</b> σε σχέση με χθες" : "η αξία <b class='dn'>πέφτει</b> σε σχέση με χθες") : "")}${vband("Εβδομάδα", P.W, P.P, lo - pad, hi + pad)}
    <div class="lvLeg"><span><i class="b"></i>Value area (70%)</span><span><i class="p"></i>POC</span><span><i class="d"></i>Τιμή τώρα</span></div></div>
  <div class="lvGrid2"><div class="lvCard2"><div class="lvT">Επίπεδα από πάνω</div>${lvl(P.up, "up")}</div><div class="lvCard2"><div class="lvT">Επίπεδα από κάτω</div>${lvl(P.dn, "dn")}</div></div>
  <div class="lvH">Μπαίνουν παίχτες;</div>
  <div class="lvWins">${W.map(x => `<div class="lvWin" style="--c:${PHC[x.ph[0]]}"><div class="lvT">${x.n}</div><div class="lvV ${cl(x.w && x.w.p)}">${x.w ? pc(x.w.p) : "—"}</div><div class="kv"><span>OI</span><b class="${cl(x.w && x.w.oi)}">${x.w ? pc(x.w.oi) : "—"}</b></div><div class="kv"><span>Delta</span><b class="${cl(x.w && x.w.d)}">${x.w ? usd(x.w.d) : "—"}</b></div><div class="ph">${short(x.ph[1])}</div></div>`).join("")}</div>
  <div class="lvGrid2"><div class="lvCard2"><div class="lvT">Funding</div><div class="lvV ${cl(fund)}">${pc(fund, 4)}</div><div class="sm mut">${fin(fund) ? (fund > 0.02 ? "ακριβά τα long" : fund < 0 ? "πληρώνουν τα short" : "κανονικό") : ""}</div></div>
    <div class="lvCard2"><div class="lvT">Μεγάλοι traders · long/short</div><div class="lvV">${fin(S.top) ? S.top.toFixed(2) : "—"}</div><div class="sm mut">${fin(S.top) ? (S.top > 1 ? "περισσότερα long" : "περισσότερα short") : ""}</div></div></div>
  <div class="lvH">Η τελευταία ώρα · ανά 5′</div>
  <div class="lvBlocks">${blocks.join("")}</div>
  <div class="lvLeg"><span><i style="background:#22c55e"></i>νέα long / άνοδος</span><span><i style="background:#ef4444"></i>νέα short / πτώση</span><span><i style="background:#f5b301"></i>κάλυψη · καθάρισμα · φόρτωμα</span><span><i style="background:#4b5872"></i>ησυχία</span></div>
  <div class="lvGrid2">
    <div class="lvCard2"><div class="lvT">Αλλαγές</div>${(L => L.length ? `<div class="lvLog">${L.slice(0, 10).map(x => `<div><span class="tm">${tA(x.t)}</span><i style="background:${PHC[x.c] || "#4b5872"}"></i><span>${x.txt}</span></div>`).join("")}</div>` : '<div class="sm mut">Καμία ακόμα. Γράφεται όταν αλλάζει φάση, θέση στην αξία ή γίνεται sweep.</div>')(S.log.filter(x => Date.now() - x.t < 12 * 36e5))}</div>
    <div class="lvCard2"><div class="lvT">Μεγάλη εικόνα</div>
      <div class="kv2"><span>Ημερήσια τάση</span><b class="${P.tD ? P.tD[0] : "mut"}">${P.tD ? P.tD[1] : "—"}</b></div>
      <div class="kv2"><span>4ωρη δομή</span><b class="${P.t4 ? P.t4[0] : "mut"}">${P.t4 ? P.t4[1] : "—"}</b></div>
      <div class="sm" style="margin-top:10px;line-height:1.5">🧠 ${model()}</div></div>
  </div>
  <p class="sm mut" style="margin-top:14px">Ανάγνωση, όχι σήμα · τιμή/delta/OI ανά 10″, αξία & επίπεδα ανά 60″ · αξία από κεριά 15′ (κατά προσέγγιση) · ώρες Ελλάδας.</p>`;
  const a = $("lvAt"); if (a) a.textContent = tA(S.at);
}
// ---------- κύκλος ----------
const due = (k, ms) => { const n = Date.now(); if (n - (S.T[k] || 0) >= ms) { S.T[k] = n; return true } return false };
function tick(force) {
  if (document.hidden) return; if (force) S.T = {};
  if (due("fast", 1e4)) loadFast().then(() => { S.err = null; render() }).catch(e => { S.err = "Δεν φόρτωσε (" + e.message + "). Ξαναδοκιμάζει."; render() });
  if (due("slow", 6e4)) loadSlow().then(render).catch(e => { S.err = "Δεν φόρτωσε (" + e.message + "). Ξαναδοκιμάζει."; render() });
}
function build() {
  const c = $("lvCard"); if (!c) return false;
  const st = document.createElement("style"); st.textContent = `#lvCard{--g1:#0b1220;--line2:#1d2a42}
#lvCard .up{color:var(--up)}#lvCard .dn{color:var(--dn)}#lvCard .wa{color:var(--warn)}#lvCard .mut{color:var(--mut)}
.lvTabs{display:flex;gap:6px;flex-wrap:wrap;margin:2px 0 14px}.lvTabs button{border:1px solid var(--line2);background:#0d1524;color:#9fb0c9;font:700 13px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;padding:7px 14px;border-radius:99px;cursor:pointer}.lvTabs button.on{color:#fff;border-color:rgba(59,130,246,.7);background:linear-gradient(180deg,rgba(59,130,246,.35),rgba(59,130,246,.12));box-shadow:0 0 18px rgba(59,130,246,.25)}.lvTabs select{margin-left:auto}
.lvHero{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:end;padding:18px;border-radius:20px;border:1px solid #233352;background:radial-gradient(500px 200px at 0% 0%,rgba(59,130,246,.18),transparent 70%),linear-gradient(180deg,#0f1a2e,#0a111d)}
.lvSym{font:800 15px -apple-system,Inter,sans-serif;color:#cdd8ea;letter-spacing:.5px}.lvSym span{margin-left:8px;font:600 10.5px ui-monospace,Menlo,monospace;color:#6f7f99;letter-spacing:1px}
.lvPx{font:800 44px/1.05 -apple-system,Inter,sans-serif;letter-spacing:-1px;margin:6px 0 4px;font-variant-numeric:tabular-nums}
.lvCh{font:800 16px -apple-system,Inter,sans-serif}.lvCh span{font-weight:500;color:var(--mut);font-size:13px;margin-left:4px}
.lvHiLo{display:flex;align-items:center;gap:8px;margin-top:12px;font:600 11.5px ui-monospace,Menlo,monospace;color:#8d9bb3}.lvRng{flex:1;height:4px;border-radius:9px;background:linear-gradient(90deg,#ef4444,#4b5872,#22c55e);position:relative;opacity:.8}.lvRng i{position:absolute;top:-4px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff;box-shadow:0 0 10px rgba(255,255,255,.6)}
.lvSpark{width:100%;height:110px;display:block}
.lvRead{display:flex;flex-direction:column;gap:8px;margin:14px 0}.lvPill{padding:10px 14px;border-radius:14px;border:1px solid;font-size:14px}
.lvGrid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
.lvCard2{border:1px solid var(--line2);border-radius:16px;padding:14px;background:linear-gradient(180deg,#0e1626,#0a101b)}
.lvT{font:700 10.5px ui-monospace,Menlo,monospace;letter-spacing:1.4px;text-transform:uppercase;color:#7f8fa8;margin-bottom:6px}
.lvBig{font:800 17px/1.3 -apple-system,Inter,sans-serif}.lvV{font:800 20px -apple-system,Inter,sans-serif;font-variant-numeric:tabular-nums}
.lvH{display:flex;align-items:center;gap:10px;font:800 12px -apple-system,Inter,sans-serif;letter-spacing:2px;text-transform:uppercase;color:#cdd8ea;margin:22px 0 10px}.lvH:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,#2a3a5a,transparent)}
.lvOpens{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.lvOp{border:1px solid var(--line2);border-radius:16px;padding:12px 14px;background:linear-gradient(180deg,#0e1626,#0a101b)}
.lvVA{margin:4px 0 14px}.lvVAh{display:flex;justify-content:space-between;font:700 13px -apple-system,Inter,sans-serif;margin-bottom:8px}.lvVAh span:last-child{font-size:12px}
.lvTrack{position:relative;height:14px;border-radius:9px;background:#111b2c;border:1px solid #1c2840}.lvBand{position:absolute;top:0;bottom:0;border-radius:9px;background:linear-gradient(90deg,rgba(59,130,246,.25),rgba(59,130,246,.45),rgba(59,130,246,.25));border:1px solid rgba(59,130,246,.6)}
.lvPoc{position:absolute;top:-3px;bottom:-3px;width:2px;background:#f5b301;box-shadow:0 0 8px #f5b301}.lvDot{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#e8eef7;border:3px solid #0a101b;box-shadow:0 0 0 2px currentColor,0 0 14px currentColor}.lvDot.mut{color:#9fb0c9}
.lvVAn{position:relative;height:30px;font:600 11px ui-monospace,Menlo,monospace;color:#7f8fa8;margin-top:5px}.lvVAn span{position:absolute;transform:translateX(-50%);white-space:nowrap}.lvVAn span:first-child{top:0}.lvVAn span:last-child{top:0}.lvVAn span.pc{top:15px;color:#f5b301}.lvVAs{font-size:12px;color:var(--mut);margin-top:4px}
.lvLeg{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:#7f8fa8;margin-top:8px}.lvLeg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}.lvLeg i.b{background:rgba(59,130,246,.45)}.lvLeg i.p{background:#f5b301;width:3px}.lvLeg i.d{background:#e8eef7;border-radius:50%}
.lvLv{position:relative;display:grid;grid-template-columns:1fr auto 64px;gap:8px;align-items:center;padding:7px 8px;border-radius:9px;font-size:13px;margin-bottom:3px;overflow:hidden}.lvLv i{position:absolute;left:0;top:0;bottom:0;z-index:0;border-radius:9px}.lvLv span{position:relative;z-index:1}.lvLv .n{color:#b7c3d6}.lvLv .p{font:700 13px ui-monospace,Menlo,monospace}.lvLv .d{text-align:right;font:600 12px ui-monospace,Menlo,monospace}
.lvWins{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.lvWin{border:1px solid var(--line2);border-top:3px solid var(--c);border-radius:14px;padding:11px 12px;background:linear-gradient(180deg,color-mix(in srgb,var(--c) 10%,#0e1626),#0a101b)}
.lvWin .kv{display:flex;justify-content:space-between;font-size:12px;color:#7f8fa8;margin-top:4px}.lvWin .kv b{font:700 12px ui-monospace,Menlo,monospace}.lvWin .ph{margin-top:8px;font:700 12px/1.3 -apple-system,Inter,sans-serif;color:var(--c)}
.lvBlocks{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:5px;align-items:end}.lvBlk{position:relative;height:120px;display:flex;flex-direction:column;justify-content:flex-end;border-radius:10px;background:#0c1422;border:1px solid #17223a;padding:5px 3px;text-align:center;overflow:hidden}.lvBlk .bar{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(180deg,color-mix(in srgb,var(--c) 70%,transparent),color-mix(in srgb,var(--c) 15%,transparent));border-top:2px solid var(--c)}.lvBlk div:not(.bar){position:relative}.lvBlk .tm{font:700 10px ui-monospace,Menlo,monospace;color:#cdd8ea}.lvBlk .v{font:700 10px ui-monospace,Menlo,monospace}.lvBlk .o{font:600 9px ui-monospace,Menlo,monospace}
.lvLog div{display:flex;gap:8px;align-items:center;font-size:12.5px;padding:4px 0;border-bottom:1px dashed #1a2538}.lvLog .tm{font:600 11px ui-monospace,Menlo,monospace;color:#7f8fa8;min-width:38px}.lvLog i{width:8px;height:8px;border-radius:50%;flex:none}
.kv2{display:flex;justify-content:space-between;font-size:13.5px;padding:6px 0;border-bottom:1px dashed #1a2538}.kv2 span{color:#9fb0c9}
.lvLoad{padding:30px;text-align:center;color:var(--mut)}
@media(max-width:720px){.lvHero{grid-template-columns:1fr}.lvPx{font-size:36px}.lvOpens{grid-template-columns:repeat(2,minmax(0,1fr))}.lvWins{grid-template-columns:repeat(3,minmax(0,1fr))}.lvGrid2{grid-template-columns:1fr}.lvBlocks{grid-template-columns:repeat(6,minmax(0,1fr))}}`; document.head.appendChild(st);
  const MAIN = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XAUUSDT"];
  c.innerHTML = `<div class="ldTop"><div class="ldTitle">🔎 Ζωντανή <b>εικόνα</b></div><span class="ldLive"><i></i>ΖΩΝΤΑΝΟ 10″ · <span id="lvAt"></span></span></div>
    <div class="lvTabs">${MAIN.map(s => `<button data-s="${s}" class="${s === S.sym ? "on" : ""}">${nm(s).replace(" (XAU)", "")}</button>`).join("")}<select id="lvSym" class="btn">${SY.map(s => `<option value="${s}"${s === S.sym ? " selected" : ""}>${nm(s)}</option>`).join("")}</select></div><div id="lvBody"><div class="lvLoad">Φόρτωση…</div></div>`;
  c.querySelector(".lvTabs").onclick = e => { const b = e.target.closest("button"); if (b) { $("lvSym").value = b.dataset.s; $("lvSym").onchange({ target: { value: b.dataset.s } }) } };
  $("lvSym").onchange = e => { S.sym = e.target.value; ls.set("tg.lv.sym", S.sym); S.m1 = S.m15 = S.d1 = S.h4 = S.oih = null; S.oiNow = NaN; S.last = {}; try { S.log = JSON.parse(ls.get("tg.lv.log." + S.sym) || "[]") } catch (x) { S.log = [] } for (const b of c.querySelectorAll(".lvTabs button")) b.classList.toggle("on", b.dataset.s === S.sym); $("lvBody").innerHTML = '<div class="lvLoad">Φόρτωση…</div>'; tick(true) };
  return true;
}
window.TGL = { tick, S, picture, phase, prof, win };
function boot() { const app = $("app"); if (!app || app.style.display === "none" || !$("lvCard")) { setTimeout(boot, 800); return } if (build()) { setInterval(() => { const c = $("lvCard"); if (c && c.offsetParent !== null) tick() }, 1000); document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(true) }) } }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

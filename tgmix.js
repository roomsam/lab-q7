// TG Πρόβλεψη · «🧭 Τι λένε όλα μαζί»: μία κάρτα που διαβάζει όλες τις καρτέλες για ένα νόμισμα και τα εξηγεί.
// Μόνο ανάγνωση. Δεν αλλάζει μοντέλα, σήματα ή άλλες κάρτες. Μετράμε ανεξάρτητους παράγοντες (OI/funding/ρευστοποιήσεις = ένας).
(function () {
"use strict";
const $ = id => document.getElementById(id), fin = Number.isFinite;
const SY = ["BTCUSDT","ETHUSDT","SOLUSDT","XAUUSDT","XRPUSDT","BNBUSDT","DOGEUSDT","ADAUSDT","AVAXUSDT","LINKUSDT","SUIUSDT","LTCUSDT","HYPEUSDT","AAVEUSDT","BCHUSDT","DOTUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","TONUSDT","TRXUSDT","XMRUSDT","ZECUSDT"];
const MAIN = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XAUUSDT"];
const nm = s => s === "XAUUSDT" ? "Χρυσός" : s.replace("USDT", "");
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4);
const pc = (v, d = 2) => !fin(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",") + "%";
const usd = v => !fin(v) ? "—" : (v < 0 ? "−" : "+") + (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1).replace(".", ",") + " εκ." : Math.round(Math.abs(v) / 1e3) + " χιλ.") + " $";
const hA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const dA = t => new Date(t).toLocaleString("el-GR", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const dur = ms => { const m = Math.round(Math.abs(ms) / 6e4); if (m < 60) return m + "′"; const h = Math.floor(m / 60); return h < 48 ? h + "ω " + (m % 60) + "′" : Math.floor(h / 24) + "μ " + (h % 24) + "ω" };
const strip = h => String(h).replace(/<[^>]+>/g, "");
const X = { sym: null, spot: null, cb: null, topH: null, at: 0, busy: false };

const CSS = `
#mxCard .mxSel{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:4px 0 12px}
#mxCard .mxSel button{background:#0d1524;border:1px solid #1d2a42;color:#b7c3d6;padding:6px 13px;border-radius:99px;font-weight:700;font-size:13px;cursor:pointer}
#mxCard .mxSel button.on{color:#fff;border-color:rgba(59,130,246,.7);background:linear-gradient(180deg,rgba(59,130,246,.38),rgba(59,130,246,.14))}
.mxV{font-weight:850;font-size:26px;letter-spacing:-.3px}
.mxMeter{display:flex;gap:4px;margin:10px 0 4px}.mxMeter span{flex:1;height:9px;border-radius:99px}
.mxSum{margin-top:10px;padding:11px 13px;border-radius:14px;background:rgba(245,179,1,.06);border:1px solid rgba(245,179,1,.3);font-size:14.5px;line-height:1.5}
.mxF{display:grid;grid-template-columns:26px 140px minmax(0,1fr) 92px;gap:10px;align-items:start;padding:10px 12px;border:1px solid #1d2a42;border-radius:14px;background:linear-gradient(180deg,#0e1626,#0a101b);margin-top:8px}
.mxF .i{font-size:17px}.mxF .n{font-weight:800;color:#cdd8ea}.mxF .s{font:600 10px ui-monospace,Menlo,monospace;color:#7f8fa8;letter-spacing:1px;text-transform:uppercase;margin-top:3px}
.mxF .w{font-size:14px;line-height:1.45}.mxF .w i{color:#7f8fa8;font-style:normal}
.mxB{text-align:center;font-weight:800;font-size:12px;padding:4px 0;border-radius:99px;border:1px solid}
.mxU{color:#22c55e;border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.08)}.mxD{color:#ef4444;border-color:rgba(239,68,68,.45);background:rgba(239,68,68,.08)}.mxN{color:#94a3b8;border-color:#2a3a5a}
.mxChg{margin-top:10px;border:1px solid #1d2a42;border-radius:14px;padding:11px 13px;background:linear-gradient(180deg,#0e1626,#0a101b);font-size:14px;line-height:1.55}
@media(max-width:640px){.mxF{grid-template-columns:24px minmax(0,1fr) 84px}.mxF .w{grid-column:2/4}.mxV{font-size:22px}}`;

// ---------- επιπλέον δεδομένα (spot, Coinbase, ιστορικό μεγάλων) ----------
async function extra(s) {
  if (X.busy || (X.sym === s && Date.now() - X.at < 120e3)) return; X.busy = true; X.sym = s;
  try {
    const J = async u => { try { const r = await fetch(u); return r.ok ? await r.json() : null } catch (e) { return null } };
    const base = s.replace("USDT", "");
    const [sp, th, cb, bs] = await Promise.all([
      s === "XAUUSDT" ? null : J(`https://api.binance.com/api/v3/klines?symbol=${s}&interval=1m&limit=60`),
      J(`https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${s}&period=1h&limit=500`),
      ["BTC", "ETH", "SOL"].includes(base) ? J(`https://api.exchange.coinbase.com/products/${base}-USD/ticker`) : null,
      ["BTC", "ETH", "SOL"].includes(base) ? J(`https://api.binance.com/api/v3/ticker/price?symbol=${s}`) : null]);
    if (X.sym !== s) return;
    X.spot = sp ? { d30: sp.slice(-30).reduce((a, k) => a + 2 * +k[10] - +k[7], 0), d60: sp.reduce((a, k) => a + 2 * +k[10] - +k[7], 0) } : null;
    X.topH = th && th.length > 50 ? th.map(x => +x.longShortRatio) : null;
    X.cb = cb && bs && +cb.price > 0 && +bs.price > 0 ? (+cb.price / +bs.price - 1) * 100 : NaN;
    X.at = Date.now();
  } finally { X.busy = false }
}
const pctRank = (arr, v) => { if (!arr || !fin(v)) return NaN; let n = 0; for (const x of arr) if (x <= v) n++; return Math.round(n / arr.length * 100) };

// ---------- οι παράγοντες ----------
function factors() {
  const L = window.TGL, S = L.S, s = S.sym, pic = L.picture(); if (!pic) return null; const F = [];
  const W = m => { try { return L.win(m) } catch (e) { return null } };
  // 1 μεγάλη τάση
  { const d = pic.tD, h = pic.t4; let v = 0; if (d && d[0] === "up") v++; if (d && d[0] === "dn") v--; if (h && h[0] === "up") v += .5; if (h && h[0] === "dn") v -= .5;
    F.push(["📉", "Μεγάλη τάση", "Ζωντανή", `Ημερήσια <b>${d ? d[1] : "—"}</b>, 4ωρη δομή <b>${h ? h[1] : "—"}</b>. <i>→ ${v <= -1 ? "Η κύρια κατεύθυνση είναι κάτω· οι ανοδικές κινήσεις πάνε κόντρα στην τάση." : v >= 1 ? "Η κύρια κατεύθυνση είναι πάνω· οι πτώσεις πάνε κόντρα στην τάση." : "Δεν υπάρχει καθαρή μεγάλη κατεύθυνση."}</i>`, v >= 1 ? 1 : v <= -1 ? -1 : 0]) }
  // 2 αξία AMT
  { const w = pic.where, sw = pic.sweeps || []; const up = w[0] === "up", dn = w[0] === "dn"; let v = up ? 1 : dn ? -1 : 0;
    const swt = sw.map(x => strip(x[1])).join(" · "); if (!up && !dn && sw.length) v = sw[0][0] === "up" ? 1 : sw[0][0] === "dn" ? -1 : 0;
    const vm = pic.T && pic.Y ? (pic.T.poc > pic.Y.poc ? "Η αξία ανεβαίνει σε σχέση με χθες." : "Η αξία πέφτει σε σχέση με χθες.") : "";
    F.push(["📊", "Αξία (AMT)", "Ζωντανή", `${strip(w[1])}${swt ? " · " + swt : ""}. ${vm} <i>→ ${v > 0 ? "Σήμερα οι αγοραστές έχουν τον έλεγχο." : v < 0 ? "Σήμερα οι πωλητές έχουν τον έλεγχο." : "Η τιμή είναι μέσα στην αξία — ισορροπία, κανείς δεν κυριαρχεί."}</i>`, v]) }
  // 3 ποιος μπαίνει (OI · delta · funding = ένας παράγοντας)
  { const w5 = W(5), w30 = W(30), w4 = W(240); const ph = (w, tp, to) => w ? L.phase(w.p, w.oi, w.d, tp, to) : ["mut", "—"]; const p30 = ph(w30, .15, .12), p5 = ph(w5, .05, .05), p4 = ph(w4, .5, .4);
    const fund = S.prem ? +S.prem.lastFundingRate * 100 : NaN; const t = p30[1];
    const v = /νέα long|άνοδος με νέες/.test(t) ? 1 : /νέα short/.test(t) ? -1 : 0;
    const mean = /κλείνουν short/.test(t) ? "Η άνοδος τροφοδοτείται από κάλυψη short· συχνά βραχύβια όταν τελειώσει." : /καθάρισμα long/.test(t) ? "Βγαίνουν long με stops — συχνά τελειώνει με γύρισμα όταν καθαρίσει." : /φόρτωμα/.test(t) ? "Χτίζονται θέσεις χωρίς κίνηση — ετοιμάζεται κίνηση, άγνωστο προς τα πού." : v > 0 ? "Μπαίνουν νέα λεφτά στην άνοδο — υγιής κίνηση." : v < 0 ? "Μπαίνουν νέα λεφτά στην πτώση — πίεση." : "Κανείς δεν δεσμεύεται με νέα λεφτά.";
    F.push(["🧑‍🤝‍🧑", "Ποιος μπαίνει", "Ζωντανή · OI/delta", `30′: <b>${t}</b> · 5′: ${p5[1]} · 4ω: ${p4[1]}. Funding ${fin(fund) ? fund.toFixed(4).replace(".", ",") + "%" : "—"}${fin(fund) ? (fund > .03 ? " (ακριβό για τα long)" : fund < 0 ? " (πληρώνουν τα short)" : " (κανονικό)") : ""}. <i>→ ${mean}</i>`, v]) }
  // 4 όλη η αγορά
  { const O = window.TGLOAD_LAST && window.TGLOAD_LAST.out; if (O && Object.values(O).some(x => x && x.st)) { let u = 0, d = 0, n = 0; for (const k in O) { const st = O[k].st; if (!st) continue; n++; if (st === "load" || st === "cover") u++; if (st === "liq" || st === "shorts") d++ }
      const v = u - d >= 4 ? 1 : d - u >= 4 ? -1 : 0;
      F.push(["⚡", "Όλη η αγορά", "Φόρτωμα", `${u} σύμβολα με άνοδο/φόρτωμα long · ${d} με ρευστοποίηση/νέα short (από ${n}, τελευταία 30′). <i>→ ${v > 0 ? "Η αγορά ακολουθεί προς τα πάνω." : v < 0 ? "Η υπόλοιπη αγορά πιέζεται — δεν στηρίζει άνοδο." : "Η αγορά δεν έχει κοινή κατεύθυνση."}</i>`, v]) }
    else F.push(["⚡", "Όλη η αγορά", "Φόρτωμα", `Φόρτωση… <i>→ ανανεώνεται κάθε 5′.</i>`, 0]) }
  // 5 πραγματικά λεφτά (spot / Coinbase / μεγάλοι)
  { const fd = W(30); const parts = []; let sc = 0, k = 0;
    if (fin(X.cb)) { parts.push(`Coinbase premium <b>${pc(X.cb, 3)}</b> ${X.cb > .02 ? "(αγοράζουν οι ΗΠΑ)" : X.cb < -.02 ? "(οι ΗΠΑ δεν αγοράζουν)" : "(ουδέτερο)"}`); sc += X.cb > .02 ? 1 : X.cb < -.02 ? -1 : 0; k++ }
    if (X.spot && fd) { parts.push(`spot 30′ ${usd(X.spot.d30)} · συμβόλαια 30′ ${usd(fd.d)}`); sc += X.spot.d30 > 0 ? 1 : -1; k++ }
    const pr = pctRank(X.topH, S.top); if (fin(pr)) { parts.push(`μεγάλοι traders L/S ${fin(S.top) ? S.top.toFixed(2) : "—"} (<b>${pr}ο εκατοστημόριο</b> 3 εβδ.)`); if (pr >= 90) sc -= .5; if (pr <= 10) sc += .5 }
    const v = k ? (sc >= 1 ? 1 : sc <= -1 ? -1 : 0) : 0;
    const mean = v < 0 ? "Η ζήτηση με πραγματικά λεφτά είναι αδύναμη" + (pr >= 90 ? "· και πολλά long να ξεφορτώσουν αν γυρίσει." : ".") : v > 0 ? "Αγοράζουν πραγματικά λεφτά, όχι μόνο μόχλευση." : "Χωρίς καθαρή εικόνα από τα πραγματικά λεφτά.";
    F.push(["🐋", "Πραγματικά λεφτά", "Φάλαινες · spot", `${parts.join(" · ") || "Φόρτωση…"}. <i>→ ${mean}</i>`, v]) }
  // 6 μοντέλο
  { let tf = null, r = null; try { for (const t of ["4h3", "4h2", "4h"]) if (MODELS && MODELS[t] && CACHE[t] && CACHE[t].rows && CACHE[t].rows[s]) { tf = t; r = CACHE[t].rows[s]; break } } catch (e) { }
    if (r) { const k = MODELS[tf].k || 1, up = Math.round(r.p * 100), lab = { "4h3": "4H v3", "4h2": "4H v2", "4h": "4H" }[tf]; const v = r.sig || (up >= 55 ? .5 : up <= 45 ? -.5 : 0);
      F.push(["🧠", "Μοντέλο", lab, `Πού πάει πρώτα: <b>↑ ${up}%</b> (${px(r.c + k * r.atr)}) / ↓ ${100 - up}% (${px(r.c - k * r.atr)}) · ${r.sig ? `<b>ισχυρό σήμα ${r.sig > 0 ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"}</b>` : "κάτω από το όριο σήματος"}. <i>→ ${r.sig ? "Το μοντέλο δίνει σήμα." : up >= 55 ? "Ελαφρά προς τα πάνω, όχι αρκετά για σήμα." : up <= 45 ? "Ελαφρά προς τα κάτω, όχι αρκετά για σήμα." : "Χωρίς άποψη."}</i>`, v]) }
    else F.push(["🧠", "Μοντέλο", "4H", `Υπολογίζεται… <i>→ ανανεώνεται στο κλείσιμο κάθε 4ωρου.</i>`, 0]) }
  // 7 νέα
  { let E = []; try { E = Array.isArray(EVENTS) ? EVENTS : [] } catch (e) { E = [] } const n = Date.now();
    const usd_ = E.filter(e => e.country === "USD" && e.t > n - 30 * 6e4), nx = usd_[0], inWin = nx && nx.t - n <= 36e5 && nx.t - n >= -30 * 6e4;
    const other = E.filter(e => e.country !== "USD" && e.t > n && e.t < n + 12 * 36e5).slice(0, 2).map(e => e.country + " " + e.title).join(", ");
    F.push(["📅", "Νέα", "Ημερολόγιο", nx ? `Επόμενο μεγάλο από ΗΠΑ: <b>${nx.title} ${dA(nx.t)}</b> (${nx.t > n ? "σε " + dur(nx.t - n) : "μόλις βγήκε"})${other ? ". Επόμενες 12ω: " + other : ""}. <i>→ ${inWin ? "<b class=\"wa\">Μέσα στο παράθυρο αποχής (−1ω / +30′).</b>" : "Εκτός παραθύρου αποχής."}</i>` : "Δεν υπάρχει μεγάλο νέο ΗΠΑ στο ημερολόγιο. <i>→ Εκτός παραθύρου αποχής.</i>", 0, inWin]) }
  return { pic, F, s };
}

// ---------- απεικόνιση ----------
function render() {
  const c = $("mxCard"); if (!c || c.offsetParent === null || !window.TGL) return; const S = window.TGL.S;
  extra(S.sym); const r = factors();
  const sel = `<div class="mxSel">${MAIN.map(s => `<button data-s="${s}" class="${s === S.sym ? "on" : ""}">${nm(s)}</button>`).join("")}<select class="btn" id="mxSym">${SY.map(s => `<option value="${s}"${s === S.sym ? " selected" : ""}>${nm(s)}</option>`).join("")}</select></div>`;
  if (!r) { c.innerHTML = `<h3 style="margin:0">🧭 Τι λένε όλα μαζί</h3>${sel}<p class="mut">Φόρτωση…</p>`; wire(c); return }
  const F = r.F, up = F.filter(f => f[4] > 0).length, dn = F.filter(f => f[4] < 0).length, ne = F.length - up - dn, win = F.some(f => f[5]);
  const verdict = up - dn >= 3 ? ["up", "ΑΝΟΔΙΚΗ"] : dn - up >= 3 ? ["dn", "ΠΤΩΤΙΚΗ"] : ["wa", "ΜΙΚΤΗ"]; const lean = verdict[1] === "ΜΙΚΤΗ" ? (up > dn ? " · γέρνει πάνω" : dn > up ? " · γέρνει κάτω" : " · ισορροπία") : "";
  // επεξήγηση από τους παράγοντες
  const g = n => F.find(f => f[1] === n) || [, , , "", 0]; const tr = g("Μεγάλη τάση")[4], va = g("Αξία (AMT)")[4], who = strip(g("Ποιος μπαίνει")[3]), rm = g("Πραγματικά λεφτά")[4];
  const sents = [];
  sents.push(va > 0 ? "Η τιμή κρατάει πάνω από τη χθεσινή αξία" : va < 0 ? "Η τιμή κρατάει κάτω από τη χθεσινή αξία" : "Η τιμή είναι μέσα στη χθεσινή αξία");
  if (/κλείνουν short/.test(who)) sents[0] += ", αλλά η κίνηση γίνεται <b>κυρίως από κλείσιμο short</b>, όχι από νέα λεφτά"; else if (/νέα long/.test(who)) sents[0] += " και μπαίνουν <b>νέα long</b>"; else if (/νέα short/.test(who)) sents[0] += " και μπαίνουν <b>νέα short</b>";
  sents[0] += ".";
  if (tr !== 0 && Math.sign(tr) !== Math.sign(va) && va !== 0) sents.push(`Η μεγάλη τάση είναι ${tr < 0 ? "καθοδική" : "ανοδική"}, άρα η σημερινή κίνηση πάει κόντρα της.`); else if (tr !== 0) sents.push(`Η μεγάλη τάση είναι ${tr < 0 ? "καθοδική" : "ανοδική"}.`);
  if (rm < 0) sents.push("Τα πραγματικά λεφτά δεν στηρίζουν την άνοδο."); if (rm > 0) sents.push("Τα πραγματικά λεφτά αγοράζουν.");
  sents.push(verdict[1] === "ΜΙΚΤΗ" ? "<b>Οι παράγοντες διαφωνούν — καμία καθαρή πλευρά.</b>" : `<b>Οι περισσότεροι παράγοντες λένε ${verdict[1] === "ΑΝΟΔΙΚΗ" ? "πάνω" : "κάτω"}.</b>`);
  if (win) sents.push('<b class="wa">⚠️ Είμαστε στο παράθυρο αποχής για νέα.</b>');
  // τι θα άλλαζε την εικόνα
  const P = r.pic.P, ups = (r.pic.up || []).slice(0, 1), dns = (r.pic.dn || []).slice(0, 1);
  const chg = `${ups.length ? `<span class="up">▲ Πιο ανοδική</span> αν κλείσει 4ωρο πάνω από <b>${px(ups[0][1])}</b> (${ups[0][0]}) <b>με νέο OI</b>${["BTCUSDT", "ETHUSDT", "SOLUSDT"].includes(r.s) ? " και θετικό Coinbase premium" : ""}.` : ""}${dns.length ? `<br><span class="dn">▼ Πιο πτωτική</span> αν κλείσει 15′ κάτω από <b>${px(dns[0][1])}</b> (${dns[0][0]}) με νέα short.` : ""}`;
  c.innerHTML = `<h3 style="margin:0 0 2px">🧭 Τι λένε όλα μαζί</h3>${sel}
  <div class="tpT" style="font:700 10.5px ui-monospace,Menlo,monospace;letter-spacing:1.3px;color:#7f8fa8">ΑΝΑΓΝΩΣΗ ${hA(Date.now())} · ${nm(r.s).toUpperCase()} ${px(P)} · ΑΝΑ 15″</div>
  <div class="mxV ${verdict[0]}">ΕΙΚΟΝΑ: ${verdict[1]}<span style="font-size:16px;color:#cdd8ea">${lean}</span></div>
  <div class="mxMeter">${Array(dn).fill('<span style="background:#ef4444"></span>').join("")}${Array(ne).fill('<span style="background:#475569"></span>').join("")}${Array(up).fill('<span style="background:#22c55e"></span>').join("")}</div>
  <div style="display:flex;justify-content:space-between;font-size:12.5px"><span class="dn">${dn} υπέρ πτώσης</span><span class="mut">${ne} ουδέτερα</span><span class="up">${up} υπέρ ανόδου</span></div>
  <div class="mxSum">${sents.join(" ")}</div>
  ${F.map(f => `<div class="mxF"><div class="i">${f[0]}</div><div><div class="n">${f[1]}</div><div class="s">${f[2]}</div></div><div class="w">${f[3]}</div><div class="mxB ${f[4] > 0 ? "mxU" : f[4] < 0 ? "mxD" : "mxN"}">${f[4] > 0 ? (f[4] < 1 ? "πάνω (λίγο)" : "πάνω") : f[4] < 0 ? (f[4] > -1 ? "κάτω (λίγο)" : "κάτω") : "ουδέτερο"}</div></div>`).join("")}
  <div class="mxChg"><div style="font:700 10.5px ui-monospace,Menlo,monospace;letter-spacing:1.3px;color:#7f8fa8;margin-bottom:4px">ΤΙ ΘΑ ΑΛΛΑΖΕ ΤΗΝ ΕΙΚΟΝΑ</div>${chg || "—"}</div>
  <p class="sm mut" style="margin:10px 0 0">Μετράμε ανεξάρτητους παράγοντες: OI, delta και funding μετράνε μαζί ως ένας. Ανάγνωση της αγοράς, όχι σήμα ή εντολή. Η επιλογή νομίσματος αλλάζει και τη Ζωντανή.</p>`;
  wire(c);
}
function wire(c) {
  c.querySelectorAll(".mxSel button").forEach(b => b.onclick = () => go(b.dataset.s)); const s = c.querySelector("#mxSym"); if (s) s.onchange = e => go(e.target.value);
}
function go(s) { const sel = $("lvSym"); if (sel && sel.onchange) { sel.value = s; sel.onchange({ target: { value: s } }) } X.at = 0; setTimeout(render, 50); setTimeout(render, 2500) }

function boot() {
  const app = $("app"), lv = $("lvCard"); if (!app || app.style.display === "none" || !lv || !window.TGL || !window.TGL.win) { setTimeout(boot, 1000); return }
  if (!$("mxCard")) { const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    const c = document.createElement("div"); c.id = "mxCard"; c.className = "card"; c.dataset.tab = "live"; lv.parentNode.insertBefore(c, lv.nextSibling) }
  const sync = () => { const c = $("mxCard"); if (!c) return; c.dataset.tab = "live"; const on = document.querySelector("#tgNav button.on"); c.classList.toggle("tgHide", !!on && on.dataset.k !== "live") };
  document.addEventListener("click", e => { if (e.target.closest("#tgNav")) setTimeout(() => { sync(); render() }, 0) });
  let last = null; setInterval(() => { sync(); const s = window.TGL.S.sym; if (s !== last) { last = s; X.at = 0; render() } }, 1500);
  setInterval(() => { sync(); render() }, 15e3); setTimeout(render, 3000); setTimeout(render, 10000);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

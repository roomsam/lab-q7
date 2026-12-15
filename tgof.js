// TG Πρόβλεψη · Intel · «Order Flow Profile» (προσθετικό, μόνο ανάγνωση).
// Χθεσινά VAH/POC/VAL και σημερινό προφίλ VOLUME / DELTA / TPO από κεριά 1′ Binance με πραγματικό taker buy volume,
// μεγάλες εκτελέσεις (aggTrade) πάνω στο προφίλ. Δεν αλλάζει κανένα υπάρχον κουτί, μοντέλο, σήμα ή ειδοποίηση.
// Ημέρα = 00:00 UTC (02:00 Ελλάδα), ίδια με το TradingView indicator «TG Order Flow Profile».
(function () {
"use strict";
const API = "https://fapi.binance.com", WS = "wss://fstream.binance.com/market/ws/";
const $ = id => document.getElementById(id), fin = Number.isFinite;
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch (e) { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } } };
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v.toLocaleString("el-GR", { maximumFractionDigits: v >= 100 ? 2 : 4 });
const usd = v => { if (!fin(v)) return "—"; const a = Math.abs(v), s = v < 0 ? "−" : ""; return s + (a >= 1e9 ? (a / 1e9).toFixed(2).replace(".", ",") + " δισ." : a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(".", ",") + " εκ." : Math.round(a / 1e3) + " χιλ.") };
const sus = v => !fin(v) ? "—" : (v > 0 ? "+" : "") + usd(v);
const hA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const DAY = 864e5, BIG = { BTCUSDT: 5e5, ETHUSDT: 3e5, XAUUSDT: 2e5, SOLUSDT: 2e5 }, big = s => BIG[s] || 1e5;
const OF = { pause: 0, sym: null, k: [], ky: [], at: 0, err: null, busy: false, ws: null, wsSym: null, bigs: [], open: ls.get("tg.of.open", true) };

async function J(u) { // σέβεται τα όρια της Binance: σε 418/429 σταματά τελείως για όσο ζητά (το λιγότερο 10′)
  if (Date.now() < OF.pause) throw new Error("παύση ορίου Binance");
  const r = await fetch(u); if (r.status === 418 || r.status === 429) { const ra = +r.headers.get("Retry-After"); OF.pause = Date.now() + Math.max(6e5, fin(ra) ? ra * 1e3 : 0); throw new Error("όριο Binance · παύση ως " + hA(OF.pause)) }
  if (!r.ok) throw new Error("HTTP " + r.status); return r.json() }
async function k1(sym, from, to) { // κεριά 1′ [from,to) — σε κομμάτια των 1000 (βάρος 5 αντί 10)
  const out = []; let s = from;
  while (s < to) { const a = await J(`${API}/fapi/v1/klines?symbol=${sym}&interval=1m&startTime=${s}&endTime=${to - 1}&limit=1000`); if (!a.length) break;
    for (const x of a) out.push({ t: +x[0], h: +x[2], l: +x[3], c: +x[4], v: +x[5], b: +x[9] }); s = +a[a.length - 1][0] + 6e4; if (a.length < 1000) break }
  return out;
}
function stepOf(p, mt) { let s = p * 0.0005; const e = Math.pow(10, Math.floor(Math.log10(s))), m = s / e; s = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; return Math.max(s, mt || 0) }
function profile(K, step) { // όγκος και delta μοιρασμένα ομοιόμορφα στο εύρος κάθε κεριού 1′· TPO = περίοδοι 30′ που άγγιξαν τη γραμμή
  const V = new Map(), D = new Map(), T = new Map(), seen = new Set();
  for (const x of K) { const lo = Math.floor(x.l / step), hi = Math.floor(x.h / step), n = hi - lo + 1, dv = (2 * x.b - x.v) / n, vv = x.v / n, per = Math.floor(x.t / 18e5);
    for (let i = lo; i <= hi; i++) { V.set(i, (V.get(i) || 0) + vv); D.set(i, (D.get(i) || 0) + dv); const key = per + ":" + i; if (!seen.has(key)) { seen.add(key); T.set(i, (T.get(i) || 0) + 1) } } }
  if (!V.size) return null;
  let poc = null, tot = 0; for (const [i, v] of V) { tot += v; if (poc === null || v > V.get(poc)) poc = i }
  let a = poc, b = poc, acc = V.get(poc); // 70% value area, επέκταση προς τη μεγαλύτερη πλευρά
  while (acc < tot * 0.7) { const up = V.get(b + 1) || 0, dn = V.get(a - 1) || 0; if (!up && !dn && !V.has(b + 1) && !V.has(a - 1)) break; if (up >= dn) { b++; acc += up } else { a--; acc += dn } }
  let tpoc = null; for (const [i, n] of T) if (tpoc === null || n > T.get(tpoc)) tpoc = i;
  return { V, D, T, step, poc, tpoc, vah: (b + 1) * step, val: a * step, pocPx: (poc + 0.5) * step, tot };
}
async function pull(sym) {
  if (OF.busy) return; OF.busy = true;
  try { const now = Date.now(), d0 = Math.floor(now / DAY) * DAY;
    if (OF.sym !== sym || !OF.ky.length || OF.kyDay !== d0) { const ck = "tg.of.y." + sym; let c = ls.get(ck, null);
      if (!c || c.d !== d0) { c = { d: d0, k: await k1(sym, d0 - DAY, d0) }; if (c.k.length > 1300) ls.set(ck, c) } OF.ky = c.k; OF.kyDay = d0; OF.k = [] }
    if (OF.sym !== sym || !OF.k.length || OF.k[0].t < d0) OF.k = await k1(sym, d0, now + 6e4); // πλήρης φόρτωση μία φορά
    else { const tail = await k1(sym, OF.k[OF.k.length - 1].t, now + 6e4); const t0 = tail.length ? tail[0].t : Infinity; OF.k = OF.k.filter(x => x.t < t0).concat(tail) } // μετά μόνο τα τελευταία λεπτά
    OF.sym = sym; OF.at = Date.now(); OF.err = null;
  } catch (e) { OF.err = "Δεν φόρτωσαν κεριά Binance (" + e.message + ")" } finally { OF.busy = false }
}
const bk = (s, d0) => "tg.of.big." + s + "." + d0;
function stream(sym) {
  if (OF.ws && OF.wsSym === sym && OF.ws.readyState <= 1) return;
  try { if (OF.ws) OF.ws.close() } catch (e) { } if (OF.wsSym !== sym) OF.bigs = ls.get(bk(sym, Math.floor(Date.now() / DAY) * DAY), []); OF.wsSym = sym;
  try { const w = new WebSocket(WS + sym.toLowerCase() + "@aggTrade"); OF.ws = w;
    w.onmessage = ev => { try { const m = JSON.parse(ev.data); if (m.s !== OF.wsSym) return; const p = +m.p, v = p * +m.q; if (v < big(m.s)) return;
      const d0 = Math.floor(+m.T / DAY) * DAY; OF.bigs.unshift([+m.T, p, v, !m.m]); OF.bigs = OF.bigs.filter(x => x[0] >= d0).slice(0, 300); ls.set(bk(m.s, d0), OF.bigs) } catch (e) { } };
    w.onclose = () => { if (OF.ws === w) OF.ws = null } } catch (e) { }
}

function render() {
  const host = $("inOF"); if (!host) return; const I = window.TGINTEL, sym = I.E.sym;
  const head = `<summary class="ofS"><span class="ofI">▤</span><span class="ofTt"><b>Order Flow Profile</b><span>Volume · Delta · TPO ανά τιμή · χθεσινή αξία · μεγάλες εκτελέσεις</span></span><span class="ofLive ${OF.ws ? "on" : ""}">${OF.ws ? "● ΖΩΝΤΑΝΟ" : "○"}</span></summary>`;
  if (OF.err && !(OF.sym === sym && OF.k.length && OF.ky.length)) { host.innerHTML = `<details class="ofCard" ${OF.open ? "open" : ""}>${head}<div class="ofB ofM">${OF.err}. Ξαναδοκιμάζει αργότερα.</div></details>`; return }
  if (OF.sym !== sym || !OF.k.length || !OF.ky.length) { host.innerHTML = `<details class="ofCard" ${OF.open ? "open" : ""}>${head}<div class="ofB ofM">φορτώνει κεριά 1′ (σήμερα + χθες)…</div></details>`; return }
  const last = OF.k[OF.k.length - 1].c, step = stepOf(last), Y = profile(OF.ky, step), P = profile(OF.k, step); if (!Y || !P) return;
  // εύρος γραμμών: σημερινό εύρος + χθεσινά VAH/VAL αν είναι κοντά
  let hi = Math.max(...P.V.keys()), lo = Math.min(...P.V.keys()); const span = hi - lo + 1, yh = Math.floor((Y.vah - 1e-9) / step), yl = Math.floor(Y.val / step);
  if (yh > hi && yh - hi <= span * 0.6) hi = yh; if (yl < lo && lo - yl <= span * 0.6) lo = yl;
  let g = 1; while ((hi - lo + 1) / g > 70) g++; // ομαδοποίηση για να χωράει στο κινητό
  const rows = []; for (let i = Math.floor(hi / g) * g; i >= Math.floor(lo / g) * g; i -= g) { let v = 0, d = 0, t = 0; for (let j = i; j < i + g; j++) { v += P.V.get(j) || 0; d += P.D.get(j) || 0; t = Math.max(t, P.T.get(j) || 0) } rows.push({ i, a: i * step, b: (i + g) * step, v, d, t }) }
  const mv = Math.max(...rows.map(r => r.v)) || 1, md = Math.max(...rows.map(r => Math.abs(r.d))) || 1, mt = Math.max(...rows.map(r => r.t)) || 1;
  const inR = (r, p) => p >= r.a && p < r.b, today0 = Math.floor(Date.now() / DAY) * DAY, bigs = OF.bigs.filter(x => x[0] >= today0);
  const where = p => p > Y.vah ? "πάνω" : p < Y.val ? "κάτω" : "μέσα";
  // κενές γραμμές (χωρίς όγκο σήμερα, χωρίς επίπεδο) ανάμεσα σε επίπεδα: συμπτύσσονται σε μία
  const isLv = r => inR(r, Y.vah - 1e-9) || inR(r, Y.pocPx) || inR(r, Y.val) || inR(r, last), RW = [];
  for (let k = 0; k < rows.length;) { if (rows[k].v || isLv(rows[k])) { RW.push(rows[k]); k++; continue } let e = k; while (e < rows.length && !rows[e].v && !isLv(rows[e])) e++;
    if (e - k > 2) RW.push({ gap: true, a: rows[e - 1].a, b: rows[k].b }); else for (let j = k; j < e; j++) RW.push(rows[j]); k = e }
  const body = RW.map(r => { if (r.gap) return `<div class="ofR ofGap"><span class="ofP">⋮</span><span class="ofM" style="grid-column:2/6">κενό ${px(r.a)}–${px(r.b)}</span></div>`;
    const tags = []; if (inR(r, Y.vah - 1e-9)) tags.push(`<i class="ofL vah">χθ. VAH</i>`); if (inR(r, Y.pocPx)) tags.push(`<i class="ofL poc">χθ. POC</i>`); if (inR(r, Y.val)) tags.push(`<i class="ofL val">χθ. VAL</i>`);
    const bb = bigs.filter(x => inR(r, x[1])), bv = bb.reduce((s, x) => s + (x[3] ? x[2] : -x[2]), 0), cur = inR(r, last), isPoc = r.i <= P.poc && P.poc < r.i + g, isT = r.i <= P.tpoc && P.tpoc < r.i + g;
    const dw = Math.abs(r.d) / md * 50;
    return `<div class="ofR${cur ? " cur" : ""}${tags.length ? " lv" : ""}"><span class="ofP">${px(r.a)}</span>
      <span class="ofC"><span class="ofV" style="width:${r.v / mv * 100}%;background:${isPoc ? "#e040fb" : "#6b7280"}"></span></span>
      <span class="ofC ofDc"><span style="${r.d >= 0 ? "left:50%" : "right:50%"};width:${dw}%;background:${r.d >= 0 ? "#4dd0e1" : "#8c6cf0"}"></span></span>
      <span class="ofC"><span class="ofV" style="width:${r.t / mt * 100}%;background:${isT ? "#e6cf9a" : "#8a7a5c"}"></span></span>
      <span class="ofX">${bb.length ? `<b class="${bv >= 0 ? "up" : "dn"}">🐋${bb.length}</b>` : ""}${tags.join("")}${cur ? `<i class="ofL now">τιμή</i>` : ""}</span></div>` }).join("");
  // σύνοψη
  const near = rows.filter(r => r.b > last - 2 * step * g && r.a < last + 2 * step * g), dNear = near.reduce((s, r) => s + r.d, 0) * last, dDay = [...P.D.values()].reduce((s, x) => s + x, 0) * last;
  const pos = where(last), posTxt = pos === "πάνω" ? `<b class="up">πάνω από το χθεσινό VAH</b>` : pos === "κάτω" ? `<b class="dn">κάτω από το χθεσινό VAL</b>` : `<b>μέσα στη χθεσινή αξία</b>`;
  const cnt = k => bigs.filter(x => where(x[1]) === k), bs = a => { const b = a.filter(x => x[3]).reduce((s, x) => s + x[2], 0), s = a.filter(x => !x[3]).reduce((s, x) => s + x[2], 0); return `${a.length} · <span class="up">Α ${usd(b)}</span> / <span class="dn">Π ${usd(s)}</span>` };
  const list = bigs.slice(0, 12).map(x => `<div class="ofT"><span>${hA(x[0])}</span><span>${px(x[1])}</span><span class="${x[3] ? "up" : "dn"}">${x[3] ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"} ${usd(x[2])}</span><span class="ofM">${where(x[1])}</span></div>`).join("");
  host.innerHTML = `<details class="ofCard" ${OF.open ? "open" : ""}>${head}<div class="ofB">
    <div class="ofK"><div><span>Τιμή</span><b>${px(last)}</b><em>${posTxt}</em></div>
      <div><span>Χθες VAH / POC / VAL</span><b>${px(Y.vah)} / ${px(Y.pocPx)} / ${px(Y.val)}</b><em>κεριά 1′ με taker volume</em></div>
      <div><span>Σήμερα VAH / POC / VAL</span><b>${px(P.vah)} / ${px(P.pocPx)} / ${px(P.val)}</b><em>TPO POC ${px((P.tpoc + 0.5) * step)}${P.tpoc !== P.poc ? " · <b class='wa'>όγκος ≠ χρόνος</b>" : ""}</em></div>
      <div><span>Delta ημέρας · στην τρέχουσα τιμή (±2 γρ.)</span><b><span class="${dDay >= 0 ? "up" : "dn"}">${sus(dDay)}</span> · <span class="${dNear >= 0 ? "up" : "dn"}">${sus(dNear)}</span></b><em>θετικό = αγοραστές market</em></div></div>
    <div class="ofH"><span>Τιμή</span><span>VOLUME</span><span>DELTA</span><span>TPO</span><span></span></div>
    <div class="ofGrid">${body}</div>
    <div class="ofSub">🐋 Μεγάλες εκτελέσεις σήμερα (≥ ${usd(big(sym))}) · σε σχέση με τη χθεσινή αξία</div>
    <div class="ofK3"><div><span>πάνω από VAH</span><b>${bs(cnt("πάνω"))}</b></div><div><span>μέσα</span><b>${bs(cnt("μέσα"))}</b></div><div><span>κάτω από VAL</span><b>${bs(cnt("κάτω"))}</b></div></div>
    <div class="ofTape">${list || `<div class="ofM">καμία ακόμα</div>`}</div>
    ${OF.err ? `<div class="ofM wa">⚠ ${OF.err} — δείχνει τα τελευταία δεδομένα</div>` : ""}<div class="ofM ofN">Γραμμή ${px(step * g)}. Ημέρα από 02:00 Ελλάδας (00:00 UTC). Volume/Delta: κεριά 1′ Binance futures, ο όγκος κάθε λεπτού μοιράζεται ομοιόμορφα στο εύρος του — κοντά στο πραγματικό, όχι footprint ανά tick. Οι μεγάλες εκτελέσεις καταγράφονται μόνο όσο είναι ανοιχτή η σελίδα, και είναι εκτελεσμένες συναλλαγές — όχι εντολές που περιμένουν στο βιβλίο. Εικόνα για ανάγνωση, όχι σήμα.</div>
  </div></details>`;
}
const CSS = `#inOF{margin-top:10px}#inOF .ofCard{border:1px solid #1d2a42;border-radius:14px;background:linear-gradient(180deg,#0d1422,#0a0f1a)}
#inOF .ofS{list-style:none;display:flex;gap:10px;align-items:center;padding:10px 12px;cursor:pointer}#inOF .ofS::-webkit-details-marker{display:none}
#inOF .ofI{width:34px;height:34px;flex:0 0 34px;border:1px solid #1d2a42;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:16px;color:#e040fb}
#inOF .ofTt{display:flex;flex-direction:column;flex:1;min-width:0}#inOF .ofTt span{font-size:11.5px;color:#7f8fa8}#inOF .ofLive{font-size:11px;color:#55627a;font-weight:800}#inOF .ofLive.on{color:#22c55e}
#inOF .ofB{padding:0 12px 12px}#inOF .ofM{color:#7f8fa8;font-size:11.5px}#inOF .ofN{margin-top:8px;line-height:1.45}
#inOF .ofK{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}#inOF .ofK>div,#inOF .ofK3>div{border:1px solid #1d2a42;border-radius:10px;padding:7px 9px;background:#0b111d;display:flex;flex-direction:column;gap:2px;min-width:0}
#inOF .ofK span,#inOF .ofK3 span{font-size:10.5px;color:#7f8fa8;text-transform:uppercase;letter-spacing:.3px}#inOF .ofK b{font-size:13.5px;font-variant-numeric:tabular-nums}#inOF .ofK em{font-style:normal;font-size:11px;color:#9fb0c8}
#inOF .ofK3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}#inOF .ofK3 b{font-size:11.5px;font-weight:700}
#inOF .ofH,#inOF .ofR{display:grid;grid-template-columns:62px 1fr 1fr 1fr 74px;gap:4px;align-items:center}#inOF .ofH{margin:10px 0 3px;font-size:10px;color:#7f8fa8;font-weight:800;letter-spacing:.4px}
#inOF .ofGrid{border-top:1px solid #131d30}#inOF .ofR{height:11px;font-size:9.5px;font-variant-numeric:tabular-nums}#inOF .ofR.lv{background:rgba(96,165,250,.06)}#inOF .ofGap{height:14px;white-space:nowrap}#inOF .ofR.cur{background:rgba(245,179,1,.14)}
#inOF .ofP{color:#7f8fa8;text-align:right;padding-right:3px}#inOF .ofC{position:relative;height:8px}#inOF .ofV{position:absolute;left:0;top:0;bottom:0;border-radius:2px}
#inOF .ofDc::before{content:"";position:absolute;left:50%;top:-1px;bottom:-1px;border-left:1px solid #2a3a55}#inOF .ofDc>span{position:absolute;top:0;bottom:0;border-radius:2px}
#inOF .ofX{display:flex;gap:3px;white-space:nowrap;overflow:hidden}#inOF .ofL{font-style:normal;font-weight:800;font-size:9px;padding:0 3px;border-radius:3px}
#inOF .ofL.vah{color:#f87171;background:rgba(248,113,113,.12)}#inOF .ofL.val{color:#4ade80;background:rgba(74,222,128,.12)}#inOF .ofL.poc{color:#e040fb;background:rgba(224,64,251,.12)}#inOF .ofL.now{color:#f5b301;background:rgba(245,179,1,.15)}
#inOF .ofSub{margin:12px 0 6px;font-size:12px;font-weight:800;color:#b7c3d6}#inOF .ofTape{margin-top:6px;max-height:200px;overflow-y:auto}
#inOF .ofT{display:grid;grid-template-columns:44px 1fr 1.6fr 44px;gap:6px;font-size:11.5px;padding:3px 0;border-bottom:1px solid #131d30;font-variant-numeric:tabular-nums}
#inOF .up{color:#22c55e}#inOF .dn{color:#ef4444}#inOF .wa{color:#f5b301}`;
const visible = () => { const c = $("inCard"); return !!c && !c.classList.contains("tgHide") && !document.hidden };
function boot() {
  const body = $("inBody"); if (!body || !window.TGINTEL) return false; if ($("inOF")) return true;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const host = document.createElement("div"); host.id = "inOF"; const after = $("inP2") || body; after.insertAdjacentElement("afterend", host);
  host.addEventListener("toggle", e => { if (e.target.classList && e.target.classList.contains("ofCard")) { OF.open = e.target.open; ls.set("tg.of.open", OF.open) } }, true);
  let n = 0;
  const tick = async () => { if (!visible()) { if (OF.ws && document.hidden) { try { OF.ws.close() } catch (e) { } OF.ws = null } return }
    const sym = window.TGINTEL.E.sym; stream(sym);
    if ((OF.sym !== sym || Date.now() - OF.at > 30e3) && Date.now() >= OF.pause) { if (OF.sym !== sym) { OF.k = []; OF.ky = []; render() } await pull(sym); if (OF.err) OF.at = Date.now() }
    if (n++ % 3 === 0 || OF.sym !== sym) render() };
  tick(); setInterval(tick, 2000); return true;
}
const iv = setInterval(() => { if (boot()) clearInterval(iv) }, 700);
})();

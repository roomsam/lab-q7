// TG Πρόβλεψη · προσθήκες εμφάνισης (1–5). Μόνο προσθέτει· δεν αλλάζει καμία υπάρχουσα κάρτα, μοντέλο ή σήμα.
// 1 Πού πάει πρώτα · 2 Σκάλα επιπέδων · 3 Ζωντανή ροή · 4 Ταινία νομισμάτων (στη «Ζωντανή»)
// 5 Κάρτα νέου σήματος με ρεκόρ (πάνω από όλες τις καρτέλες, με ήχο).
(function () {
"use strict";
const API = "https://fapi.binance.com", $ = id => document.getElementById(id), fin = Number.isFinite;
const SY = ["BTCUSDT","ETHUSDT","SOLUSDT","XAUUSDT","XRPUSDT","BNBUSDT","DOGEUSDT","ADAUSDT","AVAXUSDT","LINKUSDT","SUIUSDT","LTCUSDT","HYPEUSDT","AAVEUSDT","BCHUSDT","DOTUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","TONUSDT","TRXUSDT","XMRUSDT","ZECUSDT"];
const nm = s => s === "XAUUSDT" ? "XAU" : s.replace("USDT", "");
const ls = { get(k) { try { return localStorage.getItem(k) } catch (e) { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } } };
const px = v => !fin(v) ? "—" : v >= 1000 ? v.toLocaleString("el-GR", { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4);
const pc = (v, d = 2) => !fin(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",") + "%";
const usd = v => !fin(v) ? "—" : (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1).replace(".", ",") + " εκ." : Math.round(Math.abs(v) / 1e3) + " χιλ.") + " $";
const tA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const hA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
const BIG = { BTCUSDT: 1e5, ETHUSDT: 5e4, XAUUSDT: 5e4, SOLUSDT: 2.5e4 }, big = s => BIG[s] || 1e4;
const TFL = { "4h3": "4H v3", "4h2": "4H v2", "4h": "4H" };
const sym = () => window.TGL.S.sym;

const CSS = `
#tpCard{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}#tpCard>*{min-width:0}
.tpH{font:800 12px -apple-system,Inter,sans-serif;letter-spacing:2px;text-transform:uppercase;color:#cdd8ea;display:flex;align-items:center;gap:10px;margin:2px 0 8px}.tpH:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,#2a3a5a,transparent)}
.tpBox{border:1px solid #1d2a42;border-radius:16px;padding:13px 14px;background:linear-gradient(180deg,#0e1626,#0a101b)}
.tpT{font:700 10.5px ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:1.3px;text-transform:uppercase;color:#7f8fa8}
.tpRow{display:flex;justify-content:space-between;align-items:center;gap:8px;font-variant-numeric:tabular-nums}
.tpBar{display:flex;height:30px;border-radius:11px;overflow:hidden;margin:10px 0 7px;border:1px solid #233352}.tpBar div{display:flex;align-items:center;padding:0 10px;font-weight:800;font-size:13.5px;white-space:nowrap;min-width:0}
.tpLad{display:grid;grid-template-columns:auto 1fr auto;font-variant-numeric:tabular-nums}.tpLad>div{padding:6px 8px;border-bottom:1px solid #141e31;font-size:13.5px}
.tpLv{position:relative;z-index:0}.tpLv i{position:absolute;left:0;top:4px;bottom:4px;border-radius:6px;opacity:.33;z-index:-1}
.tpNow{background:linear-gradient(90deg,rgba(59,130,246,.35),rgba(59,130,246,.05));font-weight:850}
.tpFlow{display:flex;height:14px;border-radius:99px;overflow:hidden;margin:8px 0;background:#1d2a42}
.tpTape div{display:flex;justify-content:space-between;gap:8px;padding:5px 10px;border-radius:10px;margin-top:5px;font:600 12.5px ui-monospace,Menlo,monospace}
.tpB{background:rgba(34,197,94,.10);border:1px solid rgba(34,197,94,.3)}.tpS{background:rgba(239,68,68,.10);border:1px solid rgba(239,68,68,.3)}
.tpTick{position:relative;height:46px;overflow:hidden;border:1px solid #22304a;border-radius:16px;background:#0a101b;padding:8px 0;-webkit-mask-image:linear-gradient(90deg,transparent,#000 4%,#000 96%,transparent)}
.tpTrk{position:absolute;left:0;top:8px;display:inline-flex;gap:8px;white-space:nowrap;animation:tpRun 70s linear infinite;padding-left:8px}.tpTick:hover .tpTrk,.tpTick:active .tpTrk{animation-play-state:paused}
@keyframes tpRun{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.tpK{display:inline-flex;gap:6px;align-items:center;padding:5px 10px;border-radius:99px;background:#0e1626;border:1px solid #1d2a42;font-weight:700;font-size:13px;cursor:pointer;color:#e8eef7}.tpK.on{border-color:rgba(59,130,246,.7);box-shadow:0 0 14px rgba(59,130,246,.3)}
#tpSig{position:sticky;top:6px;z-index:50;margin:0 auto 12px;max-width:1100px}
.tpSigC{border-radius:20px;padding:14px 16px;background:linear-gradient(180deg,#0f1a2e,#0a111d);box-shadow:0 10px 40px rgba(0,0,0,.5)}
.tpSigC.L{border:1px solid rgba(34,197,94,.6);background:radial-gradient(500px 200px at 0% 0%,rgba(34,197,94,.2),transparent 70%),linear-gradient(180deg,#0f1a2e,#0a111d)}
.tpSigC.S{border:1px solid rgba(239,68,68,.6);background:radial-gradient(500px 200px at 0% 0%,rgba(239,68,68,.2),transparent 70%),linear-gradient(180deg,#0f1a2e,#0a111d)}
.tpG3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.tpG3>div{border:1px solid #1d2a42;border-radius:13px;padding:8px 10px;background:#0b1220}.tpG3 b{display:block;font-size:17px;margin-top:2px;font-variant-numeric:tabular-nums}
.tpX{background:none;border:1px solid #2a3a5a;color:#b7c3d6;border-radius:99px;padding:3px 10px;cursor:pointer}
@media(max-width:640px){.tpG3 b{font-size:15px}.tpLad>div{font-size:12.5px;padding:5px 6px}}`;

const Q = { depth: null, depthAt: 0, tk: null, tkAt: 0, ws: null, wsSym: null, tr: [], bigs: [], loading: false };

// ---------- 1 · Πού πάει πρώτα (από το μοντέλο 4H της σελίδας) ----------
function modelTf() { if (typeof MODELS === "undefined" || !MODELS) return null; for (const tf of ["4h3", "4h2", "4h"]) if (MODELS[tf]) return tf; return null }
function first() {
  const tf = modelTf(), C = tf && typeof CACHE !== "undefined" ? CACHE[tf] : null, r = C && C.rows ? C.rows[sym()] : null;
  if (!r) return `<div class="tpBox"><div class="tpT">Πού πάει πρώτα · ${tf ? TFL[tf] : "4H"}</div><div class="mut" style="margin-top:6px">${Q.loading ? "υπολογίζει το μοντέλο…" : "περιμένει το μοντέλο (ξεκλείδωμα)"}</div></div>`;
  const N = MODELS[tf].N || 6, k = MODELS[tf].k || 1, up = Math.round(r.p * 100), dn = 100 - up, lean = up >= 55 ? ["up", "γέρνει ΠΑΝΩ"] : dn >= 55 ? ["dn", "γέρνει ΚΑΤΩ"] : ["mut", "ισορροπία"];
  return `<div class="tpBox"><div class="tpRow"><div class="tpT">Πού πάει πρώτα · ${TFL[tf]} · επόμενα ${N} κεριά 4ω · κλείσιμο ${hA(C.latest + 144e5)}</div><span class="ldChip c-${lean[0]}">${lean[1]}</span></div>
  <div class="tpBar"><div style="width:${Math.max(up, 12)}%;background:linear-gradient(90deg,rgba(34,197,94,.6),rgba(34,197,94,.25))">↑ ${up}%</div><div style="width:${Math.max(dn, 12)}%;justify-content:flex-end;background:linear-gradient(90deg,rgba(239,68,68,.25),rgba(239,68,68,.6))">${dn}% ↓</div></div>
  <div class="tpRow"><span class="up">↑ ${px(r.c + k * r.atr)} <span class="mut">(+${k} ATR)</span></span><span class="dn">${px(r.c - k * r.atr)} ↓ <span class="mut">(−${k} ATR)</span></span></div>
  <div class="sm mut" style="margin-top:6px">Ποιο επίπεδο χτυπιέται πρώτο. ${r.sig ? `<b class="${r.sig > 0 ? "up" : "dn"}">Ισχυρό σήμα ${r.sig > 0 ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"}</b>` : "Κάτω από το όριο σήματος → ένδειξη, όχι σήμα."}</div></div>`;
}

// ---------- 2 · Σκάλα επιπέδων ----------
async function depth(s) { if (Q.depthSym === s && Date.now() - Q.depthAt < 60e3) return; Q.depthAt = Date.now(); Q.depthSym = s; try { const d = await (await fetch(`${API}/fapi/v1/depth?symbol=${s}&limit=500`)).json(); Q.depth = d } catch (e) { } }
function walls(P) {
  const d = Q.depth; if (!d || Q.depthSym !== sym() || !fin(P)) return []; const bin = P * 0.001, out = [];
  for (const [side, arr] of [["ask", d.asks], ["bid", d.bids]]) { const m = new Map(); for (const [p, q] of arr) { const x = +p, v = x * +q; if (Math.abs(x / P - 1) > 0.025) continue; const k = Math.round(x / bin); m.set(k, (m.get(k) || 0) + v) }
    const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2); for (const [k, v] of top) out.push([side === "ask" ? "🧱 τοίχος πωλήσεων" : "🧱 τοίχος αγορών", k * bin, v, side]) }
  return out;
}
function liqZones(P) {
  const L = Array.isArray(window.LIQ) ? window.LIQ.filter(x => x.s === sym() && Date.now() - x.t < 4 * 36e5) : []; if (!L.length || !fin(P)) return [];
  const bin = P * 0.0025, m = new Map(); for (const x of L) { const k = Math.round(x.p / bin) + "|" + x.side; m.set(k, (m.get(k) || 0) + x.v) }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).filter(e => e[1] >= big(sym()) * 5).map(([k, v]) => { const [b, sd] = k.split("|"); return [sd === "L" ? "🔥 ρευστοποιήθηκαν long (4ω)" : "🔥 ρευστοποιήθηκαν short (4ω)", +b * bin, v, "liq"] });
}
function ladder() {
  let pic = null; try { pic = window.TGL.picture() } catch (e) { } if (!pic || !fin(pic.P)) return `<div class="tpBox"><div class="tpT">Σκάλα επιπέδων</div><div class="mut" style="margin-top:6px">φόρτωση…</div></div>`;
  const P = pic.P, rows = [];
  for (const [n, v] of (pic.up || []).concat(pic.dn || [])) rows.push([n, v, NaN, n.includes("VAH") || n.includes("VAL") ? "va" : n.includes("POC") ? "poc" : "lv"]);
  for (const w of walls(P)) rows.push(w); for (const z of liqZones(P)) rows.push(z);
  const maxW = Math.max(1, ...rows.filter(r => fin(r[2])).map(r => r[2]));
  const col = { ask: "var(--dn)", bid: "var(--up)", liq: "var(--wa)", va: "#60a5fa", poc: "var(--wa)", lv: "#64748b" };
  const ab = rows.filter(r => r[1] > P).sort((a, b) => b[1] - a[1]).slice(-6), be = rows.filter(r => r[1] < P).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const line = r => { const d = (r[1] / P - 1) * 100, w = fin(r[2]) ? 25 + 70 * r[2] / maxW : Math.max(18, 60 - Math.abs(d) * 25); return `<div class="${r[3] === "ask" ? "dn" : r[3] === "bid" ? "up" : r[3] === "liq" ? "wa" : "mut"}">${px(r[1])}</div><div class="tpLv"><i style="width:${w.toFixed(0)}%;background:${col[r[3]]}"></i>${r[0]}${fin(r[2]) ? ` · ${usd(r[2])}` : ""}</div><div class="mut" style="text-align:right">${pc(d)}</div>` };
  return `<div class="tpBox"><div class="tpT" style="margin-bottom:6px">Σκάλα επιπέδων · ${nm(sym())}</div><div class="tpLad">${ab.map(line).join("")}<div class="tpNow">${px(P)}</div><div class="tpNow">● τιμή τώρα</div><div class="tpNow"></div>${be.map(line).join("")}</div>
  <div class="sm mut" style="margin-top:6px">Τοίχοι = μεγαλύτερες εντολές στο βιβλίο (±2,5%, ανά 60″). 🔥 = όπου έγιναν ρευστοποιήσεις τις τελευταίες 4ω (όσο η σελίδα είναι ανοιχτή). Οι υπόλοιπες γραμμές = τα επίπεδα της Ζωντανής.</div></div>`;
}

// ---------- 3 · Ζωντανή ροή (aggTrade stream) ----------
function stream(on) {
  const s = sym();
  if (!on) { if (Q.ws) { try { Q.ws.close() } catch (e) { } Q.ws = null; Q.wsSym = null } return }
  if (Q.ws && Q.wsSym === s) return; if (Q.ws) { try { Q.ws.close() } catch (e) { } } Q.tr = []; Q.bigs = []; Q.wsSym = s;
  try { const ws = new WebSocket(`wss://fstream.binance.com/market/ws/${s.toLowerCase()}@aggTrade`); Q.ws = ws;
    ws.onmessage = ev => { try { const m = JSON.parse(ev.data); const v = +m.p * +m.q, buy = !m.m, t = +m.T; Q.tr.push([t, buy ? v : 0, buy ? 0 : v]); if (v >= big(s)) { Q.bigs.unshift([t, +m.p, v, buy]); Q.bigs = Q.bigs.slice(0, 6) } } catch (e) { } };
    ws.onclose = () => { if (Q.ws === ws) { Q.ws = null; Q.wsSym = null } } } catch (e) { }
}
function flow() {
  const now = Date.now(); Q.tr = Q.tr.filter(x => now - x[0] < 3e5); let b = 0, s = 0; for (const x of Q.tr) { b += x[1]; s += x[2] } const tot = b + s, bp = tot ? Math.round(b / tot * 100) : NaN;
  return `<div class="tpBox"><div class="tpRow"><div class="tpT">Ζωντανή ροή · ${nm(sym())} · τελευταία 5′</div><div class="tpT ${Q.ws ? "up" : "mut"}">${Q.ws ? "● ΖΩΝΤΑΝΟ" : "σύνδεση…"}</div></div>
  ${fin(bp) ? `<div class="tpRow" style="margin-top:6px"><b class="up" style="font-size:20px">Αγορές ${bp}%</b><span class="mut">${usd(tot)}</span><b class="dn" style="font-size:20px">${100 - bp}% Πωλήσεις</b></div>
  <div class="tpFlow"><div style="width:${bp}%;background:linear-gradient(90deg,#16a34a,#22c55e)"></div><div style="width:${100 - bp}%;background:linear-gradient(90deg,#ef4444,#b91c1c)"></div></div>` : `<div class="mut" style="margin-top:6px">μαζεύει δεδομένα… (γεμίζει σε 5′)</div>`}
  <div class="tpT" style="margin-top:8px">🐋 Μεγάλες εκτελέσεις ≥ ${usd(big(sym()))}</div>
  <div class="tpTape">${Q.bigs.length ? Q.bigs.map(x => `<div class="${x[3] ? "tpB" : "tpS"}"><span>${tA(x[0])}</span><span>${px(x[1])}</span><span class="${x[3] ? "up" : "dn"}">${x[3] ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"} ${usd(x[2])}</span></div>`).join("") : `<div class="mut" style="padding:5px 0">καμία ακόμα</div>`}</div>
  <div class="sm mut" style="margin-top:6px">Αγορές/πωλήσεις market από τα συμβόλαια του Binance. Ένδειξη για τη στιγμή της εισόδου, όχι σήμα.</div></div>`;
}

// ---------- 4 · Ταινία νομισμάτων ----------
async function tickers() { if (Date.now() - Q.tkAt < 300e3) return; Q.tkAt = Date.now(); try { const a = await (await fetch(`${API}/fapi/v1/ticker/24hr`)).json(); Q.tk = new Map(a.map(x => [x.symbol, +x.priceChangePercent])) } catch (e) { } }
const DOT = { load: "🟢", shorts: "🔴", liq: "🔻", cover: "🔼", abs: "🟡" };
function sigOf(s) { for (const tf of ["4h3", "4h2", "4h"]) { const C = typeof CACHE !== "undefined" ? CACHE[tf] : null; const r = C && C.rows && C.rows[s]; if (r && r.sig) return r.sig } return 0 }
function tape() {
  const L = window.TGLOAD_LAST && window.TGLOAD_LAST.out ? window.TGLOAD_LAST.out : {};
  const one = s => { const ch = Q.tk ? Q.tk.get(s) : NaN, st = L[s] && L[s].st, sg = sigOf(s); return `<span class="tpK${s === sym() ? " on" : ""}" data-s="${s}">${nm(s)} <span class="${ch > 0 ? "up" : ch < 0 ? "dn" : "mut"}">${pc(ch, 1)}</span>${DOT[st] || ""}${sg ? (sg > 0 ? " ⚡↑" : " ⚡↓") : ""}</span>` };
  const items = SY.map(one).join("");
  return `<div><div class="tpTick"><div class="tpTrk">${items}${items}</div></div><div class="sm mut" style="margin-top:6px">🟢 φορτώνει long · 🔴 ανοίγουν short · 🔻 ρευστοποίηση · 🔼 κάλυψη · 🟡 απορρόφηση · ⚡ ισχυρό σήμα μοντέλου 4H. Πάτα νόμισμα → η Ζωντανή πάει σε αυτό.</div></div>`;
}
function pick(s) { const sel = $("lvSym"); if (!sel || !sel.onchange) return; sel.value = s; sel.onchange({ target: { value: s } }); stream(true); render() }

// ---------- 5 · Κάρτα νέου σήματος με ρεκόρ ----------
function record(C, s) {
  let n = 0, w = 0, ns = 0, ws = 0; for (const h of C.hist || []) { if (!h.o || !(h.o.how === "up" || h.o.how === "dn") || h.first === false) continue; const ok = (h.o.how === "up") === (h.sig > 0); n++; if (ok) w++; if (h.s === s) { ns++; if (ok) ws++ } }
  return { n, w, ns, ws };
}
function sigCard() {
  const box = $("tpSig"); if (!box) return; const shown = []; const seen = JSON.parse(ls.get("tg.tp.seen") || "{}");
  for (const tf of ["4h3", "4h2", "4h"]) { const C = typeof CACHE !== "undefined" ? CACHE[tf] : null; if (!C || !C.rows || Date.now() - (C.latest + 144e5) > 4 * 36e5) continue;
    const sig = Object.values(C.rows).filter(r => r.sig).sort((a, b) => Math.abs(b.p - .5) - Math.abs(a.p - .5)); if (!sig.length) continue; const key = tf + "|" + C.latest; shown.push({ tf, C, sig, key, fresh: !seen[key], min: seen[key] === "x" }) }
  if (!shown.length) { box.innerHTML = ""; return }
  if (shown.every(y => y.min)) { // κλειστή με ✕ → λεπτή γραμμή, ένα πάτημα την ξανανοίγει
    const y0 = shown[0], q = y0.sig[0], all = shown.reduce((a, y) => a + y.sig.length, 0);
    box.innerHTML = `<div id="tpMin" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 14px;border-radius:99px;border:1px solid ${q.sig > 0 ? "rgba(34,197,94,.5)" : "rgba(239,68,68,.5)"};background:linear-gradient(180deg,#0f1a2e,#0a111d);font-size:13.5px"><span>⚡ Σήμα ${hA(y0.C.latest + 144e5)}: <b class="${q.sig > 0 ? "up" : "dn"}">${nm(q.s)} ${q.sig > 0 ? "αγορά" : "πώληση"}</b> (${shown.map(y => TFL[y.tf].replace("4H ", "")).join(", ")})${all > 1 ? ` · +${all - 1} ακόμα` : ""}</span><span class="mut">▸ άνοιγμα</span></div>`;
    $("tpMin").onclick = () => { for (const y of shown) seen[y.key] = 1; ls.set("tg.tp.seen", JSON.stringify(seen)); sigCard() }; return }
  const x = shown[0], r = x.sig[0], M = MODELS[x.tf], k = M.k || 1, rc = record(x.C, r.s), L = r.sig > 0;
  const ex = new Map(); for (const y of shown) for (const q of y.sig) { const kk = q.s + "|" + q.sig; if (kk === r.s + "|" + r.sig) continue; const e = ex.get(kk) || { q, tfs: [] }; e.tfs.push(y.tf); if (Math.abs(q.p - .5) > Math.abs(e.q.p - .5)) e.q = q; ex.set(kk, e) }
  const exl = [...ex.values()].sort((a, b) => Math.abs(b.q.p - .5) - Math.abs(a.q.p - .5)), exs = exl.slice(0, 5);
  const exH = exl.length ? `<div class="tpT" style="margin-top:12px">Και τα υπόλοιπα σήματα (${exl.length})</div><div class="tpTape">${exs.map(e => { const q = e.q, U = q.sig > 0, only3 = e.tfs.every(t => t === "4h3"); return `<div class="${U ? "tpB" : "tpS"} tpEx" data-s="${q.s}" style="cursor:pointer;font-family:inherit;flex-wrap:wrap"><span>${U ? "🟢" : "🔴"} <b>${nm(q.s)}</b> ${U ? "αγορά" : "πώληση"} ${Math.round((U ? q.p : 1 - q.p) * 100)}%</span><span class="mut">${e.tfs.map(t => TFL[t].replace("4H ", "")).join(" · ")}</span><span>είσοδος ${px(q.c)} · στοπ <span class="dn">${px(q.c - q.sig * k * q.atr)}</span> · ${only3 ? "κινητό 1 ATR" : `στόχος <span class="up">${px(q.c + q.sig * k * q.atr)}</span>`}</span></div>` }).join("")}${exl.length > 5 ? `<div class="mut" style="padding:4px 2px">+${exl.length - 5} ακόμα — δες την καρτέλα Μοντέλο</div>` : ""}</div>` : "";
  const lp = window.TGLOAD_LAST && window.TGLOAD_LAST.out && window.TGLOAD_LAST.out[r.s] ? window.TGLOAD_LAST.out[r.s].st : null;
  box.innerHTML = `<div class="tpSigC ${L ? "L" : "S"}"><div class="tpRow"><div class="tpT ${L ? "up" : "dn"}">⚡ ΣΗΜΑ · ${TFL[x.tf]} · κλείσιμο ${hA(x.C.latest + 144e5)}${shown.length > 1 ? ` · και στο ${shown.slice(1).map(y => TFL[y.tf]).join(", ")}` : ""}</div><button class="tpX" id="tpX">✕ κλείσιμο</button></div>
  <div style="font-size:24px;font-weight:850;margin-top:4px" class="${L ? "up" : "dn"}">${L ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"} ${nm(r.s)} <span style="font-size:15px;color:#cdd8ea">· πιθ. ${Math.round((L ? r.p : 1 - r.p) * 100)}%</span>${L && x.tf === "4h3" ? ' <span class="ldChip c-wa" style="font-size:12px">long = αδύναμη πλευρά</span>' : ""}</div>
  <div class="tpG3"><div><span class="tpT">Είσοδος</span><b>${px(r.c)}</b></div><div><span class="tpT">Στοπ</span><b class="dn">${px(r.c - r.sig * k * r.atr)}</b></div><div><span class="tpT">${x.tf === "4h3" ? "Έξοδος" : "Στόχος"}</span><b class="up">${x.tf === "4h3" ? "κινητό 1 ATR" : px(r.c + r.sig * k * r.atr)}</b></div>
  <div><span class="tpT">Ρεκόρ ${TFL[x.tf]}</span><b>${rc.n ? `${rc.w}/${rc.n} · ${Math.round(rc.w / rc.n * 100)}%` : "—"}</b></div><div><span class="tpT">Ρεκόρ ${nm(r.s)}</span><b>${rc.ns ? `${rc.ws}/${rc.ns}` : "—"}</b></div><div><span class="tpT">Αγορά τώρα</span><b>${{ load: "φορτώνει", shorts: "νέα short", liq: "ρευστοποίηση", cover: "κάλυψη", abs: "απορρόφηση" }[lp] || (lp === null ? "—" : "ήσυχη")}</b></div></div>
  ${exH}
  <div class="sm mut" style="margin-top:8px">Ρεκόρ = κλειστά σήματα μετά την εκπαίδευση, με στόχο/στοπ ±${k} ATR. ${x.tf === "4h3" ? "Το v3 βγαίνει με κινητό στοπ· δες την καρτέλα Μοντέλο. " : ""}Εκπαιδευτικό — όχι συμβουλή.</div></div>`;
  box.querySelectorAll(".tpEx").forEach(el => el.onclick = () => pick(el.dataset.s));
  $("tpX").onclick = () => { for (const y of shown) seen[y.key] = "x"; ls.set("tg.tp.seen", JSON.stringify(seen)); sigCard() };
  if (x.fresh) { seen[x.key] = 1; ls.set("tg.tp.seen", JSON.stringify(seen)); beep(); try { if (window.Notification && Notification.permission === "granted") new Notification(`TG · ${TFL[x.tf]}: ${L ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"} ${nm(r.s)}`, { body: `είσοδος ${px(r.c)} · στοπ ${px(r.c - r.sig * k * r.atr)}` }) } catch (e) { } }
}
function beep() { try { const A = new (window.AudioContext || window.webkitAudioContext)(); [0, .18].forEach((d, i) => { const o = A.createOscillator(), g = A.createGain(); o.frequency.value = i ? 1046 : 784; g.gain.setValueAtTime(.0001, A.currentTime + d); g.gain.exponentialRampToValueAtTime(.25, A.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, A.currentTime + d + .16); o.connect(g).connect(A.destination); o.start(A.currentTime + d); o.stop(A.currentTime + d + .18) }) } catch (e) { } }

// ---------- μοντέλο στο παρασκήνιο: ξαναϋπολογισμός στο κλείσιμο κάθε 4ωρου ----------
async function models() {
  // Ελαφρύ: ένα μοντέλο τη φορά, με κενό 3′ ανάμεσα, μία φορά ανά 4ωρο. Αν η Binance αρνηθεί (418/429), σταματά για 15′.
  if (Q.loading || typeof MODELS === "undefined" || !MODELS || typeof CACHE === "undefined" || typeof load !== "function") return;
  const now = Date.now(), last = Math.floor(now / 144e5) * 144e5 - 144e5; if (now < (Q.pause || 0) || now - (Q.lastLoad || 0) < 18e4) return;
  if (now - last - 144e5 < 2 * 6e4) return; // λίγο μετά το κλείσιμο, για να υπάρχουν τα δεδομένα
  if (!Q.visibleSince) return; if (now - Q.visibleSince < (Q.first ? 6e4 : 15e3)) return; // μόνο όταν η εφαρμογή είναι ανοιχτή λίγη ώρα
  const tf = ["4h3", "4h2", "4h"].find(t => MODELS[t] && !(CACHE[t] && CACHE[t].latest >= last)); if (!tf) return;
  try { const r = await fetch("https://fapi.binance.com/fapi/v1/ping"); if (!r.ok) { Q.pause = now + 15 * 6e4; return } } catch (e) { Q.pause = now + 15 * 6e4; return }
  Q.loading = true; Q.lastLoad = now; Q.first = true; try { await load(tf) } catch (e) { Q.pause = Date.now() + 15 * 6e4 } finally { Q.loading = false; render(); sigCard() }
}
document.addEventListener("visibilitychange", () => { Q.visibleSince = document.hidden ? 0 : Date.now() }); Q.visibleSince = document.hidden ? 0 : Date.now();

// ---------- στήσιμο ----------
function render() {
  const c = $("tpCard"); if (!c || c.offsetParent === null) return; const s = sym(); depth(s); tickers();
  c.innerHTML = `<div class="tpH">Γρήγορη ματιά</div>${first()}${tape()}${flow()}${ladder()}`;
}
function build() {
  const app = $("app"), lv = $("lvCard"); if (!app || !lv || !window.TGL || $("tpCard")) return !!$("tpCard");
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const c = document.createElement("div"); c.id = "tpCard"; c.className = "card"; c.dataset.tab = "live"; lv.parentNode.insertBefore(c, lv.nextSibling);
  c.addEventListener("click", e => { const k = e.target.closest(".tpK"); if (k) pick(k.dataset.s) });
  const sg = document.createElement("div"); sg.id = "tpSig"; app.parentNode.insertBefore(sg, app);
  document.addEventListener("click", () => { try { if (window.Notification && Notification.permission === "default") Notification.requestPermission() } catch (e) { } }, { once: true });
  return true;
}
function boot() {
  const app = $("app"); if (!app || app.style.display === "none" || !$("lvCard") || !window.TGL || !window.TGL.S) { setTimeout(boot, 1000); return }
  if (!build()) { setTimeout(boot, 1000); return }
  let lastSym = null;
  const sync = () => { const c = $("tpCard"); if (!c) return; c.dataset.tab = "live"; const on = document.querySelector("#tgNav button.on"); c.classList.toggle("tgHide", !!on && on.dataset.k !== "live"); const g = $("tpSig"); if (g) g.style.display = !!on && on.dataset.k !== "live" ? "none" : "" };
  document.addEventListener("click", e => { if (e.target.closest("#tgNav")) setTimeout(sync, 0) });
  setInterval(() => { sync(); const c = $("tpCard"), vis = c && c.offsetParent !== null; stream(vis); if (vis) { if (sym() !== lastSym) { lastSym = sym(); Q.bigs = []; Q.tr = [] } render() } }, 2000);
  setInterval(() => { models(); sigCard() }, 30e3); setTimeout(() => { models(); sigCard() }, 4000);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

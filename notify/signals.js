// TG Πρόβλεψη · ειδοποιήσεις Discord για τα μοντέλα 4H, 4H v2 και 4H v3 στο κλείσιμο κάθε 4ωρου.
// Ίδιος υπολογισμός με τη σελίδα (features.js, ίδια όρια THRS). Δεν αλλάζει κανένα μοντέλο· μόνο διαβάζει.
// 4H / 4H v2: όλα τα ισχυρά σήματα. 4H v3: ό,τι θα έκανε ο πίνακας «Ανοιχτές θέσεις v3» (νέα είσοδος, κλείσιμο θέσης, stop τώρα).
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = path.join(__dirname, "..");
const TGF = require(path.join(ROOT, "features.js")).TGF;
const API = process.env.BINANCE_BASE || "https://www.binance.com";
const HOOK = process.env.DISCORD_WEBHOOK, KEY = process.env.TG_MODEL_KEY, DRY = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
const FORCE = process.env.FORCE === "1" || process.env.FORCE === "true";
const STATE = process.env.STATE_FILE || ".notify/signals.json";
const APP = "https://roomsam.github.io/lab-q7/#model";
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
const TF = "4h", MS = 144e5, THR = 0.628; // = THRS["4h"], THRS["4h2"], THRS["4h3"] στη σελίδα
const MARKET_N = 8, HMAX = 18, FEE_BP = 16, BACK = 40; // v3: ίδιοι κανόνες με το tgv3.js

async function j(u) { for (let a = 0; a < 3; a++) { try { const r = await fetch(u, { headers: { "user-agent": "tg-signals/1" } }); if (r.ok) return await r.json(); if (r.status === 429 || r.status === 418) await new Promise(r => setTimeout(r, 4000)) } catch (e) { } await new Promise(r => setTimeout(r, 800)) } throw new Error("fetch " + u) }
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]) } catch (e) { out[k] = null } } })); return out }
async function klines(s) { const a = await j(`${API}/fapi/v1/klines?symbol=${s}&interval=${TF}&limit=1500`); const now = Date.now(); const b = { t: [], o: [], h: [], l: [], c: [], v: [], ct: [], tbv: [] };
  for (const k of a) { if (+k[6] > now) continue; b.t.push(+k[0]); b.o.push(+k[1]); b.h.push(+k[2]); b.l.push(+k[3]); b.c.push(+k[4]); b.v.push(+k[5]); b.ct.push(+k[6]); b.tbv.push(+k[9]) } return b }
async function funding(s) { const a = await j(`${API}/fapi/v1/fundingRate?symbol=${s}&limit=1000`); return { times: a.map(x => +x.fundingTime), vals: a.map(x => +x.fundingRate) } }
async function oiData(s) { const q = `symbol=${s}&period=4h&limit=500`;
  const [oi, tp, ta, gl] = await Promise.all([j(`${API}/futures/data/openInterestHist?${q}`), j(`${API}/futures/data/topLongShortPositionRatio?${q}`), j(`${API}/futures/data/topLongShortAccountRatio?${q}`), j(`${API}/futures/data/globalLongShortAccountRatio?${q}`)]);
  let tk = []; let end = Date.now(); for (let p = 0; p < 2; p++) { const a = await j(`${API}/futures/data/takerlongshortRatio?symbol=${s}&period=5m&limit=500&endTime=${end}`); if (!a.length) break; tk = a.concat(tk); end = +a[0].timestamp - 1 }
  const m = arr => new Map(arr.map(x => [+x.timestamp, +x.longShortRatio])); const ts = oi.map(x => +x.timestamp); const P = m(tp), A = m(ta), G = m(gl); tk.sort((a, b) => a.timestamp - b.timestamp);
  return { ts, oiv: oi.map(x => +x.sumOpenInterestValue), ttp: ts.map(t => P.get(t) ?? NaN), tta: ts.map(t => A.get(t) ?? NaN), gl: ts.map(t => G.get(t) ?? NaN), tkts: tk.map(x => +x.timestamp), tkv: tk.map(x => +x.buySellRatio) } }
function zvec(M, x) { const ci = M.features.indexOf('sym_id'); const code = M.catmap.indexOf(x[ci] | 0); const z = [code < 0 ? NaN : code]; for (let k = 0; k < x.length; k++)if (k !== ci) z.push(x[k]); return z }
function walk(M, z) { let s = M.base; for (const T of M.trees) { let i = 0; while (!T.leaf[i]) { const v = z[T.f[i]]; let left; if (v === null || v === undefined || Number.isNaN(v)) left = T.ml[i] === 1; else if (T.c[i]) { const c = v | 0, bs = T.bs[T.b[i]]; left = ((bs[c >> 5] >>> (c & 31)) & 1) === 1 } else left = v <= T.t[i]; i = left ? T.l[i] : T.r[i] } s += T.v[i] } return s }
const predict = (M, x) => 1 / (1 + Math.exp(-walk(M, zvec(M, x))));
async function decrypt(pw, file) { const enc = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")); const b = s => Buffer.from(s, "base64"); const { subtle } = globalThis.crypto;
  const base = await subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "PBKDF2", salt: b(enc.salt), iterations: enc.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const raw = await subtle.decrypt({ name: "AES-GCM", iv: b(enc.iv) }, key, b(enc.data)); return JSON.parse(zlib.gunzipSync(Buffer.from(raw)).toString("utf8")) }

// Χαρακτηριστικά μία φορά για όλα τα μοντέλα (ίδια με τη load("4h") της σελίδας).
async function data(Ms) {
  const ks = await pool(SYMS, 6, klines); const fsd = await pool(SYMS, 6, funding); const ois = await pool(SYMS, 3, oiData);
  let MF = null; if (Ms.some(M => M.features.some(f => f.startsWith("m_")))) { const js = JSON.parse(fs.readFileSync(path.join(ROOT, "macro.json"), "utf8")); MF = TGF.macroFrame(js.series) }
  const all = {}; let latest = 0; SYMS.forEach((s, i) => { const b = ks[i]; if (b && b.t.length >= 450) latest = Math.max(latest, b.t[b.t.length - 1]) });
  SYMS.forEach((s, i) => { const b = ks[i]; if (!b || b.t.length < 450 || b.t[b.t.length - 1] < latest - MS) return; const X = TGF.symFeatures(b, fsd[i], ois[i], TF); if (MF) TGF.addMacro(X, b, MF); all[s] = { b, X, idx: new Map(b.t.map((t, k) => [t, k])) } });
  if (!all.BTCUSDT) throw new Error("λείπει το BTC");
  const CR = {}; const cross = t => CR[t] || (CR[t] = TGF.crossAt(all, SYMS, t, true));
  return { all, latest, cross, missing: SYMS.filter(s => !all[s]) };
}
function rowsAt(D, M, t) { const cr = D.cross(t), out = {};
  for (const s in cr) { const A = D.all[s], i = A.idx.get(t); if (i === undefined || i < 420) continue; const atr = A.X._atr[i]; if (!(atr > 0) || !(A.b.v[i] > 0)) continue;
    const p = predict(M, TGF.vector(M, A.X, i, cr[s])); out[s] = { s, t, p, sig: p >= THR ? 1 : p <= 1 - THR ? -1 : 0, c: A.b.c[i], atr } }
  return out }

const tA = t => new Date(t).toLocaleString("el-GR", { timeZone: "Europe/Athens", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const hA = t => new Date(t).toLocaleString("el-GR", { timeZone: "Europe/Athens", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nm = s => s.replace("USDT", "");
function px(x) { const d = x >= 1000 ? 1 : x >= 100 ? 2 : x >= 1 ? 3 : x >= 0.1 ? 4 : 5; return x.toLocaleString("el-GR", { minimumFractionDigits: d, maximumFractionDigits: d }) }
const cut = (m) => m.length > 1950 ? m.slice(0, 1940) + "\n…" : m;
const pr = p => p.toFixed(2).replace(".", ",");

// 4H και 4H v2: όλα τα ισχυρά σήματα (ίδιο μήνυμα με το παλιό model4h.js)
function msgClassic(lab, D, M) {
  const L = rowsAt(D, M, D.latest), P = rowsAt(D, M, D.latest - MS); const close = D.latest + MS, until = close + M.N * MS;
  const sig = Object.values(L).filter(r => r.sig).sort((a, b) => Math.abs(b.p - .5) - Math.abs(a.p - .5)); if (!sig.length) return { n: 0, m: null };
  const nd = sig.filter(r => r.sig < 0).length, nu = sig.length - nd;
  let m = `📊 **${lab} · ισχυρά σήματα** · κλείσιμο ${tA(close)}\n${nd ? `🔴 ${nd} SHORT` : ""}${nd && nu ? " · " : ""}${nu ? `🟢 ${nu} LONG` : ""} · ισχύουν έως ${tA(until)} (${M.N} κεριά)\n`;
  if (Math.max(nd, nu) >= MARKET_N) m += `⚠️ ${Math.max(nd, nu)} σύμβολα στην ίδια πλευρά = κυρίως **ένα κοινό σήμα αγοράς**, όχι ${Math.max(nd, nu)} ανεξάρτητα.\n`;
  m += "```\n";
  for (const r of sig) { const q = P[r.s], cont = q && q.sig === r.sig; const tp = r.c + r.sig * M.k * r.atr, sl = r.c - r.sig * M.k * r.atr;
    m += `${nm(r.s).padEnd(5)} ${r.sig > 0 ? "↑" : "↓"} ${pr(r.p)}  ${px(r.c)} → ${px(tp)} / στοπ ${px(sl)}${cont ? "  (συνεχίζει από " + hA(D.latest) + ")" : "  νέο"}\n` }
  m += "```";
  if (D.missing.length) m += `\nΔεν υπολογίστηκαν: ${D.missing.map(nm).join(", ")}`;
  m += `\nΣτόχος/στοπ ±${M.k} ATR · πιθ. ≥ ${pr(THR)} = long, ≤ ${pr(1 - THR)} = short · <${APP}>\nΕκπαιδευτικό — όχι επενδυτική συμβουλή.`;
  return { n: sig.length, m: cut(m) };
}

// 4H v3: ίδιοι κανόνες με το tgv3.js (καλύτερο σήμα ανά 4ωρο και πλευρά, μία θέση ανά σύμβολο, trailing 1 ATR, έως 18 κεριά)
function trail(b, i, sg, c, a) {
  let stop = -1, best = 0;
  for (let q = 1; q <= HMAX; q++) {
    const k = i + q; if (k >= b.t.length) return { open: true, stopR: stop, stopPx: c + sg * stop * a, n: q - 1, nowR: sg * (b.c[b.t.length - 1] - c) / a };
    const fav = sg > 0 ? (b.h[k] - c) / a : (c - b.l[k]) / a, adv = sg > 0 ? (b.l[k] - c) / a : (c - b.h[k]) / a;
    if (adv <= stop) return { open: false, R: stop - FEE_BP * 1e-4 * c / a, how: stop > -1 ? "trailing stop" : "stop", n: q, exitT: b.t[k] };
    best = Math.max(best, fav); stop = Math.max(stop, best - 1);
  }
  const k = i + HMAX; return { open: false, R: sg * (b.c[k] - c) / a - FEE_BP * 1e-4 * c / a, how: "λήξη 3 ημ.", n: HMAX, exitT: b.t[k] };
}
function msgV3(D, M) {
  const from = Date.parse(M.trained_to.replace(" ", "T") + "Z"); const T = D.all.BTCUSDT.b.t.filter(t => t >= from && t >= D.latest - BACK * MS);
  const by = {}; for (const t of T) for (const r of Object.values(rowsAt(D, M, t))) if (r.sig) { const k = t + "|" + r.sig, cf = Math.abs(r.p - .5); if (!by[k] || cf > by[k].cf) by[k] = { r, cf } }
  const busy = {}, tr = [];
  for (const r of Object.values(by).map(x => x.r).sort((a, b) => a.t - b.t)) { const A = D.all[r.s], i = A.idx.get(r.t); if ((busy[r.s] || 0) > r.t) continue;
    const o = trail(A.b, i, r.sig, r.c, r.atr); busy[r.s] = o.open ? Infinity : r.t + o.n * MS; tr.push({ ...r, o }) }
  const news = tr.filter(x => x.t === D.latest), shut = tr.filter(x => !x.o.open && x.o.exitT === D.latest), open = tr.filter(x => x.o.open && x.t < D.latest);
  const late = Object.values(rowsAt(D, M, D.latest)).filter(r => r.sig); const skipped = ["-1", "1"].map(sd => late.filter(r => String(r.sig) === sd).sort((a, b) => Math.abs(b.p - .5) - Math.abs(a.p - .5))[0]).filter(r => r && !news.some(x => x.s === r.s && x.sig === r.sig));
  if (!news.length && !shut.length) return { n: 0, m: null };
  let m = `🧠 **4H v3 · Τάση + AMT** · κλείσιμο ${tA(D.latest + MS)}\n`;
  for (const x of news) m += `${x.sig > 0 ? "🟢 **ΑΓΟΡΑ" : "🔴 **ΠΩΛΗΣΗ"} ${nm(x.s)}** · πιθ. ${Math.round((x.sig > 0 ? x.p : 1 - x.p) * 100)}% · είσοδος ${px(x.c)} · αρχικό στοπ ${px(x.c - x.sig * x.atr)} (1 ATR) · χωρίς σταθερό στόχο, το στοπ ακολουθεί 1 ATR πίσω${x.sig > 0 ? " · ⚠️ long = αδύναμη πλευρά στον έλεγχο" : ""}\n`;
  for (const r of skipped) m += `▫️ ${r.sig > 0 ? "Long" : "Short"} ${nm(r.s)} δεν μετράει: υπάρχει ήδη ανοιχτή θέση v3 στο ${nm(r.s)}\n`;
  for (const x of shut) m += `${x.o.R >= 0 ? "✅" : "❌"} Έκλεισε ${x.sig > 0 ? "αγορά" : "πώληση"} ${nm(x.s)} (από ${tA(x.t + MS)}) · ${x.o.how} · **${x.o.R >= 0 ? "+" : ""}${x.o.R.toFixed(2).replace(".", ",")}R** μετά τα κόστη\n`;
  if (open.length) m += `Ανοιχτές: ${open.map(x => `${nm(x.s)} ${x.sig > 0 ? "↑" : "↓"} στοπ ${px(x.o.stopPx)} (${x.o.stopR >= 0 ? "+" : ""}${x.o.stopR.toFixed(1).replace(".", ",")}R)`).join(" · ")}\n`;
  m += `<${APP}> · Λίγα δείγματα ακόμα · Εκπαιδευτικό — όχι επενδυτική συμβουλή.`;
  return { n: news.length + shut.length, m: cut(m) };
}

async function post(content) { if (DRY) { console.log("DRY>\n" + content + "\n"); return } const r = await fetch(HOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content, allowed_mentions: { parse: [] } }) }); if (!r.ok) throw new Error("discord " + r.status); await new Promise(r => setTimeout(r, 1200)) }

(async () => {
  if (!KEY) { console.log("signals: χωρίς TG_MODEL_KEY, παράλειψη"); return }
  if (!HOOK && !DRY) { console.log("signals: χωρίς webhook"); return }
  let st = {}; try { st = JSON.parse(fs.readFileSync(STATE, "utf8")) } catch (e) { }
  const k = await j(`${API}/fapi/v1/klines?symbol=BTCUSDT&interval=${TF}&limit=3`); const now = Date.now(); const last = k.filter(x => +x[6] <= now).map(x => +x[0]).pop();
  if (!FORCE && st.lastBar && last <= st.lastBar) { console.log("signals: κανένα νέο 4ωρο (" + tA(last + MS) + ")"); return }
  if (!FORCE && now - (last + MS) > 90 * 6e4) { st.lastBar = last; save(st); console.log("signals: παλιό κλείσιμο (" + tA(last + MS) + "), χωρίς αποστολή"); return }
  const V1 = await decrypt(KEY, "models.enc"); const Ms = [["Μοντέλο 4H", V1["4h"], "classic"]];
  try { const V = await decrypt(KEY, "models2.enc"); if (V["4h2"]) Ms.push(["Μοντέλο 4H v2", V["4h2"], "classic"]) } catch (e) { console.log("v2: " + e.message) }
  try { const V = await decrypt(KEY, "models3.enc"); if (V["4h3"]) Ms.push(["4H v3", V["4h3"], "v3"]) } catch (e) { console.log("v3: " + e.message) }
  const D = await data(Ms.map(x => x[1]));
  if (D.latest !== last) { console.log("signals: τα δεδομένα δεν έχουν ακόμα το νέο κερί"); return }
  const log = [];
  for (const [lab, M, kind] of Ms) { try { const r = kind === "v3" ? msgV3(D, M) : msgClassic(lab, D, M); if (r.m) await post(r.m); log.push(`${lab}: ${r.n}${r.m ? " στάλθηκε" : ""}`) } catch (e) { log.push(`${lab}: σφάλμα ${e.message}`) } }
  if (!DRY) { st.lastBar = last; st.at = now; save(st) }
  console.log("signals: κλείσιμο " + tA(last + MS) + " · " + log.join(" · "));
})().catch(e => { console.log("signals error: " + e.message); process.exitCode = 0 });
function save(st) { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(st)) }

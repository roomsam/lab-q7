// Χτίζει το σύνολο εκπαίδευσης 4H (v3: + ομάδα Τάσης) με το ΙΔΙΟ features.js που τρέχει η σελίδα και ο notifier.
// Χρήση: node build.js <data_dir> <features.js> <out_prefix> [fund_extra.json]
const fs = require("fs"), path = require("path");
const [DATA, FJS, OUT, EXTRA] = process.argv.slice(2);
const TGF = require(path.resolve(FJS)).TGF;
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
const FEATURES = "r1,r2,r4,r8,r16,r32,r64,vol16,vol64,volr,rng,body,wick_up,wick_dn,pos24,pos96,pos384,ema20,ema50,ema200,vz,tb,tb8,cvd16,cvd64,hr,dow,fund,atrp,oi_c1,oi_c4,oi_c16,oi_c64,oi_z96,ttp,ttp_c4,ttp_z96,tta,tta_c4,tta_z96,gl,gl_c4,gl_z96,tt_vs_gl,taker_bar,taker8,btc_r1,btc_r4,btc_r16,btc_cvd16,btc_vol16,breadth4,breadth16,up_share,rs16,rs_rank,sym_id,mkt_oi_c4,er24,er96,slope48,slope168,adx4h,di4h,adx1d,di1d,d_e20,d_e20_sl,d_e50_sl,w_e20,w_e20_sl,struct24,struct96,age50,align,dd180,du180,btc_er96,btc_slope168,btc_di1d,btc_align,btc_w_e20,btc_struct96,vp_poc,vp_vah,vp_val,vp_pos,vp_mig,vpw_poc,vpw_pos,vp_acc6,sweep,sweep_age".split(",");
const H4 = 144e5, N = 6, K = 1, M5 = 3e5;
const extra = EXTRA && fs.existsSync(EXTRA) ? JSON.parse(fs.readFileSync(EXTRA, "utf8")) : {};
const ms = x => { x = +x; return x < 1e14 ? x : Math.floor(x / 1000) }; // μερικά αρχεία σε μs
function readCsv(f) { if (!fs.existsSync(f)) return []; return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => l.split(",")) }
function bars(s) {
  const m = new Map(); for (const r of readCsv(`${DATA}/${s}.kl.csv`)) { const t = ms(r[0]); if (!Number.isFinite(t)) continue; m.set(t, r) }
  const T = [...m.keys()].sort((a, b) => a - b); const b = { t: [], o: [], h: [], l: [], c: [], v: [], ct: [], tbv: [] };
  for (const t of T) { const r = m.get(t); b.t.push(t); b.o.push(+r[1]); b.h.push(+r[2]); b.l.push(+r[3]); b.c.push(+r[4]); b.v.push(+r[5]); b.ct.push(ms(r[6])); b.tbv.push(+r[9]) }
  return b;
}
function funding(s) {
  const m = new Map(); for (const r of readCsv(`${DATA}/${s}.fr.csv`)) { const t = ms(r[0]); if (Number.isFinite(t)) m.set(t, +r[2]) }
  for (const [t, v] of (extra[s] || [])) m.set(+t, +v);
  const T = [...m.keys()].sort((a, b) => a - b); return { times: T, vals: T.map(t => m.get(t)) };
}
function metrics(s) {
  const rows = readCsv(`${DATA}/${s}.mt.csv`); if (!rows.length) return null;
  const P = []; for (const r of rows) { const t = Date.parse(r[0].replace(" ", "T") + "Z"); if (!Number.isFinite(t)) continue; P.push([t, +r[3], +r[5], +r[4], +r[6], +r[7]]) }
  P.sort((a, b) => a[0] - b[0]);
  // OI/LS: live ts (4h) == archive ts + 5′ → κρατάμε μόνο τα σημεία που πέφτουν σε όριο 4ώρου
  const o = { ts: [], oiv: [], ttp: [], tta: [], gl: [], tkts: [], tkv: [] }; let last = -1;
  for (const p of P) { if (p[0] === last) continue; last = p[0];
    const lt = p[0] + M5; if (lt % H4 === 0) { o.ts.push(lt); o.oiv.push(p[1] > 0 ? p[1] : NaN); o.ttp.push(p[2] > 0 ? p[2] : NaN); o.tta.push(p[3] > 0 ? p[3] : NaN); o.gl.push(p[4] > 0 ? p[4] : NaN) }
    o.tkts.push(p[0]); o.tkv.push(p[5] > 0 ? p[5] : NaN) }
  return o;
}
const all = {}; const meta = {};
for (const s of SYMS) {
  const b = bars(s); if (b.t.length < 450) { console.log("skip", s, b.t.length); continue }
  const X = TGF.symFeatures(b, funding(s), metrics(s), "4h");
  all[s] = { b, X, idx: new Map(b.t.map((t, k) => [t, k])) }; meta[s] = b.t.length; console.log(s, b.t.length);
}
const T = all.BTCUSDT.b.t;
const zNames = ["sym_code"].concat(FEATURES.filter(f => f !== "sym_id"));
const nf = zNames.length; const buf = []; const info = []; let nAmb = 0, nNone = 0;
for (const t of T) {
  const cr = TGF.crossAt(all, SYMS, t, true);
  for (const s in cr) { const A = all[s], i = A.idx.get(t); if (i < 420) continue; const atr = A.X._atr[i]; if (!(atr > 0) || !(A.b.v[i] > 0)) continue;
    let y = -1; const c = A.b.c[i], up = c + K * atr, dn = c - K * atr; let ok = true;
    for (let j = i + 1; j <= i + N; j++) { if (j >= A.b.t.length || A.b.t[j] !== t + (j - i) * H4) { ok = false; break }
      const hu = A.b.h[j] >= up, hd = A.b.l[j] <= dn; if (hu && hd) { y = -2; break } if (hu) { y = 1; break } if (hd) { y = 0; break } }
    if (process.env.ALLROWS) { if (y === -2) nAmb++; if (y === -1) { if (!ok) continue; nNone++ } } else { if (y === -2) { nAmb++; continue } if (y === -1) { if (ok) nNone++; continue } }
    const v = TGF.vector({ features: FEATURES }, A.X, i, cr[s]); const row = [cr[s].sym_id];
    FEATURES.forEach((f, k) => { if (f !== "sym_id") row.push(v[k]) });
    buf.push(row); info.push([t, SYMS.indexOf(s), y, c, atr]);
  }
}
const n = buf.length; const Xb = new Float32Array(n * nf); buf.forEach((r, i) => r.forEach((x, k) => { Xb[i * nf + k] = x === null || x === undefined ? NaN : x }));
const Ib = new Float64Array(n * 5); info.forEach((r, i) => r.forEach((x, k) => Ib[i * 5 + k] = x));
fs.writeFileSync(OUT + ".X.f32", Buffer.from(Xb.buffer)); fs.writeFileSync(OUT + ".I.f64", Buffer.from(Ib.buffer));
fs.writeFileSync(OUT + ".meta.json", JSON.stringify({ n, nf, zNames, features: FEATURES, syms: SYMS, N, K, amb: nAmb, none: nNone, bars: meta }));
console.log("rows", n, "amb", nAmb, "none", nNone);

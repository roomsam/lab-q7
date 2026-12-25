// Ερευνητικό σύνολο δεδομένων 4H: ΟΛΑ τα χαρακτηριστικά του v3 (από το ΑΜΕΤΑΒΛΗΤΟ features.js) + Momentum Engine + αποτελέσματα συναλλαγών ανά γραμμή.
// Χρήση: node build_mom.js <data_dir> <features.js> <klines_dir> <out_prefix> [fund_extra.json]
const fs = require("fs"), path = require("path");
const [DATA, FJS, KDIR, OUT, EXTRA] = process.argv.slice(2);
const TGF = require(path.resolve(FJS)).TGF, { TGMOM } = require("./momentum.js");
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
const V2 = "r1,r2,r4,r8,r16,r32,r64,vol16,vol64,volr,rng,body,wick_up,wick_dn,pos24,pos96,pos384,ema20,ema50,ema200,vz,tb,tb8,cvd16,cvd64,hr,dow,fund,atrp,oi_c1,oi_c4,oi_c16,oi_c64,oi_z96,ttp,ttp_c4,ttp_z96,tta,tta_c4,tta_z96,gl,gl_c4,gl_z96,tt_vs_gl,taker_bar,taker8,btc_r1,btc_r4,btc_r16,btc_cvd16,btc_vol16,breadth4,breadth16,up_share,rs16,rs_rank,sym_id,mkt_oi_c4".split(",");
const V3X = "er24,er96,slope48,slope168,adx4h,di4h,adx1d,di1d,d_e20,d_e20_sl,d_e50_sl,w_e20,w_e20_sl,struct24,struct96,age50,align,dd180,du180,btc_er96,btc_slope168,btc_di1d,btc_align,btc_w_e20,btc_struct96,vp_poc,vp_vah,vp_val,vp_pos,vp_mig,vpw_poc,vpw_pos,vp_acc6,sweep,sweep_age".split(",");
const G = TGMOM.GROUPS; const LTF = ["h1_nm5", "h1_nm14", "h1_nacc5", "h1_run5", "h1_div14", "mtf_agree"];
const MOMF = [].concat(G.C, G.D, G.E, G.P, G.F, G.HTF, G.OF, LTF);
const FEATURES = V2.concat(V3X, MOMF);
const H4 = 144e5, N = 6, K = 1, M5 = 3e5, HMAX = 18;
const extra = EXTRA && fs.existsSync(EXTRA) ? JSON.parse(fs.readFileSync(EXTRA, "utf8")) : {};
const ms = x => { x = +x; return x < 1e14 ? x : Math.floor(x / 1000) };
function readCsv(f) { if (!fs.existsSync(f)) return []; return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => l.split(",")) }
function bars(s) { const m = new Map(); for (const r of readCsv(`${DATA}/${s}.kl.csv`)) { const t = ms(r[0]); if (!Number.isFinite(t)) continue; m.set(t, r) }
  const T = [...m.keys()].sort((a, b) => a - b); const b = { t: [], o: [], h: [], l: [], c: [], v: [], ct: [], tbv: [] };
  for (const t of T) { const r = m.get(t); b.t.push(t); b.o.push(+r[1]); b.h.push(+r[2]); b.l.push(+r[3]); b.c.push(+r[4]); b.v.push(+r[5]); b.ct.push(ms(r[6])); b.tbv.push(+r[9]) } return b }
function funding(s) { const m = new Map(); for (const r of readCsv(`${DATA}/${s}.fr.csv`)) { const t = ms(r[0]); if (Number.isFinite(t)) m.set(t, +r[2]) } for (const [t, v] of (extra[s] || [])) m.set(+t, +v);
  const T = [...m.keys()].sort((a, b) => a - b); return { times: T, vals: T.map(t => m.get(t)) } }
function metrics(s) { const rows = readCsv(`${DATA}/${s}.mt.csv`); if (!rows.length) return null;
  const P = []; for (const r of rows) { const t = Date.parse(r[0].replace(" ", "T") + "Z"); if (!Number.isFinite(t)) continue; P.push([t, +r[3], +r[5], +r[4], +r[6], +r[7]]) } P.sort((a, b) => a[0] - b[0]);
  const o = { ts: [], oiv: [], ttp: [], tta: [], gl: [], tkts: [], tkv: [] }; let last = -1;
  for (const p of P) { if (p[0] === last) continue; last = p[0]; const lt = p[0] + M5; if (lt % H4 === 0) { o.ts.push(lt); o.oiv.push(p[1] > 0 ? p[1] : NaN); o.ttp.push(p[2] > 0 ? p[2] : NaN); o.tta.push(p[3] > 0 ? p[3] : NaN); o.gl.push(p[4] > 0 ? p[4] : NaN) } o.tkts.push(p[0]); o.tkv.push(p[5] > 0 ? p[5] : NaN) } return o }
function npy(f) { if (!fs.existsSync(f)) return null; const raw = fs.readFileSync(f), hl = raw.readUInt16LE(8), hdr = raw.slice(10, 10 + hl).toString(); const sh = /\((\d+), *(\d+)\)/.exec(hdr); const A = new Float64Array(raw.buffer.slice(raw.byteOffset + 10 + hl, raw.byteOffset + raw.length)); return { A, n: +sh[1], w: +sh[2] } }
function h1bars(s) { const z = npy(`${KDIR}/${s}.1h.npy`); if (!z) return null; const b = { t: [], o: [], h: [], l: [], c: [], v: [], tbv: [] }; for (let i = 0; i < z.n; i++) { const q = i * z.w; b.t.push(z.A[q]); b.o.push(z.A[q + 1]); b.h.push(z.A[q + 2]); b.l.push(z.A[q + 3]); b.c.push(z.A[q + 4]); b.v.push(z.A[q + 5]); b.tbv.push(z.A[q + 7]) } return b }
const sgn = x => x > 0 ? 1 : x < 0 ? -1 : 0;
function fsum(F, a, b) { let s = 0; const T = F.times; let lo = 0, hi = T.length; while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= a) lo = m + 1; else hi = m } for (let q = lo; q < T.length && T[q] <= b; q++) s += F.vals[q]; return s }
function trail(b, i, sg, c, a) { let stop = -1, best = 0; for (let q = 1; q <= HMAX; q++) { const k = i + q; if (k >= b.t.length || b.t[k] !== b.t[i] + q * H4) return null;
    const fav = sg > 0 ? (b.h[k] - c) / a : (c - b.l[k]) / a, adv = sg > 0 ? (b.l[k] - c) / a : (c - b.h[k]) / a; if (adv <= stop) return { R: stop, n: q }; best = Math.max(best, fav); stop = Math.max(stop, best - 1) }
  return { R: sg * (b.c[i + HMAX] - c) / a, n: HMAX } }
const all = {}; const FR = {};
for (const s of SYMS) { const b = bars(s); if (b.t.length < 450) { console.log("skip", s, b.t.length); continue }
  FR[s] = funding(s); const X = TGF.symFeatures(b, FR[s], metrics(s), "4h");
  const MX = TGMOM.features(b, X._atr, X.oi_c1 || null); for (const k in MX) X[k] = MX[k];
  const h1 = h1bars(s); for (const k of LTF) X[k] = new Array(b.t.length).fill(NaN);
  if (h1) { const a1 = TGMOM.atr14(h1.h, h1.l, h1.c), nm5 = TGMOM.normMom(h1.c, a1, 5), nm14 = TGMOM.normMom(h1.c, a1, 14), na5 = TGMOM.accel(nm5), r5 = TGMOM.runLen(TGMOM.pctMom(h1.c, 5), 60), dv = TGMOM.divergence(h1.h, h1.l, nm14, 3, 3, 60, 30).age;
    let q = -1; for (let i = 0; i < b.t.length; i++) { const lim = b.t[i] + 3 * 36e5; while (q + 1 < h1.t.length && h1.t[q + 1] <= lim) q++; if (q < 0 || h1.t[q] !== lim) continue; // το τελευταίο κλεισμένο 1ω πρέπει να είναι αυτό που κλείνει μαζί με το 4ω
      X.h1_nm5[i] = nm5[q]; X.h1_nm14[i] = nm14[q]; X.h1_nacc5[i] = na5[q]; X.h1_run5[i] = r5[q]; X.h1_div14[i] = dv[q] } }
  X.mtf_agree = b.t.map((_, i) => sgn(X.nmd14[i]) + sgn(X.nm14[i]) + sgn(X.h1_nm14[i]));
  all[s] = { b, X, idx: new Map(b.t.map((t, k) => [t, k])) }; console.log(s, b.t.length, h1 ? h1.t.length : 0) }
const T = all.BTCUSDT.b.t; const zNames = ["sym_code"].concat(FEATURES.filter(f => f !== "sym_id")); const nf = zNames.length, NI = 14; const buf = [], info = [];
for (const t of T) { const cr = TGF.crossAt(all, SYMS, t, true);
  for (const s in cr) { const A = all[s], b = A.b, i = A.idx.get(t); if (i < 420) continue; const atr = A.X._atr[i]; if (!(atr > 0) || !(b.v[i] > 0)) continue;
    let y = -1, nb = N; const c = b.c[i], up = c + K * atr, dn = c - K * atr; let ok = true;
    for (let j = i + 1; j <= i + N; j++) { if (j >= b.t.length || b.t[j] !== t + (j - i) * H4) { ok = false; break } const hu = b.h[j] >= up, hd = b.l[j] <= dn; if (hu && hd) { y = -2; nb = j - i; break } if (hu) { y = 1; nb = j - i; break } if (hd) { y = 0; nb = j - i; break } }
    if (!ok) continue;
    const r6 = y === -1 ? (b.c[i + N] - c) / atr : NaN; const fs_ = fsum(FR[s], b.ct[i], b.ct[i + nb]);
    const tl = trail(b, i, 1, c, atr), tsh = trail(b, i, -1, c, atr);
    const v = TGF.vector({ features: FEATURES }, A.X, i, cr[s]); const row = [cr[s].sym_id]; FEATURES.forEach((f, k) => { if (f !== "sym_id") row.push(v[k]) });
    buf.push(row); info.push([t, SYMS.indexOf(s), y, c, atr, r6, nb, fs_, tl ? tl.R : NaN, tl ? tl.n : NaN, tl ? fsum(FR[s], b.ct[i], b.ct[i + tl.n]) : NaN, tsh ? tsh.R : NaN, tsh ? tsh.n : NaN, tsh ? fsum(FR[s], b.ct[i], b.ct[i + tsh.n]) : NaN]) } }
const n = buf.length; const Xb = new Float32Array(n * nf); buf.forEach((r, i) => r.forEach((x, k) => { Xb[i * nf + k] = x === null || x === undefined ? NaN : x }));
const Ib = new Float64Array(n * NI); info.forEach((r, i) => r.forEach((x, k) => Ib[i * NI + k] = x));
fs.writeFileSync(OUT + ".X.f32", Buffer.from(Xb.buffer)); fs.writeFileSync(OUT + ".I.f64", Buffer.from(Ib.buffer));
fs.writeFileSync(OUT + ".meta.json", JSON.stringify({ n, nf, ni: NI, zNames, features: FEATURES, v2: V2, v3x: V3X, groups: Object.assign({}, G, { LTF }), syms: SYMS, N, K }));
console.log("rows", n);

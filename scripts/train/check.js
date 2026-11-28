// Ελέγχει ότι το εξαγόμενο μοντέλο δίνει ίδιο αποτέλεσμα με το LightGBM μέσα από το ΙΔΙΟ walk() της σελίδας.
const fs = require("fs");
const [PRE, MJ] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync(PRE + ".meta.json")); const M = JSON.parse(fs.readFileSync(MJ));
const X = new Float32Array(fs.readFileSync(PRE + ".X.f32").buffer.slice(0));
// .npy (float64, 2 στήλες) — παράλειψη header
const raw = fs.readFileSync(MJ + ".chk.npy"); const hl = raw.readUInt16LE(8); const C = new Float64Array(raw.buffer.slice(raw.byteOffset + 10 + hl, raw.byteOffset + raw.length));
function walk(M, z) { let s = M.base; for (const T of M.trees) { let i = 0; while (!T.leaf[i]) { const v = z[T.f[i]]; let left; if (v === null || v === undefined || Number.isNaN(v)) left = T.ml[i] === 1; else if (T.c[i]) { const c = v | 0, bs = T.bs[T.b[i]]; left = ((bs[c >> 5] >>> (c & 31)) & 1) === 1 } else left = v <= T.t[i]; i = left ? T.l[i] : T.r[i] } s += T.v[i] } return s }
// όπως η σελίδα: vector(M.features) → zvec (sym code μπροστά)
function zvec(M, x) { const ci = M.features.indexOf('sym_id'); const code = M.catmap.indexOf(x[ci] | 0); const z = [code < 0 ? NaN : code]; for (let k = 0; k < x.length; k++) if (k !== ci) z.push(x[k]); return z }
let mx = 0; const nf = meta.nf;
for (let q = 0; q < C.length / 2; q++) { const r = C[2 * q], want = C[2 * q + 1];
  const zrow = Array.from(X.subarray(r * nf, (r + 1) * nf)); // [sym_code, ...rest]
  const x = []; let k = 1; for (const f of M.features) { if (f === "sym_id") x.push(zrow[0]); else x.push(zrow[k++]) }
  const got = walk(M, zvec(M, x)); mx = Math.max(mx, Math.abs(got - want)) }
console.log("έλεγχος", C.length / 2, "γραμμές · μέγιστη διαφορά", mx);
process.exitCode = mx < 1e-4 ? 0 : 1;

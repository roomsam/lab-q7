# Στάδιο 4: timing εισόδου πάνω στα ΙΔΙΑ υποψήφια setups (άγγιγμα επιπέδου → αντίθετη είσοδος). Stop max(2σ, 8 bp), στόχος 1.5R, λήξη 60′, καθυστέρηση 3s.
import numpy as np, json, ms_core as M, ms_levels as L
from numba import njit
D = M.Data("../b"); c, h, l = D.c, D.h, D.l; sig = np.load("../b/sig.npy"); T = np.load("../b/touch.npz"); S = np.load("../b/sweep.npz"); N = M.N
ti, ta, typ = T["i"], T["a"], T["typ"].astype(int); ok = (ti > 8 * M.SD) & (ti < N - 8000); idx0 = np.nonzero(ok)[0]; ti, ta, typ = ti[ok], ta[ok], typ[ok]; si, sk = S["i"][ok], S["kind"][ok]; d = -ta; n = len(ti)
c30 = np.load("../b/conf30.npy.npz"); c60 = np.load("../b/conf60.npy.npz"); ub = lambda z: np.unpackbits(z)[:N].astype(np.bool_)
mom = {1: ub(c30["momL"]), -1: ub(c30["momS"])}; ab = {1: ub(c60["absL"]), -1: ub(c60["absS"])}; dv = {1: ub(c60["drL"]), -1: ub(c60["drS"])}; opp = {1: ub(c60["oppL"]), -1: ub(c60["oppS"])}
@njit(cache=True)
def first(t0, dr, cl, cs, win):
    out = np.full(len(t0), -1, np.int64)
    for q in range(len(t0)):
        a = cl if dr[q] > 0 else cs
        for j in range(t0[q] + 1, t0[q] + win + 1):
            if a[j]: out[q] = j; break
    return out
ENT = {"A": ti.copy(), "B": first(ti, d, mom[1], mom[-1], 300), "C": first(ti, d, ab[1], ab[-1], 300), "D": first(ti, d, dv[1], dv[-1], 300)}
ENT["E"] = np.where(sk == 1, si, -1)
cd = np.where((ENT["C"] >= 0) & ((ENT["D"] < 0) | (ENT["C"] <= ENT["D"])), ENT["C"], ENT["D"]); ENT["F"] = np.where((ENT["E"] >= 0) & (cd >= 0) & (cd <= ENT["E"] + 60), np.maximum(ENT["E"], cd), -1)
o = np.array([opp[int(d[q])][ti[q]] for q in range(n)]); ENT["G"] = np.where(o, -1, ti); ENT["H60"] = ti + 60; ENT["H180"] = ti + 180
NOMX = np.zeros(0, np.int8); NOP = np.zeros(0); day = ti // M.SD; dvm = M.split_mask(ti, "design") | M.split_mask(ti, "valid"); hm = M.split_mask(ti, "hold"); SP = 0.05; RES = {}
def run(ent, lat=3):
    m = ent >= 0; e = ent[m] + lat; sd = np.maximum(2 * sig[e], 8e-4 * c[e]).astype(np.float64); R, dur, mae, mfe, ep = M.sim(c, h, l, ent[m], d[m], lat, sd, 1.5, 3600, 0, NOMX, 0.0, NOP)
    R2, _, _, _, _ = M.sim(c, h, l, ent[m], d[m], lat, sd * 50, 1.5 / 50, 3600, 0, NOMX, 0.0, NOP); would = R2 >= 1.5 / 50 - 1e-12
    out = {k: np.full(n, np.nan) for k in ("R", "dur", "mae", "mfe", "ep", "sdbp", "would")}
    for k, v in (("R", R), ("dur", dur), ("mae", mae), ("mfe", mfe), ("ep", ep), ("sdbp", sd / c[e] * 1e4), ("would", would.astype(float))): out[k][m] = v
    return out
SIM = {k: run(v) for k, v in ENT.items()}; A = SIM["A"]
def summ(k, mask, fee):
    s = SIM[k]; ent = ENT[k]; m = mask & np.isfinite(s["R"]); nc = int(mask.sum()); net = s["R"] - (2 * fee + SP) / s["sdbp"]; x = np.where(np.isfinite(net), net, 0.0)   # ανά ευκαιρία: 0 όταν δεν μπήκαμε
    xa = np.where(np.isfinite(A["R"]), A["R"] - (2 * fee + SP) / A["sdbp"], 0.0); xh = np.where(np.isfinite(SIM["H60"]["R"]), SIM["H60"]["R"] - (2 * fee + SP) / SIM["H60"]["sdbp"], 0.0)
    r = net[m]; e_ = M.boot(r, day[m]) if m.sum() else (np.nan,) * 3; po = M.boot(x[mask], day[mask]); dA = M.boot((x - xa)[mask], day[mask]); dH = M.boot((x - xh)[mask], day[mask])
    wA = mask & (xa > 0); lA = mask & np.isfinite(A["R"]) & (xa <= 0); imp = d * (A["ep"] - s["ep"]) / (A["sdbp"] * A["ep"] / 1e4)
    eq = np.cumsum(r[np.argsort(ent[m])]) if m.sum() else np.array([0.0]); dd = float((np.maximum.accumulate(np.r_[0, eq]) - np.r_[0, eq]).max()); stopped = m & (s["R"] < 0) & (s["dur"] < 3600)
    return dict(cand=nc, trades=int(m.sum()), coverage=float(m.sum() / nc), exp=e_, per_opp=po, dA=dA, dH=dH, win=float((r > 0).mean()) if m.sum() else np.nan, pf=float(r[r > 0].sum() / -r[r <= 0].sum()) if m.sum() and (r <= 0).any() else np.nan, maxdd=dd,
                mae=float(np.nanmean(s["mae"][m])) if m.sum() else np.nan, mfe=float(np.nanmean(s["mfe"][m])) if m.sum() else np.nan, stop_freq=float(stopped.sum() / max(m.sum(), 1)), premature=float((stopped & (s["would"] == 1)).sum() / max(stopped.sum(), 1)),
                missed_winners=float((wA & ~np.isfinite(s["R"])).sum() / max(wA.sum(), 1)), avoided_losers=float((lA & ~np.isfinite(s["R"])).sum() / max(lA.sum(), 1)), delay_med=float(np.median((ent - ti)[m])) if m.sum() else np.nan, improve_R=float(np.nanmean(imp[m])) if m.sum() else np.nan)
for part, mask in (("dv", dvm), ("hold", hm)):
    for fee in (0, 2, 5):
        RES[f"{part}|{fee}"] = {k: summ(k, mask, fee) for k in ENT}
for nm, mk in (("long", d > 0), ("short", d < 0), ("asia", M.session(ti) == 0), ("london", M.session(ti) == 1), ("ny", M.session(ti) == 2)):
    RES[f"dv|0|{nm}"] = {k: summ(k, dvm & mk, 0) for k in ("A", "E", "G", "H60")}
RES["by_type"] = {L.TYPES[t]: summ("A", dvm & (typ == t), 0) for t in range(len(L.TYPES))}
# συμπεριφορά τιμής μετά το αρχικό trigger (προς την πλευρά της αντίθετης εισόδου), bp
RES["follow"] = {str(H): [float(np.mean(d[dvm] * (c[ti[dvm] + H] / c[ti[dvm]] - 1) * 1e4)), float(np.mean(d[hm] * (c[ti[hm] + H] / c[ti[hm]] - 1) * 1e4))] for H in (60, 180, 300, 900, 1800, 3600)}
RES["lat_A"] = {str(L_): summ.__call__("A", dvm, 0)["exp"][0] if L_ == 3 else float(np.nanmean(run(ENT["A"], L_)["R"][dvm] - SP / run(ENT["A"], L_)["sdbp"][dvm])) for L_ in (1, 3, 5, 10)}
json.dump(RES, open("../r_entry.json", "w"))
f3 = lambda t: f"{t[0]:+.3f} [{t[1]:+.3f},{t[2]:+.3f}]"
for part in ("dv", "hold"):
    for fee in ((0, 2) if part == "dv" else (0,)):
        print(f"\n== {part} · προμήθεια {fee} bp/πλευρά · υποψήφια {RES[f'{part}|{fee}']['A']['cand']}")
        print(" παρ. | κάλυψη | καθυστ. | βελτ. τιμής R | win | exp/συναλλαγή [95%] | exp/ευκαιρία [95%] | Δ έναντι A [95%] | Δ έναντι H60 [95%] | PF | DD | MAE/MFE | stop% | πρόωρα% | χαμένες νίκες | αποφ. ζημιές")
        for k in ENT:
            s = RES[f"{part}|{fee}"][k]; print(f" {k:4s} | {s['coverage']:.2f} | {s['delay_med']:5.0f}s | {s['improve_R']:+.2f} | {s['win']:.3f} | {f3(s['exp'])} | {f3(s['per_opp'])} | {f3(s['dA'])} | {f3(s['dH'])} | {s['pf']:.2f} | {s['maxdd']:.0f} | {s['mae']:.2f}/{s['mfe']:.2f} | {s['stop_freq']:.2f} | {s['premature']:.2f} | {s['missed_winners']:.2f} | {s['avoided_losers']:.2f}")
print("\nlong/short/sessions (dv, fee0) exp/ευκαιρία:", {nm: {k: round(RES[f'dv|0|{nm}'][k]['per_opp'][0], 3) for k in ("A", "E", "G", "H60")} for nm in ("long", "short", "asia", "london", "ny")})
print("ανά τύπο επιπέδου (A, dv, fee0): n, exp:", {k: (v["cand"], round(v["exp"][0], 3), [round(v["exp"][1], 2), round(v["exp"][2], 2)]) for k, v in RES["by_type"].items()})
print("μετά το trigger (bp προς την αντίθετη είσοδο) dv/hold:", {k: [round(x, 2) for x in v] for k, v in RES["follow"].items()}); print("A ανά καθυστέρηση (dv, fee0):", {k: round(v, 3) for k, v in RES["lat_A"].items()})

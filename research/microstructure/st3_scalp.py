# Στάδιο 3: πλέγμα scalps. Όλες οι παραλλαγές δηλώνονται και αποθηκεύονται· η επιλογή γίνεται ΜΟΝΟ στο DESIGN.
import numpy as np, json, time, ms_core as M
D = M.Data("../b"); c, h, l = D.c, D.h, D.l; sig = np.load("../b/sig.npy"); mx = np.load("../b/mx.npy"); E = np.load("../b/events.npz"); NOMX = np.zeros(0, np.int8); NOP = np.zeros(0)
STRATS = {"EXP": "Momentum Breakout", "ABS": "Absorption Reversal", "SWEEP": "Sweep & Reclaim", "DREV": "Delta Reversal", "FBO": "Failed Breakout", "PULL": "Continuation μετά από pullback"}
EXITS = [("rr1", 1.0, 0, 0), ("rr1.5", 1.5, 0, 0), ("rr2", 2.0, 0, 0), ("rr3", 3.0, 0, 0), ("trail", 0.0, 1, 0), ("rr2mom", 2.0, 0, 1)]
LATS = [0, 1, 3, 5, 10]; t0 = time.time(); OUT = {}; KEEP = {}
def stats(R, sdbp, idx, m):
    if m.sum() == 0: return dict(n=0)
    r = R[m]; return dict(n=int(m.sum()), days=int(len(np.unique(idx[m] // M.SD))), R=float(r.mean()), win=float((r > 0).mean()), inv=float((1 / sdbp[m]).mean()), bp=float((r * sdbp[m]).mean()))
rs = np.random.RandomState(0); RND_I = np.sort(rs.randint(8 * M.SD, M.N - 5000, 300000)); RND_D = rs.choice(np.array([-1, 1]), len(RND_I))
E = dict(E); E["RND_0_i"] = RND_I; E["RND_0_d"] = RND_D; STRATS["RND"] = "τυχαίες είσοδοι (έλεγχος προσομοιωτή)"
for st in STRATS:
    for W in ([0] if st in ("SWEEP", "FBO", "RND") else M.WS):
        ei = E[f"{st}_{W}_i"]; ed = E[f"{st}_{W}_d"]; ok = (ei > 8 * M.SD) & (ei < M.N - 4000); ei, ed = ei[ok], ed[ok]
        for stop in ("2s", "15bp"):
            for lat in LATS:
                e = ei + lat; sd = np.maximum(2 * sig[e], 8e-4 * c[e]).astype(np.float64) if stop == "2s" else 15e-4 * c[e].astype(np.float64); sdbp = sd / c[e] * 1e4
                for nm, rr, tr, um in EXITS:
                    R, dur, mae, mfe, ep = M.sim(c, h, l, ei, ed, lat, sd, rr, 900, tr, mx if um else NOMX, 0.0, NOP); v = np.isfinite(R); key = f"{st}|{W}|{stop}|{nm}|{lat}"
                    OUT[key] = {sp: stats(R[v], sdbp[v], ei[v], M.split_mask(ei[v], sp)) for sp in ("design", "valid", "hold")}; OUT[key]["dur_med"] = float(np.median(dur[v]))
                    if lat == 3: KEEP[key] = np.c_[ei[v], ed[v], R[v], sdbp[v], dur[v], mae[v], mfe[v]].astype(np.float64)
        print(st, W, len(ei), round(time.time() - t0), flush=True)
json.dump(OUT, open("../r_scalp_grid.json", "w")); np.savez_compressed("../b/scalp_lat3.npz", **KEEP); print("configs", len(OUT) // len(LATS), "DONE")

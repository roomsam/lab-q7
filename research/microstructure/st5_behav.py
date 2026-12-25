# Στάδιο 5: συμπεριφορές (υποθέσεις) — μελλοντική κίνηση προς την πλευρά της υπόθεσης, κοντά (≤5 bp) έναντι μακριά (>25 bp) από επίπεδα, με στρωματοποίηση συνεδρία × μεταβλητότητα.
import numpy as np, json, ms_core as M
D = M.Data("../b"); c = D.c; sig = np.load("../b/sig.npy"); ld = np.load("../b/ldist.npy"); E = np.load("../b/events.npz"); S = np.load("../b/sweep.npz"); T = np.load("../b/touch.npz")
vq = M.dayq(sig / c, [1 / 3, 2 / 3]); HZ = (60, 180, 300, 900, 1800, 3600); RES = {}
def strat_diff(x, near, far, strata, day):
    num = 0; den = 0
    for s in np.unique(strata):
        a = near & (strata == s); b = far & (strata == s)
        if a.sum() >= 20 and b.sum() >= 20: w = a.sum(); num += w * (x[a].mean() - x[b].mean()); den += w
    return num / den if den else np.nan
NAMES = {"ABS": "Absorption (είσοδος προς την πλευρά που απορροφά)", "EXH": "Exhaustion (είσοδος κόντρα στην κίνηση)", "EXP": "Momentum expansion (είσοδος με την κίνηση)", "DREV": "Delta reversal (είσοδος με το νέο delta)", "PULL": "Συνέχιση μετά από pullback", "SWEEP": "Sweep & reclaim", "FBO": "Failed breakout", "TRAP": "Παγιδευμένοι (failed breakout με ισχυρό delta στη διάσπαση)"}
sets = [(k, W) for k in ("ABS", "EXH", "EXP", "DREV") for W in (30, 60, 300)] + [("PULL", 60), ("SWEEP", 0), ("FBO", 0)]
print(f"{'γεγονός':10s} {'μέρος':5s} {'n':>6s} | bp προς την υπόθεση στα 1/3/5/15/30/60′ | 5′ [95%] | κοντά−μακριά 5′ (στρωμ.) [95%] | long / short 5′ | London / NY 5′")
for k, W in sets:
    ei = E[f"{k}_{W}_i"]; ed = E[f"{k}_{W}_d"]; ok = (ei > 8 * M.SD) & (ei < M.N - 4000); ei, ed = ei[ok] + 3, ed[ok]   # +3s καθυστέρηση
    day = ei // M.SD; ses = M.session(ei); v = sig[ei] / c[ei]; vt = np.where(v <= vq[day, 0], 0, np.where(v <= vq[day, 1], 1, 2)); strata = ses * 3 + vt; near = ld[ei] <= 5; far = ld[ei] > 25
    F = {H: ed * (c[ei + H] / c[ei] - 1) * 1e4 for H in HZ}
    for part in ("dv", "hold"):
        m = (M.split_mask(ei, "design") | M.split_mask(ei, "valid")) if part == "dv" else M.split_mask(ei, "hold"); x = F[300]
        b5 = M.boot(x[m], day[m]); u, inv = np.unique(day[m], return_inverse=True); rs = np.random.RandomState(3); dd = []
        idxs = [np.nonzero(m)[0][inv == q] for q in range(len(u))]
        for _ in range(300):
            pick = np.concatenate([idxs[q] for q in rs.randint(0, len(u), len(u))]); dd.append(strat_diff(x[pick], near[pick], far[pick], strata[pick], day[pick]))
        sd_ = strat_diff(x[m], near[m], far[m], strata[m], day[m]); lo, hi = np.nanpercentile(dd, [2.5, 97.5])
        RES[f"{k}_{W}|{part}"] = dict(n=int(m.sum()), fwd={H: float(F[H][m].mean()) for H in HZ}, b5=b5, near_n=int((m & near).sum()), far_n=int((m & far).sum()), near5=float(x[m & near].mean()), far5=float(x[m & far].mean()), diff=float(sd_), diff_ci=[float(lo), float(hi)],
                                    long5=float(x[m & (ed > 0)].mean()), short5=float(x[m & (ed < 0)].mean()), london5=float(x[m & (ses == 1)].mean()), ny5=float(x[m & (ses == 2)].mean()), perday=float(m.sum() / len(u)))
        r = RES[f"{k}_{W}|{part}"]; print(f"{k+'_'+str(W):10s} {part:5s} {r['n']:6d} | " + " ".join(f"{r['fwd'][H]:+.2f}" for H in HZ) + f" | {b5[0]:+.2f} [{b5[1]:+.2f},{b5[2]:+.2f}] | {sd_:+.2f} [{lo:+.2f},{hi:+.2f}] (n κοντά {r['near_n']}) | {r['long5']:+.2f} / {r['short5']:+.2f} | {r['london5']:+.2f} / {r['ny5']:+.2f}")
json.dump(RES, open("../r_behav.json", "w"))

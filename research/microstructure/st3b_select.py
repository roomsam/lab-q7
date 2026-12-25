import numpy as np, json, ms_core as M
G = json.load(open("../r_scalp_grid.json")); K = np.load("../b/scalp_lat3.npz"); SP = 0.05
def net(s, f): return s["R"] - (2 * f + SP) * s["inv"] if s.get("n", 0) else np.nan
cfgs = sorted({k.rsplit("|", 1)[0] for k in G if not k.startswith("RND")});
def base(k, sp, L=3):
    p = k.split("|"); g = G[f"RND|0|{p[2]}|{p[3]}|{L}"][sp]; return g["R"]
print("παραλλαγές:", len(cfgs))
for f in (0, 2):
    d = np.array([net(G[k + "|3"]["design"], f) for k in cfgs]); v = np.array([net(G[k + "|3"]["valid"], f) for k in cfgs]); ok = np.isfinite(d) & np.isfinite(v)
    print(f"προμήθεια {f} bp/πλευρά, καθυστ. 3s: θετικές στο DESIGN {int((d > 0).sum())}/{len(cfgs)} · από αυτές θετικές και στο VALID {int(((d > 0) & (v > 0)).sum())} · συσχέτιση design–valid {np.corrcoef(d[ok], v[ok])[0,1]:.2f} · καλύτερη design {np.nanmax(d):+.3f}R · διάμεσος {np.nanmedian(d):+.3f}R")
SEL = {}
for st in ["EXP", "ABS", "SWEEP", "DREV", "FBO", "PULL"]:
    for f in (0, 2):
        cand = [(net(G[k + "|3"]["design"], f), k) for k in cfgs if k.startswith(st + "|") and G[k + "|3"]["design"].get("n", 0) >= 300]
        best = max(cand); SEL[(st, f)] = best[1]
def ci(key, sp, f):
    A = K[key + "|3"]; m = M.split_mask(A[:, 0].astype(np.int64), sp) if sp != "dv" else (M.split_mask(A[:, 0].astype(np.int64), "design") | M.split_mask(A[:, 0].astype(np.int64), "valid"))
    r = A[m, 2] - (2 * f + SP) / A[m, 3]; return M.boot(r, A[m, 0].astype(np.int64) // M.SD) + (int(m.sum()),)
RES = {}
print("\nΕΠΙΛΟΓΗ ΑΝΑ ΣΤΡΑΤΗΓΙΚΗ (στο DESIGN) → DESIGN | VALID | DESIGN+VALID [95%] | HOLDOUT [95%]   (καθαρό R ανά συναλλαγή, καθυστέρηση 3s)")
for (st, f), k in SEL.items():
    d = ci(k, "design", f); v = ci(k, "valid", f); dv = ci(k, "dv", f); ho = ci(k, "hold", f); g = G[k + "|3"]
    A = K[k + "|3"]; nd = (M.ND - 8); perday = len(A) / nd
    RES[f"{st}|{f}"] = dict(cfg=k, design=d, valid=v, dv=dv, hold=ho, perday=perday, dur=g["dur_med"], win_dv=float((A[:, 2] > 0).mean()), sd_bp=float(np.median(A[:, 3])), gross_bp_design=g["design"]["bp"], gross_bp_valid=g["valid"]["bp"], gross_bp_hold=g["hold"]["bp"],
                           lat={str(L): {sp: net(G[f"{k}|{L}"][sp], f) for sp in ("design", "valid", "hold")} for L in (0, 1, 3, 5, 10)}, fees={str(ff): {sp: net(g[sp], ff) for sp in ("design", "valid", "hold")} for ff in (0, 1, 2, 4, 5)})
    print(f"{st:5s} fee{f} {k:22s} n/ημ {perday:5.1f} sd {np.median(A[:,3]):4.1f}bp | {d[0]:+.3f} | {v[0]:+.3f} | {dv[0]:+.3f} [{dv[1]:+.3f},{dv[2]:+.3f}] n={dv[3]} | {ho[0]:+.3f} [{ho[1]:+.3f},{ho[2]:+.3f}] n={ho[3]} | μικτό bp D/V/H {g['design']['bp']:+.2f}/{g['valid']['bp']:+.2f}/{g['hold']['bp']:+.2f}")
    print(f"        ΥΠΕΡΟΧΗ έναντι τυχαίων εισόδων (ίδια έξοδος): D {g['design']['R']-base(k,'design'):+.3f} V {g['valid']['R']-base(k,'valid'):+.3f} H {g['hold']['R']-base(k,'hold'):+.3f} R · win D+V {float((A[:,2]>0).mean()):.3f} · διάρκεια {g['dur_med']:.0f}s")
    print("        καθυστέρηση 0/1/3/5/10s (D+V μέσος): " + " ".join(f"{np.nanmean([net(G[f'{k}|{L}']['design'], f), net(G[f'{k}|{L}']['valid'], f)]):+.3f}" for L in (0, 1, 3, 5, 10)) + "  · hold: " + " ".join(f"{net(G[f'{k}|{L}']['hold'], f):+.3f}" for L in (0, 1, 3, 5, 10)))
    print("        προμήθεια 0/1/2/4/5 bp (D | V | H): " + " | ".join(" ".join(f"{net(g[sp], ff):+.3f}" for ff in (0, 1, 2, 4, 5)) for sp in ("design", "valid", "hold")))
json.dump(RES, open("../r_scalp_sel.json", "w"))
# σύνοψη ανά στρατηγική × παράθυρο με ΣΤΑΘΕΡΗ έξοδο (2σ, R:R 1.5) για να φαίνεται η εικόνα χωρίς επιλογή
print("\nΣΤΑΘΕΡΗ ΔΙΑΜΟΡΦΩΣΗ 2σ · R:R 1.5 · 3s · χωρίς προμήθεια: καθαρό R  DESIGN / VALID / HOLD  (n design) · μικτό bp D+V")
for st in ["EXP", "ABS", "SWEEP", "DREV", "FBO", "PULL"]:
    for W in ([0] if st in ("SWEEP", "FBO") else M.WS):
        g = G[f"{st}|{W}|2s|rr1.5|3"]; print(f"  {st:5s} W{W:3d}: {net(g['design'],0):+.3f} / {net(g['valid'],0):+.3f} / {net(g['hold'],0):+.3f}  (n {g['design']['n']}, win {g['design']['win']:.3f}) · {np.mean([g['design']['bp'], g['valid']['bp']]):+.2f} bp")

import numpy as np, json, ms_core as M
D = M.Data("../b"); c, h, l = D.c, D.h, D.l; sig = np.load("../b/sig.npy"); E = np.load("../b/events.npz"); T = np.load("../b/touch.npz"); S = np.load("../b/sweep.npz"); K = np.load("../b/scalp_lat3.npz"); NOMX = np.zeros(0, np.int8); NOP = np.zeros(0); SP = 0.05; OUT = {}
# 1) Sweep & Reclaim (επιλεγμένη: 2σ, trailing) — συνεδρίες, μεταβλητότητα, long/short, maker, διάρκεια ευκαιρίας
A = K["SWEEP|0|2s|trail|3"]; ei = A[:, 0].astype(np.int64); ed = A[:, 1].astype(np.int64); R = A[:, 2] - SP / A[:, 3]; day = ei // M.SD; ses = M.session(ei); dv = M.split_mask(ei, "design") | M.split_mask(ei, "valid"); ho = M.split_mask(ei, "hold")
vq = M.dayq(sig / c, [1 / 3, 2 / 3]); v = sig[ei] / c[ei]; vt = np.where(v <= vq[day, 0], 0, np.where(v <= vq[day, 1], 1, 2))
f3 = lambda t: f"{t[0]:+.3f} [{t[1]:+.3f},{t[2]:+.3f}]"
print("SWEEP 2σ trail, χωρίς προμήθεια, 3s — καθαρό R:"); 
for nm, mk in (("όλα", np.ones(len(ei), bool)), ("long", ed > 0), ("short", ed < 0), ("Asia", ses == 0), ("London", ses == 1), ("New York", ses == 2), ("χαμηλή μεταβλ.", vt == 0), ("μεσαία", vt == 1), ("υψηλή", vt == 2)):
    a = M.boot(R[dv & mk], day[dv & mk]); b = M.boot(R[ho & mk], day[ho & mk]); OUT["sweep_" + nm] = [a, b, int((dv & mk).sum()), int((ho & mk).sum())]; print(f"  {nm:15s} D+V {f3(a)} n={int((dv&mk).sum())} · HOLD {f3(b)} n={int((ho&mk).sum())}")
print("  win", round(float((A[:, 2] > 0).mean()), 3), "μέσο κέρδος/ζημιά R", round(float(A[A[:, 2] > 0, 2].mean()), 2), round(float(A[A[:, 2] <= 0, 2].mean()), 2), "διάμεσος διάρκειας s", np.median(A[:, 4]), "ανά ημέρα", round(len(A) / 350, 1), "ημέρες με ≥1", len(np.unique(day)))
# διάρκεια ευκαιρίας: δευτερόλεπτα μέχρι η τιμή να φύγει >0.25R υπέρ της θέσης από την τιμή σήματος
sd = np.maximum(2 * sig[ei], 8e-4 * c[ei]); win_s = []
for q in range(0, len(ei), 3):
    p0 = c[ei[q]]; seg = ed[q] * (c[ei[q]:ei[q] + 121] - p0) / sd[q]; w = np.nonzero(seg > 0.25)[0]; win_s.append(w[0] if len(w) else 120)
print("  διάρκεια ευκαιρίας (τιμή εντός 0.25R από το σήμα): διάμεσος", np.median(win_s), "s · p25", np.percentile(win_s, 25), "· ≤3s:", round(float((np.array(win_s) <= 3).mean()), 3), "· ≤10s:", round(float((np.array(win_s) <= 10).mean()), 3))
# maker: limit στην τιμή σήματος, 3s καθυστέρηση, αναμονή 30s, γέμισμα μόνο αν η τιμή περάσει ≥1 tick μέσα από το όριο
fi = M.maker_fill(c, h, l, ei, ed, 3, 30, 0.1); m = fi >= 0; sdm = np.maximum(2 * sig[fi[m]], 8e-4 * c[fi[m]]).astype(np.float64); Rm, _, _, _, _ = M.sim(c, h, l, fi[m], ed[m], 0, sdm, 0.0, 900, 1, NOMX, 0.0, c[ei[m]].astype(np.float64))
Rm = Rm - 0.025 / (sdm / c[fi[m]] * 1e4); dm = fi[m] // M.SD; a = M.boot(Rm[dv[m]], dm[dv[m]]); b = M.boot(Rm[ho[m]], dm[ho[m]])
print(f"  MAKER είσοδος: γέμισμα {m.mean():.2f} · καθαρό R ανά γεμισμένη D+V {f3(a)} · HOLD {f3(b)} · ανά ευκαιρία D+V {a[0]*m[dv].mean():+.3f} · οι ΜΗ γεμισμένες (taker θα έδινε) {R[dv & ~m].mean():+.3f}R"); OUT["sweep_maker"] = [a, b, float(m.mean()), float(R[dv & ~m].mean())]
# 2) Παγιδευμένοι: failed breakout όπου το delta 60s μετά το άγγιγμα ήταν ισχυρό προς τη διάσπαση (≥ p90 ημέρας)
ret, delta, vol, imb, nt = D.feats(60); dq = M.dayq(delta, [0.1, 0.9]); ti, ta = T["i"], T["a"]; si, sk = S["i"], S["kind"]; ok = (sk == 2) & (ti > 8 * M.SD) & (si < M.N - 4000) & (si >= 0)
bd = delta[ti[ok] + 60]; dd = ti[ok] // M.SD; strong = np.where(ta[ok] > 0, bd >= dq[dd, 1], bd <= dq[dd, 0]); e = si[ok] + 3; d_ = -ta[ok]
for nm, mk in (("FBO με ισχυρό delta στη διάσπαση (παγίδευση)", strong), ("FBO χωρίς", ~strong)):
    for part, sm in (("D+V", M.split_mask(e, "design") | M.split_mask(e, "valid")), ("HOLD", M.split_mask(e, "hold"))):
        q = mk & sm; x = {H: d_[q] * (c[e[q] + H] / c[e[q]] - 1) * 1e4 for H in (300, 900, 3600)}; b = M.boot(x[900], e[q] // M.SD); print(f"  {nm} {part}: n={int(q.sum())} · bp 5′/15′/60′ {x[300].mean():+.2f}/{x[900].mean():+.2f}/{x[3600].mean():+.2f} · 15′ {f3(b)}"); OUT[f"trap|{nm}|{part}"] = [int(q.sum()), float(x[300].mean()), b, float(x[3600].mean())]
# 3) συχνότητα γεγονότων ανά ημέρα και ανά συνεδρία (W=60) + ώρες
print("ευκαιρίες ανά ημέρα:", {k: round(len(E[k + "_i"]) / 350, 1) for k in ("EXP_10", "EXP_60", "ABS_30", "ABS_60", "DREV_60", "PULL_10", "SWEEP_0", "FBO_0")})
# 4) break-even win rate ανά R:R και κόστος (stop 15 bp)
print("break-even win rate (stop 15 bp): R:R → κόστος γύρου 0.05 / 2.05 / 4.05 / 10.05 bp:"); 
for rr in (1, 1.5, 2, 3): print(f"  1:{rr}: " + " / ".join(f"{(1 + cb / 15) / (1 + rr) * 100:.1f}%" for cb in (0.05, 2.05, 4.05, 10.05)))
json.dump(OUT, open("../r_extra.json", "w"), default=float)

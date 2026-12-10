# Διαγνωστικό LONG/SHORT 4H v3 — walk-forward (train | validation | test), εισόδους με καθυστέρηση σε κεριά 1′,
# έξοδοι trailing/σταθερές, κόστη, funding, καθεστώτα. ΔΕΝ αλλάζει μοντέλα, σελίδα ή ειδοποιήσεις.
# Χρήση: python3 diag.py <ds_prefix> <data_dir> <m1_dir> <test_from YYYY-MM> <test_to YYYY-MM> <out.json>
import sys, os, json, math, datetime as dt, numpy as np, lightgbm as lgb
from sklearn.metrics import roc_auc_score

pre, DATA, M1, TF, TT, OUTJ = sys.argv[1:7]
meta = json.load(open(pre + ".meta.json")); n, nf = meta["n"], meta["nf"]
X = np.fromfile(pre + ".X.f32", dtype=np.float32).reshape(n, nf)
I = np.fromfile(pre + ".I.f64", dtype=np.float64).reshape(n, 5)
t, si, y, cc, atr = I[:, 0], I[:, 1].astype(int), I[:, 2].astype(int), I[:, 3], I[:, 4]
SYMS = meta["syms"]; N = meta["N"]; H4 = 4 * 3600e3; MIN = 60e3
THR_LIVE = 0.628; HMAX = 18; FEE_BP = 16
SEEDS = [int(s) for s in os.environ.get("TG_SEEDS", "7,11,23").split(",")]
P = dict(objective="binary", learning_rate=0.03, num_leaves=31, min_data_in_leaf=400, feature_fraction=0.7,
         bagging_fraction=0.7, bagging_freq=1, lambda_l2=5.0, max_bin=255, verbose=-1, num_threads=4, cat_smooth=10, max_cat_to_onehot=4)
lab = (y == 0) | (y == 1)
R4 = meta["zNames"].index("r4")
def ms_month(ym): yy, mm = map(int, ym.split("-")); return dt.datetime(yy, mm, 1, tzinfo=dt.timezone.utc).timestamp() * 1000
def next_month(ym): yy, mm = map(int, ym.split("-")); mm += 1; yy, mm = (yy + 1, 1) if mm > 12 else (yy, mm); return f"{yy}-{mm:02d}"
def prev_month(ym): yy, mm = map(int, ym.split("-")); mm -= 1; yy, mm = (yy - 1, 12) if mm < 1 else (yy, mm); return f"{yy}-{mm:02d}"
log = []
def say(*a):
    s = " ".join(str(x) for x in a); print(s, flush=True); log.append(s)

# ---------- 1. walk-forward predictions ----------
months = []; m = TF
while m <= TT: months.append(m); m = next_month(m)
pred = np.full(n, np.nan); thr_val = {}
for m in months:
    v0, ts0, ts1 = ms_month(prev_month(m)), ms_month(m), ms_month(next_month(m))
    tr = lab & (t + (N + 1) * H4 <= v0)                     # training τελειώνει πριν από το validation (χωρίς διαρροή label)
    va = lab & (t >= v0) & (t + (N + 1) * H4 <= ts0)         # validation: ο προηγούμενος μήνας, labels που κλείνουν πριν το test
    te = (t >= ts0) & (t < ts1)
    ds = lgb.Dataset(X[tr], y[tr], categorical_feature=[0], free_raw_data=False)
    raw = 0; rv = 0
    for sd in SEEDS:
        Q = dict(P); Q["seed"] = sd; b = lgb.train(Q, ds, num_boost_round=400)
        raw = raw + b.predict(X[te], raw_score=True); rv = rv + b.predict(X[va], raw_score=True)
    pred[te] = 1 / (1 + np.exp(-raw / len(SEEDS))); pv = 1 / (1 + np.exp(-rv / len(SEEDS)))
    # κατώφλι ανά πλευρά επιλεγμένο ΜΟΝΟ στο validation (δευτερεύον· το κύριο είναι το ζωντανό 0,628)
    yv = y[va]; best = {}
    for side in (1, -1):
        cand = []
        for th in np.arange(0.56, 0.725, 0.01):
            s = pv >= th if side > 0 else pv <= 1 - th
            if s.sum() < 30: continue
            hit = (yv[s] == (1 if side > 0 else 0)).mean(); cand.append((2 * hit - 1, s.sum(), round(float(th), 2)))
        best[side] = max(cand)[2] if cand else THR_LIVE
    thr_val[m] = best
    say(f"fold {m}: train {int(tr.sum())} · val {int(va.sum())} · test {int(te.sum())} · κατώφλι val long {best[1]} short {best[-1]}")

T = (t >= ms_month(TF)) & (t < ms_month(next_month(TT)))

# ---------- 2. κατεύθυνση: label-επιτυχία έναντι απλών στρατηγικών ----------
def binom_p(k, nn, p0):  # μονόπλευρο P(X>=k), κανονική προσέγγιση με διόρθωση συνέχειας
    if nn == 0: return float("nan")
    mu, sd = nn * p0, math.sqrt(nn * p0 * (1 - p0)); z = (k - 0.5 - mu) / sd if sd > 0 else 0
    return 0.5 * math.erfc(z / math.sqrt(2))
def wilson(k, nn, z=1.96):
    if nn == 0: return (float("nan"), float("nan"))
    p = k / nn; d = 1 + z * z / nn; c = (p + z * z / (2 * nn)) / d; h = z * math.sqrt(p * (1 - p) / nn + z * z / (4 * nn * nn)) / d; return (c - h, c + h)
D = {"months": months, "thr_val": {k: {"long": v[1], "short": v[-1]} for k, v in thr_val.items()}}
TL = T & lab
mean_y = float(y[TL].mean())
say(f"\n== ΚΑΤΕΥΘΥΝΣΗ ({TF}…{TT}, όλες οι γραμμές με label: {int(TL.sum())}) ==")
say(f"Πόσες φορές ήρθε πρώτα το +1 ATR (όλα τα σύμβολα/4ωρα): {mean_y:.3f} → «πάντα LONG» επιτυχία {mean_y:.3f}, «πάντα SHORT» {1-mean_y:.3f}")
say(f"Το «βάση» του ελέγχου = max των δύο = {max(mean_y,1-mean_y):.3f} (δηλ. η επιτυχία του να διαλέγεις πάντα την πλευρά που κέρδισε τον μήνα — γνωστή μόνο εκ των υστέρων)")
try: say(f"AUC (όλες οι γραμμές): {roc_auc_score(y[TL], pred[TL]):.3f}  (0,500 = τυχαίο)")
except Exception: pass
D["dir"] = {"mean_y": mean_y, "rows": int(TL.sum())}
for nm_, side in (("LONG", 1), ("SHORT", -1)):
    win = 1 if side > 0 else 0
    base_side = mean_y if side > 0 else 1 - mean_y
    out = {}
    for pol, th in (("live 0,628", None), ("val-κατώφλι", "val")):
        if th is None: s = TL & ((pred >= THR_LIVE) if side > 0 else (pred <= 1 - THR_LIVE))
        else:
            s = np.zeros(n, bool)
            for m in months:
                mm = TL & (t >= ms_month(m)) & (t < ms_month(next_month(m))); thv = thr_val[m][side]
                s |= mm & ((pred >= thv) if side > 0 else (pred <= 1 - thv))
        k, nn = int((y[s] == win).sum()), int(s.sum())
        # βάση ίδιων χρονικών στιγμών: ίδια 4ωρα, όλα τα σύμβολα, ίδια πλευρά (ελέγχει «σωστό timing αγοράς» έναντι «σωστό σύμβολο»)
        tt = np.isin(t, np.unique(t[s])) & TL; base_same = float((y[tt] == win).mean()) if tt.any() else float("nan")
        hr = k / nn if nn else float("nan"); lo, hi = wilson(k, nn)
        out[pol] = dict(n=nn, hit=hr, ci=[lo, hi], base=base_side, base_same_bars=base_same, p_vs_base=binom_p(k, nn, base_side), p_vs_samebars=binom_p(k, nn, base_same) if nn else None)
        say(f"{nm_} [{pol}]: σήματα {nn} · επιτυχία {hr:.3f} (95% {lo:.3f}–{hi:.3f}) · «πάντα {nm_}» {base_side:.3f} · ίδια 4ωρα όλα τα σύμβολα {base_same:.3f} · p(έναντι πάντα) {out[pol]['p_vs_base']:.3g} · p(έναντι ίδιων 4ώρων) {out[pol]['p_vs_samebars']:.3g}")
    mo = TL & ((X[:, R4] > 0) if side > 0 else (X[:, R4] < 0)); km = float((y[mo] == win).mean())
    say(f"   απλή ορμή (r4 {'>' if side>0 else '<'} 0): επιτυχία {km:.3f} σε {int(mo.sum())}")
    out["momentum"] = km; D["dir"][nm_] = out
# μηνιαία σταθερότητα (live)
say("\nΜήνας · LONG σήματα/επιτυχία/πάντα-LONG · SHORT σήματα/επιτυχία/πάντα-SHORT")
D["dir"]["monthly"] = []
for m in months:
    mm = TL & (t >= ms_month(m)) & (t < ms_month(next_month(m))); my = y[mm].mean() if mm.any() else float("nan")
    sl, ss = mm & (pred >= THR_LIVE), mm & (pred <= 1 - THR_LIVE)
    rL = (y[sl] == 1).mean() if sl.any() else float("nan"); rS = (y[ss] == 0).mean() if ss.any() else float("nan")
    D["dir"]["monthly"].append([m, int(sl.sum()), rL, my, int(ss.sum()), rS, 1 - my])
    say(f"{m} · {int(sl.sum()):4d} {rL:.2f} {my:.2f} · {int(ss.sum()):4d} {rS:.2f} {1-my:.2f}")

# ---------- 3. trades όπως η σελίδα (tgv3): καλύτερο σήμα ανά 4ωρο/πλευρά, 1 θέση/σύμβολο, trailing 1 ATR σε 4ωρα ----------
def kl(s):
    a = np.genfromtxt(f"{DATA}/{s}.kl.csv", delimiter=",", usecols=(0, 1, 2, 3, 4), invalid_raise=False)
    if a.ndim < 2 or not len(a): return None
    a[:, 0] = np.where(a[:, 0] > 1e14, a[:, 0] // 1000, a[:, 0]); a = a[np.unique(a[:, 0], return_index=True)[1]]; return a
K4 = {s: kl(s) for s in SYMS}
def fund(s):
    f = f"{DATA}/{s}.fr.csv"
    if not os.path.exists(f) or os.path.getsize(f) == 0: return np.zeros((0, 2))
    a = np.genfromtxt(f, delimiter=",", usecols=(0, 2), invalid_raise=False)
    if a.ndim < 2: return np.zeros((0, 2))
    a[:, 0] = np.where(a[:, 0] > 1e14, a[:, 0] // 1000, a[:, 0]); return a[np.argsort(a[:, 0])]
FR = {s: fund(s) for s in SYMS}
def trail4(s, t0, sg, c, a):
    b = K4[s]; i = np.searchsorted(b[:, 0], t0)
    if i >= len(b) or b[i, 0] != t0: return None
    stop, best = -1.0, 0.0
    for q in range(1, HMAX + 1):
        k = i + q
        if k >= len(b): return None
        fav = (b[k, 2] - c) / a if sg > 0 else (c - b[k, 3]) / a; adv = (b[k, 3] - c) / a if sg > 0 else (c - b[k, 2]) / a
        if adv <= stop: return dict(R=stop - FEE_BP * 1e-4 * c / a, n=q, exitT=b[k, 0] + H4)
        best = max(best, fav); stop = max(stop, best - 1)
    k = i + HMAX; return dict(R=sg * (b[k, 4] - c) / a - FEE_BP * 1e-4 * c / a, n=HMAX, exitT=b[k, 0] + H4)
idx = np.where(T & np.isfinite(pred) & ((pred >= THR_LIVE) | (pred <= 1 - THR_LIVE)) & (atr > 0))[0]
by = {}
for i in idx:
    sg = 1 if pred[i] >= THR_LIVE else -1; key = (t[i], sg); cf_ = abs(pred[i] - .5)
    if key not in by or cf_ > by[key][1]: by[key] = (i, cf_)
busy = {}; TR = []
for (tt_, sg), (i, _) in sorted(by.items(), key=lambda kv: kv[0][0]):
    s = SYMS[si[i]]
    if busy.get(s, -1) > tt_: continue
    o = trail4(s, tt_, sg, cc[i], atr[i])
    if o is None: continue
    busy[s] = o["exitT"] - H4; TR.append(dict(i=int(i), s=s, sg=sg, t=tt_, c=cc[i], a=atr[i], p=float(pred[i]), R4=o["R"]))
say(f"\n== TRADES (κανόνες σελίδας v3, κατώφλι 0,628) : {len(TR)} ==")

# ---------- 4. 1′: καθυστερήσεις, pullback, έξοδοι ----------
M1D = {}
def m1(s):
    if s not in M1D:
        f = f"{M1}/{s}.npy"; M1D[s] = np.load(f) if os.path.exists(f) else None
    return M1D[s]
def fsum(s, a_, b_):
    f = FR[s]
    if not len(f): return 0.0
    j0, j1 = np.searchsorted(f[:, 0], a_, "right"), np.searchsorted(f[:, 0], b_, "right"); return float(f[j0:j1, 1].sum())
def sim(A, k0, ke, e, sg, c, a, mode, horizon_min):
    # A: 1′ πίνακας, ke: κερί εισόδου (τιμή e στο open του), stop αρχικό = c - sg*a (επίπεδο του σήματος), μονάδα R = a
    end = min(len(A), k0 + horizon_min)
    if ke >= end: return None
    O, H, L, C = A[ke:end, 1], A[ke:end, 2], A[ke:end, 3], A[ke:end, 4]
    S0 = c - sg * a; amb = 0
    if mode == "trail":
        fav = H if sg > 0 else -L
        best = np.maximum.accumulate(np.concatenate([[e if sg > 0 else -e], fav]))[:-1]   # καλύτερο ΠΡΙΝ από το τρέχον λεπτό (συντηρητικό)
        stop = np.maximum(S0 if sg > 0 else -S0, best - a)                                 # σε «χώρο πλευράς»
        adv = L if sg > 0 else -H
        hit = np.where(adv <= stop)[0]
        if len(hit):
            j = hit[0]; px = stop[j] if sg > 0 else -stop[j]
            o_ = O[j] if sg > 0 else -O[j]
            if o_ < stop[j]: px = O[j]       # gap πέρα από το στοπ: εκτέλεση στο open
            ex, xt = px, ke + j
        else: ex, xt = C[-1], end - 1
    else:  # fixed: στοπ S0, στόχος c + sg*a, ορίζοντας 24ω από το κλείσιμο
        tp = c + sg * a
        hs = np.where((L <= S0) if sg > 0 else (H >= S0))[0]; ht = np.where((H >= tp) if sg > 0 else (L <= tp))[0]
        js, jt = (hs[0] if len(hs) else 10**9), (ht[0] if len(ht) else 10**9)
        if js == jt and js < 10**9: amb = 1
        if js <= jt and js < 10**9: ex, xt = S0, ke + js            # ίδιο λεπτό → στοπ πρώτα (συντηρητικό)
        elif jt < 10**9: ex, xt = tp, ke + jt
        else: ex, xt = C[-1], end - 1
    fd = fsum_cache(A, ke, xt, sg, e, a)
    R = sg * (ex - e) / a - FEE_BP * 1e-4 * e / a - fd
    return dict(R=float(R), xt=int(xt), amb=amb, ex=float(ex))
CUR = {}
def fsum_cache(A, ke, xt, sg, e, a):
    s = CUR["s"]; return sg * fsum(s, A[ke, 0], A[xt, 0]) * e / a
DEL = [0, 1, 3, 5, 10]
RES = []
for tr_ in TR:
    s, sg, c, a = tr_["s"], tr_["sg"], tr_["c"], tr_["a"]; A = m1(s); CUR["s"] = s
    tc = tr_["t"] + H4; r = dict(tr_)
    if A is None: r["m1"] = False; RES.append(r); continue
    k0 = int(np.searchsorted(A[:, 0], tc))
    if k0 + 11 >= len(A) or A[k0, 0] != tc: r["m1"] = False; RES.append(r); continue
    r["m1"] = True; H24, H72 = N * 240, HMAX * 240
    for d in DEL:
        e = A[k0 + d, 1]
        for mode, hz in (("trail", H72), ("fixed", H24)):
            o = sim(A, k0, k0 + d, e, sg, c, a, mode, hz)
            r[f"{mode}_{d}"] = o["R"] if o else None
            if d == 3 and o: r[f"{mode}_3_amb"] = o["amb"]; r[f"{mode}_3_xt"] = o["xt"]
    # ≤1′ (10″/30″): δεν υπάρχει ανάλυση δευτερολέπτου — μόνο όρια από το εύρος του 1ου λεπτού
    best_e, worst_e = (A[k0, 3], A[k0, 2]) if sg > 0 else (A[k0, 2], A[k0, 3])
    for tag, e in (("sub_best", best_e), ("sub_worst", worst_e)):
        o = sim(A, k0, k0, e, sg, c, a, "trail", H72); r[f"trail_{tag}"] = o["R"] if o else None
        o = sim(A, k0, k0, e, sg, c, a, "fixed", H24); r[f"fixed_{tag}"] = o["R"] if o else None
    # pullback: όριο c - sg*0,25 ATR, ενεργό από +3′ έως +4ω
    lim = c - sg * 0.25 * a; seg = A[k0 + 3:k0 + 240]
    f_ = np.where((seg[:, 3] <= lim) if sg > 0 else (seg[:, 2] >= lim))[0]
    if len(f_):
        kf = k0 + 3 + int(f_[0]); e = min(A[kf, 1], lim) if sg > 0 else max(A[kf, 1], lim)
        o = sim(A, k0, kf, e, sg, c, a, "trail", H72); r["trail_pb"] = o["R"] if o else None
        o = sim(A, k0, kf, e, sg, c, a, "fixed", H24); r["fixed_pb"] = o["R"] if o else None
        r["pb_fill"] = True
    else: r["pb_fill"] = False; r["trail_pb"] = r["fixed_pb"] = None
    # MFE/MAE 24ω από είσοδο +3′, προ-κίνηση, κατηγορίες
    e3 = A[k0 + 3, 1]; seg = A[k0 + 3:k0 + 3 + H24]
    r["mfe"] = float(((seg[:, 2].max() - e3) if sg > 0 else (e3 - seg[:, 3].min())) / a)
    r["mae"] = float(((seg[:, 3].min() - e3) if sg > 0 else (e3 - seg[:, 2].max())) / a)
    r["pre3"] = float(sg * (e3 - c) / a)
    seg24 = A[k0:k0 + H24]; fav = (seg24[:, 2] - c) * sg / a if sg > 0 else (c - seg24[:, 3]) / a
    advv = (seg24[:, 3] - c) / a if sg > 0 else (c - seg24[:, 2]) / a
    js = np.where(advv <= -1)[0]; jt = np.where(fav >= 1)[0]
    r["stop_then_target"] = bool(len(js) and len(jt) and jt[-1] > js[0] and (not len(jt) or jt[0] > js[0]))
    r["wrong_dir"] = bool(len(js) and (fav[:js[0] + 1].max() if js[0] >= 0 else 0) < 0.5)
    RES.append(r)

# ---------- 5. στατιστικά ----------
rng = np.random.default_rng(7)
def stats(rows, key):
    v = [(r["t"], r[key]) for r in rows if r.get(key) is not None]
    if not v: return None
    tt_ = np.array([a for a, _ in v]); R = np.array([b for _, b in v]); o = np.argsort(tt_); tt_, R = tt_[o], R[o]
    eq = np.cumsum(R); dd = float((np.maximum.accumulate(np.concatenate([[0], eq]))[1:] - eq).max())
    g = R[R > 0].sum(); l_ = -R[R < 0].sum(); pf = float(g / l_) if l_ > 0 else float("inf")
    u = np.unique(tt_); grp = [R[tt_ == x] for x in u]; bs = []
    for _ in range(1500):
        pick = rng.integers(0, len(grp), len(grp)); bs.append(np.concatenate([grp[j] for j in pick]).mean())
    lo, hi = np.percentile(bs, [2.5, 97.5])
    return dict(n=len(R), mean=float(R.mean()), ci=[float(lo), float(hi)], win=float((R > 0).mean()), pf=pf, dd=dd, total=float(R.sum()))
def fmt(st): return "—" if not st else f"{st['mean']:+.3f}R (95% {st['ci'][0]:+.2f}…{st['ci'][1]:+.2f}) · n {st['n']} · win {st['win']:.0%} · PF {st['pf']:.2f} · DD {st['dd']:.1f}R"
D["trades"] = {}
for nm_, side in (("LONG", 1), ("SHORT", -1)):
    rows = [r for r in RES if r["sg"] == side]; m1r = [r for r in rows if r.get("m1")]
    say(f"\n== {nm_}: {len(rows)} trades ({len(m1r)} με δεδομένα 1′) ==")
    say(f"Όπως η σελίδα (4ωρα, είσοδος κλείσιμο, trailing): {fmt(stats(rows,'R4'))}")
    S = {"R4": stats(rows, "R4")}
    for mode, title in (("trail", "trailing 1 ATR (κανόνας σελίδας) σε 1′"), ("fixed", "σταθερό ±1 ATR, 24ω (όπως το label)")):
        say(f"-- {title} --")
        for d in DEL:
            st = stats(m1r, f"{mode}_{d}"); S[f"{mode}_{d}"] = st; say(f"  +{d}′: {fmt(st)}")
        for tag, tl in (("sub_best", "≤1′ καλύτερη τιμή 1ου λεπτού"), ("sub_worst", "≤1′ χειρότερη τιμή 1ου λεπτού")):
            st = stats(m1r, f"{mode}_{tag}"); S[f"{mode}_{tag}"] = st; say(f"  {tl}: {fmt(st)}")
        filled = [r for r in m1r if r["pb_fill"]]
        st = stats(filled, f"{mode}_pb"); S[f"{mode}_pb"] = st
        say(f"  pullback −0,25 ATR: {fmt(st)} · γέμισε {len(filled)}/{len(m1r)} ({(len(filled)/max(1,len(m1r))):.0%})")
        st3 = stats(filled, f"{mode}_3"); say(f"     ίδια trades με είσοδο +3′: {fmt(st3)}")
        S[f"{mode}_3_samepb"] = st3
    amb = sum(r.get("fixed_3_amb", 0) for r in m1r); say(f"  αβεβαιότητα: {amb} trades με στοπ και στόχο στο ίδιο λεπτό (μετρήθηκαν ως στοπ)")
    if m1r:
        mfe = np.array([r["mfe"] for r in m1r]); mae = np.array([r["mae"] for r in m1r]); pre = np.array([r["pre3"] for r in m1r])
        say(f"  MFE 24ω (από +3′) διάμεσος {np.median(mfe):.2f} ATR · MAE διάμεσος {np.median(mae):.2f} ATR")
        cat = dict(
            pre_move=int((pre >= 0.25).sum()),
            stop_then_right=int(sum(r["stop_then_target"] for r in m1r)),
            wrong_dir=int(sum(r["wrong_dir"] for r in m1r)),
            better_timing=int(sum(1 for r in m1r if r["pb_fill"] and r["trail_pb"] is not None and r["trail_3"] is not None and r["trail_pb"] - r["trail_3"] >= 0.3)),
            pb_not_filled=int(sum(1 for r in m1r if not r["pb_fill"])),
        )
        say(f"  κινήθηκε ≥0,25 ATR υπέρ πριν το +3′: {cat['pre_move']} · χτύπησε στοπ και ΜΕΤΑ πήγε στον στόχο: {cat['stop_then_right']} · λάθος κατεύθυνση (στοπ χωρίς ποτέ +0,5 ATR): {cat['wrong_dir']} · καλύτερο ≥0,3R με pullback: {cat['better_timing']} · δεν γέμισε pullback: {cat['pb_not_filled']}  (σε {len(m1r)})")
        S["cat"] = cat; S["n_m1"] = len(m1r); S["mfe_med"] = float(np.median(mfe)); S["mae_med"] = float(np.median(mae)); S["pre3_mean"] = float(pre.mean())
    D["trades"][nm_] = S

# ---------- 6. καθεστώτα, μεταβλητότητα, συνεδρίες (είσοδος +3′, trailing) ----------
bt = K4["BTCUSDT"]; dts = bt[:, 0]; day = (dts // 864e5).astype(np.int64)
ud, last_ix = np.unique(day, return_index=False), None
dclose = {}
for k in range(len(bt)): dclose[int(day[k])] = bt[k, 4]
dd_ = np.array(sorted(dclose)); dc = np.array([dclose[x] for x in dd_])
def ema(v, n_):
    o = np.empty_like(v); a_ = 2 / (n_ + 1); o[0] = v[0]
    for j in range(1, len(v)): o[j] = a_ * v[j] + (1 - a_) * o[j - 1]
    return o
e50, e200 = ema(dc, 50), ema(dc, 200)
def regime(tt_):
    j = np.searchsorted(dd_, int(tt_ // 864e5)) - 1   # μόνο προηγούμενες μέρες
    if j < 200: return "άγνωστο"
    if dc[j] > e200[j] and e50[j] > e200[j]: return "bull"
    if dc[j] < e200[j] and e50[j] < e200[j]: return "bear"
    return "range"
def volreg(r):
    b = K4[r["s"]]; i = np.searchsorted(b[:, 0], r["t"]); lo = max(0, i - 540)
    w = (b[lo:i + 1, 2] - b[lo:i + 1, 3]) / b[lo:i + 1, 4]
    if len(w) < 100: return "άγνωστο"
    q = (w[:-1] < w[-1]).mean(); return "υψηλή μεταβλ." if q >= 0.7 else "χαμηλή μεταβλ." if q <= 0.3 else "μέση μεταβλ."
def session(r):
    h = int(((r["t"] + H4) % 864e5) // 36e5)
    return {0: "Asia (00 UTC)", 4: "Asia (04 UTC)", 8: "London (08 UTC)", 12: "London/NY (12 UTC)", 16: "New York (16 UTC)", 20: "NY αργά (20 UTC)"}.get(h, str(h))
D["split"] = {}
for fn, name in ((lambda r: regime(r["t"]), "Καθεστώς BTC"), (volreg, "Μεταβλητότητα"), (session, "Συνεδρία κλεισίματος")):
    say(f"\n== {name} (είσοδος +3′, trailing, μετά τα κόστη) ==")
    for nm_, side in (("LONG", 1), ("SHORT", -1)):
        rows = [r for r in RES if r["sg"] == side and r.get("m1")]
        grp = {}
        for r in rows: grp.setdefault(fn(r), []).append(r)
        for g in sorted(grp):
            st = stats(grp[g], "trail_3"); say(f"  {nm_} · {g}: {fmt(st)}"); D["split"].setdefault(name, {}).setdefault(nm_, {})[g] = st

# ---------- 7. latency καμπύλη για διάγραμμα ----------
D["latency"] = {nm_: {mode: [[d, (D["trades"][nm_].get(f"{mode}_{d}") or {}).get("mean"), (D["trades"][nm_].get(f"{mode}_{d}") or {}).get("ci")] for d in DEL] for mode in ("trail", "fixed")} for nm_ in ("LONG", "SHORT")}
D["log"] = log
json.dump(D, open(OUTJ, "w"), ensure_ascii=False, indent=1, default=float)
say("\nDONE")

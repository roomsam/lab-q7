# Αξιολόγηση παραλλαγών: ίδιες παραδοχές εκτέλεσης για όλες. Χρήση: python3 evalx.py <prefix> <pred_dir> <wf|hold> <ref_tag> <tags comma> <out.json> [exec: classic|trail]
import sys, json, numpy as np, pandas as pd, datetime as dt
from scipy.stats import rankdata
pre, pdir, WHICH, REF, TAGS, OUT = sys.argv[1:7]; TAGS = TAGS.split(","); EXEC = sys.argv[7] if len(sys.argv) > 7 else "classic"
meta = json.load(open(pre + ".meta.json")); n, ni = meta["n"], meta["ni"]; I = np.fromfile(pre + ".I.f64").reshape(n, ni)
t, sym, y, c, atr, r6, nb, fsm, tlR, tlN, tlF, tsR, tsN, tsF = I.T; THR = 0.628; FEE = 16e-4
ts = lambda s: dt.datetime.fromisoformat(s).replace(tzinfo=dt.timezone.utc).timestamp() * 1000
rng = (ts("2023-01-01"), ts("2026-10-01")) if WHICH == "wf" else (ts("2026-10-01"), ts("2027-01-01")); M = (t >= rng[0]) & (t < rng[1])
if EXEC == "classic":
    RL = np.where(y == 1, 1.0, np.where(y == 0, -1.0, np.where(y == -2, -1.0, r6))); RS = np.where(y == 0, 1.0, np.where(y == 1, -1.0, np.where(y == -2, -1.0, -r6))); FL = fsm; FS = fsm
else: RL, RS, FL, FS = tlR, tsR, tlF, tsF
cost = FEE * c / atr; NL = RL - cost - FL * c / atr; NS = RS - cost + FS * c / atr   # long πληρώνει θετικό funding, short το εισπράττει
# καθεστώτα από BTC (μόνο παρελθόν): απόδοση 30 ημερών (180 κεριά) και ATR% έναντι 75ου εκατοστημορίου του προηγούμενου έτους
rows = [l.split(",") for l in open(pre.rsplit("/", 1)[0] + "/d/BTCUSDT.kl.csv") if l[0].isdigit()]; bt = np.array([int(r[0]) // (1000 if int(r[0]) > 1e14 else 1) for r in rows], float); bc = np.array([float(r[4]) for r in rows]); bh = np.array([float(r[2]) for r in rows]); bl = np.array([float(r[3]) for r in rows])
ret = pd.Series(bc).pct_change(180).values; ap = pd.Series((bh - bl) / bc).rolling(14).mean(); q75 = ap.rolling(2190, min_periods=500).quantile(0.75).shift(1).values
reg = np.where(ret > 0.10, "bull", np.where(ret < -0.10, "bear", "range")); hv = ap.values > q75; bi = {tt: i for i, tt in enumerate(bt)}; ix = np.array([bi.get(x, -1) for x in t]); REG = np.where(ix >= 0, reg[ix], "na"); HV = np.where(ix >= 0, hv[ix], False)
week = (t // (7 * 864e5)).astype(int); day = (t // 864e5).astype(int); mon = pd.to_datetime(t, unit="ms").strftime("%Y-%m").values
def auc(p, yy):
    r = rankdata(p); n1 = yy.sum(); n0 = len(yy) - n1; return (r[yy == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0) if n1 and n0 else np.nan
def sig(p):
    L = M & (p >= THR) & ~np.isnan(NL); S = M & (p <= 1 - THR) & ~np.isnan(NS); return L, S
def stats(R, G, w, d):   # R καθαρό, G μικτό
    if len(R) == 0: return dict(n=0)
    win = R > 0; gw = R[win].sum(); gl = -R[~win].sum(); ds = pd.Series(R).groupby(d).sum(); alld = np.arange(d.min(), d.max() + 1); ds = ds.reindex(alld, fill_value=0.0)
    eq = ds.cumsum().values; dd = float((np.maximum.accumulate(np.r_[0, eq]) - np.r_[0, eq]).max()); sh = float(ds.mean() / ds.std() * np.sqrt(365)) if ds.std() > 0 else np.nan
    wk = pd.DataFrame({"r": R, "w": w}).groupby("w").r.agg(["sum", "count"]); rs = np.random.RandomState(1); B = []
    for _ in range(2000):
        s = wk.iloc[rs.randint(0, len(wk), len(wk))]; B.append(s["sum"].sum() / s["count"].sum())
    return dict(n=int(len(R)), win=float(win.mean()), exp=float(R.mean()), exp_lo=float(np.percentile(B, 2.5)), exp_hi=float(np.percentile(B, 97.5)), exp_gross=float(G.mean()), pf=float(gw / gl) if gl > 0 else np.nan,
                avg_win=float(R[win].mean()) if win.any() else np.nan, avg_loss=float(R[~win].mean()) if (~win).any() else np.nan, maxdd=dd, sharpe=sh, total=float(R.sum()), false=int((G < 0).sum()), false_share=float((G < 0).mean()))
import os
def _ld(tg):
    f = f"{pdir}/p_{tg}_{WHICH}.npy"; return np.load(f if os.path.exists(f) else f"{pdir}/p_{tg}_all.npy")
P = {tg: _ld(tg) for tg in set(TAGS + [REF])}
if WHICH == "wf":
    for tg in list(P):
        pass
RES = {}; yy01 = M & (y >= 0)
wk_ids = np.unique(week[M]); widx = {w: np.nonzero(M & (week == w))[0] for w in wk_ids}
def boot_auc(tags, reps=300):
    rs = np.random.RandomState(2); out = {tg: [] for tg in tags}
    for _ in range(reps):
        idx = np.concatenate([widx[w] for w in wk_ids[rs.randint(0, len(wk_ids), len(wk_ids))]]); idx = idx[y[idx] >= 0]
        for tg in tags: out[tg].append(auc(P[tg][idx], y[idx].astype(int)))
    return {tg: np.array(v) for tg, v in out.items()}
BA = boot_auc(list(P))
Lr, Sr = sig(P[REF]); refR = pd.DataFrame({"r": np.r_[NL[Lr], NS[Sr]], "w": np.r_[week[Lr], week[Sr]]}).groupby("w").r.agg(["sum", "count"])
for tg in TAGS:
    p = P[tg]; L, S = sig(p); R = np.r_[NL[L], NS[S]]; G = np.r_[RL[L], RS[S]]; w = np.r_[week[L], week[S]]; d = np.r_[day[L], day[S]]; o = dict(all=stats(R, G, w, d), long=stats(NL[L], RL[L], week[L], day[L]), short=stats(NS[S], RS[S], week[S], day[S]))
    o["auc"] = float(auc(p[yy01], y[yy01].astype(int))); o["auc_lo"], o["auc_hi"] = [float(x) for x in np.percentile(BA[tg], [2.5, 97.5])]
    dA = BA[tg] - BA[REF]; o["dauc"] = float(o["auc"] - auc(P[REF][yy01], y[yy01].astype(int))); o["dauc_lo"], o["dauc_hi"] = [float(x) for x in np.percentile(dA, [2.5, 97.5])]
    # ζευγαρωτή διαφορά συνολικού καθαρού R ανά εβδομάδα έναντι αναφοράς (bootstrap εβδομάδων)
    mine = pd.DataFrame({"r": R, "w": w}).groupby("w").r.agg(["sum", "count"]); J = pd.concat([mine, refR], axis=1, keys=["a", "b"]).reindex(wk_ids).fillna(0.0); rs = np.random.RandomState(3); dE = []; dT = []
    for _ in range(2000):
        s = J.iloc[rs.randint(0, len(J), len(J))]; ea = s[("a", "sum")].sum() / max(s[("a", "count")].sum(), 1); eb = s[("b", "sum")].sum() / max(s[("b", "count")].sum(), 1); dE.append(ea - eb); dT.append(s[("a", "sum")].sum() - s[("b", "sum")].sum())
    o["dexp"] = float(R.mean() - np.r_[NL[Lr], NS[Sr]].mean()) if len(R) else np.nan; o["dexp_lo"], o["dexp_hi"] = [float(x) for x in np.percentile(dE, [2.5, 97.5])]; o["dtot"] = float(R.sum() - np.r_[NL[Lr], NS[Sr]].sum()); o["dtot_lo"], o["dtot_hi"] = [float(x) for x in np.percentile(dT, [2.5, 97.5])]
    # χαμένες ευκαιρίες: κινήσεις που έφτασαν πρώτα το ±1 ATR χωρίς σήμα προς τη σωστή πλευρά
    up = M & (y == 1); dn = M & (y == 0); o["missed_long"] = float(1 - (p[up] >= THR).mean()); o["missed_short"] = float(1 - (p[dn] <= 1 - THR).mean()); o["missed"] = float(1 - ((p[up] >= THR).sum() + (p[dn] <= 1 - THR).sum()) / (up.sum() + dn.sum()))
    # σταθερότητα ανά μήνα, ανά περίοδο, ανά καθεστώς
    ms = pd.DataFrame({"r": R, "m": np.r_[mon[L], mon[S]]}).groupby("m").r.agg(["sum", "count", "mean"]); o["months"] = int(len(ms)); o["months_pos"] = float((ms["sum"] > 0).mean()); o["month_exp_sd"] = float(ms["mean"].std()); o["monthly"] = {k: [float(v["sum"]), int(v["count"])] for k, v in ms.iterrows()}
    yr_ = np.r_[mon[L], mon[S]]; o["by_half"] = {}
    for hk in sorted(set(k[:4] + ("H1" if k[5:] <= "06" else "H2") for k in yr_)):
        q = np.array([k[:4] + ("H1" if k[5:] <= "06" else "H2") == hk for k in yr_]); mm = np.array([k[:4] + ("H1" if k[5:] <= "06" else "H2") == hk for k in mon]) & yy01
        o["by_half"][hk] = dict(n=int(q.sum()), exp=float(R[q].mean()) if q.any() else np.nan, win=float((R[q] > 0).mean()) if q.any() else np.nan, auc=float(auc(p[mm], y[mm].astype(int))))
    rg = np.r_[REG[L], REG[S]]; hvv = np.r_[HV[L], HV[S]]; side = np.r_[np.ones(L.sum()), -np.ones(S.sum())]; o["regime"] = {}
    for k, q in [("bull", rg == "bull"), ("bear", rg == "bear"), ("range", rg == "range"), ("highvol", hvv), ("lowvol", ~hvv)]:
        o["regime"][k] = dict(n=int(q.sum()), exp=float(R[q].mean()) if q.any() else np.nan, win=float((R[q] > 0).mean()) if q.any() else np.nan, nL=int((q & (side > 0)).sum()), expL=float(R[q & (side > 0)].mean()) if (q & (side > 0)).any() else np.nan, nS=int((q & (side < 0)).sum()), expS=float(R[q & (side < 0)].mean()) if (q & (side < 0)).any() else np.nan)
    RES[tg] = o
    a = o["all"]; print(f"{tg:>16} AUC {o['auc']:.4f} [{o['auc_lo']:.4f},{o['auc_hi']:.4f}] Δ{o['dauc']:+.4f} [{o['dauc_lo']:+.4f},{o['dauc_hi']:+.4f}] | n {a['n']:5d} win {a.get('win',0):.3f} exp {a.get('exp',0):+.3f} [{a.get('exp_lo',0):+.3f},{a.get('exp_hi',0):+.3f}] PF {a.get('pf',0):.2f} DD {a.get('maxdd',0):.0f} Sh {a.get('sharpe',0):.2f} | L {o['long'].get('n',0)} {o['long'].get('exp',float('nan')):+.3f} S {o['short'].get('n',0)} {o['short'].get('exp',float('nan')):+.3f} | Δexp {o['dexp']:+.3f} [{o['dexp_lo']:+.3f},{o['dexp_hi']:+.3f}] ΔΣR {o['dtot']:+.0f} [{o['dtot_lo']:+.0f},{o['dtot_hi']:+.0f}] | miss {o['missed']:.3f} m+ {o['months_pos']:.2f}", flush=True)
json.dump(RES, open(OUT, "w"))

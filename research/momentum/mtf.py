# Μέρος 2: αυτόνομος έλεγχος προβλεπτικής αξίας του momentum σε BTC/ETH/SOL/GOLD × 1m…1D × k=3,5,10,14,20.
# Ίδιοι τύποι με το momentum.js. Μόνο κλεισμένα κεριά· αποκλίσεις με επιβεβαιωμένα pivots (3/3), είσοδος στο κλείσιμο του κεριού επιβεβαίωσης.
import sys, json, warnings, numpy as np, pandas as pd, datetime as dt
from numpy.lib.stride_tricks import sliding_window_view as swv
from scipy.stats import rankdata
warnings.filterwarnings('ignore')
KD, MD, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
A4 = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XAUUSDT"]; TFS = {"1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "1d": 864e5}; KS = [3, 5, 10, 14, 20]
import os; ONLY = bool(os.environ.get('ONLY_STATE')); FEE = 16e-4; HOLD0 = dt.datetime(2026, 10, 1, tzinfo=dt.timezone.utc).timestamp() * 1000
def shift(a, k):
    o = np.full(len(a), np.nan); 
    if k > 0: o[k:] = a[:-k]
    elif k < 0: o[:k] = a[-k:]
    else: o[:] = a
    return o
def atr14(h, l, c):
    pc = shift(c, 1); tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc))); return pd.Series(tr).rolling(14).mean().values
def runlen(m, cap=60):
    s = np.sign(m); s[np.isnan(m)] = 0; ch = np.r_[True, s[1:] != s[:-1]]; g = np.cumsum(ch); r = pd.Series(np.ones(len(s))).groupby(g).cumsum().values
    o = s * np.minimum(r, cap); o[np.isnan(m)] = np.nan; return o
def pivots(h, l, L=3, R=3):
    n = len(h); W = L + R + 1; wh = swv(h, W); wl = swv(l, W); ch = wh[:, L]; cl = wl[:, L]
    isH = (wh.max(1) == ch) & ((wh == ch[:, None]).sum(1) == 1); isL = (wl.min(1) == cl) & ((wl == cl[:, None]).sum(1) == 1)
    return np.nonzero(isH)[0] + L, np.nonzero(isL)[0] + L
def divergence(h, l, osc, L=3, R=3, maxgap=60):
    PH, PL = pivots(h, l, L, R); ev = []
    for P, px, d in ((PH, h, -1), (PL, l, 1)):
        a, b = P[:-1], P[1:]; ok = (b - a <= maxgap) & ~np.isnan(osc[a]) & ~np.isnan(osc[b])
        if d < 0: ok &= (px[b] > px[a]) & (osc[b] < osc[a])
        else: ok &= (px[b] < px[a]) & (osc[b] > osc[a])
        ev.append(np.c_[b[ok] + R, np.full(ok.sum(), d)])
    E = np.vstack(ev); E = E[np.argsort(E[:, 0], kind="stable")]; return E[E[:, 0] < len(h)]
def barrier(h, l, c, atr, N=6):
    n = len(c); y = np.full(n, -1.0); up = c + atr; dn = c - atr; done = np.zeros(n, bool)
    for j in range(1, N + 1):
        hu = shift(h, -j) >= up; hd = shift(l, -j) <= dn; both = hu & hd & ~done; y[both] = -2; done |= both
        a = hu & ~done; y[a] = 1; done |= a; b = hd & ~done; y[b] = 0; done |= b
    r = (shift(c, -N) - c) / atr; ok = ~np.isnan(shift(c, -N)) & (atr > 0); return y, r, ok
def pooled_ic(x, f):
    m = ~np.isnan(x) & ~np.isnan(f) & np.isfinite(x) & np.isfinite(f)
    return float(np.corrcoef(rankdata(x[m]), rankdata(f[m]))[0, 1]) if m.sum() > 200 else np.nan
def follow(x, f, mon, strong=False):
    # αναμενόμενο αποτέλεσμα (σε ATR) αν ακολουθείς το πρόσημο του χαρακτηριστικού· χωρίς αφαίρεση μέσου ανά μήνα (δεν εισάγει μηχανική μεροληψία)
    m = ~np.isnan(x) & ~np.isnan(f) & np.isfinite(x) & np.isfinite(f) & (x != 0)
    if strong:
        q = pd.Series(np.abs(x)).rolling(5000, min_periods=300).quantile(0.8).shift(1).values; m &= np.abs(x) >= q
    return clus(np.sign(x[m]) * f[m], mon[m])
def clus(v, mon):   # μέσος με t ανά μήνα (clusters)
    if len(v) < 20: return (float(np.mean(v)) if len(v) else np.nan, np.nan, len(v))
    g = pd.Series(v).groupby(mon).mean(); w = pd.Series(v).groupby(mon).size(); mu = float(np.mean(v))
    # cluster-robust se του μέσου
    res = pd.Series(v - mu).groupby(mon).sum().values; se = np.sqrt((res ** 2).sum()) / len(v) * np.sqrt(len(res) / max(len(res) - 1, 1)); return (mu, float(mu / se) if se > 0 else np.nan, len(v))
def load_oi(s):
    try: d = pd.read_csv(f"{MD}/{s}.mt.csv", header=None, usecols=[0, 2], names=["t", "oi"])
    except Exception: return None
    d["t"] = pd.to_datetime(d.t, utc=True, errors="coerce").dt.tz_localize(None).astype("datetime64[ms]").astype("int64").where(lambda z: z > 0); d = d.dropna().drop_duplicates("t").sort_values("t"); d = d[d.oi > 0]
    return d.t.values + 3e5, np.log(d.oi.values)   # διαθέσιμο ζωντανά 5′ μετά τη σφραγίδα αρχείου
RES = {"icy": [], "ic": [], "div": [], "state": [], "cost": [], "cov": []}
for s in A4:
    OI = load_oi(s)
    for tf, ms in TFS.items():
        A = np.load(f"{KD}/{s}.{tf}.npy"); t, o, h, l, c, v, tbv = A[:, 0], A[:, 1], A[:, 2], A[:, 3], A[:, 4], A[:, 5], A[:, 7]
        gaps = int((np.diff(t) != ms).sum()); atr = atr14(h, l, c); y, r6, ok = barrier(h, l, c, atr); n = len(c)
        mon = (pd.to_datetime(t, unit="ms").year * 12 + pd.to_datetime(t, unit="ms").month).values; yr = pd.to_datetime(t, unit="ms").year.values
        pre = t < HOLD0   # το διάστημα 1/10–24/12/2026 μένει εκτός σε ό,τι επιλέγεται εδώ
        cR = FEE * c / atr; RES["cost"].append(dict(s=s, tf=tf, cost_R=float(np.nanmedian(cR[-min(n, 20000):])), atr_pct=float(np.nanmedian((atr / c)[-min(n, 20000):]) * 100)))
        RES["cov"].append(dict(s=s, tf=tf, n=n, start=str(pd.to_datetime(t[0], unit="ms"))[:10], end=str(pd.to_datetime(t[-1], unit="ms"))[:10], gaps=gaps))
        # αποτέλεσμα «long» σε R χωρίς κόστη: +1/−1 στο φράγμα, αλλιώς r6· αμφίσημο κερί = −1 και για τις δύο πλευρές
        RL = np.where(y == 1, 1.0, np.where(y == 0, -1.0, np.where(y == -2, -1.0, r6))); RS = np.where(y == 0, 1.0, np.where(y == 1, -1.0, np.where(y == -2, -1.0, -r6)))
        fwd = {hh: (shift(c, -hh) - c) / atr for hh in (1, 3, 6)}
        NM = {}; 
        for k in KS:
            NM[k] = (c - shift(c, k)) / atr; M = (c / shift(c, k) - 1) * 100; acc = M - shift(M, 1); nacc = NM[k] - shift(NM[k], 1); run = runlen(M)
            for nm_, x in (() if ONLY else (("M", M), ("NM", NM[k]), ("A", acc), ("NA", nacc), ("RUN", run))):
                xp = np.where(pre, x, np.nan)
                for hh in (1, 6):
                    mu, tt, nn = follow(xp, fwd[hh], mon); mu2, tt2, nn2 = follow(xp, fwd[hh], mon, True)
                    RES["ic"].append(dict(s=s, tf=tf, k=k, f=nm_, h=hh, ic=pooled_ic(xp, fwd[hh]), fol=mu, t=tt, n=nn, fol_s=mu2, t_s=tt2, n_s=nn2))
                if nm_ == "NM":
                    for yv in sorted(set(yr[pre])):
                        xx = np.where(pre & (yr == yv), x, np.nan); mu, tt, nn = follow(xx, fwd[6], mon); RES["icy"].append(dict(s=s, tf=tf, k=k, y=int(yv), fol=mu, t=tt, n=nn))
                    xh = np.where(~pre, x, np.nan); mu, tt, nn = follow(xh, fwd[6], (t // (7 * 864e5)).astype(int)); RES["ic"].append(dict(s=s, tf=tf, k=k, f="NM_hold", h=6, ic=pooled_ic(xh, fwd[6]), fol=mu, t=tt, n=nn))
        # αποκλίσεις
        for k in (() if ONLY else (5, 14)):
            E = divergence(h, l, NM[k]); idx = E[:, 0].astype(int); d = E[:, 1]; m = ok[idx]; idx, d = idx[m], d[m]
            R = np.where(d > 0, RL[idx], RS[idx]); base = np.where(d > 0, np.nanmean(RL[ok & pre]), np.nanmean(RS[ok & pre]))
            for lab, mm in (("pre", pre[idx]), ("hold", ~pre[idx])):
                for side, ms_ in (("all", np.ones(len(idx), bool)), ("bull", d > 0), ("bear", d < 0)):
                    q = mm & ms_; mu, tt, nn = clus(R[q], mon[idx][q]); net = float(np.mean(R[q] - cR[idx][q])) if q.sum() else np.nan
                    win = float((R[q] > 0).mean()) if q.sum() else np.nan
                    RES["div"].append(dict(s=s, tf=tf, k=k, part=lab, side=side, n=int(nn), R=mu, t=tt, net=net, win=win, base=float(np.mean(base[q])) if q.sum() else np.nan))
        # καταστάσεις (υποθέσεις προς επαλήθευση) — μόνο εκεί που υπάρχει OI (5m…1d)
        dv = 2 * tbv - v; cvd5 = pd.Series(dv).rolling(5).sum().values / pd.Series(v).rolling(5).sum().values; rvol = pd.Series(v).rolling(5).mean().values / pd.Series(v).rolling(96).mean().values
        na3 = pd.Series(NM[5] - shift(NM[5], 1)).rolling(3).mean().values; oi5 = np.full(n, np.nan)
        if OI is not None and tf != "1m":
            j = np.searchsorted(OI[0], t + ms, side="right") - 1; lo = np.where((j >= 0) & (t + ms - OI[0][np.maximum(j, 0)] <= max(ms, 9e5)), OI[1][np.maximum(j, 0)], np.nan); oi5 = lo - shift(lo, 5)
        E = divergence(h, l, NM[14]); dage = np.full(n, 99.0); dd = np.zeros(n); last = -1; 
        ev_i = E[:, 0].astype(int); pos_ = np.searchsorted(ev_i, np.arange(n), side="right") - 1; has = pos_ >= 0; dage[has] = np.arange(n)[has] - ev_i[pos_[has]]; dd[has] = E[pos_[has], 1]
        q80 = pd.Series(np.abs(cvd5)).rolling(2000, min_periods=500).quantile(0.8).shift(1).values; oq = pd.Series(np.abs(oi5)).rolling(2000, min_periods=500).quantile(0.7).shift(1).values
        ST = {"bull_cont": (NM[14] > 1) & (na3 >= 0), "bear_cont": (NM[14] < -1) & (na3 <= 0),
              "expansion_up": (NM[5] > 1.5) & (NM[5] > shift(NM[5], 1)) & (rvol > 1.2), "expansion_dn": (NM[5] < -1.5) & (NM[5] < shift(NM[5], 1)) & (rvol > 1.2),
              "decel_up": (NM[14] > 1) & (na3 < 0), "decel_dn": (NM[14] < -1) & (na3 > 0),
              "exhaust_up": (NM[14] > 2) & (na3 < 0) & (cvd5 > 0) & (np.abs(NM[3]) < 0.3), "exhaust_dn": (NM[14] < -2) & (na3 > 0) & (cvd5 < 0) & (np.abs(NM[3]) < 0.3),
              "reversal_dn": (NM[14] > 0) & (dd < 0) & (dage <= 3), "reversal_up": (NM[14] < 0) & (dd > 0) & (dage <= 3),
              "short_cover": (NM[5] > 0.5) & (oi5 < -oq), "long_liq": (NM[5] < -0.5) & (oi5 < -oq), "new_longs": (NM[5] > 0.5) & (oi5 > oq), "new_shorts": (NM[5] < -0.5) & (oi5 > oq),
              "absorb_buy": (cvd5 > q80) & (np.abs(NM[5]) < 0.3), "absorb_sell": (cvd5 < -q80) & (np.abs(NM[5]) < 0.3)}
        if tf != "1m":
            for nm_, mk in ST.items():
                for lab, pp in (("pre", pre), ("hold", ~pre)):
                    b_up = float((y[ok & pp] == 1).mean()); b_dn = float((y[ok & pp] == 0).mean()); b_r = float(np.nanmean(fwd[6][ok & pp]))
                    q = mk & ok & pp
                    if q.sum() < 1: RES["state"].append(dict(s=s, tf=tf, st=nm_, part=lab, n=0)); continue
                    mu, tt, nn = clus(fwd[6][q] - b_r, mon[q]); RES["state"].append(dict(s=s, tf=tf, st=nm_, part=lab, n=int(nn), share=float(q.sum() / (ok & pp).sum()), up=float((y[q] == 1).mean()), dn=float((y[q] == 0).mean()), b_up=b_up, b_dn=b_dn, ex=mu, t=tt))
        print(s, tf, n, "gaps", gaps, flush=True)
json.dump(RES, open(OUT, "w"))
print("DONE")

# Φάση 2 — πυρήνας μικροδομής. Όλα από κάδους 1s πραγματικών συναλλαγών. Καμία χρήση μελλοντικής πληροφορίας:
# χαρακτηριστικά στο δευτερόλεπτο t = δεδομένα ≤ t· όρια = εκατοστημόρια των 7 προηγούμενων ημερών· είσοδος στο t+καθυστέρηση.
import numpy as np, datetime as dt, os, glob
from numba import njit
D0 = dt.date(2026, 1, 1); D1 = dt.date(2026, 12, 24); ND = (D1 - D0).days + 1; SD = 86400; N = ND * SD
T0 = int(dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc).timestamp())
SPL = {"design": (0, (dt.date(2026, 7, 1) - D0).days), "valid": ((dt.date(2026, 7, 1) - D0).days, (dt.date(2026, 10, 1) - D0).days), "hold": ((dt.date(2026, 10, 1) - D0).days, ND)}
WS = [10, 30, 60, 180, 300]
def build(src, out):
    c = np.lib.format.open_memmap(out + "/c.npy", "w+", np.float32, (N,)); h = np.lib.format.open_memmap(out + "/h.npy", "w+", np.float32, (N,)); l = np.lib.format.open_memmap(out + "/l.npy", "w+", np.float32, (N,))
    cb = np.lib.format.open_memmap(out + "/cb.npy", "w+", np.float64, (N + 1,)); cs = np.lib.format.open_memmap(out + "/cs.npy", "w+", np.float64, (N + 1,)); cn = np.lib.format.open_memmap(out + "/cn.npy", "w+", np.float64, (N + 1,))
    cb[0] = cs[0] = cn[0] = 0; last = np.nan; miss = []; sp = []
    for d in range(ND):
        f = f"{src}/BTCUSDT-{D0 + dt.timedelta(days=d)}.npy"; a = d * SD
        if not os.path.exists(f): miss.append(d); c[a:a + SD] = last; h[a:a + SD] = last; l[a:a + SD] = last; cb[a + 1:a + SD + 1] = cb[a]; cs[a + 1:a + SD + 1] = cs[a]; cn[a + 1:a + SD + 1] = cn[a]; continue
        R = np.load(f); cc = R[:, 3].copy(); ok = ~np.isnan(cc); idx = np.where(ok, np.arange(SD), -1); idx = np.maximum.accumulate(idx); cc = np.where(idx >= 0, cc[np.maximum(idx, 0)], last)
        c[a:a + SD] = cc; h[a:a + SD] = np.where(ok, R[:, 1], cc); l[a:a + SD] = np.where(ok, R[:, 2], cc); last = cc[-1]
        cb[a + 1:a + SD + 1] = cb[a] + np.cumsum(np.nan_to_num(R[:, 8])); cs[a + 1:a + SD + 1] = cs[a] + np.cumsum(np.nan_to_num(R[:, 9])); cn[a + 1:a + SD + 1] = cn[a] + np.cumsum(np.nan_to_num(R[:, 6]))
        both = ~np.isnan(R[:, 10]) & ~np.isnan(R[:, 11]); s = (R[both, 10] - R[both, 11]) / R[both, 3] * 1e4   # ask-bid εντός του ίδιου δευτερολέπτου (άνω όριο του spread)
        sp.append([d, ok.mean(), np.nanmedian(s) if both.any() else np.nan, np.nanpercentile(s, 25) if both.any() else np.nan, np.nansum(R[:, 8] + R[:, 9]), np.nansum(R[:, 6])])
    np.save(out + "/days.npy", np.array(sp)); return miss
class Data:
    def __init__(s, p):
        s.c = np.load(p + "/c.npy", mmap_mode="r"); s.h = np.load(p + "/h.npy", mmap_mode="r"); s.l = np.load(p + "/l.npy", mmap_mode="r"); s.cb = np.load(p + "/cb.npy", mmap_mode="r"); s.cs = np.load(p + "/cs.npy", mmap_mode="r"); s.cn = np.load(p + "/cn.npy", mmap_mode="r")
        s.c = np.array(s.c); s.h = np.array(s.h); s.l = np.array(s.l)
        k = int(np.argmax(np.isfinite(s.c))); s.c[:k] = s.c[k]; s.h[:k] = s.c[k]; s.l[:k] = s.c[k]; assert np.isfinite(s.c).all()
    def roll(s, cum, W):
        o = np.empty(N, np.float64); o[:W] = np.nan; o[W:] = cum[W + 1:N + 1] - cum[1:N + 1 - W]; return o
    def feats(s, W):
        ret = np.full(N, np.nan, np.float32); ret[W:] = (s.c[W:] / s.c[:-W] - 1) * 1e4
        b = s.roll(s.cb, W); q = s.roll(s.cs, W); delta = (b - q).astype(np.float32); vol = (b + q).astype(np.float32); imb = np.where(vol > 0, delta / np.maximum(vol, 1), 0).astype(np.float32); nt = s.roll(s.cn, W).astype(np.float32)
        return ret, delta, vol, imb, nt
    def atr1m(s):
        M = N // 60; hh = s.h[:M * 60].reshape(M, 60).max(1); ll = s.l[:M * 60].reshape(M, 60).min(1); cc = s.c[59:M * 60:60]; pc = np.r_[cc[0], cc[:-1]]
        tr = np.maximum(hh - ll, np.maximum(np.abs(hh - pc), np.abs(ll - pc))).astype(np.float64); cs_ = np.cumsum(np.r_[0, tr]); atr = np.full(M, np.nan); atr[14:] = (cs_[15:] - cs_[1:-14]) / 14
        o = np.full(N, np.nan, np.float32); mi = np.arange(N) // 60 - 1; ok = mi >= 14; o[ok] = atr[mi[ok]]; return o, hh, ll, cc
def dayq(x, qs, absval=False, step=7):
    """εκατοστημόρια ανά ημέρα από τις 7 ΠΡΟΗΓΟΥΜΕΝΕΣ ημέρες → πίνακας (ND, len(qs))· ημέρες χωρίς ιστορικό = NaN"""
    out = np.full((ND, len(qs)), np.nan)
    for d in range(1, ND):
        a = max(0, d - 7) * SD; v = x[a:d * SD:step]; v = v[np.isfinite(v)]
        if len(v) > 5000: out[d] = np.quantile(np.abs(v) if absval else v, qs)
    return out
def expand(qd, k): return np.repeat(qd[:, k].astype(np.float32), SD)
def cooldown(idx, gap):
    if len(idx) == 0: return idx
    keep = [idx[0]]
    for i in idx[1:]:
        if i - keep[-1] >= gap: keep.append(i)
    return np.array(keep)
@njit(cache=True)
def sim(c, h, l, ev, dr, lat, sd, rr, tmax, trail, mx, slip, pin):
    """Είσοδος αγοράς (taker) στο κλείσιμο του δευτερολέπτου ev+lat. sd = απόσταση stop σε $, rr = στόχος σε R (0 = χωρίς), trail: 1 = trailing 1R.
    mx: πίνακας int8 (+1/−1) «κατάρρευση momentum» ή κενός. Επιστρέφει R μικτό, διάρκεια, MAE, MFE (σε R), τιμή εισόδου. Ίδιο δευτερόλεπτο stop+στόχος = stop."""
    n = len(ev); R = np.full(n, np.nan); dur = np.zeros(n, np.int64); mae = np.zeros(n); mfe = np.zeros(n); ep = np.full(n, np.nan); NN = len(c); usemx = len(mx) == NN
    for q in range(n):
        e = ev[q] + lat
        if e + 2 >= NN or not (sd[q] > 0): continue
        d = dr[q]; p0 = c[e] * (1 + d * slip)
        if len(pin) == n and pin[q] == pin[q]: p0 = pin[q]
        ep[q] = p0; s = sd[q]; stop = p0 - d * s; tp = p0 + d * rr * s; best = 0.0; a = 0.0; done = False; end = min(NN - 1, e + tmax)
        for j in range(e + 1, end + 1):
            adv = (p0 - l[j]) / s if d > 0 else (h[j] - p0) / s; fav = (h[j] - p0) / s if d > 0 else (p0 - l[j]) / s
            sl = (p0 - stop) * d / s
            if adv >= sl:
                # stop αγοράς: γεμίζει στο stop ή, αν η τιμή πέρασε μέσα από αυτό, στο κλείσιμο του ίδιου δευτερολέπτου (ποτέ καλύτερα από το stop)
                fill = min(stop, c[j]) if d > 0 else max(stop, c[j])
                R[q] = d * (fill - p0) / s; dur[q] = j - e; a = max(a, sl); done = True; break
            if adv > a: a = adv
            if rr > 0 and fav >= rr:
                R[q] = rr; dur[q] = j - e; best = max(best, rr); done = True; break
            if fav > best:
                best = fav
                if trail == 1: stop = p0 + d * (best - 1.0) * s
            if usemx and mx[j] == -d:
                R[q] = d * (c[j] - p0) / s; dur[q] = j - e; done = True; break
        if not done: R[q] = d * (c[end] - p0) / s; dur[q] = end - e
        mae[q] = a; mfe[q] = best
    return R, dur, mae, mfe, ep
@njit(cache=True)
def maker_fill(c, h, l, ev, dr, lat, wait, tick):
    """Limit στην τιμή του σήματος, τοποθετείται στο ev+lat. Γεμίζει ΜΟΝΟ αν η τιμή περάσει μέσα από το όριο (≥1 tick) εντός wait s. Επιστρέφει δείκτη γεμίσματος ή −1."""
    n = len(ev); out = np.full(n, -1, np.int64); NN = len(c)
    for q in range(n):
        e = ev[q] + lat
        if e + wait + 1 >= NN: continue
        p = c[ev[q]]
        for j in range(e + 1, e + wait + 1):
            if (dr[q] > 0 and l[j] <= p - tick) or (dr[q] < 0 and h[j] >= p + tick): out[q] = j; break
    return out
def boot(R, day, reps=2000, seed=1):
    if len(R) == 0: return (np.nan, np.nan, np.nan)
    u, inv = np.unique(day, return_inverse=True); s = np.bincount(inv, R); k = np.bincount(inv); rs = np.random.RandomState(seed); ii = rs.randint(0, len(u), (reps, len(u))); m = s[ii].sum(1) / k[ii].sum(1)
    return (float(R.mean()), float(np.percentile(m, 2.5)), float(np.percentile(m, 97.5)))
def split_mask(idx, name): a, b = SPL[name]; d = idx // SD; return (d >= a) & (d < b)
def session(idx):
    hr = (idx % SD) // 3600; return np.where(hr < 7, 0, np.where(hr < 13, 1, np.where(hr < 21, 2, 3)))   # 0 Asia, 1 London, 2 New York, 3 Late (UTC)

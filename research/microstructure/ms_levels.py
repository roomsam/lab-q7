# Επίπεδα γνωστά τη στιγμή της απόφασης + αγγίγματα + sweep/failed breakout. UTC.
import numpy as np, datetime as dt
from numba import njit
import ms_core as M
SD = M.SD; ND = M.ND; N = M.N
TYPES = ["PD", "PW", "ASIA", "LON", "NYOR", "POC", "VA", "HVN", "LVN", "SW1H", "SW4H"]
def us_dst(d): return dt.date(2026, 3, 8) <= d < dt.date(2026, 11, 1)
def vprofile(c, v, nb_pct=0.0005):
    lo, hi = float(c.min()), float(c.max()); w = lo * nb_pct; nb = max(8, int((hi - lo) / w) + 1); b = np.minimum(((c - lo) / w).astype(np.int64), nb - 1); hist = np.bincount(b, v, nb)
    p = int(hist.argmax()); tot = hist.sum(); a = z = p; acc = hist[p]
    while acc < 0.7 * tot and (a > 0 or z < nb - 1):
        dn = hist[a - 1] if a > 0 else -1; up = hist[z + 1] if z < nb - 1 else -1
        if up >= dn: z += 1; acc += hist[z]
        else: a -= 1; acc += hist[a]
    sm = np.convolve(hist, np.ones(5) / 5, "same"); hv = []; lv = []
    for i in range(2, nb - 2):
        if a <= i <= z and i != p and abs(i - p) > 3:
            if sm[i] == sm[i - 2:i + 3].max() and sm[i] > 0.5 * sm[p]: hv.append((sm[i], i))
            if sm[i] == sm[i - 2:i + 3].min() and sm[i] < 0.35 * sm[p]: lv.append((sm[i], i))
    px = lambda i: lo + (i + 0.5) * w
    return px(p), lo + (z + 1) * w, lo + a * w, [px(i) for _, i in sorted(hv, reverse=True)[:2]], [px(i) for _, i in sorted(lv)[:2]]
def swings(hh, ll, L=3, R=3):
    n = len(hh); H = []; Lo = []
    for p in range(L, n - R):
        if hh[p] == hh[p - L:p + R + 1].max() and (hh[p - L:p + R + 1] == hh[p]).sum() == 1: H.append((p + R, float(hh[p])))
        if ll[p] == ll[p - L:p + R + 1].min() and (ll[p - L:p + R + 1] == ll[p]).sum() == 1: Lo.append((p + R, float(ll[p])))
    return H, Lo
def build_levels(D):
    c, h, l = D.c, D.h, D.l; vol = np.diff(D.cb) + np.diff(D.cs); out = []   # (τιμή, τύπος, πλευρά +1 υψηλό/−1 χαμηλό/0, από, έως)
    dh = h.reshape(ND, SD).max(1); dl = l.reshape(ND, SD).min(1)
    sw = {}
    for nm, bar in (("SW1H", 3600), ("SW4H", 14400)):
        nb = N // bar; hh = h[:nb * bar].reshape(nb, bar).max(1); ll = l[:nb * bar].reshape(nb, bar).min(1); sw[nm] = (bar, swings(hh, ll), hh, ll)
    for d in range(7, ND):
        a = d * SD; z = a + SD; date = M.D0 + dt.timedelta(days=d)
        out += [(dh[d - 1], 0, 1, a, z), (dl[d - 1], 0, -1, a, z)]
        wd = date.weekday(); ws = d - wd                       # Δευτέρα της τρέχουσας εβδομάδας
        if ws - 7 >= 0: out += [(dh[ws - 7:ws].max(), 1, 1, a, z), (dl[ws - 7:ws].min(), 1, -1, a, z)]
        out += [(h[a:a + 7 * 3600].max(), 2, 1, a + 7 * 3600, z), (l[a:a + 7 * 3600].min(), 2, -1, a + 7 * 3600, z)]
        out += [(h[a + 7 * 3600:a + 13 * 3600].max(), 3, 1, a + 13 * 3600, z), (l[a + 7 * 3600:a + 13 * 3600].min(), 3, -1, a + 13 * 3600, z)]
        o = a + (13 * 3600 + 1800 if us_dst(date) else 14 * 3600 + 1800); out += [(h[o:o + 1800].max(), 4, 1, o + 1800, z), (l[o:o + 1800].min(), 4, -1, o + 1800, z)]
        poc, vah, val, hv, lv = vprofile(np.asarray(c[a - SD:a], np.float64), vol[a - SD:a])
        out += [(poc, 5, 0, a, z), (vah, 6, 1, a, z), (val, 6, -1, a, z)] + [(x, 7, 0, a, z) for x in hv] + [(x, 8, 0, a, z) for x in lv]
        for nm, k, keep in (("SW1H", 9, 3), ("SW4H", 10, 2)):
            bar, (H, Lo), hh, ll = sw[nm]; nowb = a // bar
            cand = [(cf, p) for cf, p in H if cf < nowb and nowb - cf <= 7 * 86400 // bar and hh[cf + 1:nowb].max(initial=-1) < p][-keep:]
            out += [(p, k, 1, a, z) for _, p in cand]
            cand = [(cf, p) for cf, p in Lo if cf < nowb and nowb - cf <= 7 * 86400 // bar and ll[cf + 1:nowb].min(initial=1e12) > p][-keep:]
            out += [(p, k, -1, a, z) for _, p in cand]
    return np.array(out, dtype=np.float64)
@njit(cache=True)
def touches(c, h, l, LV, arm_bp, gap):
    """Άγγιγμα: η τιμή φτάνει στο επίπεδο αφού είχε απομακρυνθεί ≥ arm_bp και ≥ gap s από το προηγούμενο άγγιγμα. a=+1: από κάτω, −1: από πάνω."""
    ev_i = []; ev_l = []; ev_a = []
    for k in range(LV.shape[0]):
        L = LV[k, 0]; a0 = int(LV[k, 3]); z0 = int(LV[k, 4]); armed = 0; last = -10**9
        for t in range(a0, z0):
            dist = (c[t] - L) / L * 1e4
            if armed == 0:
                if dist <= -arm_bp: armed = 1
                elif dist >= arm_bp: armed = -1
                continue
            if armed == 1 and h[t] >= L:
                if t - last >= gap: ev_i.append(t); ev_l.append(k); ev_a.append(1); last = t
                armed = 0
            elif armed == -1 and l[t] <= L:
                if t - last >= gap: ev_i.append(t); ev_l.append(k); ev_a.append(-1); last = t
                armed = 0
    return np.array(ev_i), np.array(ev_l), np.array(ev_a)
@njit(cache=True)
def near_dist(c, LV):
    out = np.full(len(c), 1e9, np.float32)
    for k in range(LV.shape[0]):
        L = LV[k, 0]
        for t in range(int(LV[k, 3]), int(LV[k, 4])):
            d = abs(c[t] - L) / L * 1e4
            if d < out[t]: out[t] = d
    return out
@njit(cache=True)
def sweeps(c, h, l, ti, tL, ta):
    """Από κάθε άγγιγμα: SWEEP = υπέρβαση ≥1 bp και επιστροφή ≥1 bp μέσα σε ≤300s· FBO = αποδεκτή διάσπαση (κράτημα ≥60s ή υπέρβαση ≥5 bp) και επιστροφή ≥2 bp μέσα σε 60–900s.
    Επιστρέφει δείκτη γεγονότος (−1 αν όχι), είδος (1 sweep, 2 fbo), μέγιστη υπέρβαση bp."""
    n = len(ti); out = np.full(n, -1, np.int64); kind = np.zeros(n, np.int64); exm = np.zeros(n); NN = len(c)
    for q in range(n):
        t0 = ti[q]; L = tL[q]; a = ta[q]; mx = 0.0; beyond60 = False
        for j in range(t0, min(NN, t0 + 901)):
            ex = a * ((h[j] if a > 0 else l[j]) - L) / L * 1e4
            if ex > mx: mx = ex
            cin = -a * (c[j] - L) / L * 1e4       # >0: πίσω «μέσα»
            if j == t0 + 60 and cin < 0: beyond60 = True
            dtm = j - t0
            if dtm <= 300 and mx >= 1 and cin >= 1 and not beyond60 and mx < 5: out[q] = j; kind[q] = 1; break
            if dtm >= 60 and (beyond60 or mx >= 5) and cin >= 2: out[q] = j; kind[q] = 2; break
        exm[q] = mx
    return out, kind, exm

# Στάδιο 2: επίπεδα, αγγίγματα, γεγονότα συμπεριφοράς ανά παράθυρο. Αποθήκευση για τα επόμενα στάδια.
import numpy as np, time, ms_core as M, ms_levels as L
from numba import njit
D = M.Data("../b"); c, h, l = D.c, D.h, D.l; N = M.N; t0 = time.time()
sig, mh, ml, mc = D.atr1m(); np.save("../b/sig.npy", sig)
LV = L.build_levels(D); np.save("../b/LV.npy", LV); print("επίπεδα", len(LV), "ανά ημέρα", round(len(LV) / (M.ND - 7), 1), round(time.time() - t0), flush=True)
ti, tl, ta = L.touches(c, h, l, LV, 10.0, 900); o = np.argsort(ti); ti, tl, ta = ti[o], tl[o], ta[o]
# συγχώνευση αγγιγμάτων διαφορετικών επιπέδων που συμπίπτουν (≤60s και ίδια φορά): κρατάμε το πρώτο
keep = np.ones(len(ti), bool); lastp = {1: -10**9, -1: -10**9}
for q in range(len(ti)):
    if ti[q] - lastp[int(ta[q])] < 60: keep[q] = False
    else: lastp[int(ta[q])] = ti[q]
ti, tl, ta = ti[keep], tl[keep], ta[keep]; np.savez("../b/touch.npz", i=ti, lv=tl, a=ta, price=LV[tl, 0], typ=LV[tl, 1]); print("αγγίγματα", len(ti), "ανά ημέρα", round(len(ti) / (M.ND - 7), 1), round(time.time() - t0), flush=True)
ld = L.near_dist(c, LV); np.save("../b/ldist.npy", ld)
si, sk, sx = L.sweeps(c, h, l, ti, LV[tl, 0], ta); np.savez("../b/sweep.npz", i=si, kind=sk, ex=sx); print("sweeps", int((sk == 1).sum()), "fbo", int((sk == 2).sum()), round(time.time() - t0), flush=True)
@njit(cache=True)
def pullback(c, ev, dr, imp, W):
    n = len(ev); out = np.full(n, -1, np.int64); NN = len(c)
    for q in range(n):
        t0 = ev[q]; d = dr[q]; I = imp[q] * c[t0] / 1e4; ext = c[t0]; tr = c[t0]; ph = 0
        for j in range(t0 + 1, min(NN, t0 + 6 * W + 1)):
            p = c[j]
            if ph == 0:
                if d * (p - ext) > 0: ext = p
                r = d * (ext - p)
                if r > 0.6 * I: break
                if r >= 0.25 * I: ph = 1; tr = p
            else:
                if d * (p - tr) < 0: tr = p
                if d * (ext - tr) > 0.6 * I: break
                if d * (p - tr) >= 0.5 * d * (ext - tr): out[q] = j; break
    return out
EV = {}
for W in M.WS:
    ret, delta, vol, imb, nt = D.feats(W); aq = M.dayq(ret, [0.3, 0.8, 0.9, 0.95], True); dq = M.dayq(delta, [0.05, 0.1, 0.2, 0.8, 0.9, 0.95]); vq = M.dayq(vol, [0.95]); iq = M.dayq(imb, [0.8], True)
    r30, r80, r95 = M.expand(aq, 0), M.expand(aq, 1), M.expand(aq, 3); d05, d10, d90, d95 = M.expand(dq, 0), M.expand(dq, 1), M.expand(dq, 4), M.expand(dq, 5); v95 = M.expand(vq, 0); i80 = M.expand(iq, 0)
    with np.errstate(invalid="ignore"):
        exp_ = (np.abs(ret) >= r95) & (vol >= v95) & (np.sign(delta) == np.sign(ret)) & (np.abs(imb) >= i80)
        absb = (delta <= d05) & (ret >= -r30); abss = (delta >= d95) & (ret <= r30)
        dprev = np.full(N, np.nan, np.float32); dprev[W:] = delta[:-W]; drL = (dprev <= d10) & (delta >= d90); drS = (dprev >= d90) & (delta <= d10)
        ret5 = np.full(N, np.nan, np.float32); ret5[5 * W:] = (c[5 * W:] / c[:-5 * W] - 1) * 1e4; a5 = M.expand(M.dayq(ret5, [0.9], True), 0)
        d5 = (D.roll(D.cb, 5 * W) - D.roll(D.cs, 5 * W)).astype(np.float32); prev = (d5 - delta) / 4
        exb = (ret5 >= a5) & (ret >= 0) & (prev > 0) & (delta <= 0.25 * prev); exs = (ret5 <= -a5) & (ret <= 0) & (prev < 0) & (delta >= 0.25 * prev)
    gap = max(60, W)
    def mk(up, dn):
        iu = M.cooldown(np.nonzero(up)[0], gap); idn = M.cooldown(np.nonzero(dn)[0], gap); i = np.r_[iu, idn]; d = np.r_[np.ones(len(iu), np.int64), -np.ones(len(idn), np.int64)]; o = np.argsort(i); return i[o], d[o]
    e_i, e_d = mk(exp_ & (ret > 0), exp_ & (ret < 0)); EV[f"EXP_{W}"] = (e_i, e_d)
    EV[f"ABS_{W}"] = mk(absb, abss); EV[f"EXH_{W}"] = mk(exs, exb); EV[f"DREV_{W}"] = mk(drL, drS)
    pb = pullback(c, e_i, e_d, np.abs(ret[e_i]).astype(np.float64), W); ok = pb >= 0; EV[f"PULL_{W}"] = (pb[ok], e_d[ok])
    if W == 30:
        dq2 = M.dayq(delta, [0.2, 0.8]); mx = np.zeros(N, np.int8); mx[delta >= M.expand(dq2, 1)] = 1; mx[delta <= M.expand(dq2, 0)] = -1; np.save("../b/mx.npy", mx)
        np.savez("../b/conf30.npy", momL=np.packbits((ret >= r80) & (delta > 0)), momS=np.packbits((ret <= -r80) & (delta < 0)))
    if W == 60:
        np.savez("../b/conf60.npy", absL=np.packbits(absb), absS=np.packbits(abss), drL=np.packbits(drL), drS=np.packbits(drS), oppL=np.packbits((ret <= -r95) & (delta <= d05)), oppS=np.packbits((ret >= r95) & (delta >= d95)))
    print(W, {k: len(v[0]) for k, v in EV.items() if k.endswith(f"_{W}")}, round(time.time() - t0), flush=True)
    del ret, delta, vol, imb, nt
ok = si >= 0; EV["SWEEP_0"] = (si[ok & (sk == 1)], -ta[ok & (sk == 1)]); EV["FBO_0"] = (si[ok & (sk == 2)], -ta[ok & (sk == 2)])
np.savez("../b/events.npz", **{k + "_i": v[0] for k, v in EV.items()}, **{k + "_d": v[1] for k, v in EV.items()})
print("DONE", round(time.time() - t0))

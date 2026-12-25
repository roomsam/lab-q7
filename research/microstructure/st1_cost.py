# Έλεγχος κόστους: ATR ανά παράθυρο από πραγματικά tick, κόστος γύρου σε ATR ανά σενάριο.
import numpy as np, json, ms_core as M
D = M.Data("../b"); c, h, l = D.c, D.h, D.l; res = {}
days = np.load("../b/days.npy")
for nm, bar in (("10s", 10), ("30s", 30), ("1m", 60), ("3m", 180), ("5m", 300), ("15m", 900), ("1h", 3600), ("4h", 14400)):
    nb = M.N // bar; hh = h[:nb * bar].reshape(nb, bar).max(1); ll = l[:nb * bar].reshape(nb, bar).min(1); cc = c[bar - 1:nb * bar:bar]; pc = np.r_[cc[0], cc[:-1]]
    tr = np.maximum(hh - ll, np.maximum(np.abs(hh - pc), np.abs(ll - pc))); cs = np.cumsum(np.r_[0, tr.astype(np.float64)]); atr = (cs[14:] - cs[:-14]) / 14; px = cc[13:]; bp = atr / px * 1e4
    hr = ((np.arange(13, nb) * bar) % 86400) // 3600; ses = np.where(hr < 7, 0, np.where(hr < 13, 1, np.where(hr < 21, 2, 3)))
    res[nm] = dict(atr_usd_med=float(np.median(atr)), atr_bp_med=float(np.median(bp)), atr_bp_p25=float(np.percentile(bp, 25)), atr_bp_p75=float(np.percentile(bp, 75)), atr_bp_p90=float(np.percentile(bp, 90)),
                   by_session={s: float(np.median(bp[ses == k])) for k, s in enumerate(["asia", "london", "ny", "late"])}, last30d_bp=float(np.median(bp[-(30 * 86400 // bar):])))
res["spread_bp_median"] = float(np.nanmedian(days[:, 2])); res["tick_bp_at_50k"] = 0.1 / 50000 * 1e4
json.dump(res, open("../r_cost.json", "w"))
print("spread (ask−bid ίδιου δευτερολέπτου) διάμεσος bp:", round(res["spread_bp_median"], 4))
print(f"{'παράθ.':>6} {'ATR $':>8} {'ATR bp':>7} {'p25':>6} {'p75':>6} | κόστος γύρου σε ATR με προμήθεια ανά πλευρά 0 / 1 / 2 / 4 / 5 bp (+0.05 bp spread&slip) | 16 bp | London / NY bp")
for nm in ["10s", "30s", "1m", "3m", "5m", "15m", "1h", "4h"]:
    r = res[nm]; a = r["atr_bp_med"]; print(f"{nm:>6} {r['atr_usd_med']:8.1f} {a:7.2f} {r['atr_bp_p25']:6.2f} {r['atr_bp_p75']:6.2f} | " + " / ".join(f"{(2*f+0.05)/a:5.2f}" for f in (0, 1, 2, 4, 5)) + f" | {16/a:5.2f} | {r['by_session']['london']:.2f} / {r['by_session']['ny']:.2f}")

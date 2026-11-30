# Εκπαίδευση μοντέλου 4H (LightGBM) και εξαγωγή στη μορφή δέντρων της σελίδας (walk() στο index.html / model4h.js).
# Χρήση: python3 train.py <prefix> <cut_iso|all> <out.json> [test_from_iso] [test_to_iso]
import sys, json, numpy as np, lightgbm as lgb, datetime as dt
pre, cut, outp = sys.argv[1], sys.argv[2], sys.argv[3]
meta = json.load(open(pre + ".meta.json"))
n, nf = meta["n"], meta["nf"]
X = np.fromfile(pre + ".X.f32", dtype=np.float32).reshape(n, nf)
I = np.fromfile(pre + ".I.f64", dtype=np.float64).reshape(n, 5)
t, y = I[:, 0], I[:, 2].astype(int)
H4 = 4 * 3600e3; N = meta["N"]
ts = lambda s: dt.datetime.fromisoformat(s).replace(tzinfo=dt.timezone.utc).timestamp() * 1000
# το label κοιτάει N κεριά μπροστά: για να μη «βλέπει» το μέλλον, η εκπαίδευση σταματά N κεριά πριν το cut
cut_ms = t.max() + H4 if cut == "all" else ts(cut)
tr = t + (N + 1) * H4 <= cut_ms
P = dict(objective="binary", learning_rate=0.03, num_leaves=31, min_data_in_leaf=400, feature_fraction=0.7,
         bagging_fraction=0.7, bagging_freq=1, lambda_l2=5.0, max_bin=255, verbose=-1, seed=7, num_threads=2,
         cat_smooth=10, max_cat_to_onehot=4)
import os
if os.environ.get("TG_P"): P.update(json.loads(os.environ["TG_P"]))
NR = int(os.environ.get("TG_NR", "400"))
ds = lgb.Dataset(X[tr], y[tr], feature_name=meta["zNames"], categorical_feature=[0], free_raw_data=False)
# v3: μέσος όρος πολλών εκπαιδεύσεων (seeds) — σταθερότερο αποτέλεσμα. Εξάγεται ως ένα σύνολο δέντρων με φύλλα × 1/k (= μέσος raw score).
SEEDS = [int(x) for x in os.environ.get("TG_SEEDS", "7").split(",")]
class Ens:
    def __init__(self, bs): self.bs = bs
    def predict(self, Z, raw_score=False):
        r = np.mean([b.predict(Z, raw_score=True) for b in self.bs], axis=0)
        return r if raw_score else 1 / (1 + np.exp(-r))
Bs = []
for sd in SEEDS:
    Q = dict(P); Q["seed"] = sd; Bs.append(lgb.train(Q, ds, num_boost_round=NR))
B = Ens(Bs)
print("train rows", int(tr.sum()), "pos rate", round(float(y[tr].mean()), 4))

def evaluate(a, b, label):
    m = (t >= ts(a)) & (t < ts(b))
    if not m.any(): return
    p = B.predict(X[m]); yy = y[m]
    from sklearn.metrics import roc_auc_score
    auc = roc_auc_score(yy, p) if len(set(yy)) > 1 else float("nan")
    s = (p >= 0.628) | (p <= 0.372); win = ((p >= 0.628) & (yy == 1)) | ((p <= 0.372) & (yy == 0))
    base = max(yy.mean(), 1 - yy.mean())
    print(f"{label}: rows {m.sum()} AUC {auc:.3f} · σήματα {s.sum()} · επιτυχία {win[s].mean() if s.any() else float('nan'):.3f} · βάση {base:.3f} · R/σήμα {(2*win[s].mean()-1) if s.any() else float('nan'):+.3f}")
if len(sys.argv) > 5: evaluate(sys.argv[4], sys.argv[5], "test")

# ---------- εξαγωγή ----------
trees = []; SC = 1.0 / len(Bs)
for tinfo in [ti for b in Bs for ti in b.dump_model()["tree_info"]]:
    T = dict(f=[], t=[], ml=[], l=[], r=[], leaf=[], v=[], c=[], b=[], bs=[])
    def node(nd):
        i = len(T["f"])
        for k in ("f", "t", "ml", "l", "r", "leaf", "v", "c", "b"): T[k].append(0)
        if "leaf_value" in nd:
            T["leaf"][i] = 1; T["v"][i] = nd["leaf_value"] * SC; return i
        T["f"][i] = nd["split_feature"]
        miss = nd.get("missing_type", "None"); dl = bool(nd.get("default_left", False))
        if nd["decision_type"] == "==":
            cats = [int(x) for x in str(nd["threshold"]).split("||")]
            w = [0] * (max(cats) // 32 + 1)
            for cc in cats: w[cc >> 5] |= (1 << (cc & 31))
            T["c"][i] = 1; T["b"][i] = len(T["bs"]); T["bs"].append(w); T["ml"][i] = 0
        else:
            th = float(nd["threshold"]); T["t"][i] = th
            T["ml"][i] = (1 if dl else 0) if miss == "NaN" else (1 if 0.0 <= th else 0)
        T["l"][i] = node(nd["left_child"]); T["r"][i] = node(nd["right_child"])
        return i
    node(tinfo["tree_structure"]); trees.append(T)
feats = meta["features"]
model = dict(catmap=list(range(len(meta["syms"]))), tf="4h", N=N, k=meta["K"], features=feats, syms=meta["syms"], base=0.0,
             trained_to=dt.datetime.fromtimestamp(min(cut_ms, t.max() + H4) / 1000, dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
             trees=trees, version=os.environ.get("TG_VER", "4h-v2"))
json.dump(model, open(outp, "w"), separators=(",", ":"))
# δείγμα για έλεγχο ταύτισης με το walk() της σελίδας
rs = np.random.RandomState(1).choice(n, 3000, replace=False)
np.save(outp + ".chk.npy", np.c_[rs, B.predict(X[rs], raw_score=True)])
print("trees", len(trees), "saved", outp)

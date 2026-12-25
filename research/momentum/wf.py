# Walk-forward εκπαίδευση όλων των παραλλαγών με ΤΙΣ ΙΔΙΕΣ παραμέτρους του scripts/train/train.py. Αποθηκεύει μόνο προβλέψεις εκτός δείγματος.
# Χρήση: python3 wf.py <prefix> <out_dir> <variants comma> [folds: wf|hold|all]
import sys, json, os, time, numpy as np, lightgbm as lgb, datetime as dt
pre, outd, VARS = sys.argv[1], sys.argv[2], sys.argv[3].split(","); WHICH = sys.argv[4] if len(sys.argv) > 4 else "wf"
os.makedirs(outd, exist_ok=True)
meta = json.load(open(pre + ".meta.json")); n, nf, ni = meta["n"], meta["nf"], meta["ni"]
X = np.fromfile(pre + ".X.f32", dtype=np.float32).reshape(n, nf); I = np.fromfile(pre + ".I.f64", dtype=np.float64).reshape(n, ni)
t, y = I[:, 0], I[:, 2].astype(int); H4 = 4 * 3600e3; N = meta["N"]
ts = lambda s: dt.datetime.fromisoformat(s).replace(tzinfo=dt.timezone.utc).timestamp() * 1000
zn = meta["zNames"]; col = {f: i for i, f in enumerate(zn)}
G = meta["groups"]; V2 = ["sym_code"] + [f for f in meta["v2"] if f != "sym_id"]; V3 = V2 + meta["v3x"]
AMT = ["vp_poc", "vp_vah", "vp_val", "vp_pos", "sweep", "sweep_age"]
MOMALL = G["C"] + G["D"] + G["E"] + G["P"] + G["F"] + G["HTF"] + G["LTF"]
SETS = {"A": V2, "B": V3, "C": V2 + G["C"], "D": V2 + G["D"], "E": V2 + G["E"], "P": V2 + G["P"], "F": V2 + G["F"], "M": V2 + G["HTF"] + G["LTF"],
        "G": V2 + MOMALL + G["OF"] + AMT, "O": V2 + G["OF"] + AMT}
extra = json.loads(os.environ.get("TG_SETS", "{}"))   # π.χ. {"H":["B","E","F"]} = B + ομάδες
for k, v in extra.items():
    s = list(SETS[v[0]])
    for g in v[1:]: s += [f for f in (G[g] if g in G else SETS[g]) if f not in s]
    SETS[k] = s
SEEDS = {"A": [7], "B": [7, 11, 23]}   # όπως τα workflows: v2 = 1 seed, v3 = 3 seeds
P = dict(objective="binary", learning_rate=0.03, num_leaves=31, min_data_in_leaf=400, feature_fraction=0.7, bagging_fraction=0.7, bagging_freq=1,
         lambda_l2=5.0, max_bin=255, verbose=-1, seed=7, num_threads=2, cat_smooth=10, max_cat_to_onehot=4)
WF = [("2023-01-01", "2023-07-01"), ("2023-07-01", "2024-01-01"), ("2024-01-01", "2024-07-01"), ("2024-07-01", "2025-01-01"), ("2025-01-01", "2025-07-01"),
      ("2025-07-01", "2026-01-01"), ("2026-01-01", "2026-07-01"), ("2026-07-01", "2026-10-01")]
HOLD = [("2026-10-01", "2027-01-01")]
FOLDS = WF if WHICH == "wf" else HOLD if WHICH == "hold" else WF + HOLD
for v in VARS:
    name, _, sd = v.partition(":"); base = name[0]
    seeds = [int(x) for x in sd.split("+")] if sd else SEEDS.get(name, SEEDS["B"] if SETS[name][:len(V3)] == V3 else [7])
    cols = [col[f] for f in SETS[name]]; Xv = np.ascontiguousarray(X[:, cols]); names = [zn[c] for c in cols]
    tag = name + ("" if not sd else "_s" + sd.replace("+", "_")); pred = np.full(n, np.nan, dtype=np.float64)
    fo = outd + f"/p_{tag}_{WHICH}.npy"
    if os.path.exists(fo): print("έτοιμο", fo); continue
    for a, b in FOLDS:
        t0 = time.time(); tr = (t + (N + 1) * H4 <= ts(a)) & (y >= 0); te = (t >= ts(a)) & (t < ts(b))
        ds = lgb.Dataset(Xv[tr], y[tr], feature_name=names, categorical_feature=[0], free_raw_data=False); r = np.zeros(int(te.sum()))
        for s in seeds:
            Q = dict(P); Q["seed"] = s; B = lgb.train(Q, ds, num_boost_round=400); r += B.predict(Xv[te], raw_score=True)
        pred[te] = 1 / (1 + np.exp(-r / len(seeds)))
        print(tag, a, "train", int(tr.sum()), "test", int(te.sum()), "feats", len(cols), "seeds", seeds, f"{time.time()-t0:.0f}s", flush=True)
    np.save(fo, pred)
print("DONE")

# Κατεβάζει τα ημερήσια aggTrades του BTCUSDT perpetual (Binance, data.binance.vision) και τα συμπυκνώνει σε κάδους 1 δευτερολέπτου
# από ΠΡΑΓΜΑΤΙΚΕΣ συναλλαγές (όχι από κεριά 1′). Στήλες: o,h,l,c, αγορές taker (BTC), πωλήσεις taker (BTC), πλήθος συναλλαγών, πλήθος agg, αξία αγορών $, αξία πωλήσεων $,
# μέγιστη τιμή αγοράς-taker (≈ask), ελάχιστη τιμή πώλησης-taker (≈bid) μέσα στο δευτερόλεπτο.
import sys, io, zipfile, datetime as dt, urllib.request, concurrent.futures as cf, os, numpy as np, pandas as pd
OUT = sys.argv[1]; A = dt.date.fromisoformat(sys.argv[2]); B = dt.date.fromisoformat(sys.argv[3]); SYM = sys.argv[4] if len(sys.argv) > 4 else "BTCUSDT"
def get(u):
    for a in range(5):
        try:
            with urllib.request.urlopen(u, timeout=300) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
    return None
def job(d):
    fo = f"{OUT}/{SYM}-{d}.npy"
    if os.path.exists(fo): return d, -1
    b = get(f"https://data.binance.vision/data/futures/um/daily/aggTrades/{SYM}/{SYM}-aggTrades-{d}.zip")
    if b is None: return d, 0
    z = zipfile.ZipFile(io.BytesIO(b)); nm = z.namelist()[0]; f = z.open(nm); first = f.read(3); f.close(); hdr = 0 if first == b"agg" else None; del b
    R = np.full((86400, 12), np.nan); day0 = int(dt.datetime(d.year, d.month, d.day, tzinfo=dt.timezone.utc).timestamp()); tot = 0
    for df in pd.read_csv(z.open(nm), header=hdr, names=None if hdr == 0 else ["agg_trade_id", "price", "quantity", "first_trade_id", "last_trade_id", "transact_time", "is_buyer_maker"], chunksize=1500000):
        t = df.transact_time.values; t = t // 1000 if t[0] > 1e14 else t; k = (t // 1000).astype(np.int64) - day0; ok = (k >= 0) & (k < 86400); df = df[ok]; k = k[ok]; tot += len(df)
        p = df.price.values.astype(float); q = df.quantity.values.astype(float); sell = df.is_buyer_maker.values.astype(bool); nt = (df.last_trade_id.values - df.first_trade_id.values + 1).astype(float)
        g = pd.DataFrame({"k": k, "p": p, "bq": np.where(sell, 0, q), "sq": np.where(sell, q, 0), "nt": nt, "bn": np.where(sell, 0, q * p), "sn": np.where(sell, q * p, 0), "pb": np.where(sell, np.nan, p), "ps": np.where(sell, p, np.nan)}).groupby("k")
        a = g.agg(o=("p", "first"), h=("p", "max"), l=("p", "min"), c=("p", "last"), bq=("bq", "sum"), sq=("sq", "sum"), nt=("nt", "sum"), na=("p", "size"), bn=("bn", "sum"), sn=("sn", "sum"), pb=("pb", "max"), ps=("ps", "min"))
        ix = a.index.values; V = a.values; old = R[ix]; new = np.isnan(old[:, 3]); M = V.copy()
        if (~new).any():
            m = ~new; M[m, 0] = old[m, 0]; M[m, 1] = np.fmax(old[m, 1], V[m, 1]); M[m, 2] = np.fmin(old[m, 2], V[m, 2])
            for cidx in (4, 5, 6, 7, 8, 9): M[m, cidx] = old[m, cidx] + V[m, cidx]
            M[m, 10] = np.fmax(old[m, 10], V[m, 10]); M[m, 11] = np.fmin(old[m, 11], V[m, 11])
        R[ix] = M; del df, g, a
    np.save(fo, R); return d, tot
days = [A + dt.timedelta(days=i) for i in range((B - A).days + 1)]
with cf.ThreadPoolExecutor(1) as ex:
    for d, n in ex.map(job, days): print(d, n, flush=True)
print("DONE")

# Διαγνωστικό: λήψη κεριών 1 λεπτού (data.binance.vision) για την περίοδο δοκιμής. Δεν αγγίζει την εφαρμογή.
# Χρήση: python3 dl1m.py <out_dir> <from YYYY-MM> <to YYYY-MM-DD>
import os, io, sys, zipfile, csv, datetime as dt, concurrent.futures as cf, urllib.request
import numpy as np
BASE = "https://data.binance.vision/data/futures/um"
SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"]
OUT, A, B = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
a = dt.date.fromisoformat(A + "-01"); b = dt.date.fromisoformat(B)

def get(url):
    for _ in range(4):
        try:
            with urllib.request.urlopen(url, timeout=90) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
    return None

def rows(bz):
    z = zipfile.ZipFile(io.BytesIO(bz)); txt = z.read(z.namelist()[0]).decode()
    out = []
    for r in csv.reader(io.StringIO(txt)):
        if not r or not r[0][:1].isdigit(): continue
        t = int(r[0]); t = t // 1000 if t > 1e14 else t
        out.append((t, float(r[1]), float(r[2]), float(r[3]), float(r[4])))
    return out

def job(s):
    R = []; y, m = a.year, a.month
    last_full = (b.replace(day=1) - dt.timedelta(days=1))
    while (y, m) <= (last_full.year, last_full.month):
        bz = get(f"{BASE}/monthly/klines/{s}/1m/{s}-1m-{y}-{m:02d}.zip")
        if bz: R += rows(bz)
        m += 1
        if m > 12: y, m = y + 1, 1
    d = b.replace(day=1)
    while d <= b:
        bz = get(f"{BASE}/daily/klines/{s}/1m/{s}-1m-{d}.zip")
        if bz: R += rows(bz)
        d += dt.timedelta(days=1)
    if not R: return s, 0
    R = np.array(sorted(set(R)), dtype=np.float64)
    np.save(f"{OUT}/{s}.npy", R)
    return s, len(R)

with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(job, SYMS): print(*r, flush=True)

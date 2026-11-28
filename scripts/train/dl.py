import os, io, zipfile, datetime as dt, concurrent.futures as cf, urllib.request, sys, csv
BASE = "https://data.binance.vision/data/futures/um"
SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"]
OUT = sys.argv[1]
END = dt.date.fromisoformat(os.environ["END"]) if os.environ.get("END") else dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)
os.makedirs(OUT, exist_ok=True)

def get(url):
    for a in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception:
            pass
    return None

def unzip_rows(b):
    z = zipfile.ZipFile(io.BytesIO(b)); n = z.namelist()[0]
    txt = z.read(n).decode()
    rows = list(csv.reader(io.StringIO(txt)))
    if rows and not rows[0][0].replace('.', '').isdigit(): rows = rows[1:]  # header
    return rows

def months(a, b):
    y, m = a.year, a.month
    while (y, m) <= (b.year, b.month):
        yield y, m
        m += 1
        if m > 12: y, m = y + 1, 1

def job_kl(s):
    rows = []
    lastm = (END.replace(day=1) - dt.timedelta(days=1)).replace(day=1)
    for y, m in months(dt.date(2020, 1, 1), lastm):
        b = get(f"{BASE}/monthly/klines/{s}/4h/{s}-4h-{y}-{m:02d}.zip")
        if b: rows += unzip_rows(b)
    d = END.replace(day=1)
    while d <= END:
        b = get(f"{BASE}/daily/klines/{s}/4h/{s}-4h-{d}.zip")
        if b: rows += unzip_rows(b)
        d += dt.timedelta(days=1)
    with open(f"{OUT}/{s}.kl.csv", "w", newline="") as f: csv.writer(f).writerows(rows)
    return s, "kl", len(rows)

def job_fr(s):
    rows = []
    lastm = (END.replace(day=1) - dt.timedelta(days=1)).replace(day=1)
    for y, m in months(dt.date(2020, 1, 1), lastm):
        b = get(f"{BASE}/monthly/fundingRate/{s}/{s}-fundingRate-{y}-{m:02d}.zip")
        if b: rows += unzip_rows(b)
    with open(f"{OUT}/{s}.fr.csv", "w", newline="") as f: csv.writer(f).writerows(rows)
    return s, "fr", len(rows)

def one_metric(args):
    s, d = args
    b = get(f"{BASE}/daily/metrics/{s}/{s}-metrics-{d}.zip")
    return unzip_rows(b) if b else []

def job_mt(s, pool):
    days = []
    d = dt.date(2021, 12, 1)
    while d <= END:
        days.append((s, d)); d += dt.timedelta(days=1)
    rows = []
    for r in pool.map(one_metric, days): rows += r
    with open(f"{OUT}/{s}.mt.csv", "w", newline="") as f: csv.writer(f).writerows(rows)
    return s, "mt", len(rows)

if __name__ == "__main__":
    with cf.ThreadPoolExecutor(12) as ex:
        for r in ex.map(job_kl, SYMS): print(*r, flush=True)
        for r in ex.map(job_fr, SYMS): print(*r, flush=True)
    with cf.ThreadPoolExecutor(32) as pool:
        for s in SYMS: print(*job_mt(s, pool), flush=True)
    print("DONE", flush=True)

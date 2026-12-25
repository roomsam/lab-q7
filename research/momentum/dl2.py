import os, io, zipfile, datetime as dt, concurrent.futures as cf, urllib.request, sys, csv
import numpy as np
BASE="https://data.binance.vision/data/futures/um"
END=dt.date(2026,12,24)
A4=["BTCUSDT","ETHUSDT","SOLUSDT","XAUUSDT"]
SYMS=["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"]
def get(url):
    for a in range(4):
        try:
            with urllib.request.urlopen(url,timeout=120) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code==404: return None
        except Exception: pass
    print("FAIL",url,flush=True); return None
def rows(b):
    z=zipfile.ZipFile(io.BytesIO(b)); txt=z.read(z.namelist()[0]).decode()
    out=[]
    for ln in txt.split("\n"):
        if not ln or not ln[0].isdigit(): continue
        p=ln.split(","); t=int(p[0]); 
        if t>1e14: t//=1000
        out.append((t,float(p[1]),float(p[2]),float(p[3]),float(p[4]),float(p[5]),float(p[7]),float(p[9]),float(p[10])))
    return out
def months(a,b):
    y,m=a.year,a.month
    while (y,m)<=(b.year,b.month):
        yield y,m
        m+=1
        if m>12: y,m=y+1,1
def job(a):
    s,tf=a; out=f"k/{s}.{tf}.npy"
    if os.path.exists(out): return s,tf,-1
    R=[]; lastm=(END.replace(day=1)-dt.timedelta(days=1)).replace(day=1)
    for y,m in months(dt.date(2020,1,1),lastm):
        b=get(f"{BASE}/monthly/klines/{s}/{tf}/{s}-{tf}-{y}-{m:02d}.zip")
        if b: R+=rows(b)
    d=END.replace(day=1)
    while d<=END:
        b=get(f"{BASE}/daily/klines/{s}/{tf}/{s}-{tf}-{d}.zip")
        if b: R+=rows(b)
        d+=dt.timedelta(days=1)
    A=np.array(sorted(set(R)),dtype=np.float64)  # t,o,h,l,c,v,qv,tbv,tbq
    np.save(out,A); return s,tf,len(A)
jobs=[(s,tf) for s in A4 for tf in ["1d","4h","1h","15m","5m","1m"]]+[(s,"1h") for s in SYMS if s not in A4]
with cf.ThreadPoolExecutor(6) as ex:
    for r in ex.map(job,jobs): print(*r,flush=True)
print("DONE")

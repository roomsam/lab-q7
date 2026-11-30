// TG Πρόβλεψη — feature engine. Must match scripts/tb.py exactly.
(function(root){
const F=Math.fround, NaNv=NaN;
function shift(a,k){const o=new Array(a.length).fill(NaN);for(let i=k;i<a.length;i++)o[i]=a[i-k];return o}
function roll(a,w,fn){const o=new Array(a.length).fill(NaN);for(let i=w-1;i<a.length;i++){let bad=false;const s=[];for(let j=i-w+1;j<=i;j++){const v=a[j];if(Number.isNaN(v)){bad=true;break}s.push(v)}if(!bad)o[i]=fn(s)}return o}
const mean=s=>{let t=0;for(const v of s)t+=v;return t/s.length};
const sum=s=>{let t=0;for(const v of s)t+=v;return t};
const std=s=>{const m=mean(s);let t=0;for(const v of s)t+=(v-m)*(v-m);return Math.sqrt(t/(s.length-1))};
const mn=s=>Math.min(...s), mx=s=>Math.max(...s);
function ewm(a,span){const al=2/(span+1),q=1-al;const o=[];let num=0,den=0;for(let i=0;i<a.length;i++){num=a[i]+q*num;den=1+q*den;o.push(num/den)}return o}
function asofBack(times,vals,t,tol){ // last index with times<=t (and t-times<=tol)
  let lo=0,hi=times.length-1,r=-1;while(lo<=hi){const m=(lo+hi)>>1;if(times[m]<=t){r=m;lo=m+1}else hi=m-1}
  if(r<0)return NaN; if(tol!==undefined&&t-times[r]>tol)return NaN; return vals[r]}
// bars: {t,o,h,l,c,v,ct,tbv}; fund: {times,vals}|null ; oi: {ts,oiv,ttp,tta,gl,tkts,tkv}|null
function symFeatures(b,fund,oi,tf){
  const n=b.t.length,c=b.c,h=b.h,l=b.l,o=b.o,v=b.v;const X={};
  const lr=c.map((x,i)=>i?Math.log(x)-Math.log(c[i-1]):NaN);
  const vol={};for(const k of[16,64])vol[k]=roll(lr,k,std);
  const ks=[1,2,4,8,16,32,64];
  for(const k of ks){const s=shift(c,k);X['r'+k]=c.map((x,i)=>Math.log(x/s[i])/vol[64][i])}
  X.vol16=vol[16];X.vol64=vol[64];X.volr=vol[16].map((x,i)=>x/vol[64][i]);
  const cp=shift(c,1);const tr=c.map((_,i)=>{const a=h[i]-l[i],b1=Math.abs(h[i]-cp[i]),b2=Math.abs(l[i]-cp[i]);if(Number.isNaN(b1)||Number.isNaN(b2))return NaN;return Math.max(a,b1,b2)});
  const atr=roll(tr,14,mean);
  X.rng=c.map((_,i)=>(h[i]-l[i])/atr[i]);X.body=c.map((_,i)=>(c[i]-o[i])/atr[i]);
  X.wick_up=c.map((_,i)=>(h[i]-Math.max(o[i],c[i]))/atr[i]);X.wick_dn=c.map((_,i)=>(Math.min(o[i],c[i])-l[i])/atr[i]);
  for(const k of[24,96,384]){const lo=roll(l,k,mn),hi=roll(h,k,mx);X['pos'+k]=c.map((x,i)=>(x-lo[i])/(hi[i]-lo[i]))}
  for(const k of[20,50,200]){const e=ewm(c,k);X['ema'+k]=c.map((x,i)=>(x/e[i]-1)/vol[64][i])}
  const vm=roll(v,96,mean),vs=roll(v,96,std);X.vz=v.map((x,i)=>(x-vm[i])/vs[i]);
  const tb=v.map((x,i)=>b.tbv[i]/x);X.tb=tb;X.tb8=roll(tb,8,mean);
  const dv=v.map((x,i)=>2*b.tbv[i]-x);
  for(const k of[16,64]){const a=roll(dv,k,sum),d=roll(v,k,sum);X['cvd'+k]=a.map((x,i)=>x/d[i])}
  X.hr=b.t.map(t=>new Date(t).getUTCHours());X.dow=b.t.map(t=>(new Date(t).getUTCDay()+6)%7);
  X.fund=b.ct.map(ct=>fund?asofBack(fund.times,fund.vals,ct):NaN);
  X.atrp=atr.map((x,i)=>x/c[i]);
  if(oi){ const W={"15m":3,"1h":12,"4h":48,"1d":288}[tf], BAR={"15m":9e5,"1h":36e5,"4h":144e5,"1d":864e5}[tf];
    const tk=oi.tkv.map(x=>Math.log(Math.max(x,1e-6)));const tkb=roll(tk,1,mean).map((_,i)=>{let s=0,cnt=0;for(let j=Math.max(0,i-W+1);j<=i;j++){s+=tk[j];cnt++}return s/cnt});
    const g=(arr,ts)=>b.ct.map(ct=>asofBack(ts,arr,ct+1,BAR));
    const lo=g(oi.oiv.map(Math.log),oi.ts);
    for(const k of[1,4,16,64]){const s=shift(lo,k);X['oi_c'+k]=lo.map((x,i)=>x-s[i])}
    const om=roll(lo,96,mean),os=roll(lo,96,std);X.oi_z96=lo.map((x,i)=>(x-om[i])/os[i]);
    for(const[nm,arr] of[["ttp",oi.ttp],["tta",oi.tta],["gl",oi.gl]]){const s=g(arr.map(Math.log),oi.ts);X[nm]=s;const s4=shift(s,4);X[nm+'_c4']=s.map((x,i)=>x-s4[i]);const m=roll(s,96,mean),sd=roll(s,96,std);X[nm+'_z96']=s.map((x,i)=>(x-m[i])/sd[i])}
    X.tt_vs_gl=X.tta.map((x,i)=>x-X.gl[i]);
    // taker 5m: live ts == archive ts (no shift); OI/LS 4h: live ts == archive ts+5m
    X.taker_bar=b.ct.map(ct=>asofBack(oi.tkts,tkb,ct,BAR));X.taker8=roll(X.taker_bar,8,mean);
  }
  try{trendFeatures(b,X)}catch(e){} try{X._atrTmp=atr;amtFeatures(b,X)}catch(e){} delete X._atrTmp; // v3: ποτέ να μη σπάσει τα παλιά μοντέλα
  const s4=shift(c,4),s16=shift(c,16);X.r4raw=c.map((x,i)=>Math.log(x/s4[i]));X.r16raw=c.map((x,i)=>Math.log(x/s16[i]));
  for(const k in X) if(k!=='hr'&&k!=='dow') X[k]=X[k].map(F);
  X._atr=atr;return X;
}

// ---- Τάση (4H v3) — ίδιος κώδικας για σελίδα, notifier και εκπαίδευση ----
function ewmA(a,al){const o=new Array(a.length).fill(NaN);let m=NaN;for(let i=0;i<a.length;i++){const x=a[i];if(Number.isNaN(x)){o[i]=m;continue}m=Number.isNaN(m)?x:al*x+(1-al)*m;o[i]=m}return o}
function adxF(h,l,c,n){const N=c.length,pdm=new Array(N).fill(0),ndm=new Array(N).fill(0),tr=new Array(N).fill(NaN);
  for(let i=0;i<N;i++){const up=i?h[i]-h[i-1]:NaN,dn=i?l[i-1]-l[i]:NaN;if(up>dn&&up>0)pdm[i]=up;if(dn>up&&dn>0)ndm[i]=dn;
    const a=h[i]-l[i];if(Number.isNaN(a))continue;tr[i]=i?Math.max(a,Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1])):a}
  const al=1/n,at=ewmA(tr,al),p=ewmA(pdm,al),m=ewmA(ndm,al);const pdi=p.map((x,i)=>x/at[i]),ndi=m.map((x,i)=>x/at[i]);
  const dx=pdi.map((x,i)=>Math.abs(x-ndi[i])/(x+ndi[i]));const ad=ewmA(dx,al).map(x=>x*100);return[ad,pdi.map((x,i)=>(x-ndi[i])/(x+ndi[i]))]}
function trendFeatures(b,X){const c=b.c,h=b.h,l=b.l,n=c.length,lc=c.map(Math.log);
  const ad=c.map((x,i)=>i?Math.abs(x-c[i-1]):NaN);
  for(const k of[24,96]){const s=roll(ad,k,sum);X['er'+k]=c.map((x,i)=>i>=k?Math.abs(x-c[i-k])/s[i]:NaN)}
  for(const k of[48,168]){const o=new Array(n).fill(NaN),mx_=(k-1)/2;let sxx=0;for(let q=0;q<k;q++)sxx+=(q-mx_)*(q-mx_);
    for(let i=k-1;i<n;i++){let my=0;for(let q=0;q<k;q++)my+=lc[i-k+1+q];my/=k;let sxy=0,syy=0;for(let q=0;q<k;q++){const d=lc[i-k+1+q]-my;sxy+=(q-mx_)*d;syy+=d*d}
      let r=sxy/Math.sqrt(sxx*syy);if(!Number.isFinite(r))continue;r=Math.max(-0.9999,Math.min(0.9999,r));o[i]=r*Math.sqrt(k-2)/Math.sqrt(1-r*r)}X['slope'+k]=o}
  let[a4,d4]=adxF(h,l,c,14);X.adx4h=a4;X.di4h=d4;
  const hd=roll(h,6,mx),ld=roll(l,6,mn);let[a1,d1]=adxF(hd,ld,c,84);X.adx1d=a1;X.di1d=d1;
  const e120=ewm(c,120),e300=ewm(c,300),e600=ewm(c,600);
  X.d_e20=c.map((x,i)=>Math.log(x/e120[i]));X.d_e20_sl=e120.map((x,i)=>i>=6?Math.log(x/e120[i-6])*100:NaN);X.d_e50_sl=e300.map((x,i)=>i>=6?Math.log(x/e300[i-6])*100:NaN);
  X.w_e20=c.map((x,i)=>Math.log(x/e600[i]));X.w_e20_sl=e600.map((x,i)=>i>=42?Math.log(x/e600[i-42])*100:NaN);
  for(const k of[24,96]){const H1=roll(h,k,mx),L1=roll(l,k,mn),H0=shift(H1,k),L0=shift(L1,k);X['struct'+k]=c.map((_,i)=>Math.sign(H1[i]-H0[i])+Math.sign(L1[i]-L0[i]))}
  const e50=ewm(c,50);const age=new Array(n).fill(NaN);let run=0,ps=0;for(let i=0;i<n;i++){const sd=Math.sign(c[i]-e50[i]);run=(sd===ps)?run+1:1;ps=sd;age[i]=sd*Math.min(run,300)}X.age50=age;
  X.align=c.map((_,i)=>Math.sign(X.slope48[i])+Math.sign(X.d_e20_sl[i])+Math.sign(X.w_e20_sl[i]));
  const rg=c.map((_,i)=>h[i]-l[i]),ar=roll(rg,42,mean),H180=roll(h,180,mx),L180=roll(l,180,mn);
  X.dd180=c.map((x,i)=>(x-H180[i])/ar[i]);X.du180=c.map((x,i)=>(x-L180[i])/ar[i]);
}

// ---- AMT (value area / sweeps) από 4h κεριά: προφίλ όγκου ανά ημέρα UTC και 7 ημερών ----
function profile(h,l,v,i0,i1,NB){let lo=Infinity,hi=-Infinity;for(let i=i0;i<=i1;i++){if(l[i]<lo)lo=l[i];if(h[i]>hi)hi=h[i]}
  if(!(hi>lo))return null;const w=(hi-lo)/NB,bin=new Array(NB).fill(0);
  for(let i=i0;i<=i1;i++){const a=Math.max(0,Math.floor((l[i]-lo)/w)),z=Math.min(NB-1,Math.floor((h[i]-lo)/w));const q=v[i]/(z-a+1);for(let k=a;k<=z;k++)bin[k]+=q}
  let p=0;for(let k=1;k<NB;k++)if(bin[k]>bin[p])p=k;const tot=bin.reduce((x,y)=>x+y,0);let a=p,z=p,acc=bin[p];
  while(acc<0.7*tot&&(a>0||z<NB-1)){const dn=a>0?bin[a-1]:-1,up=z<NB-1?bin[z+1]:-1;if(up>=dn){z++;acc+=bin[z]}else{a--;acc+=bin[a]}}
  return{poc:lo+(p+0.5)*w,val:lo+a*w,vah:lo+(z+1)*w}}
function amtFeatures(b,X){const c=b.c,h=b.h,l=b.l,v=b.v,n=c.length,atr=X._atrTmp;
  const day=b.t.map(t=>Math.floor(t/864e5));const first={};for(let i=0;i<n;i++)if(!(day[i] in first))first[day[i]]=i;
  const D={},W={};const days=Object.keys(first).map(Number).sort((a,b)=>a-b);
  for(let k=0;k<days.length;k++){const d=days[k],i0=first[d],i1=(k+1<days.length?first[days[k+1]]:n)-1;if(i1-i0+1<6)continue;D[d]=profile(h,l,v,i0,i1,24);
    const j0=i1-41;if(j0>=0)W[d]=profile(h,l,v,j0,i1,36)}
  const f=(nm)=>X[nm]=new Array(n).fill(NaN);["vp_poc","vp_vah","vp_val","vp_pos","vp_mig","vpw_poc","vpw_pos","vp_acc6","sweep","sweep_age"].forEach(f);
  let lastSw=0,swAge=NaN;
  for(let i=0;i<n;i++){const a=atr[i];const P=D[day[i]-1],P2=D[day[i]-2],Q=W[day[i]-1];
    if(P&&a>0){X.vp_poc[i]=(c[i]-P.poc)/a;X.vp_vah[i]=(c[i]-P.vah)/a;X.vp_val[i]=(c[i]-P.val)/a;X.vp_pos[i]=(c[i]-P.val)/(P.vah-P.val);if(P2)X.vp_mig[i]=(P.poc-P2.poc)/a;
      let s=0;for(let j=Math.max(0,i-5);j<=i;j++){if(c[j]>P.vah)s++;else if(c[j]<P.val)s--}X.vp_acc6[i]=s}
    if(Q&&a>0){X.vpw_poc[i]=(c[i]-Q.poc)/a;X.vpw_pos[i]=(c[i]-Q.val)/(Q.vah-Q.val)}
    // sweep: σπάει το υψηλό/χαμηλό των 24 προηγούμενων κεριών και κλείνει πίσω μέσα (+1 = sweep χαμηλού/ανάκτηση, −1 = sweep υψηλού/απόρριψη)
    let sw=0;if(i>=24){let H=-Infinity,L=Infinity;for(let j=i-24;j<i;j++){if(h[j]>H)H=h[j];if(l[j]<L)L=l[j]}if(l[i]<L&&c[i]>L)sw=1;else if(h[i]>H&&c[i]<H)sw=-1}
    X.sweep[i]=sw;if(sw){lastSw=sw;swAge=0}else if(!Number.isNaN(swAge))swAge++;X.sweep_age[i]=Number.isNaN(swAge)?NaN:lastSw*Math.max(0,48-Math.min(swAge,48))}
}
const TREND_BTC=["er96","slope168","di1d","align","w_e20","struct96"];
// all: {SYM:{bars,X}} aligned by open time. Returns feature rows for index of each sym's bar at time t.
function crossAt(all,syms,t,useOI){
  const rows={};const get=(s)=>{const A=all[s];if(!A)return -1;return A.idx.get(t)??-1};
  const r4=[],r16=[];for(const s of syms){const i=get(s);if(i<0)continue;r4.push(all[s].X.r4raw[i]);r16.push(all[s].X.r16raw[i])}
  const nn=a=>a.filter(x=>!Number.isNaN(x));
  const b4=mean(nn(r4)),b16=mean(nn(r16));const up=r4.filter(x=>x>0).length/r4.length;
  const v16=nn(r16).slice().sort((a,b)=>a-b);
  const rank=x=>{if(Number.isNaN(x))return NaN;let lo=0,eq=0;for(const y of v16){if(y<x)lo++;else if(y===x)eq++}return (lo+(eq+1)/2)/v16.length};
  const bi=get('BTCUSDT');const B=all.BTCUSDT;
  let moi=NaN;if(useOI){const a=[];for(const s of syms){const i=get(s);if(i>=0&&all[s].X.oi_c4){const x=all[s].X.oi_c4[i];if(!Number.isNaN(x))a.push(x)}}moi=a.length?mean(a):NaN}
  for(const s of syms){const i=get(s);if(i<0)continue;const X=all[s].X;
    rows[s]={btc_r1:bi<0?NaN:B.X.r1[bi],btc_r4:bi<0?NaN:B.X.r4[bi],btc_r16:bi<0?NaN:B.X.r16[bi],btc_cvd16:bi<0?NaN:B.X.cvd16[bi],btc_vol16:bi<0?NaN:B.X.vol16[bi],
      breadth4:b4,breadth16:b16,up_share:up,rs16:X.r16raw[i]-b16,rs_rank:rank(X.r16raw[i]),sym_id:syms.indexOf(s),mkt_oi_c4:moi};
    for(const k of TREND_BTC)rows[s]['btc_'+k]=bi<0||!B.X[k]?NaN:B.X[k][bi];}
  return rows;
}
function vector(M,X,i,cross){return M.features.map(f=>{if(f in cross)return cross[f];const a=X[f];return a?a[i]:NaN})}

// Macro (FRED) — must match scripts/macfeat.py (_daily). series: {ID:[[ "YYYY-MM-DD", value ],...]}
function macroFrame(series){
  const ids=["DTWEXBGS","DGS10","DGS2","DFII10","T10Y2Y","VIXCLS","BAMLH0A0HYM2","DCOILBRENTEU","SP500","NASDAQCOM"]; // HY only defines the date grid (as in training)
  const maps={};const dates=new Set();
  for(const id of ids){maps[id]=new Map();for(const [d,v] of (series[id]||[])){const x=parseFloat(v);if(!Number.isFinite(x))continue;maps[id].set(d,x);dates.add(d)}}
  const D=[...dates].sort();const col={};for(const id of ids){let last=NaN;col[id]=D.map(d=>{if(maps[id].has(d))last=maps[id].get(d);return last})}
  const n=D.length,lg=a=>a.map(Math.log),diff=(a,k)=>a.map((x,i)=>i>=k?x-a[i-k]:NaN);
  const F={m_dxy_c5:diff(lg(col.DTWEXBGS),5),m_dxy_c20:diff(lg(col.DTWEXBGS),20),m_y10_c5:diff(col.DGS10,5),m_ry10:col.DFII10,m_ry10_c5:diff(col.DFII10,5),m_curve:col.T10Y2Y,
    m_vix:col.VIXCLS,m_vix_c5:diff(lg(col.VIXCLS),5),m_brent_c5:diff(lg(col.DCOILBRENTEU),5),m_spx_c5:diff(lg(col.SP500),5),m_ndx_c5:diff(lg(col.NASDAQCOM),5)};
  const avail=D.map(d=>Date.parse(d+"T00:00:00Z")+86400000+4*3600000);
  return{avail,F,dates:D};
}
function addMacro(X,b,MF){if(!MF)return;for(const k in MF.F){const v=MF.F[k];X[k]=b.ct.map(ct=>Math.fround(asofBack(MF.avail,v,ct)))}}
root.TGF={symFeatures,crossAt,vector,macroFrame,addMacro};
})(typeof module!=="undefined"?module.exports:window);

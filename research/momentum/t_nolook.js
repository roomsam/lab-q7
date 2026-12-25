// Έλεγχος «όχι ματιά στο μέλλον / όχι repaint»: οι τιμές στο κερί i πρέπει να είναι ίδιες είτε η σειρά τελειώνει στο i είτε συνεχίζει.
const fs=require("fs"),{TGMOM}=require("./momentum.js");
const rows=fs.readFileSync(process.argv[2],"utf8").split("\n").filter(Boolean).map(l=>l.split(","));
const ms=x=>{x=+x;return x<1e14?x:Math.floor(x/1000)};
const b={t:[],o:[],h:[],l:[],c:[],v:[],tbv:[]};for(const r of rows){b.t.push(ms(r[0]));b.o.push(+r[1]);b.h.push(+r[2]);b.l.push(+r[3]);b.c.push(+r[4]);b.v.push(+r[5]);b.tbv.push(+r[9])}
const cut=(b,n)=>{const o={};for(const k in b)o[k]=b[k].slice(0,n);return o};
const oi=b.c.map((_,i)=>Math.sin(i/7)*0.01);
const full=TGMOM.features(b,TGMOM.atr14(b.h,b.l,b.c),oi);let bad=0,chk=0;
let seed=1;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
for(let q=0;q<300;q++){const n=600+Math.floor(rnd()*(b.t.length-600));const bb=cut(b,n);const part=TGMOM.features(bb,TGMOM.atr14(bb.h,bb.l,bb.c),oi.slice(0,n));
  for(const k in full){const a=full[k][n-1],p=part[k][n-1];chk++;if(!(Object.is(a,p)||Math.abs(a-p)<1e-9*(1+Math.abs(a)))){bad++;if(bad<6)console.log("ΔΙΑΦΟΡΑ",k,n,a,p)}}}
console.log("έλεγχοι",chk,"διαφορές",bad,"χαρακτηριστικά",Object.keys(full).length);
// πραγματικός χρόνος επιβεβαίωσης απόκλισης: conf = pivot + 3 πάντα
const a=TGMOM.atr14(b.h,b.l,b.c),D=TGMOM.divergence(b.h,b.l,TGMOM.normMom(b.c,a,14),3,3,60,30);
console.log("αποκλίσεις nm14:",D.ev.length,"bear",D.ev.filter(e=>e.d<0).length,"bull",D.ev.filter(e=>e.d>0).length,"όλες conf=piv+3:",D.ev.every(e=>e.conf===e.piv+3));
process.exitCode=bad?1:0;

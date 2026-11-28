// TG Πρόβλεψη · «Όλα τα σήματα» (28/11/2026).
// Πλήρης λίστα σημάτων του TF που είναι ανοιχτό: ολοκληρωμένα ΚΑΙ σε εξέλιξη, με είσοδο, στόχο, stop και έκβαση.
// Μόνο εμφάνιση — δεν αλλάζει κανέναν υπολογισμό. Κουμπί CSV για αποθήκευση.
(function(){
const f=x=>!isFinite(x)?"—":x>=1000?x.toLocaleString("el-GR",{maximumFractionDigits:1}):x>=1?x.toFixed(3):x.toPrecision(4);
const tt=t=>new Date(t).toLocaleString("el-GR",{weekday:"short",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Europe/Athens"});
const n=s=>s.replace("USDT","");
function out(h){if(!h.o)return{txt:"σε εξέλιξη",cl:"mut",bp:null};const bp=h.sig*h.o.r*1e4;return{txt:h.o.how==="exp"?"λήξη":(bp>0?"✔ στόχος":"✖ stop"),cl:bp>=0?"up":"dn",bp}}
window.allSig=function(C,cfg,M){
  if(!C||!C.hist||!C.hist.length)return"";
  const k=M&&isFinite(M.k)?M.k:1,ms=cfg&&cfg.ms?cfg.ms:0;
  const H=C.hist.slice().reverse();const pend=H.filter(h=>!h.o).length;
  const rows=H.map(h=>{const o=out(h),tp=h.c+h.sig*k*h.atr,sl=h.c-h.sig*k*h.atr;
    return `<tr><td>${tt(h.t+ms)}</td><td><b>${n(h.s)}</b>${h.first===false?' <span class="sm mut">επαν.</span>':""}</td><td class="${h.sig>0?"up":"dn"}">${h.sig>0?"ΑΓΟΡΑ":"ΠΩΛΗΣΗ"}</td><td>${Math.round(h.p*100)}%</td><td>${f(h.c)}</td><td>${f(tp)}</td><td>${f(sl)}</td><td class="${o.cl}">${o.txt}</td><td class="${o.cl}">${o.bp===null?"":o.bp.toFixed(0)}</td></tr>`}).join("");
  const csv=["Έκδοση;Όργανο;Σήμα;Πιθ.;Είσοδος;Στόχος;Stop;Έκβαση;bp;Επανάληψη"].concat(H.map(h=>{const o=out(h);return[tt(h.t+ms),n(h.s),h.sig>0?"ΑΓΟΡΑ":"ΠΩΛΗΣΗ",Math.round(h.p*100)+"%",h.c,h.c+h.sig*k*h.atr,h.c-h.sig*k*h.atr,o.txt,o.bp===null?"":o.bp.toFixed(0),h.first===false?"ναι":"όχι"].join(";")})).join("\n");
  const href="data:text/csv;charset=utf-8,"+encodeURIComponent("\ufeff"+csv);
  return `<details style="margin-top:10px" ${window.__allOpen?"open":""} ontoggle="window.__allOpen=this.open"><summary style="cursor:pointer"><b>📜 Όλα τα σήματα (${H.length})</b>${pend?` · ${pend} σε εξέλιξη`:""} — πάτα για να ανοίξει</summary>
  <p class="sm mut" style="margin:6px 0">Από ${M&&M.trained_to?M.trained_to.slice(0,10):"την εκπαίδευση"}, πιο πρόσφατα πρώτα · στόχος/stop = ±${k} ATR από την τιμή κλεισίματος · <a download="tg-simata-${(cfg&&cfg.lab||"tf").replace(/\W/g,"")}.csv" href="${href}">⬇ CSV</a></p>
  <div class="scroll" style="max-height:480px;overflow:auto"><table><tr><th>Έκδοση</th><th>Όργανο</th><th>Σήμα</th><th>Πιθ.</th><th>Είσοδος</th><th>Στόχος</th><th>Stop</th><th>Έκβαση</th><th>bp</th></tr>${rows}</table></div></details>`;
};
})();

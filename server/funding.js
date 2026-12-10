// Funding: όταν ένα trade (ενεργό ή κλειστό) περιλαμβάνει ώρα πληρωμής funding, καταγράφεται το ΠΡΑΓΜΑΤΙΚΟ ποσοστό της Binance σε R.
// LONG με θετικό funding πληρώνει (−R), SHORT εισπράττει (+R). R = −dir · rate · τιμή εισόδου / ρίσκο.
"use strict";
const FINAL = ["COMPLETED", "INVALIDATED", "EXPIRED", "TOO LATE"];
function attach(list, hist, onAdd) {
  let n = 0;
  for (const su of list) { if (!su.entry) continue;
    const end = FINAL.includes(su.st) ? ((su.hist || [])[su.hist.length - 1] || {}).t || Date.now() : Date.now();
    for (const f of hist) if (f.t > su.entry.t && f.t <= end && !(su.fund || []).some(x => x.t === f.t)) {
      const R = -su.dir * f.rate * su.entry.px / su.entry.risk; (su.fund = su.fund || []).push({ t: f.t, rate: f.rate, R }); n++; onAdd && onAdd(su, f, R) } }
  return n;
}
module.exports = { attach, FINAL };

/* TradingGym V2 — Radar (PHASE 3D): τρέχει την ΙΔΙΑ μηχανή SM-1/SM-2 της Classic μέσα στη V2.
   · Φορτώνει αυτούσια τα tgintel.js / tgmtf.js / tgrt.js (ίδιος κώδικας, ίδια δεδομένα εισόδου, ίδια αποθήκευση tg.rt.*) → καμία αλλαγή στρατηγικής.
   · Η μηχανή τρέχει όπως στην Classic: για το επιλεγμένο asset, όσο η σελίδα είναι ορατή, κάθε 1″ (δεδομένα κάθε 10″).
   · Κοινό κλείδωμα «tg-rt-engine» (μέσα στο tgrt.js): Classic και V2 δεν τρέχουν ποτέ ταυτόχρονα τη μηχανή → καμία διπλή καταγραφή/ειδοποίηση.
   · Η V2 ΔΕΝ γράφει ρυθμίσεις της Classic (asset, φίλτρο R/R, ειδοποιήσεις): τις διαβάζει μόνο. */
(function () {
"use strict";
const SYM = { BTC: "BTCUSDT", ETH: "ETHUSDT", SOL: "SOLUSDT", GOLD: "XAUUSDT" };
const R = { ok: false, why: "εκκίνηση", X: null, RD2: [], TR: null, t: 0, sym: null, lastPull: 0, steps: 0, err: null, listeners: [] };
const I = () => window.TGINTEL, T = () => window.TGRT;
function tick() {
  try {
    if (!I() || !T() || !window.TG2) { R.ok = false; R.why = "η μηχανή της Classic δεν φορτώθηκε"; return }
    if (document.hidden) { T().lead(false); return }
    const s = SYM[window.TG2.C.asset]; if (!s) return;
    if (I().E.sym !== s) { I().E.sym = s; R.X = null; R.RD2 = []; R.lastPull = 0 }   // μόνο στη μνήμη: δεν αλλάζει το αποθηκευμένο asset της Classic
    R.sym = s; T().lead(true);
    const now = Date.now(); if (now - R.lastPull >= 10e3) { R.lastPull = now; Promise.resolve(I().pull(false)).catch(e => { R.err = String(e && e.message || e) }) }
    T().stream(s);
    const X = I().compute(s); if (!X) { R.ok = false; R.why = "φόρτωση δεδομένων μηχανής"; emit(); return }
    const LV = I().levels(X), TR = I().transition(X), RD = I().radar(X, LV, TR), RD2 = I().radar2 ? I().radar2(X, LV, TR) : [];
    T().feed(X, RD, RD2);
    R.X = X; R.RD2 = RD2; R.TR = TR; R.t = now; R.ok = true; R.why = ""; R.steps++; emit();
  } catch (e) { R.err = String(e && e.message || e); R.ok = false; R.why = "σφάλμα μηχανής"; if (window.TG2) window.TG2.C.err.push({ t: Date.now(), m: "radar: " + R.err }) }
}
function emit() { for (const f of R.listeners) try { f() } catch (e) { } }
function start() {
  if (!T()) return; try { T().clock() } catch (e) { } setInterval(() => { try { T().clock() } catch (e) { } }, 10 * 6e4);
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => { if (document.hidden && T() && T().RT.ws) { try { T().RT.ws.close() } catch (e) { } T().RT.ws = null } });
}
window.TG2R = { R, on: f => R.listeners.push(f), SYM,
  leader: () => !!(T() && T().LEAD && T().LEAD.on),
  setups: () => { const s = R.sym, L = (T() && T().SM.list) || []; return L.filter(x => x.sym === s && x.rad !== "V1") },
  alerts: () => { const s = R.sym, A = (T() && T().SM.alerts) || []; return A.filter(a => a.sym === s && a.ntf).slice(-6).reverse() },
  userRR: () => (T() && T().userRR ? T().userRR() : 1.5), notifyOn: () => !!(T() && T().notifyOn && T().notifyOn()), FINAL: () => (T() && T().FINAL) || [] };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

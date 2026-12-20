/* TradingGym V2 — Radar (PHASE 3D): τρέχει την ΙΔΙΑ μηχανή SM-1/SM-2 της Classic μέσα στη V2.
   · Φορτώνει αυτούσια τα tgintel.js / tgmtf.js / tgrt.js (ίδιος κώδικας, ίδια δεδομένα εισόδου, ίδια αποθήκευση tg.rt.*) → καμία αλλαγή στρατηγικής.
   · Η μηχανή τρέχει όπως στην Classic: για το επιλεγμένο asset, όσο η σελίδα είναι ορατή, κάθε 1″ (δεδομένα κάθε 10″).
   · Κοινό κλείδωμα «tg-rt-engine» (μέσα στο tgrt.js): Classic και V2 δεν τρέχουν ποτέ ταυτόχρονα τη μηχανή → καμία διπλή καταγραφή/ειδοποίηση.
   · Η V2 ΔΕΝ γράφει ρυθμίσεις της Classic (asset, φίλτρο R/R, ειδοποιήσεις): τις διαβάζει μόνο.
   ΑΛΛΑΓΗ ASSET (διόρθωση 20/12): η μηχανή ΔΕΝ ταΐζεται ποτέ με δεδομένα άλλου ή παλιού asset.
   · Με την αλλαγή: άμεση εκκαθάριση (δεδομένα μηχανής του νέου asset, μνήμη βήματος, ζώνες, κάρτες) και κατάσταση «φόρτωση».
   · «Έτοιμο» μόνο όταν ΟΛΑ συμφωνούν: επιλεγμένο asset = asset μηχανής = σύμβολο των δεδομένων (από την απάντηση της Binance) = σύμβολο ροής,
     και τα δεδομένα έχουν ληφθεί ΜΕΤΑ την αλλαγή με πλήρη φόρτωση. Μέχρι τότε κανένα βήμα μηχανής (ούτε trigger, ούτε alert, ούτε καταγραφή).
   · Κάθε αλλαγή έχει αύξοντα αριθμό (gen): απάντηση που ανήκει σε παλιότερη αλλαγή αγνοείται. */
(function () {
"use strict";
const SYM = { BTC: "BTCUSDT", ETH: "ETHUSDT", SOL: "SOLUSDT", GOLD: "XAUUSDT" };
const R = { ok: false, ready: false, why: "εκκίνηση", X: null, RD2: [], TR: null, t: 0, sym: null, gen: 0, since: 0, lastPull: 0, lastStep: 0, steps: 0, skipped: 0, resets: 0, err: null, listeners: [], pulling: false, hidAt: 0, loadMs: null };
const I = () => window.TGINTEL, T = () => window.TGRT, loads = [];
const settle = () => { const n = loads.filter(t => Date.now() - t < 60e3).length; return n >= 24 ? 3000 : n >= 12 ? 1500 : 250 };   // πολλές αλλαγές στο λεπτό: μεγαλύτερη αναμονή (προστασία ορίων Binance)
const want = () => window.TG2 ? SYM[window.TG2.C.asset] : null;
function reset(s, why) {
  R.gen++; R.resets++; R.sym = s; R.ready = false; R.ok = false; R.X = null; R.RD2 = []; R.TR = null; R.t = 0; R.since = Date.now(); R.lastPull = 0; R.why = why || "φόρτωση"; R.loadMs = null;
  const E = I().E; E.sym = s;                                   // μόνο στη μνήμη: δεν αλλάζει το αποθηκευμένο asset της Classic
  delete E.d[s]; delete E.at[s];                                // καμία παλιά cache του asset: όλα ξαναφορτώνονται
  try { T().feed(null, [], []) } catch (e) { }                  // αδειάζει τη μνήμη βήματος: η ροή συναλλαγών δεν ξανατρέχει βήμα με παλιά εικόνα
  try { const RT = T().RT, w = RT.ws; RT.ws = null; RT.tr = []; RT.lat = []; RT.lastMsg = 0; if (w) w.close() } catch (e) { }   // η παλιά ροή συναλλαγών κλείνει ΑΜΕΣΩΣ και οι συναλλαγές της σβήνονται· η νέα ανοίγει μόλις σταθεροποιηθεί η επιλογή
  loads.push(R.since); if (loads.length > 40) loads.shift();
  emit(true);
}
function agree(s) {   // συμφωνούν όλα;
  const E = I().E, d = E.d[s], at = E.at[s];
  return want() === s && R.sym === s && E.sym === s && T().RT.sym === s && !!d && !!at &&
    ["m1", "m5", "h1"].every(k => d[k] && d[k].length && at[k] >= R.since) && !!d.t24 && d.t24.symbol === s && at.t24 >= R.since;
}
function load(s) {
  const E = I().E, now = Date.now();
  if (now < E.pauseUntil) { R.why = "παύση ορίου Binance"; return }
  if (now - R.since < settle()) return;                         // γρήγορες εναλλαγές: φορτώνει (και ανοίγει ροή) μόνο το τελικό asset
  T().stream(s);
  if (R.pulling || E.busy || now - R.lastPull < 2000) return;   // προηγούμενο αίτημα (πιθανόν άλλου asset) ακόμα ανοιχτό: περιμένουμε να κλείσει · επανάληψη το πολύ ανά 2″
  const g = R.gen; R.pulling = true; R.lastPull = now;
  Promise.resolve(I().pull(true)).catch(e => { R.err = String(e && e.message || e) }).then(() => { R.pulling = false;
    if (g !== R.gen) return;                                    // άλλαξε ξανά το asset στο μεταξύ: η απάντηση αγνοείται
    if (agree(s) && I().compute(s)) { R.ready = true; R.loadMs = Date.now() - R.since; step(s) } else R.why = "φόρτωση (νέα προσπάθεια)" });
}
function step(s) {
  if (!R.ready || !agree(s)) { R.skipped++; return }
  const now = Date.now(), X = I().compute(s);
  if (!X || X.s !== s) { R.ok = false; R.why = "φόρτωση δεδομένων μηχανής"; emit(); return }
  const LV = I().levels(X), TR = I().transition(X), RD = I().radar(X, LV, TR);
  // Η ζώνη Radar V2 είναι «κολλημένη» (κρατά μνήμη): στην Classic υπολογίζεται πρώτα για την οθόνη και μετά για το βήμα της μηχανής.
  // Κρατάμε την ΙΔΙΑ σειρά (δύο κλήσεις, χρησιμοποιείται η δεύτερη) ώστε η ζώνη τη στιγμή που γεννιέται ένα setup να είναι ακριβώς αυτή της Classic.
  let RD2 = []; if (I().radar2) { I().radar2(X, LV, TR); RD2 = I().radar2(X, LV, TR) }
  T().feed(X, RD, RD2);
  R.X = X; R.RD2 = RD2; R.TR = TR; R.t = now; R.lastStep = now; R.ok = true; R.why = ""; R.steps++; emit();
}
function tick() {
  try {
    if (!I() || !T() || !window.TG2) { R.ok = false; R.why = "η μηχανή της Classic δεν φορτώθηκε"; return }
    if (document.hidden) { if (!R.hidAt) R.hidAt = Date.now(); T().lead(false); return }
    const s = want(); if (!s) return; const now = Date.now();
    if (R.hidAt) { const away = now - R.hidAt; R.hidAt = 0; if (away > 60e3 && R.sym === s) reset(s, "επαναφόρτωση μετά από παύση") }   // επιστροφή μετά από ώρα: νέα πλήρης φόρτωση πριν από οποιοδήποτε βήμα
    if (R.sym !== s || I().E.sym !== s) reset(s, "φόρτωση");
    T().lead(true);
    if (!R.ready) { load(s); return }
    T().stream(s);
    if (now - R.lastStep < 1000) return;
    if (now - R.lastPull >= 10e3 && !R.pulling) { R.lastPull = now; R.pulling = true; Promise.resolve(I().pull(false)).catch(e => { R.err = String(e && e.message || e) }).then(() => { R.pulling = false }) }
    step(s);
  } catch (e) { R.err = String(e && e.message || e); R.ok = false; R.why = "σφάλμα μηχανής"; if (window.TG2) window.TG2.C.err.push({ t: Date.now(), m: "radar: " + R.err }) }
}
function emit(now) { for (const f of R.listeners) try { f(now) } catch (e) { } }
function start() {
  if (!T()) return; try { T().clock() } catch (e) { } setInterval(() => { try { T().clock() } catch (e) { } }, 10 * 6e4);
  setInterval(tick, 200);
  if (window.TG2) window.TG2.on(t => { if (t === "loading") tick() });   // η αλλαγή asset εφαρμόζεται στη μηχανή την ίδια στιγμή, όχι στο επόμενο δευτερόλεπτο
  document.addEventListener("visibilitychange", () => { if (document.hidden) { R.hidAt = R.hidAt || Date.now(); if (T() && T().RT.ws) { try { T().RT.ws.close() } catch (e) { } T().RT.ws = null } } });
}
const mine = s => R.ready && R.sym === s && want() === s;
window.TG2R = { R, on: f => R.listeners.push(f), SYM, agree: () => !!(I() && T() && R.sym && R.ready && agree(R.sym)),
  leader: () => !!(T() && T().LEAD && T().LEAD.on),
  setups: () => { const s = R.sym, L = (T() && T().SM.list) || []; return mine(s) ? L.filter(x => x.sym === s && x.rad !== "V1") : [] },
  alerts: () => { const s = R.sym, A = (T() && T().SM.alerts) || []; return mine(s) ? A.filter(a => a.sym === s && a.ntf).slice(-6).reverse() : [] },
  // όταν η μηχανή τρέχει σε ΑΛΛΗ σελίδα: ποιο asset παρακολουθεί εκείνη (από τα setups που μόλις ελέγχθηκαν) — null αν δεν φαίνεται
  leaderSym: () => { const L = (T() && T().SM.list) || [], F = (T() && T().FINAL) || [], now = Date.now(), x = L.filter(x => !F.includes(x.st) && now - (x.last || 0) < 6000).sort((a, b) => b.last - a.last)[0]; return x ? x.sym : null },
  userRR: () => (T() && T().userRR ? T().userRR() : 1.5), notifyOn: () => !!(T() && T().notifyOn && T().notifyOn()), FINAL: () => (T() && T().FINAL) || [] };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

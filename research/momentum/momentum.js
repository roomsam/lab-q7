// TradingGym V2 — Momentum Engine (ΕΡΕΥΝΗΤΙΚΟ module, Φάση 1). Δεν φορτώνεται από τη σελίδα ούτε από τα workflows.
// Όλα υπολογίζονται μόνο από κλεισμένα κεριά έως και το i. Τα swing points επιβεβαιώνονται R κεριά μετά (χωρίς repaint).
(function (root) {
  const KS = [3, 5, 10, 14, 20];
  const sgn = x => x > 0 ? 1 : x < 0 ? -1 : 0;
  const fill = n => new Array(n).fill(NaN);
  // A. M(t,k) = (C[t]/C[t-k]-1)*100
  function pctMom(c, k) { const o = fill(c.length); for (let i = k; i < c.length; i++) o[i] = (c[i] / c[i - k] - 1) * 100; return o }
  // B. NM(t,k) = (C[t]-C[t-k])/ATR14[t]
  function normMom(c, atr, k) { const o = fill(c.length); for (let i = k; i < c.length; i++) o[i] = (c[i] - c[i - k]) / atr[i]; return o }
  // C. A(t,k) = X(t,k) - X(t-1,k)
  function accel(m) { const o = fill(m.length); for (let i = 1; i < m.length; i++) o[i] = m[i] - m[i - 1]; return o }
  // D. Persistence: (α) προσημασμένο μήκος σερί ίδιου προσήμου (όριο 60), (β) μέσο πρόσημο των τελευταίων W κεριών (συνέπεια −1…+1)
  function runLen(m, cap) { const o = fill(m.length); let run = 0, ps = 0; for (let i = 0; i < m.length; i++) { if (Number.isNaN(m[i])) { run = 0; ps = 0; continue } const s = sgn(m[i]); run = s === ps ? run + 1 : 1; ps = s; o[i] = s * Math.min(run, cap) } return o }
  function consist(m, W) { const o = fill(m.length); for (let i = W - 1; i < m.length; i++) { let s = 0, bad = false; for (let j = i - W + 1; j <= i; j++) { if (Number.isNaN(m[j])) { bad = true; break } s += sgn(m[j]) } if (!bad) o[i] = s / W } return o }
  // Επιβεβαιωμένα swing points: pivot στο p αν h[p] είναι το μέγιστο των [p-L, p+R]. Γίνεται γνωστό στο κλείσιμο του κεριού p+R.
  function pivots(h, l, L, R) { const n = h.length, PH = [], PL = [];
    for (let p = L; p + R < n; p++) { let isH = true, isL = true;
      for (let j = p - L; j <= p + R; j++) { if (j === p) continue; if (!(h[p] > h[j])) isH = false; if (!(l[p] < l[j])) isL = false; if (!isH && !isL) break }
      if (isH) PH.push({ p, conf: p + R, px: h[p] }); if (isL) PL.push({ p, conf: p + R, px: l[p] }) }
    return { PH, PL } }
  // E. Divergence: διαδοχικά επιβεβαιωμένα pivots (απόσταση ≤ maxGap). Bearish: HH τιμής + LH ταλαντωτή. Bullish: LL τιμής + HL ταλαντωτή.
  // Επιστρέφει γεγονότα με τον πραγματικό δείκτη επιβεβαίωσης (conf = pivot + R) και σειρά «ηλικίας» με πρόσημο: +(H-age) bullish, −(H-age) bearish.
  function divergence(h, l, osc, L, R, maxGap, H) { const n = h.length, { PH, PL } = pivots(h, l, L, R), ev = [];
    for (let q = 1; q < PH.length; q++) { const a = PH[q - 1], b = PH[q]; if (b.p - a.p > maxGap) continue; const oa = osc[a.p], ob = osc[b.p]; if (Number.isNaN(oa) || Number.isNaN(ob)) continue; if (b.px > a.px && ob < oa) ev.push({ conf: b.conf, piv: b.p, d: -1, gap: oa - ob }) }
    for (let q = 1; q < PL.length; q++) { const a = PL[q - 1], b = PL[q]; if (b.p - a.p > maxGap) continue; const oa = osc[a.p], ob = osc[b.p]; if (Number.isNaN(oa) || Number.isNaN(ob)) continue; if (b.px < a.px && ob > oa) ev.push({ conf: b.conf, piv: b.p, d: 1, gap: ob - oa }) }
    ev.sort((x, y) => x.conf - y.conf);
    const age = fill(n), bear = fill(n), bull = fill(n); let q = 0, last = null, lb = -1, lu = -1;
    for (let i = 0; i < n; i++) { while (q < ev.length && ev[q].conf <= i) { last = ev[q]; if (last.d < 0) lb = last.conf; else lu = last.conf; q++ }
      age[i] = last ? last.d * Math.max(0, H - (i - last.conf)) : 0; bear[i] = lb < 0 ? 0 : Math.max(0, H - (i - lb)); bull[i] = lu < 0 ? 0 : Math.max(0, H - (i - lu)) }
    return { ev, age, bear, bull } }
  // BOS / CHoCH από τα ίδια επιβεβαιωμένα pivots: BOS = κλείσιμο πέρα από το τελευταίο επιβεβαιωμένο swing. CHoCH = BOS αντίθετο από το προηγούμενο BOS.
  function structure(h, l, c, L, R, H) { const n = c.length, { PH, PL } = pivots(h, l, L, R); const bos = fill(n), choch = fill(n);
    let qh = 0, ql = 0, lh = null, ll = null, usedH = -1, usedL = -1, lastDir = 0, lastBos = -1, lastBosD = 0, lastCh = -1, lastChD = 0;
    for (let i = 0; i < n; i++) { while (qh < PH.length && PH[qh].conf < i) { lh = PH[qh]; qh++ } while (ql < PL.length && PL[ql].conf < i) { ll = PL[ql]; ql++ }
      let d = 0; if (lh && lh.p !== usedH && c[i] > lh.px) { d = 1; usedH = lh.p } else if (ll && ll.p !== usedL && c[i] < ll.px) { d = -1; usedL = ll.p }
      if (d) { if (lastDir && d !== lastDir) { lastCh = i; lastChD = d } lastDir = d; lastBos = i; lastBosD = d }
      bos[i] = lastBos < 0 ? 0 : lastBosD * Math.max(0, H - (i - lastBos)); choch[i] = lastCh < 0 ? 0 : lastChD * Math.max(0, H - (i - lastCh)) }
    return { bos, choch } }
  function atr14(h, l, c) { const n = c.length, tr = fill(n), o = fill(n); for (let i = 1; i < n; i++) tr[i] = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])); let s = 0; for (let i = 1; i < n; i++) { s += tr[i]; if (i > 14) s -= tr[i - 14]; if (i >= 14) o[i] = s / 14 } return o }
  function rsum(a, k) { const o = fill(a.length); let s = 0, bad = 0; for (let i = 0; i < a.length; i++) { if (Number.isNaN(a[i])) bad++; else s += a[i]; if (i >= k) { if (Number.isNaN(a[i - k])) bad--; else s -= a[i - k] } if (i >= k - 1 && !bad) o[i] = s } return o }
  // Όλα τα χαρακτηριστικά ενός συμβόλου σε ένα timeframe. b: {t,o,h,l,c,v,ct,tbv}. atr: ATR14 (ίδιο με features.js). oi1: log μεταβολή OI ανά κερί (ή null).
  function features(b, atr, oi1) { const c = b.c, h = b.h, l = b.l, v = b.v, n = c.length, X = {}, M = {}, NM = {};
    for (const k of KS) { M[k] = pctMom(c, k); NM[k] = normMom(c, atr, k); X['m' + k] = M[k]; X['nm' + k] = NM[k]; X['acc' + k] = accel(M[k]); X['nacc' + k] = accel(NM[k]) }
    for (const k of [5, 14]) { X['run' + k] = runLen(M[k], 60); X['cons' + k] = consist(M[k], 20) }
    for (const k of [5, 14]) { const D = divergence(h, l, NM[k], 3, 3, 60, 30); X['div' + k] = D.age; X['divbear' + k] = D.bear; X['divbull' + k] = D.bull }
    // HTF (ημερήσιο από κεριά 4ω: 6 κεριά = 1 ημέρα) — μακροπρόθεσμη κατεύθυνση ξεχωριστά από τη βραχυπρόθεσμη μεταβολή
    for (const k of [5, 14]) { const kk = 6 * k, o = fill(n); for (let i = kk; i < n; i++) o[i] = (c[i] - c[i - kk]) / (atr[i] * Math.sqrt(6)); X['nmd' + k] = o }
    // Order flow
    const dv = v.map((x, i) => 2 * b.tbv[i] - x), vm96 = rsum(v, 96).map(x => x / 96);
    let cum = 0; const cumd = dv.map((x, i) => { cum += (vm96[i] > 0 ? x / vm96[i] : 0); return cum }); // CVD σε μονάδες «μέσου όγκου»
    for (const k of [3, 5, 10]) { const a = rsum(dv, k), d = rsum(v, k); const cv = a.map((x, i) => x / d[i]); X['cvdk' + k] = cv; X['moc' + k] = cv.map((x, i) => sgn(NM[k][i]) * x);
      const rv = d.map((x, i) => x / k / vm96[i]); X['rvol' + k] = rv; X['absr' + k] = cv.map((x, i) => x * rv[i] / (Math.abs(NM[k][i]) + 0.25));
      if (oi1) { const oc = rsum(oi1, k); X['oik' + k] = oc; X['oiq' + k] = oc.map((x, i) => sgn(M[k][i]) * x) } }
    const DC = divergence(h, l, cumd, 3, 3, 60, 30); X.divcvd = DC.age;
    const S = structure(h, l, c, 3, 3, 30); X.bos = S.bos; X.choch = S.choch;
    return X }
  const GROUPS = { C: KS.map(k => 'm' + k), D: KS.map(k => 'nm' + k), E: KS.flatMap(k => ['acc' + k, 'nacc' + k]), P: ['run5', 'run14', 'cons5', 'cons14'],
    F: ['div5', 'divbear5', 'divbull5', 'div14', 'divbear14', 'divbull14'], HTF: ['nmd5', 'nmd14'],
    OF: [3, 5, 10].flatMap(k => ['cvdk' + k, 'moc' + k, 'rvol' + k, 'absr' + k, 'oik' + k, 'oiq' + k]).concat(['divcvd', 'bos', 'choch']) };
  root.TGMOM = { KS, pctMom, normMom, accel, runLen, consist, pivots, divergence, structure, atr14, features, GROUPS };
})(typeof module !== "undefined" ? module.exports : window);

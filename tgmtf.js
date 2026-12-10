// TradingGym Intelligence · Multi-Timeframe (10/12/2026, πειραματικό, ΠΡΟΣΘΕΤΟ αρχείο — δεν αλλάζει SM-1/SM-2/Radar V1/V2)
// Ροή: Market Context → Market Behavior → Setup Recognition → Order Flow Confirmation → Execution → Strategy Intelligence.
// Μόνο πραγματικά δεδομένα Binance που ήδη φορτώνει η εφαρμογή (κεριά 5′/1ω/4ω με taker buy/sell, OI 5′, ροή συναλλαγών).
// Ό,τι δεν υπάρχει (π.χ. footprint ιστορικό) δηλώνεται ρητά. Η αναγνώριση συμπεριφοράς είναι περιγραφή, όχι σήμα εισόδου.
(() => {
  "use strict";
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch (e) { return d } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } } };
  const fin = Number.isFinite, sum = a => a.reduce((s, x) => s + x, 0), $ = id => document.getElementById(id);
  const TFS = [["1m", 1], ["5m", 5], ["15m", 15], ["30m", 30], ["1H", 60], ["2H", 120], ["4H", 240]];
  // Κανόνες αναγνώρισης — αποθηκεύονται σε κάθε καταγραφή ώστε να αξιολογούνται ανά έκδοση. Τα όρια είναι ΠΕΙΡΑΜΑΤΙΚΑ.
  const RULES = { ver: "MTF-1.1", retrMax: 0.786, confirmMs: 18e4, choch1h: 8 * 36e5, choch4h: 24 * 36e5, absPr: 0.12, absMv: 0.1 };
  const PROD = location.hostname === "roomsam.github.io" || window.TG_SERVER === true;

  // ---------- κεριά ανά timeframe (μόνο κλεισμένα) ----------
  function agg(b, k, ms) { const out = []; let cur = null;
    for (const x of b) { const st = Math.floor(x.t / ms) * ms; if (!cur || cur.t !== st) { if (cur && cur.n === k) out.push(cur); cur = { t: st, o: x.o, h: x.h, l: x.l, c: x.c, q: x.q, tbq: x.tbq, n: 1, ct: st + ms - 1 } } else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.q += x.q; cur.tbq += x.tbq; cur.n++ } }
    if (cur && cur.n === k) out.push(cur); return out }
  function bars(d, tf, now) { const c = b => (b || []).filter(x => x.ct < now);
    switch (tf) { case "1m": return c(d.m1); case "5m": return c(d.m5); case "15m": return agg(c(d.m5), 3, 9e5); case "30m": return agg(c(d.m5), 6, 18e5); case "1H": return c(d.h1); case "2H": return agg(c(d.h1), 2, 72e5); case "4H": return c(d.h4) } return [] }

  // ---------- μετρήσεις ανά timeframe ----------
  const atr = (b, n = 14) => { if (b.length < n + 1) return NaN; let s = 0; for (let i = b.length - n; i < b.length; i++) s += Math.max(b[i].h, b[i - 1].c) - Math.min(b[i].l, b[i - 1].c); return s / n };
  function swings(b, k) { const H = [], L = []; for (let i = k; i < b.length - k; i++) { let hi = true, lo = true; for (let j = i - k; j <= i + k; j++) { if (b[j].h > b[i].h) hi = false; if (b[j].l < b[i].l) lo = false } if (hi) H.push({ i, t: b[i].t, p: b[i].h }); if (lo) L.push({ i, t: b[i].t, p: b[i].l }) } return { H, L } }
  const delta = b => 2 * b.tbq - b.q;
  function metrics(b, tf) {
    if (b.length < 30) return { tf, ok: false, n: b.length };
    const k = tf === "2H" || tf === "4H" ? 2 : 3, A = atr(b), N = 12, z = b.slice(-N), c0 = b[b.length - N - 1].c, c1 = b[b.length - 1].c;
    const { H, L } = swings(b, k), hh = H.length > 1 && H[H.length - 1].p > H[H.length - 2].p, hl = L.length > 1 && L[L.length - 1].p > L[L.length - 2].p;
    const dirSw = H.length < 2 || L.length < 2 ? 0 : hh && hl ? 1 : !hh && !hl ? -1 : 0;
    const path = sum(z.map((x, i) => Math.abs(x.c - (i ? z[i - 1].c : c0)))), er = path > 0 ? Math.abs(c1 - c0) / path : NaN, net = (c1 - c0) / A;
    const pr = sum(z.map(x => x.q)) > 0 ? sum(z.map(delta)) / sum(z.map(x => x.q)) : NaN;       // −1…+1: καθαρή επιθετικότητα / όγκο
    const z3 = b.slice(-3), pr3 = sum(z3.map(x => x.q)) > 0 ? sum(z3.map(delta)) / sum(z3.map(x => x.q)) : NaN, mv3 = (z3[2].c - z3[0].o) / A;
    // BOS: πρώτο κλείσιμο πέρα από επιβεβαιωμένο swing (το πιο πρόσφατο γεγονός)
    let bos = null; const ev = [];
    for (const s of H) { const x = b.find((q, j) => j > s.i + k && q.c > s.p); if (x) ev.push({ d: 1, t: x.ct + 1, lvl: s.p, from: s }) }
    for (const s of L) { const x = b.find((q, j) => j > s.i + k && q.c < s.p); if (x) ev.push({ d: -1, t: x.ct + 1, lvl: s.p, from: s }) }
    ev.sort((a, c) => a.t - c.t); bos = ev[ev.length - 1] || null; const lastUp = ev.filter(e => e.d > 0).pop() || null, lastDn = ev.filter(e => e.d < 0).pop() || null;
    // δομή: το πιο πρόσφατο σπάσιμο (BOS) υπερισχύει της σειράς HH/HL — αλλιώς μια σπασμένη ανοδική δομή θα έμενε «ανοδική»
    const dir = bos ? bos.d : dirSw; let choch = null; for (let i = ev.length - 1; i > 0; i--) if (ev[i].d !== ev[i - 1].d) { choch = ev[i]; break }   // αλλαγή χαρακτήρα: πρώτο BOS αντίθετης κατεύθυνσης
    // αποτελεσματικότητα ΑΝΑ ΜΟΝΑΔΑ επιθετικού όγκου (χωριστά από την αποτελεσματικότητα κίνησης της τιμής):
    // κίνηση (ATR) στα κεριά όπου κυριάρχησε η πλευρά / (|delta| σε μονάδες διάμεσου |delta| κεριού). >0 = η πλευρά κινεί την τιμή.
    const medD = (() => { const a = b.slice(-50).map(x => Math.abs(delta(x))).sort((x, y) => x - y); return a[a.length >> 1] || NaN })();
    const effSide = sg => { const zz = z.filter(x => Math.sign(delta(x)) === sg && Math.abs(delta(x)) >= 0.3 * medD); if (!zz.length || !(medD > 0)) return NaN; return sum(zz.map(x => (x.c - x.o) * sg / A)) / sum(zz.map(x => Math.abs(delta(x)) / medD)) };
    const effB = effSide(1), effS = effSide(-1);
    const cmp = (() => { const r = Math.max(...b.slice(-8).map(x => x.h)) - Math.min(...b.slice(-8).map(x => x.l)), A2 = atr(b.slice(0, -14)); return { rngA: r / A, atrRatio: fin(A2) && A2 > 0 ? A / A2 : NaN } })();
    return { tf, ok: true, n: b.length, A, dir, dirSw, choch, ev, effB, effS, er, net, pr, pr3, mv3, bos, lastUp, lastDn, H, L, last: c1, cmp, b };
  }

  // ---------- impulse / Fibonacci / FVG / IFVG / Order Block (από κεριά — βάση για SM-3) ----------
  function impulse(m, M) {
    if (!m.ok || !M) return null; const b = m.b, e = M > 0 ? m.lastUp : m.lastDn; if (!e) return null;
    const bi = b.findIndex(q => q.ct + 1 === e.t); if (bi < 0) return null;
    const sw = (M > 0 ? m.L : m.H).filter(s => s.i < bi).pop(); if (!sw) return null;
    const seg = b.slice(sw.i), ext = M > 0 ? Math.max(...seg.map(q => q.h)) : Math.min(...seg.map(q => q.l)), start = sw.p, rng = Math.abs(ext - start);
    if (!(rng > 0)) return null; const depth = (ext - m.last) * M / rng;
    const fib = [0.382, 0.5, 0.618, 0.786].map(f => ({ f, p: ext - M * f * rng }));
    // Order block: τελευταίο αντίθετο κερί πριν/στην αρχή της ώθησης
    let ob = null; for (let i = sw.i; i >= Math.max(0, sw.i - 4); i--) { const q = b[i]; if ((M > 0 && q.c < q.o) || (M < 0 && q.c > q.o)) { ob = { lo: Math.min(q.o, q.c, q.l), hi: Math.max(q.o, q.c, q.h), t: q.t }; break } }
    return { M, tf: m.tf, start, ext, rng, depth, fib, bos: e, t0: sw.t, ob, broken: (m.last - start) * M < 0 };
  }
  function fvgs(m) { if (!m.ok) return []; const b = m.b.slice(-60), out = [];
    for (let i = 2; i < b.length; i++) { const a = b[i - 2], c = b[i];
      if (a.h < c.l) out.push({ d: 1, lo: a.h, hi: c.l, t: c.t, i, src: m.tf }); if (a.l > c.h) out.push({ d: -1, lo: c.h, hi: a.l, t: c.t, i, src: m.tf }) }
    for (const g of out) { const later = b.slice(g.i + 1);
      const inv = later.find(q => g.d > 0 ? q.c < g.lo : q.c > g.hi); g.st = inv ? "IFVG" : later.some(q => g.d > 0 ? q.l <= g.lo : q.h >= g.hi) ? "γεμισμένο" : later.some(q => g.d > 0 ? q.l < g.hi : q.h > g.lo) ? "μερικώς" : "ανοιχτό"; if (inv) g.invT = inv.ct + 1 }
    return out.filter(g => g.st !== "γεμισμένο") }

  // ---------- αναγνώριση συμπεριφοράς ----------
  const NAMES = { cont: "Trend Continuation", retr: "Retracement", trans: "Transition", rev: "Reversal", range: "Range", comp: "Compression" };
  const GR = { cont: "η κύρια τάση συνεχίζει", retr: "προσωρινή αντίδραση κόντρα στην κύρια τάση", trans: "η αντίδραση βαθαίνει — η κύρια τάση δοκιμάζεται", rev: "αλλαγή τάσης", range: "χωρίς καθαρή κύρια τάση", comp: "στένεμα εύρους — αναμονή εκτόνωσης" };
  const COL = { cont: "up", retr: "bl", trans: "wa", rev: "dn", range: "mut", comp: "wa" };
  function analyze(sym) {
    const I = window.TGINTEL; if (!I) return null; const d = I.E.d[sym]; if (!d || !d.m5 || !d.h1 || !d.h4) return null;
    const now = Date.now(), T = {}; for (const [tf] of TFS) T[tf] = metrics(bars(d, tf, now), tf);
    const h4 = T["4H"], h1 = T["1H"], m15 = T["15m"], m30 = T["30m"], m5 = T["5m"];
    if (!h1.ok || !m15.ok) return { T, ok: false };
    const M = h4.ok && h4.dir ? h4.dir : h1.dir, src = h4.ok && h4.dir ? "4ω" : h1.dir ? "1ω" : "—";
    const cur = m15.dir || (Math.abs(m15.net) >= 0.8 ? Math.sign(m15.net) : 0);
    const srcM = src === "4ω" ? h4 : h1, imp = impulse(srcM, M) || null;          // ώθηση στο timeframe της κύριας τάσης
    const absorb = m15.ok && fin(m15.pr3) && Math.abs(m15.pr3) >= RULES.absPr && m15.mv3 * Math.sign(m15.pr3) <= RULES.absMv ? { side: Math.sign(m15.pr3), t: m15.b[m15.b.length - 1].ct + 1, ext: m15.pr3 < 0 ? Math.min(...m15.b.slice(-3).map(q => q.l)) : Math.max(...m15.b.slice(-3).map(q => q.h)), pr: m15.pr3 } : null;
    const comp = m15.ok && m30.ok && m15.cmp.rngA < 1.6 && fin(m15.cmp.atrRatio) && m15.cmp.atrRatio < 0.8 && m30.cmp.rngA < 1.8;
    let beh, why = [];
    const h2 = T["2H"], fresh = e => e && now - e.t < 8 * 36e5;
    const chF = srcM.choch && now - srcM.choch.t < (src === "4ω" ? RULES.choch4h : RULES.choch1h);
    // Reversal ≠ μεμονωμένο BOS: χρειάζεται CHoCH ΚΑΙ επιβεβαίωση (2ο BOS στη νέα κατεύθυνση ή συμφωνία των μεσαίων timeframes)
    const nNew = chF ? srcM.ev.filter(e => e.t >= srcM.choch.t && e.d === srcM.choch.d).length : 0;
    const midOk = src === "4ω" ? (h2.ok && h2.dir === M && h1.dir === M) : (h2.ok && h2.dir === M);
    const revMain = chF && srcM.choch.d === M && (nNew >= 2 || midOk), chochOnly = chF && srcM.choch.d === M && !revMain;
    const h1Against = src === "4ω" && h1.bos && h1.bos.d === -M;                           // το 1ω σπάει κόντρα στο 4ω (διόρθωση ή μετάβαση)
    if (comp) { beh = "comp"; why.push(`15′: εύρος 8 κεριών ${H().nn(m15.cmp.rngA, 1)} ATR, ATR στο ${Math.round(m15.cmp.atrRatio * 100)}% του προηγούμενου`) }
    else if (!M) { beh = "range"; why.push(`δομή 4ω και 1ω χωρίς καθαρή κατεύθυνση`) }
    else if (revMain && cur !== -M) { beh = "rev"; why.push(`αλλαγή χαρακτήρα ${src}: κλείσιμο ${M > 0 ? "πάνω" : "κάτω"} από ${H().px(srcM.choch.lvl)} στις ${H().hA(srcM.choch.t).slice(0, 5)} — η κύρια τάση γύρισε ${M > 0 ? "ανοδική" : "καθοδική"}`) }
    else if (chochOnly && cur !== -M) { beh = "trans"; why.push(`μεμονωμένο BOS κόντρα στην προηγούμενη τάση ${src} (${H().px(srcM.choch.lvl)}, ${H().hA(srcM.choch.t).slice(0, 5)}) — δεν επιβεβαιώθηκε ακόμη ως Reversal (χρειάζεται 2ο BOS ή συμφωνία ${src === "4ω" ? "2ω και 1ω" : "2ω"})`) }
    else if (h1Against) { const dp = imp ? imp.depth : NaN, both = h2.ok && h2.dir === -M;
      beh = fin(dp) && dp > RULES.retrMax ? "trans" : "retr";
      why.push(`το 1ω${both ? " και το 2ω" : ""} κινούνται κόντρα στην τάση 4ω (BOS 1ω ${H().px(h1.bos.lvl)}, ${H().hA(h1.bos.t).slice(0, 5)})`);
      why.push(fin(dp) ? `βάθος ${Math.round(dp * 100)}% της ώθησης 4ω — ${dp > RULES.retrMax ? "πέρα από 78,6%: η τάση 4ω δοκιμάζεται" : "διόρθωση μέσα στην τάση 4ω (η δομή 4ω δεν έχει σπάσει)"}` : "η δομή 4ω δεν έχει σπάσει") }
    else if (cur === M) { beh = "cont"; why.push(`15′ ${M > 0 ? "ανοδικό" : "καθοδικό"} μαζί με την κύρια τάση (${src})`); if (imp && imp.depth > 0.5) { beh = "retr"; why.push(`το 15′ γύρισε προς την τάση ενώ η τιμή είναι ακόμα ${Math.round(imp.depth * 100)}% μέσα στην αντίδραση — πιθανή ολοκλήρωση αντίδρασης, όχι νέα ώθηση ακόμη`) } }
    else if (cur === -M) { const dp = imp ? imp.depth : NaN;
      if (fin(dp) && dp > RULES.retrMax) { beh = "trans"; why.push(`αντίδραση ${Math.round(dp * 100)}% της ώθησης ${src} (> 78,6%)`) }
      else if (m30.ok && m30.bos && m30.bos.d === -M && m30.bos.t > (imp ? imp.bos.t : 0)) { beh = "trans"; why.push(`BOS 30′ κόντρα στην κύρια τάση (${H().hA(m30.bos.t).slice(0, 5)}), η δομή 1ω όμως αντέχει`) }
      else { beh = "retr"; why.push(fin(dp) ? `αντίδραση ${Math.round(dp * 100)}% της τελευταίας ώθησης ${src} — η δομή ${src} αντέχει` : "15′ κόντρα στην κύρια τάση, η δομή 1ω αντέχει") } }
    else { beh = imp && imp.depth > 0.15 ? "retr" : "range"; why.push(beh === "retr" ? `παύση μέσα σε αντίδραση ${Math.round(imp.depth * 100)}%` : `παύση μέσα στην ${M > 0 ? "ανοδική" : "καθοδική"} τάση (15′ χωρίς κατεύθυνση)`) }
    let pos = null; try { const X = I.compute(sym), TX = window.TGX; if (X && TX && TX.classify) { const w60 = X.win(60), c = TX.classify(w60 ? w60.dp : NaN, X.OI.c60, w60 ? w60.delta : NaN); pos = { k: c[0], t: c[1], d: c[2], dp: w60 && w60.dp, oi: X.OI.c60 } } } catch (e) { }
    return { ok: true, T, M, src, cur, imp, beh, why, absorb, pos, now, px: T["1m"].ok ? T["1m"].last : m5.ok ? m5.last : h1.last, A1: h1.A };
  }

  // ---------- μνήμη συμπεριφορών + καταγραφή με αποτελέσματα 5/15/30/60/240′ ----------
  const ST = ls.get("tg.mtf.st", {}), LOG = ls.get("tg.mtf.log", []), HZ = [5, 15, 30, 60, 240];
  function track(sym, R) {
    const s = ST[sym] = ST[sym] || { beh: null, since: 0, cand: null, abs: [], fa: null }, now = R.now; let ch = false;
    // μετά από κενό >10′ (κλειστή σελίδα) η τρέχουσα συμπεριφορά ΔΕΝ καταγράφεται ως νέα — άγνωστη αρχή
    if (s.seen && now - s.seen > 10 * 6e4) { s.beh = null; s.cand = null }
    s.seen = now;
    // επιβεβαίωση ≥3′ (μόνο για την ΚΑΤΑΓΡΑΦΗ/ετικέτα — δεν αγγίζει τα triggers SM-1/SM-2). Χωριστά: αρχική αναγνώριση και επιβεβαίωση.
    if (!s.beh) { s.beh = R.beh; s.since = now; s.px0 = R.px; s.unknownStart = true; ch = true }
    else if (s.beh !== R.beh) { if (!s.cand || s.cand.b !== R.beh) s.cand = { b: R.beh, t: now, px: R.px }; else if (now - s.cand.t >= RULES.confirmMs) { const c = s.cand; s.beh = R.beh; s.since = c.t; s.conf = now; s.px0 = c.px; s.unknownStart = false; s.cand = null; log(sym, R, "beh", R.beh, { det: { t: c.t, px: c.px } }); ch = true } } else s.cand = null;
    // απορρόφηση και αποτυχημένη απορρόφηση
    if (R.absorb && !s.abs.some(a => now - a.t < 30 * 6e4 && a.side === R.absorb.side)) { s.abs.push({ ...R.absorb, t: now }); s.abs = s.abs.slice(-10); log(sym, R, "flag", "abs", { side: R.absorb.side, ext: R.absorb.ext, det: { t: R.absorb.t, px: R.px } }); ch = true }
    const m5 = R.T["5m"];
    for (const a of s.abs) if (!a.failed && now - a.t < 90 * 6e4 && m5.ok) { const lb = m5.b[m5.b.length - 1];
      if ((a.side < 0 ? lb.c < a.ext : lb.c > a.ext) && delta(lb) * a.side > 0) { a.failed = now; s.fa = { t: now, side: a.side, ext: a.ext }; log(sym, R, "flag", "fabs", { side: a.side, ext: a.ext, det: { t: now, px: R.px } }); ch = true } }
    if (ch) { ls.set("tg.mtf.st", ST) }
    return s;
  }
  function log(sym, R, kind, code, extra) {
    const f = {}, r3 = v => fin(v) ? +(+v).toFixed(3) : null; for (const [tf] of TFS) { const m = R.T[tf]; f[tf] = m.ok ? { d: m.dir, er: r3(m.er), net: r3(m.net), pr: r3(m.pr), eB: r3(m.effB), eS: r3(m.effS) } : null }
    // κατεύθυνση αναφοράς ΟΡΙΖΕΤΑΙ ΤΩΡΑ και δεν αλλάζει ποτέ: συμπεριφορά → κύρια τάση· απορρόφηση → αντίθετα από τους επιθετικούς· αποτυχημένη απορρόφηση → προς τους επιθετικούς
    const ref = kind === "flag" ? (code === "abs" ? -extra.side : extra.side) : (R.M || R.cur || 0);
    LOG.push(Object.freeze({ id: sym + "-" + R.now + "-" + code, sym, env: PROD ? "prod" : "test", ver: RULES.ver, rules: { ...RULES }, t: R.now, kind, code, ref, px: R.px, A1: R.A1, M: R.M, src: R.src, cur: R.cur, depth: R.imp ? r3(R.imp.depth) : null, imp: R.imp ? { tf: R.imp.tf, start: R.imp.start, ext: R.imp.ext } : null, pos: R.pos ? R.pos.k : null, tf: f, ...(extra || {}), out: {} }));
    if (LOG.length > 2000) LOG.splice(0, LOG.length - 2000); ls.set("tg.mtf.log", LOG);
  }
  // αποτελέσματα: κίνηση στην κατεύθυνση της κύριας τάσης (σε ATR 1ω), MFE/MAE, από πραγματικά κεριά — συμπληρώνονται όταν περάσει ο χρόνος
  function outcomes(sym) {
    const I = window.TGINTEL, d = I.E.d[sym]; if (!d || !d.m5) return; const now = Date.now(), m1 = (d.m1 || []).filter(b => b.ct < now), m5 = d.m5.filter(b => b.ct < now); let ch = false;
    for (const r of LOG) { if (r.sym !== sym) continue; const sg = r.ref !== undefined ? r.ref : (r.kind === "flag" ? (r.code === "abs" ? -r.side : r.side) : (r.M || r.cur || 0)); if (!sg) continue;
      for (const h of HZ) { if (r.out[h] || now < r.t + h * 6e4 + 6e4) continue; const src = h <= 30 && m1.length && m1[0].t <= r.t ? m1 : m5, z = src.filter(b => b.t >= r.t && b.ct <= r.t + h * 6e4);   // μόνο κεριά που ΑΡΧΙΖΟΥΝ μετά την καταγραφή (χωρίς look-ahead)
        if (!z.length || src[src.length - 1].ct < r.t + h * 6e4 - 1) { if (now - r.t > 3 * 864e5) r.out[h] = { na: 1 }; continue }
        const end = z[z.length - 1].c, hi = Math.max(...z.map(b => b.h)), lo = Math.min(...z.map(b => b.l));
        r.out[h] = { r: +((end - r.px) * sg / r.A1).toFixed(3), mfe: +((sg > 0 ? hi - r.px : r.px - lo) / r.A1).toFixed(3), mae: +((sg > 0 ? lo - r.px : r.px - hi) / r.A1).toFixed(3), src: src === m1 ? "1m" : "5m" }; ch = true } }
    if (ch) ls.set("tg.mtf.log", LOG);
  }

  // ---------- ζωντανό footprint (μόνο τα τελευταία ~15′ της ροής συναλλαγών αυτής της σελίδας) ----------
  function footprint(sym, A) {
    const G = window.TGRT; if (!G || !G.RT || G.RT.sym !== sym || !G.RT.tr.length) return null; const tr = G.RT.tr; if (Date.now() - G.RT.lastMsg > 10e3) return null;
    const step = A * 0.05, lv = {}; for (const x of tr) { const k = Math.round(x.p / step); const o = lv[k] = lv[k] || { b: 0, s: 0 }; if (x.s > 0) o.b += x.v; else o.s += x.v }
    const ks = Object.keys(lv).map(Number).sort((a, b) => a - b), imb = [];
    for (const k of ks) { const ask = lv[k].b, bidBelow = (lv[k - 1] || {}).s || 0, bid = lv[k].s, askAbove = (lv[k + 1] || {}).b || 0;
      if (ask > 0 && ask >= 3 * Math.max(bidBelow, 1e-9) && ask > 0) imb.push({ p: k * step, d: 1, x: bidBelow ? ask / bidBelow : Infinity });
      if (bid > 0 && bid >= 3 * Math.max(askAbove, 1e-9)) imb.push({ p: k * step, d: -1, x: askAbove ? bid / askAbove : Infinity }) }
    const span = (tr[tr.length - 1].T - tr[0].T) / 6e4, cvd = sum(tr.map(x => x.v * x.s));
    return { span, n: tr.length, cvd, imb: imb.sort((a, b) => b.x - a.x).slice(0, 6), levels: ks.length, step };
  }

  // ---------- εμφάνιση ----------
  const H = () => window.TGINTEL.H;
  const dirTxt = (d, g) => d > 0 ? `<b class="up">ανοδική</b>` : d < 0 ? `<b class="dn">καθοδική</b>` : `<b class="mut">${g || "μικτή"}</b>`;
  const clsv = (v, eps = 0) => fin(v) && Math.abs(v) > eps ? (v > 0 ? "up" : "dn") : "mut";          // μη διαθέσιμο = ουδέτερο, ΠΟΤΕ κόκκινο
  const tfRow = m => { const h = H(); if (!m.ok) return `<tr><td>${m.tf}</td><td colspan="5" class="mut">ανεπαρκή κεριά (${m.n})</td></tr>`;
    return `<tr><td><b>${m.tf}</b></td><td>${m.dir > 0 ? '<b class="up">▲ ανοδ.</b>' : m.dir < 0 ? '<b class="dn">▼ καθοδ.</b>' : '<b class="mut">μικτή</b>'}</td><td class="${clsv(m.net, 0.1)}">${m.net > 0 ? "+" : ""}${h.nn(m.net, 2)}</td><td>${fin(m.er) ? Math.round(m.er * 100) + "%" : "—"}</td><td class="${clsv(m.pr, 0.03)}">${fin(m.pr) ? (Math.round(m.pr * 100) > 0 ? "+" : "") + Math.round(m.pr * 100) + "%" : "—"}</td><td class="inSm">${m.bos ? (m.bos.d > 0 ? "↑" : "↓") + h.hA(m.bos.t).slice(0, 5) : "—"}</td></tr>` };
  const tbl = rows => `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px;table-layout:fixed"><colgroup><col style="width:12%"><col style="width:24%"><col style="width:16%"><col style="width:14%"><col style="width:14%"><col style="width:20%"></colgroup><tr class="inSm"><td>TF</td><td>Δομή</td><td>Κίνηση</td><td>Αποτ. τιμής</td><td>Πίεση</td><td>BOS</td></tr>${rows}</table>`;
  const effTbl = (T, keys) => { const h = H(), f = v => fin(v) ? `<span class="${clsv(v, 0.02)}">${v > 0 ? "+" : ""}${h.nn(v, 2)}</span>` : '<span class="mut">δεν πίεσαν</span>';
    return `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px;table-layout:fixed"><tr class="inSm"><td style="width:16%">TF</td><td>Αγοραστές · κίνηση ανά μονάδα επιθετ. όγκου</td><td>Πωλητές</td></tr>${keys.map(k => T[k].ok ? `<tr><td><b>${k}</b></td><td>${f(T[k].effB)}</td><td>${f(T[k].effS)}</td></tr>` : "").join("")}</table>` };
  const tag = (t, c) => `<span class="st" style="color:${c};border-color:${c}66;background:${c}14">${t}</span>`;
  const C = { up: "#22c55e", dn: "#ef4444", wa: "#f5b301", bl: "#60a5fa", mut: "#7f8fa8" };
  const layer = (n, icon, title, q, ans, chipHtml, body) => `<details class="sub mtfL"><summary><span class="mtfI">${icon}</span><span class="mtfT"><b>${title}</b><span class="inSm">${q}</span><span class="mtfA">${ans}</span></span>${chipHtml || ""}</summary><div style="padding:4px 2px 8px">${body}</div></details>`;
  const CSS = `#inMTF .mtfL{border:1px solid #1d2a42;border-radius:14px;margin-top:8px;background:linear-gradient(180deg,#0d1422,#0a0f1a)}#inMTF .mtfL>summary{list-style:none;display:flex;gap:10px;align-items:center;padding:10px 12px;cursor:pointer}#inMTF .mtfL>summary::-webkit-details-marker{display:none}#inMTF .mtfL>summary::before,#inMTF .mtfL>summary::after{display:none!important;content:none!important}#inMTF .mtfL[open]>summary .mtfI{border-color:#3b82f6}
#inMTF .mtfI{width:34px;height:34px;flex:0 0 34px;border:1px solid #1d2a42;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:16px}#inMTF .mtfT{display:flex;flex-direction:column;flex:1;min-width:0}#inMTF .mtfA{font-size:13.5px;margin-top:2px}#inMTF .mtfL>div{padding:0 12px 10px}
#inMTF .arr{color:#55627a;margin:2px 0 0 22px;font-size:12px}#inMTF td{padding:5px 4px;border-bottom:1px solid #131d30}#inMTF .tfSel button,#inBody .tfSel button{background:transparent;border:1px solid #1d2a42;color:#b7c3d6;border-radius:9px;padding:4px 9px;margin:0 4px 4px 0;font-size:12.5px;cursor:pointer}#inMTF .tfSel button.on,#inBody .tfSel button.on{border-color:#3b82f6;color:#fff;background:rgba(59,130,246,.18)}`;
  function render() {
    const I = window.TGINTEL, host = $("inMTF"); if (!I || !host) return; if (I.busy && I.busy()) return; const sym = I.E.sym, h = H();
    const R = analyze(sym); if (!R || !R.ok) { I.patch(host, `<div class="inBox"><div class="inT"><span>TradingGym Intelligence</span><span>multi-timeframe · πειραματικό</span></div><div class="inSm" style="margin-top:6px">Φόρτωση κεριών 5′/1ω/4ω…</div></div>`); return }
    const S = track(sym, R); outcomes(sym);
    const T = R.T, mainTxt = R.M > 0 ? "Ανοδική" : R.M < 0 ? "Καθοδική" : "Χωρίς καθαρή τάση";
    // 1. Context
    const ctx = layer(1, "🌐", "Market Context", "Ποια είναι η κύρια τάση;", `<b class="${R.M > 0 ? "up" : R.M < 0 ? "dn" : "mut"}">${mainTxt}</b> <span class="inSm">(${R.src}${T["4H"].ok && T["1H"].ok && T["4H"].dir && T["1H"].dir === -T["4H"].dir ? " · το 1ω κόντρα" : ""})</span>`, "",
      tbl(["4H", "2H", "1H"].map(k => tfRow(T[k])).join("")) + `<div class="exp">Κύρια τάση = δομή 4ω (το πιο πρόσφατο σπάσιμο δομής, αλλιώς HH+HL / LH+LL)· αν δεν υπάρχει, η δομή 1ω. Κίνηση = καθαρή μεταβολή 12 κεριών σε ATR του TF · Αποτ. (αποτελεσματικότητα) = καθαρή κίνηση / συνολική διαδρομή · BOS = ώρα τελευταίου σπασίματος δομής (↑/↓). Πίεση = (επιθετικές αγορές − πωλήσεις) / όγκο, από τα κεριά Binance.</div>`);
    // 2. Behavior
    const since = S.beh === R.beh && S.since ? S.since : R.now, mvA = S.px0 && R.M ? (R.px - S.px0) * R.M / R.A1 : NaN;
    const flags = []; const ab = S.abs.filter(a => R.now - a.t < 60 * 6e4).pop(); if (ab) flags.push(tag(ab.failed ? "Failed Absorption" : "Absorption", ab.failed ? C.dn : C.wa));
    const gr = R.beh === "range" && R.M ? `παύση/εύρος μέσα στην ${R.M > 0 ? "ανοδική" : "καθοδική"} τάση` : R.beh === "rev" ? `η κύρια τάση μόλις άλλαξε — ${R.M > 0 ? "νέα ανοδική" : "νέα καθοδική"} δομή` : GR[R.beh];
    const bAns = `<b class="${COL[R.beh]}">${NAMES[R.beh]}</b> <span class="inSm">· ${gr}</span>`;
    const beh = layer(2, "🧠", "Market Behavior", "Τι κάνει τώρα η αγορά και γιατί;", bAns + (flags.length ? " " + flags.join(" ") : ""), "",
      `<ul class="inEv p">${R.why.map(x => `<li>${x}</li>`).join("")}${ab ? `<li>${ab.failed ? `Αποτυχημένη απορρόφηση: η πίεση ${ab.side < 0 ? "πωλητών" : "αγοραστών"} επανεμφανίστηκε και η τιμή πέρασε το ${h.px(ab.ext)} (${h.hA(ab.failed).slice(0, 5)})` : `Απορρόφηση ${ab.side < 0 ? "πωλήσεων" : "αγορών"} στο 15′ (πίεση ${Math.round(ab.pr * 100)}% χωρίς κίνηση) από ${h.hA(ab.t).slice(0, 5)} · άκρο ${h.px(ab.ext)}`}</li>` : ""}</ul>
      <div class="kv"><div><span>Αναγνώριση · επιβεβαίωση (≥3′)</span><b>${S.unknownStart ? "σε εξέλιξη" : h.hA(since).slice(0, 5) + " · " + (S.conf ? h.hA(S.conf).slice(0, 5) : "—")}</b><span>${S.unknownStart ? "ήταν ήδη σε εξέλιξη όταν άνοιξε η σελίδα — δεν καταγράφεται ως νέα" : ""}${S.cand ? ` υποψήφια αλλαγή σε ${NAMES[S.cand.b]} από ${h.hA(S.cand.t).slice(0, 5)}` : ""}</span></div><div><span>Εξέλιξη από τότε (προς την κύρια τάση)</span><b class="${clsv(mvA)}">${fin(mvA) ? (mvA > 0 ? "+" : "") + h.nn(mvA, 2) + " ATR 1ω" : "—"}</b></div></div>
      ${tbl(["30m", "15m", "5m", "1m"].map(k => tfRow(T[k])).join(""))}
      ${R.pos ? `<div class="inSm" style="margin-top:8px"><b>Θέσεις 60′</b> (ίδιος κανόνας με «Άνοιγμα & Φάσεις»): <b>${R.pos.t}</b> — ${R.pos.d}</div>` : ""}
      <div class="lbl" style="margin-top:10px">Αποτελεσματικότητα επιθετικού όγκου (χωριστά από την αποτελεσματικότητα της τιμής)</div>${effTbl(T, ["1H", "15m", "5m", "1m"])}
      <div class="exp">Κύρια τάση από τα μεγάλα timeframes, τρέχουσα κίνηση από το 15′. Retracement = αντίδραση κόντρα στην τάση με τη δομή 1ω άθικτη · Transition = βαθιά αντίδραση (>78,6% — πειραματικό όριο, αξιολογείται) ή BOS 30′ κόντρα ή μεμονωμένο BOS αντίθετης κατεύθυνσης · Reversal = αλλαγή χαρακτήρα στο TF της κύριας τάσης ΜΕ επιβεβαίωση (2ο BOS στη νέα κατεύθυνση ή συμφωνία των μεσαίων TF). Η επιβεβαίωση 3′ αφορά μόνο την ετικέτα/καταγραφή — τα triggers SM-1/SM-2 δεν περιμένουν. Κανόνες ${RULES.ver}. Δομή ανά TF = το πιο πρόσφατο BOS (αλλιώς σειρά HH/HL). Περιγραφή, όχι πρόβλεψη.</div>`);
    // 3. Setup recognition (βάση SM-3)
    const imp = R.imp, f15 = fvgs(T["15m"]), f1 = fvgs(T["1H"]), LV = (() => { try { const X = I.compute(sym); return X ? I.levels(X) : null } catch (e) { return null } })();
    let setAns = "—", setBody = "";
    if (imp && !imp.broken) {
      const z1 = imp.fib.find(x => x.f === 0.5).p, z2 = imp.fib.find(x => x.f === 0.786).p, lo = Math.min(z1, z2), hi = Math.max(z1, z2);
      const conf = []; for (const g of f15.concat(f1)) if (g.d === imp.M && g.hi >= lo && g.lo <= hi) conf.push(`${g.st === "IFVG" ? "IFVG" : "FVG"} ${g.src === "1H" ? "1ω" : "15′"} ${h.px(g.lo)}–${h.px(g.hi)}`);
      for (const g of f15.concat(f1)) if (g.st === "IFVG" && g.d === -imp.M && g.hi >= lo && g.lo <= hi) conf.push(`IFVG (αντεστραμμένο) ${h.px(g.lo)}–${h.px(g.hi)}`);
      if (imp.ob && imp.ob.hi >= lo - 0.2 * R.A1 && imp.ob.lo <= hi + 0.2 * R.A1) conf.push(`Order block 1ω ${h.px(imp.ob.lo)}–${h.px(imp.ob.hi)}`);
      if (LV) for (const z of (LV.sAll || []).filter(z => z.w >= 2 && z.p >= lo && z.p <= hi).sort((a, b) => b.w - a.w).slice(0, 4)) conf.push(z.labs.slice(0, 2).join(" + ") + " " + h.px(z.p));
      const dz = imp.depth, zone = dz < 0.382 ? "πριν το 0,382" : dz < 0.5 ? "0,382–0,5" : dz < 0.618 ? "0,5–0,618" : dz < 0.786 ? "0,618–0,786" : "πέρα από 0,786";
      setAns = `${imp.M > 0 ? "LONG" : "SHORT"} περιοχή ενδιαφέροντος <b>${h.px(lo)}–${h.px(hi)}</b> <span class="inSm">(0,5–0,786 · τιμή ${zone}${conf.length ? " · " + conf.length + " συγκλίσεις" : ""})</span>`;
      setBody = `<div class="kv"><div><span>Ώθηση ${imp.tf === "4H" ? "4ω" : "1ω"} (${imp.M > 0 ? "ανοδική" : "καθοδική"})</span><b>${h.px(imp.start)} → ${h.px(imp.ext)}</b><span>BOS ${h.px(imp.bos.lvl)} στις ${h.hA(imp.bos.t).slice(0, 5)}</span></div><div><span>Βάθος αντίδρασης τώρα</span><b>${Math.round(dz * 100)}%</b><span>${zone}</span></div></div>
        <div class="inSm" style="margin-top:6px"><b>Fibonacci:</b> ${imp.fib.map(x => `${String(x.f).replace(".", ",")} → ${h.px(x.p)}`).join(" · ")}</div>
        <div class="inSm" style="margin-top:6px"><b>Συγκλίσεις στην περιοχή:</b> ${conf.length ? conf.slice(0, 6).join(" · ") + (conf.length > 6 ? ` · +${conf.length - 6} ακόμα` : "") : "καμία (μόνο Fibonacci)"}</div>
        <div class="inSm" style="margin-top:6px"><b>FVG κοντά (15′/1ω, μη γεμισμένα):</b> ${f15.concat(f1).filter(g => Math.abs((g.lo + g.hi) / 2 - R.px) < 2 * R.A1).slice(-5).map(g => `${g.d > 0 ? "↑" : "↓"} ${h.px(g.lo)}–${h.px(g.hi)} (${g.st})`).join(" · ") || "κανένα"}</div>
        <div class="note">Βάση για τη μελλοντική SM-3 (Trend Continuation). <b>Δεν είναι σήμα εισόδου</b> και δεν δημιουργεί setup — καταγράφεται για αξιολόγηση. Η είσοδος θα απαιτεί επιβεβαίωση ολοκλήρωσης της αντίδρασης σε μικρότερο timeframe (επόμενο βήμα).</div>`;
    } else setBody = `<div class="inSm" style="margin-top:6px">${!R.M ? "Χωρίς κύρια τάση δεν ορίζεται περιοχή συνέχισης τάσης." : imp && imp.broken ? "Η τελευταία ώθηση 1ω ακυρώθηκε (η τιμή πέρασε την αρχή της) — καμία περιοχή συνέχισης." : "Δεν βρέθηκε ώθηση 1ω με BOS προς την κύρια τάση."} Οι ζώνες του Radar V2 (κάρτα B) μένουν ως έχουν.</div>`;
    const setL = layer(3, "⛶", "Setup Recognition", "Πού βρίσκεται η πιθανή ευκαιρία;", setAns, "", setBody);
    // 4. Order flow
    const fp = footprint(sym, R.A1), m5 = T["5m"], m15 = T["15m"], cv = m5.ok ? sum(m5.b.slice(-12).map(delta)) : NaN, cvPrev = m5.ok ? sum(m5.b.slice(-24, -12).map(delta)) : NaN;
    const turn = R.M && m5.ok && fin(m5.pr3) && Math.sign(m5.pr3) === R.M && Math.abs(m5.pr3) >= 0.08 && m5.mv3 * R.M > 0;
    const inArea = imp && !imp.broken && imp.depth >= 0.5 && imp.depth <= 0.786;
    const ofAns = !R.M ? `<span class="mut">χωρίς κύρια τάση — δεν αξιολογείται</span>` : inArea && turn ? `<b class="up">Πρώτη επιβεβαίωση</b> <span class="inSm">· πίεση 5′ γύρισε προς την τάση μέσα στην περιοχή</span>` : inArea ? `<b class="wa">Στην περιοχή — όχι επιβεβαίωση ακόμα</b>` : `<span class="mut">Εκτός περιοχής ενδιαφέροντος</span>`;
    const ofL = layer(4, "📈", "Order Flow Confirmation", "Επιβεβαιώνεται η υπόθεση;", ofAns, "",
      `<div class="kv"><div><span>CVD 5′ · τελευταία 60′ / προηγ. 60′</span><b class="${clsv(cv)}">${h.usd(cv)}</b><span>${h.usd(cvPrev)}</span></div><div><span>Πίεση 15′ (3 κεριά) · κίνηση</span><b class="${clsv(m15.pr3)}">${fin(m15.pr3) ? Math.round(m15.pr3 * 100) + "%" : "—"}</b><span>${fin(m15.mv3) ? h.nn(m15.mv3, 2) + " ATR 15′" : ""}</span></div></div>
      <div class="inSm" style="margin-top:8px"><b>Footprint (ζωντανό):</b> ${fp ? `τελευταία ${h.nn(fp.span, 0)}′ από τη ροή συναλλαγών αυτής της σελίδας · ${fp.n} συναλλαγές · CVD ${h.usd(fp.cvd)} · imbalances ≥3× (διαγώνια): ${fp.imb.length ? fp.imb.map(x => `${x.d > 0 ? '<b class="up">αγορές</b>' : '<b class="dn">πωλήσεις</b>'} ${h.px(x.p)} (${fin(x.x) ? h.nn(x.x, 1) + "×" : "μόνο μία πλευρά"})`).join(" · ") : "κανένα"}` : '<span class="mut">μη διαθέσιμο — χρειάζεται ανοιχτή ροή συναλλαγών για αυτό το νόμισμα (κάρτα D)</span>'}</div>
      <div class="exp">Διαθεσιμότητα: delta/CVD από κεριά Binance (taker buy/sell) — πραγματικά. Footprint/imbalances ανά τιμή: ΜΟΝΟ για τα τελευταία ~15′ όσο η σελίδα είναι ανοιχτή (ιστορικό footprint δεν δίνει η Binance δωρεάν). Absorption = πίεση χωρίς κίνηση τιμής (μέτρηση, όχι βέβαιη πρόθεση).</div>`);
    // 5. Execution
    const G = window.TGRT, act = G && G.SM ? G.SM.list.filter(x => x.sym === sym && x.rad !== "V1" && ["ARMED", "TRIGGERED", "ACTIVE"].includes(x.st)) : [];
    const exL = layer(5, "🎯", "Execution", "Πότε υπάρχει έγκυρη είσοδος;", act.length ? act.map(x => `${x.ver} ${x.dir > 0 ? "LONG" : "SHORT"} <b>${x.st}</b>`).join(" · ") : `<span class="mut">Καμία έγκυρη είσοδος τώρα</span>`, "",
      `<div class="inSm">Είσοδο δίνουν ΜΟΝΟ οι στρατηγικές με κλειδωμένους κανόνες: <b>SM-1</b> (sweep & reclaim) και <b>SM-2</b> (shadow) — κάρτες B/C. Η SM-3 (Trend Continuation) είναι υπό σχεδιασμό: εδώ μόνο καταγράφει περιοχές και συμπεριφορές.</div>`);
    // 6. Strategy Intelligence: συμπεριφορές → τι ακολούθησε
    const P = LOG.filter(r => r.env === "prod"), grp = {}; for (const r of P) { const k = r.kind === "beh" ? NAMES[r.code] : r.code === "abs" ? "Absorption" : "Failed Absorption"; (grp[k] = grp[k] || []).push(r) }
    const cell = (rs, hz) => { const v = rs.map(r => r.out[hz]).filter(o => o && fin(o.r)); if (!v.length) return `<td class="mut">—</td>`; const m = sum(v.map(o => o.r)) / v.length; return `<td class="${clsv(m)}">${m > 0 ? "+" : ""}${h.nn(m, 2)}<span class="inSm"> (${v.length})</span></td>` };
    const today = LOG.filter(r => r.sym === sym && r.t > Date.now() - 864e5).length;
    const siL = layer(6, "📊", "Strategy Intelligence", "Αποδίδει πραγματικά η μεθοδολογία;", `<span class="inSm">Καταγραφές: ${P.length} (ζωντανή σελίδα) · σήμερα σε ${sym.replace("USDT", "")}: ${today}</span>`, "",
      `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px"><tr class="inSm"><td>Συμπεριφορά</td>${HZ.map(z => `<td>${z < 60 ? z + "′" : z / 60 + "ω"}</td>`).join("")}</tr>${Object.keys(grp).map(k => `<tr><td>${k}</td>${HZ.map(z => cell(grp[k], z)).join("")}</tr>`).join("") || `<tr><td colspan="6" class="mut">Ανεπαρκή δεδομένα — η καταγραφή ξεκίνησε τώρα.</td></tr>`}</table>
      <div class="row" style="margin-top:8px"><span class="inSm">Μέση κίνηση προς την κύρια τάση (σε ATR 1ω) μετά από 5/15/30/60/240′ · (n). Μικρά δείγματα δεν είναι συμπέρασμα.</span><button class="tfSelX" data-mtf="csv" style="background:transparent;border:1px solid #1d2a42;color:#b7c3d6;border-radius:9px;padding:5px 10px">CSV</button></div>
      <div class="exp">Καταγράφεται: συμπεριφορά, ώρα, τιμή, ATR, κατεύθυνση ανά timeframe, αποτελεσματικότητα, πίεση, βάθος αντίδρασης και τι ακολούθησε (κίνηση, MFE, MAE). Αποθηκεύεται σε αυτή τη συσκευή (έως 2.000)· με τον backend θα γίνει κεντρικά. Δεν αλλάζει αυτόματα καμία στρατηγική.</div>`);
    const arr = `<div class="arr">↓</div>`;
    I.patch(host, `<div class="inBox"><div class="inT"><span>TradingGym Intelligence</span><span>multi-timeframe · πειραματικό</span></div>${[ctx, beh, setL, ofL, exL, siL].join(arr)}</div>`);
    window.TGMTF.last = R;
  }
  function boot() { const body = $("inBody"); if (!body || !window.TGINTEL || !window.TGINTEL.patch) return false; if ($("inMTF")) return true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    const host = document.createElement("div"); host.id = "inMTF"; body.insertAdjacentElement("beforebegin", host);
    host.addEventListener("click", e => { const b = e.target.closest("[data-mtf]"); if (!b) return; e.preventDefault(); e.stopPropagation(); if (b.dataset.mtf === "csv") csv() });
    setInterval(() => { const c = $("inCard"); if (c && !c.classList.contains("tgHide") && !document.hidden) render() }, 5000); setTimeout(render, 1500); return true }
  function csv() { const head = ["id", "sym", "env", "time", "kind", "code", "px", "A1", "M", "cur", "depth", ...TFS.flatMap(([t]) => [t + "_dir", t + "_er", t + "_pr"]), ...HZ.flatMap(z => [z + "m_r", z + "m_mfe", z + "m_mae"])];
    const rows = LOG.map(r => [r.id, r.sym, r.env, new Date(r.t).toISOString(), r.kind, r.code, r.px, r.A1, r.M, r.cur, r.depth, ...TFS.flatMap(([t]) => r.tf[t] ? [r.tf[t].d, r.tf[t].er, r.tf[t].pr] : ["", "", ""]), ...HZ.flatMap(z => r.out[z] && !r.out[z].na ? [r.out[z].r, r.out[z].mfe, r.out[z].mae] : ["", "", ""])].join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([head.join(",") + "\n" + rows.join("\n")], { type: "text/csv" })); a.download = "tg-behavior-log.csv"; document.body.appendChild(a); a.click(); a.remove() }
  // επιλογή timeframe για Market Pressure / Market Battle (κοινή, αποθηκεύεται)
  const TF = { get: () => ls.get("tg.mtf.tf", null), set: v => ls.set("tg.mtf.tf", v) };
  window.TGMTF = { analyze, metrics, bars, impulse, fvgs, footprint, TFS, TF, LOG, render, last: null };
  const iv = setInterval(() => { if (boot()) clearInterval(iv) }, 600);
})();

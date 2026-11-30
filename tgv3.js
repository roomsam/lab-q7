// TG Πρόβλεψη — 4H v3: καλύτερο σήμα ανά πλευρά + διαχείριση με trailing stop (εμφάνιση/μέτρηση, δεν αλλάζει άλλα μοντέλα)
(function () {
  const H4 = 144e5, HMAX = 18, FEE_BP = 16;
  const fm = x => !isFinite(x) ? "—" : x >= 1000 ? x.toLocaleString("el-GR", { maximumFractionDigits: 1 }) : x >= 1 ? x.toFixed(3) : x.toPrecision(4);
  const ts = t => new Date(t).toLocaleString("el-GR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const nm = s => s.replace("USDT", "");
  // ίδιοι κανόνες με τον έλεγχο: αρχικό stop 1 ATR, trailing 1 ATR από το καλύτερο σημείο, το πολύ 18 κεριά (3 μέρες), stop πριν από όλα στο ίδιο κερί
  function trail(b, i, sg, c, a) {
    let stop = -1, best = 0;
    for (let q = 1; q <= HMAX; q++) {
      const k = i + q; if (k >= b.t.length) return { open: true, stopR: stop, stopPx: c + sg * stop * a, best, n: q - 1, nowR: sg * (b.c[b.t.length - 1] - c) / a };
      const fav = sg > 0 ? (b.h[k] - c) / a : (c - b.l[k]) / a, adv = sg > 0 ? (b.l[k] - c) / a : (c - b.h[k]) / a;
      if (adv <= stop) return { open: false, R: stop - FEE_BP * 1e-4 * c / a, how: stop > -1 ? "trailing" : "stop", n: q, exitT: b.t[k] };
      best = Math.max(best, fav); stop = Math.max(stop, best - 1);
    }
    const k = i + HMAX; return { open: false, R: sg * (b.c[k] - c) / a - FEE_BP * 1e-4 * c / a, how: "λήξη 3 ημ.", n: HMAX, exitT: b.t[k] };
  }
  // καλύτερο σήμα ανά 4ωρο και πλευρά, μία θέση ανά σύμβολο
  function picks(C) {
    const by = {};
    for (const h of C.hist) { const k = h.t + "|" + h.sig; const c = Math.abs(h.p - .5); if (!by[k] || c > by[k].cf) by[k] = { h, cf: c } }
    const P = Object.values(by).map(x => x.h).sort((a, b) => a.t - b.t);
    const busy = {}, out = [];
    for (const h of P) {
      const A = C.all[h.s]; if (!A) continue; const i = A.idx.get(h.t); if (i === undefined) continue;
      if ((busy[h.s] || 0) > h.t) continue;
      const r = trail(A.b, i, h.sig, h.c, h.atr); busy[h.s] = r.open ? Infinity : h.t + r.n * H4; out.push({ ...h, r });
    }
    return out;
  }
  window.v3Panel = function (C, cfg, M) {
    const T = picks(C), done = T.filter(x => !x.r.open), open = T.filter(x => x.r.open);
    const sum = a => a.reduce((x, y) => x + y, 0);
    const L = done.filter(x => x.sig > 0), S = done.filter(x => x.sig < 0);
    const st = a => a.length ? `${a.length} · ${(100 * a.filter(x => x.r.R > 0).length / a.length).toFixed(0)}% · ${(sum(a.map(x => x.r.R)) >= 0 ? "+" : "")}${sum(a.map(x => x.r.R)).toFixed(1)}R` : "—";
    // τελευταίο κερί: καλύτερο ανά πλευρά
    const rows = Object.values(C.rows).filter(r => r.sig);
    const bestS = rows.filter(r => r.sig < 0).sort((a, b) => a.p - b.p)[0], bestL = rows.filter(r => r.sig > 0).sort((a, b) => b.p - a.p)[0];
    const card = (r, lab, weak) => !r ? `<div class="k"><div class="t">${lab}</div><span class="mut">κανένα σήμα</span></div>` :
      `<div class="k"><div class="t">${lab}${weak ? ' · <span class="wa">αδύναμη πλευρά</span>' : ""}</div><b class="${r.sig > 0 ? "up" : "dn"}">${r.sig > 0 ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"} ${nm(r.s)}</b> · πιθ. ${Math.round((r.sig > 0 ? r.p : 1 - r.p) * 100)}%<div class="sm" style="margin-top:4px">είσοδος <b>${fm(r.c)}</b> · αρχικό stop <b class="dn">${fm(r.c - r.sig * r.atr)}</b> (1 ATR = ${fm(r.atr)}) · χωρίς σταθερό στόχο</div></div>`;
    return `<div class="card" style="margin-top:12px"><h3 style="margin:0 0 6px">🧠 4H v3 · Τάση + AMT · έξοδος με trailing stop</h3>
      <p class="sm mut" style="margin:0 0 8px">Κανόνες (ίδιοι με τον έλεγχο 35 μηνών): μόνο το καλύτερο σήμα ανά 4ωρο και πλευρά · μία θέση ανά σύμβολο · stop 1 ATR, μετά ακολουθεί την τιμή 1 ATR πίσω από το καλύτερο σημείο · το πολύ 3 μέρες · χωρίς σταθερό στόχο. Τα <b>short</b> ήταν η δυνατή πλευρά (+0,10R/trade), τα <b>long</b> περίπου μηδέν.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">${card(bestS, "Καλύτερο short τώρα", false)}${card(bestL, "Καλύτερο long τώρα", true)}</div>
      <div class="t" style="margin:12px 0 4px">Ανοιχτές θέσεις v3 (${open.length})</div>
      ${open.length ? `<div class="scroll"><table><tr><th>Από</th><th>Όργανο</th><th>Πλευρά</th><th>Είσοδος</th><th>Stop τώρα</th><th>Τώρα</th><th>Κεριά</th></tr>${open.map(x => `<tr><td>${ts(x.t + H4)}</td><td>${nm(x.s)}</td><td class="${x.sig > 0 ? "up" : "dn"}">${x.sig > 0 ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"}</td><td>${fm(x.c)}</td><td><b>${fm(x.r.stopPx)}</b> <span class="sm mut">(${x.r.stopR >= 0 ? "+" : ""}${x.r.stopR.toFixed(2)}R)</span></td><td class="${x.r.nowR >= 0 ? "up" : "dn"}">${x.r.nowR >= 0 ? "+" : ""}${x.r.nowR.toFixed(2)}R</td><td>${x.r.n}/${HMAX}</td></tr>`).join("")}</table></div>` : '<p class="sm mut">Καμία.</p>'}
      <div class="t" style="margin:12px 0 4px">Μέτρηση v3 από ${M.trained_to.slice(0, 10)} (ζωντανά, με κόστη)</div>
      <div class="scroll"><table><tr><th>Πλευρά</th><th>Trades · επιτυχία · ΣR</th></tr><tr><td class="dn">Short</td><td>${st(S)}</td></tr><tr><td class="up">Long</td><td>${st(L)}</td></tr><tr><td>Σύνολο</td><td>${st(done)}</td></tr></table></div>
      ${done.length ? `<div class="scroll" style="margin-top:6px"><table><tr><th>Είσοδος</th><th>Όργανο</th><th>Πλευρά</th><th>Έξοδος</th><th>R</th></tr>${done.slice(-15).reverse().map(x => `<tr><td>${ts(x.t + H4)}</td><td>${nm(x.s)}</td><td class="${x.sig > 0 ? "up" : "dn"}">${x.sig > 0 ? "ΑΓΟΡΑ" : "ΠΩΛΗΣΗ"}</td><td>${x.r.how} · ${ts(x.r.exitT + H4)}</td><td class="${x.r.R >= 0 ? "up" : "dn"}">${x.r.R >= 0 ? "+" : ""}${x.r.R.toFixed(2)}</td></tr>`).join("")}</table></div>` : ""}
      ${done.length < 100 ? '<p class="sm mut">⚠️ Λίγα δείγματα: χρειάζονται 100+ trades για πρώτο συμπέρασμα.</p>' : ""}</div>`;
  };
})();

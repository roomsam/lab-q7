// Engine «crypto-intel»: τρέχει ΑΚΡΙΒΩΣ τον ίδιο κώδικα με την εφαρμογή (tgintel.js + tgrt.js) σε απομονωμένο περιβάλλον,
// ένα ανά αγορά. Έτσι οι στρατηγικές SM-1/SM-2 και τα Radar/Transition είναι ίδια σε server και κινητό — δεν υπάρχει δεύτερη υλοποίηση.
"use strict";
const vm = require("vm"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "..");
function makeContext(sym, storage, log) {
  const noop = () => { }, el = null;
  // BINANCE_REST_HOST: μόνο για δοκιμές σε δίκτυα που μπλοκάρουν το fapi (π.χ. www.binance.com). Στην παραγωγή μένει κενό.
  const RH = process.env.BINANCE_REST_HOST, fx = RH ? (u, o) => fetch(String(u).replace(/^https:\/\/(fapi|api)\.binance\.com/, "https://" + RH), o) : fetch;
  const doc = { getElementById: () => el, querySelectorAll: () => [], querySelector: () => null, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }), head: { appendChild: noop }, body: { appendChild: noop }, addEventListener: noop, hidden: false, visibilityState: "visible", activeElement: null };
  const ctx = {
    console: { log: (...a) => log("log", a.join(" ")), warn: (...a) => log("warn", a.join(" ")), error: (...a) => log("error", a.join(" ")) },
    setTimeout, clearTimeout, setInterval, clearInterval, fetch: fx, WebSocket, AbortController, Intl, Date, Math, JSON, Number, String, Array, Object, Promise, Set, Map, Error, isFinite, parseFloat, parseInt,
    localStorage: storage, document: doc, location: { hostname: "server", hash: "", pathname: "/", search: "" }, history: { replaceState: noop },
    navigator: { userAgent: "tg-server" }, Event: function () { }, dispatchEvent: noop, addEventListener: noop,
    TG_SERVER: true,
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  return vm.createContext(ctx);
}
async function create(market, store, log) {
  const sym = market.id, storage = store.storage("m:" + sym);
  storage.setItem("tg.in.sym", JSON.stringify(sym));
  const ctx = makeContext(sym, storage, (lvl, m) => log(lvl, `[${sym}] ${m}`));
  for (const f of ["tgintel.js", "tgrt.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  const I = ctx.TGINTEL, G = ctx.TGRT; if (!I || !G) throw new Error("engine load failed");
  I.E.sym = sym;
  let seenAlerts = new Set((JSON.parse(storage.getItem("tg.rt.alerts") || "[]")).map(a => a.key + "|" + a.t));
  await G.clock();
  return {
    sym, I, G, ctx,
    async tick() {
      await I.pull(false);
      const X = I.compute(sym); if (!X) return { ok: false };
      const LV = I.levels(X), TR = I.transition(X), RD = I.radar(X, LV, TR), RD2 = I.radar2(X, LV, TR);
      G.stream(sym);
      G.feed(X, RD, RD2);
      // νέες ειδοποιήσεις: ΜΟΝΟ όσες πέρασαν το Notification Intelligence (ntf)· οι υπόλοιπες μένουν αθόρυβα στη βάση/αρχείο
      const fresh = []; for (const a of G.SM.alerts) { const k = a.key + "|" + a.t; if (!seenAlerts.has(k)) { seenAlerts.add(k); if (a.ntf !== false) fresh.push(a) } }
      if (seenAlerts.size > 2000) seenAlerts = new Set([...seenAlerts].slice(-500));
      return { ok: true, X, TR, RD, fresh };
    },
    health() { const RT = G.RT, lat = RT.lat.slice().sort((a, b) => a - b); return { sym, wsOpen: RT.open, lastTrade: RT.lastMsg || null, dataAgeMs: RT.lastMsg ? Date.now() - RT.lastMsg : null, restOk: I.E.lastOk || null, restErr: I.E.err || null, latMedMs: lat.length ? Math.round(lat[lat.length >> 1]) : null, clockOffMs: Math.round(RT.off || 0), active: G.SM.list.filter(x => !["COMPLETED", "INVALIDATED", "EXPIRED", "TOO LATE"].includes(x.st)).length } },
    state() { return { sym, setups: G.SM.list, alerts: G.SM.alerts.slice(-30), records: G.records(), latency: { lat: G.RT.lat.slice(-200), det: G.RT.det.slice(-200) } } },
  };
}
module.exports = { create };

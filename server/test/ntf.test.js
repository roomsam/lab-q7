// Notification Intelligence: ποιο γεγονός γίνεται ειδοποίηση και ποιο καταγράφεται αθόρυβα (χωρίς δίκτυο)
"use strict";
const { open } = require("../store.js"), vm = require("vm"), fs = require("fs"), path = require("path");
module.exports = function (ok) {
  const st = open(":memory:"), stg = st.storage("t"), noop = () => { };
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval: noop, clearInterval: noop, fetch: async () => { throw new Error("off") }, WebSocket: function () { }, Intl, Date, Math, JSON, Number, String, Array, Object, Promise, Set, Map, Error, isFinite, parseFloat, parseInt,
    localStorage: stg, document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }), head: { appendChild: noop }, body: { appendChild: noop }, addEventListener: noop, visibilityState: "visible" },
    location: { hostname: "server", hash: "" }, history: { replaceState: noop }, navigator: {}, addEventListener: noop, dispatchEvent: noop, Event: function () { }, TG_SERVER: true });
  ctx.window = ctx;
  for (const f of ["tgintel.js", "tgrt.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "..", f), "utf8"), ctx);
  const G = ctx.TGRT, X = { A1: 20 }, mk = (o) => ({ sym: "XAUUSDT", dir: -1, lvl: 3700, zoneA: 3698, zoneB: 3702, A: 20, hist: [], ...o });
  const last = () => G.SM.alerts[G.SM.alerts.length - 1];
  G._alert(mk({ id: "SM-1-X-S-R2-1", ver: "SM-1", rad: "V2" }), "ARMED", "", X); ok(last().ntf === true && /SM-1/.test(last().txt), "V2 ARMED SM-1 → ειδοποίηση με αναφορά στρατηγικής");
  G._alert(mk({ id: "SM-2-X-S-R2-1", ver: "SM-2", rad: "V2" }), "ARMED", "", X); ok(last().ntf === false && /ίδια ζώνη/.test(last().sup), "ίδια ζώνη SM-2 ARMED → αθόρυβα (μία ειδοποίηση ανά ζώνη)");
  G._alert(mk({ id: "SM-1-X-S-R2-2", ver: "SM-1", rad: "V2", lvl: 3703 }), "ARMED", "", X); ok(last().ntf === false, "ζώνη +0,15 ATR (ουσιαστικά ίδια) → αθόρυβα");
  G._alert(mk({ id: "SM-1-X-S-R2-3", ver: "SM-1", rad: "V2", lvl: 3730 }), "ARMED", "", X); ok(last().ntf === true, "άλλη ζώνη (1,5 ATR) → ειδοποίηση");
  G._alert(mk({ id: "SM-1-X-L-R2-4", ver: "SM-1", rad: "V2", dir: 1, lvl: 3700 }), "ARMED", "", X); ok(last().ntf === true, "LONG ανεξάρτητα από SHORT στην ίδια τιμή → ειδοποίηση");
  G._alert(mk({ id: "SM-1-X-S-R2-1", ver: "SM-1", rad: "V2" }), "APPROACHING", "", X); ok(last().ntf === false && /εκτός επιλογών/.test(last().sup), "APPROACHING (εκτός προεπιλογής) → αθόρυβα αλλά καταγράφεται");
  const e = { px: 3699, stop: 3705, risk: 6, rr: 2 };
  G._alert(mk({ id: "SM-1-X-S-R2-1", ver: "SM-1", rad: "V2", entry: e }), "TRIGGERED", "", X); ok(last().ntf === true && last().prio === 1, "TRIGGERED SM-1 → ειδοποίηση, προτεραιότητα 1");
  G._alert(mk({ id: "SM-2-X-S-R2-1", ver: "SM-2", rad: "V2", entry: e }), "TRIGGERED", "", X); ok(last().ntf === true, "TRIGGERED SM-2 (άλλο υποθετικό trade) → ειδοποίηση, χωρίς family dedup");
  G._alert(mk({ id: "SM-1-X-S-9", ver: "SM-1", rad: "V1" }), "ARMED", "", X); ok(last().ntf === false && /V1/.test(last().sup), "Radar V1 → αθόρυβα (σύγκριση)");
  G._alert(mk({ id: "SM-1-X-S-old", ver: "SM-1", entry: e }), "COMPLETED", "", X); ok(last().ntf === true, "παλιό setup (πριν τη V2) με trade → το αποτέλεσμα ειδοποιείται");
  const n = G.SM.alerts.length; G._alert(mk({ id: "SM-1-X-S-R2-1", ver: "SM-1", rad: "V2" }), "ARMED", "", X); ok(G.SM.alerts.length === n, "ίδιο setup+κατάσταση εντός 30′ → δεν καταγράφεται ξανά");
  G.NTF.on = G.NTF.on.concat("APPROACHING"); G._alert(mk({ id: "SM-1-X-S-R2-7", ver: "SM-1", rad: "V2", lvl: 3800 }), "APPROACHING", "", X); ok(last().ntf === true, "ο χρήστης πρόσθεσε APPROACHING → ειδοποίηση");
};

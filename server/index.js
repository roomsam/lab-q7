// TG Intel backend — μία κεντρική μηχανή για όλες τις αγορές, 24/7.
// Δεν εκτελεί συναλλαγές. Δεν έχει endpoint εγγραφής: το HTTP είναι μόνο ανάγνωση (health/state).
"use strict";
const http = require("http"), os = require("os"), fs = require("fs"), path = require("path");
const { open } = require("./store.js"), { attach } = require("./funding.js"), backup = require("./backup.js"), notify = require("./notify.js");
const DATA = process.env.DATA_DIR || "/var/lib/tgintel", PORT = +(process.env.PORT || 8787), HOST = process.env.HOST || "127.0.0.1";
const ORIGINS = (process.env.CORS_ORIGINS || "https://roomsam.github.io").split(",");
fs.mkdirSync(DATA, { recursive: true });
const store = open(process.env.DB_FILE || path.join(DATA, "tgintel.db"));
const T0 = Date.now(), LOG = [];
const log = (lvl, m) => { const line = `${new Date().toISOString()} ${lvl} ${m}`; LOG.push(line); if (LOG.length > 300) LOG.shift(); (lvl === "error" ? console.error : console.log)(line) };
const ENGINES = { "crypto-intel": require("./engines/crypto-intel.js") };
const PROVIDERS = { "binance-futures": require("./providers/binance-futures.js") };
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "markets.json"), "utf8"));
const M = {};   // id → { market, eng, prov, lastTick, err }
const RETRY = [];

async function start() {
  for (const mk of cfg.markets.filter(m => m.enabled)) {
    const E = ENGINES[mk.engine], P = PROVIDERS[mk.provider];
    if (!E || !P) { log("warn", `${mk.id}: δεν υπάρχει engine/provider (${mk.engine}/${mk.provider}) — παραλείπεται`); continue }
    try { M[mk.id] = { market: mk, eng: await E.create(mk, store, log), prov: P, lastTick: 0, err: null }; log("info", `${mk.id}: ξεκίνησε (${mk.engine} · ${mk.provider})`) }
    catch (e) { log("error", `${mk.id}: ${e.message}`) }
  }
  for (const id in M) loop(id);
  setInterval(() => { for (const [id, a] of RETRY.splice(0)) alert(id, a) }, 20e3);
  setInterval(persist, 10e3); setInterval(fundingJob, 5 * 6e4); setTimeout(fundingJob, 30e3);
  setInterval(backupJob, 30 * 6e4); setTimeout(backupJob, 10 * 6e4);
  server.listen(PORT, HOST, () => log("info", `HTTP ${HOST}:${PORT}`));
}
async function loop(id) {
  const m = M[id];
  for (;;) {
    const t = Date.now();
    try { const r = await m.eng.tick(); if (r.ok) { m.lastTick = Date.now(); m.err = null; for (const a of r.fresh) await alert(id, a) } }
    catch (e) { m.err = e.message; log("error", `${id} tick: ${e.message}`) }
    await new Promise(z => setTimeout(z, Math.max(200, 1000 - (Date.now() - t))));
  }
}
async function alert(id, a) {
  const key = id + "|" + a.key + "|" + a.t; if (store.wasSent(key)) return;
  const su = M[id].eng.G.SM.list.find(x => a.key.startsWith(x.id + "|"));
  try { const r = await notify.discord(notify.text(id, a, su)); store.markSent(key); store.event(id, "alert", { a, sent: !!r.ok }); if (su && su.lat && !su.lat.alertSrv) su.lat.alertSrv = Date.now() }
  catch (e) { log("error", `alert ${id}: ${e.message}`); if ((a._try = (a._try || 0) + 1) < 6 && Date.now() - a.t < 15 * 6e4) RETRY.push([id, a]) }   // ξαναδοκιμή, όχι απώλεια
}
function persist() { for (const id in M) { const G = M[id].eng.G; for (const s of G.SM.list) store.saveSetup(s); for (const s of G.SM.arch.slice(-50)) store.saveSetup({ ...s, archived: true }) } store.meta.set("lastPersist", Date.now()) }
// funding: όταν ένα trade (ACTIVE ή κλειστό) περιέχει ώρα πληρωμής, καταγράφεται το ΠΡΑΓΜΑΤΙΚΟ funding (από το ιστορικό της Binance)
async function fundingJob() {
  for (const id in M) {
    const m = M[id], G = m.eng.G, st = m.eng.ctx.localStorage; let ch = false;
    const pre = JSON.parse(st.getItem("tg.rt.setups") || "[]").filter(x => x.entry); if (!pre.length) continue;
    try {
      const hist = await m.prov.fundingHistory(id, Math.min(...pre.map(x => x.entry.t)));
      // διαβάζεται ΞΑΝΑ μετά το await, ώστε να μη χαθεί αλλαγή της μηχανής που έγινε στο μεταξύ
      const L = JSON.parse(st.getItem("tg.rt.setups") || "[]");
      ch = attach(L, hist, (su, f, R) => store.funding(id, f.t, f.rate, su.id, R)) > 0;
      if (ch) { st.setItem("tg.rt.setups", JSON.stringify(L)); G.SM.list = L; log("info", `${id}: καταγράφηκε funding`) }
    } catch (e) { log("warn", `${id} funding: ${e.message}`) }
  }
}
async function backupJob() {
  const day = new Date().toISOString().slice(0, 10); if (store.meta.get("backupDay") === day) return;   // μία φορά τη μέρα (+ ένα ~10′ μετά την πρώτη εκκίνηση της ημέρας)
  try { const r = await backup.run(store, DATA); if (r.ok) { store.meta.set("backupDay", day); store.meta.set("backupAt", Date.now()); log("info", `backup ${r.file} ${r.bytes}B`) } else log("warn", "backup: " + r.skipped) }
  catch (e) { store.meta.set("backupErr", e.message); log("error", "backup: " + e.message) }
}
function health() {
  const mk = Object.values(M).map(m => ({ ...m.eng.health(), lastTick: m.lastTick, err: m.err }));
  const stale = mk.filter(x => !x.lastTick || Date.now() - x.lastTick > 60e3 || x.dataAgeMs === null || x.dataAgeMs > 90e3);
  let disk = null; try { const s = fs.statfsSync(DATA); disk = { freeMB: Math.round(s.bavail * s.bsize / 1048576), totalMB: Math.round(s.blocks * s.bsize / 1048576) } } catch (e) { }
  return { ok: mk.length > 0 && stale.length === 0, now: Date.now(), upSec: Math.round((Date.now() - T0) / 1e3), markets: mk, stale: stale.map(x => x.sym),
    sys: { load: os.loadavg().map(x => +x.toFixed(2)), memFreeMB: Math.round(os.freemem() / 1048576), memTotalMB: Math.round(os.totalmem() / 1048576), rssMB: Math.round(process.memoryUsage().rss / 1048576), disk },
    db: { lastWrite: store.lastWrite(), counts: store.counts() }, backup: { day: store.meta.get("backupDay"), at: +store.meta.get("backupAt") || null, err: store.meta.get("backupErr") },
    discord: !!process.env.DISCORD_WEBHOOK_INTEL, version: process.env.APP_REV || "dev" };
}
const server = http.createServer((req, res) => {
  const o = req.headers.origin; if (o && ORIGINS.includes(o)) { res.setHeader("access-control-allow-origin", o); res.setHeader("vary", "origin") }
  res.setHeader("cache-control", "no-store"); res.setHeader("content-type", "application/json; charset=utf-8");
  if (req.method !== "GET") { res.writeHead(405); return res.end('{"err":"μόνο ανάγνωση"}') }
  const u = new URL(req.url, "http://x");
  try {
    if (u.pathname === "/health") { const h = health(); res.writeHead(h.ok ? 200 : 503); return res.end(JSON.stringify(h)) }
    if (u.pathname === "/state") { const m = M[u.searchParams.get("sym")]; if (!m) { res.writeHead(404); return res.end('{"err":"άγνωστη αγορά"}') } return res.end(JSON.stringify({ ...m.eng.state(), now: Date.now(), lastTick: m.lastTick })) }
    if (u.pathname === "/markets") return res.end(JSON.stringify(cfg.markets.map(m => ({ id: m.id, enabled: m.enabled && !!M[m.id], provider: m.provider, engine: m.engine, note: m.rules.note || "" }))));
    res.writeHead(404); res.end('{"err":"not found"}');
  } catch (e) { res.writeHead(500); res.end(JSON.stringify({ err: e.message })) }
});
process.on("SIGTERM", () => { log("info", "τερματισμός"); persist(); process.exit(0) });
process.on("unhandledRejection", e => log("error", "unhandled: " + (e && e.message)));
start();
module.exports = { health, M, store };

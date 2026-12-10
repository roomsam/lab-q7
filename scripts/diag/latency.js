// Καταγραφή πραγματικών χρόνων/τιμών μετά από κάθε κλείσιμο 4ωρου (forward data για latency).
// Δεν στέλνει τίποτα στο Discord και δεν αγγίζει την εφαρμογή. Γράφει CSV στο branch latency-log.
// prices: close_utc, sym, offset_s, planned_ms, recv_ms, exch_ms, bid, ask, close4h
// signals: close_utc, model, sym, side(LONG/SHORT), entry_shown, step_started_utc (δημιουργία), step_completed_utc (αποστολή), signals_run_started_utc, signals_run_created_utc, logger_job_started_utc
const API = process.env.BINANCE_BASE || "https://www.binance.com";
const GH = "https://api.github.com/repos/" + process.env.GITHUB_REPOSITORY, TOK = process.env.GH_TOKEN;
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
const OFF = [10, 30, 60, 180, 300, 600], H4 = 144e5, RUN_MS = +(process.env.RUN_MIN || 330) * 6e4, T0 = Date.now();
const { execFileSync } = require("child_process"), JOB0 = new Date().toISOString();
const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
const gh = (p, o = {}) => fetch(GH + p, { ...o, headers: { authorization: "Bearer " + TOK, accept: "application/vnd.github+json", ...(o.headers || {}) } });
async function book() { const r = await fetch(API + "/fapi/v1/ticker/bookTicker"); const recv = Date.now(); if (!r.ok) throw new Error("book " + r.status); const j = await r.json(); const m = {}; for (const x of j) if (SYMS.includes(x.symbol)) m[x.symbol] = x; return { recv, m } }
async function close4h(s, close) { try { const r = await fetch(`${API}/fapi/v1/klines?symbol=${s}&interval=4h&startTime=${close - H4}&limit=1`); const j = await r.json(); return j[0] && j[0][0] === close - H4 ? j[0][4] : "" } catch { return "" } }
async function signalsRun(close) {
  try {
    const runs = (await (await gh("/actions/workflows/signals.yml/runs?per_page=6")).json()).workflow_runs || [];
    for (const run of runs) { const jobs = (await (await gh(`/actions/runs/${run.id}/jobs`)).json()).jobs || [];
      for (const j of jobs) for (const st of j.steps || []) if (/Discord/.test(st.name) && st.completed_at) { const c = Date.parse(st.completed_at); if (c >= close && c <= close + 20 * 6e4) return { s0: st.started_at || "", s1: st.completed_at, r0: run.run_started_at || "", rc: run.created_at || "" } } }
  } catch {}
  return { s0: "", s1: "", r0: "", rc: "" };
}
function dryRecompute() {
  // Ξανατρέχει ΤΟ ΙΔΙΟ notify/signals.js σε DRY (χωρίς Discord, χωρίς state) για να γραφτούν πλευρές/σύμβολα των σημάτων.
  try { return execFileSync("node", ["notify/signals.js"], { env: { ...process.env, DRY_RUN: "1", FORCE: "1", STATE_FILE: "/tmp/lat-sig.json", DISCORD_WEBHOOK: "" }, encoding: "utf8", timeout: 600e3 }) } catch (e) { return String(e.stdout || "") }
}
const num = t => t.replace(/\./g, "").replace(",", ".");
function parseSignals(out) {
  const R = []; let model = "";
  for (const ln of out.split("\n")) {
    const h = ln.match(/\*\*(4H[^·*]*?)\s*·/); if (h) model = h[1].trim();
    if (/4H v3/.test(ln)) model = "4H v3";
    let m = ln.match(/(ΑΓΟΡΑ|ΠΩΛΗΣΗ) ([A-Z0-9]+)\*\*.*?είσοδος ([0-9.,]+)/); if (m) { R.push([model, m[2], m[1] === "ΑΓΟΡΑ" ? "LONG" : "SHORT", num(m[3])]); continue }
    m = ln.match(/^([A-Z0-9]{2,6})\s+([↑↓])\s+\S+\s+([0-9.,]+)/); if (m) R.push([model, m[1], m[2] === "↑" ? "LONG" : "SHORT", num(m[3])]);
  }
  return R;
}
async function append(rows, close, kind, header) {
  if (!rows.length) return;
  const f = `latency/${kind}-${new Date(close).toISOString().slice(0, 7)}.csv`;
  for (let a = 0; a < 4; a++) {
    const g = await gh(`/contents/${f}?ref=latency-log`); let sha, old = header + "\n";
    if (g.ok) { const j = await g.json(); sha = j.sha; old = Buffer.from(j.content, "base64").toString() }
    const body = { message: "latency " + new Date(close).toISOString(), branch: "latency-log", content: Buffer.from(old + rows.join("\n") + "\n").toString("base64"), ...(sha ? { sha } : {}) };
    const p = await gh(`/contents/${f}`, { method: "PUT", body: JSON.stringify(body) }); if (p.ok) return console.log("saved", f, rows.length);
    await sleep(3000);
  }
  console.log("ΑΠΟΤΥΧΙΑ αποθήκευσης");
}
(async () => {
  while (true) {
    const close = Math.ceil(Date.now() / H4) * H4;
    if (close + 660e3 - T0 > RUN_MS) break;
    console.log("επόμενο κλείσιμο", new Date(close).toISOString()); const snaps = [];
    for (const o of OFF) { await sleep(close + o * 1e3 - Date.now()); try { snaps.push([o, await book()]) } catch (e) { console.log(o, e.message) } }
    const cl = {}; for (const s of SYMS) cl[s] = await close4h(s, close);
    const rows = [];
    for (const [o, b] of snaps) for (const s of SYMS) { const x = b.m[s]; if (x) rows.push([new Date(close).toISOString(), s, o, close + o * 1e3, b.recv, x.time || "", x.bidPrice, x.askPrice, cl[s]].join(",")) }
    await append(rows, close, "prices", "close_utc,sym,offset_s,planned_ms,recv_ms,exch_ms,bid,ask,close4h");
    const sr = await signalsRun(close), sig = parseSignals(dryRecompute());
    await append(sig.map(x => [new Date(close).toISOString(), ...x, sr.s0, sr.s1, sr.r0, sr.rc, JOB0].join(",")), close, "signals", "close_utc,model,sym,side,entry_shown,step_started_utc,step_completed_utc,signals_run_started_utc,signals_run_created_utc,logger_job_started_utc");
    console.log("σήματα", sig.length, "αποστολή", sr.s1);
  }
})();

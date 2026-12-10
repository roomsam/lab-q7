// Δοκιμές backend: node server/test/run.js [--live]
// 1) backup → restore (ψεύτικο GitHub API τοπικά) με ίδιους αριθμούς εγγραφών
// 2) funding: σωστό πρόσημο/μέγεθος, μόνο μέσα στο παράθυρο του trade, όχι διπλό
// 3) (--live) πραγματική ροή Binance: 4 αγορές ζωντανές, ειδοποιήσεις σε ψεύτικο Discord, επανεκκίνηση χωρίς διπλές ειδοποιήσεις/απώλεια setups
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn, execFileSync } = require("child_process");
const SRV = path.join(__dirname, ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "tgtest-"));
let fail = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++ };
const sleep = ms => new Promise(z => setTimeout(z, ms));
const listen = h => new Promise(z => { const s = http.createServer(h); s.listen(0, "127.0.0.1", () => z(s)) });
const body = req => new Promise(z => { let b = ""; req.on("data", d => b += d); req.on("end", () => z(b)) });

async function testBackup() {
  const files = {};   // ψεύτικο GitHub contents API
  const gh = await listen(async (req, res) => {
    const m = req.url.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/); if (!m || req.headers.authorization !== "Bearer TEST") { res.writeHead(401); return res.end() }
    const f = m[2];
    if (req.method === "GET") { if (!files[f]) { res.writeHead(404); return res.end() } if (/raw/.test(req.headers.accept)) { res.writeHead(200); return res.end(Buffer.from(files[f].content, "base64")) } res.writeHead(200); return res.end(JSON.stringify({ sha: files[f].sha })) }
    if (req.method === "PUT") { const j = JSON.parse(await body(req)); if (files[f] && j.sha !== files[f].sha) { res.writeHead(409); return res.end() } files[f] = { content: j.content, sha: "s" + Math.random() }; res.writeHead(200); return res.end("{}") }
  });
  const env = { GITHUB_API: `http://127.0.0.1:${gh.address().port}`, BACKUP_REPO: "me/tg-backup", BACKUP_TOKEN: "TEST" };
  Object.assign(process.env, env);
  const { open } = require("../store.js"), backup = require("../backup.js");
  const dbf = path.join(TMP, "a.db"), s = open(dbf);
  for (let i = 0; i < 300; i++) s.saveSetup({ id: "S" + i, created: 1000 + i, sym: "BTCUSDT", st: "ARMED", env: "prod" });
  for (let i = 0; i < 120; i++) s.event("BTCUSDT", "alert", { i }); s.markSent("k1"); s.funding("BTCUSDT", 1, 0.0001, "S1", -0.02);
  s.storage("m:BTCUSDT").setItem("tg.rt.setups", JSON.stringify([{ id: "x", st: "ACTIVE" }]));
  const r1 = await backup.run(s, TMP); ok(r1.ok && r1.bytes > 0, `backup ανέβηκε (${r1.file}, ${r1.bytes} bytes)`);
  const r2 = await backup.run(s, TMP); ok(r2.ok, "δεύτερο backup ίδιας μέρας αντικαθιστά σωστά (sha)");
  const before = s.counts();
  // επαναφορά σε ΥΠΑΡΧΟΝ αρχείο: το παλιό πρέπει να κρατηθεί, όχι να σβηστεί
  const dbr = path.join(TMP, "restored.db"); fs.writeFileSync(dbr, "παλιό");
  const out = await new Promise((z, j) => require("child_process").execFile(process.execPath, [path.join(SRV, "restore.js")], { env: { ...process.env, ...env, DB_FILE: dbr } }, (e, so, se) => e ? j(new Error(se || e.message)) : z(so)));   // async: το ψεύτικο API τρέχει στην ίδια διεργασία
  const { open: open2 } = require("../store.js"), s2 = open2(dbr), after = s2.counts();
  ok(JSON.stringify(before) === JSON.stringify(after), `επαναφορά: ίδιοι αριθμοί ${JSON.stringify(after)}`);
  ok(s2.storage("m:BTCUSDT").getItem("tg.rt.setups") === JSON.stringify([{ id: "x", st: "ACTIVE" }]), "επαναφορά: η κατάσταση της μηχανής ίδια");
  ok(fs.readdirSync(TMP).some(f => f.startsWith("restored.db.before-restore-")) && /κράτησα/.test(out), "το προηγούμενο αρχείο κρατήθηκε (.before-restore)");
  gh.close();
}

function testFunding() {
  const { attach } = require("../funding.js"), H = 8 * 36e5, t0 = Date.UTC(2026, 11, 10, 7, 0);
  const L = [
    { id: "L1", dir: 1, st: "ACTIVE", entry: { t: t0, px: 100, risk: 1 }, hist: [] },                                     // LONG ανοιχτό πάνω από 08:00
    { id: "S1", dir: -1, st: "COMPLETED", entry: { t: t0, px: 100, risk: 0.5 }, hist: [{ t: t0 + 30 * 6e4 }] },           // SHORT έκλεισε 07:30 → δεν περνά funding
    { id: "S2", dir: -1, st: "COMPLETED", entry: { t: t0, px: 100, risk: 0.5 }, hist: [{ t: t0 + 2 * 36e5 }] },           // SHORT έκλεισε 09:00 → εισπράττει 08:00
    { id: "N", dir: 1, st: "ARMED", hist: [] }];                                                                             // χωρίς είσοδο → τίποτα
  const hist = [{ t: t0 - H + 36e5, rate: 0.0001 }, { t: t0 + 36e5, rate: 0.0001 }];
  const n = attach(L, hist), n2 = attach(L, hist);
  ok(n === 2 && n2 === 0, `funding: 2 εγγραφές, καμία διπλή σε δεύτερο πέρασμα (${n}, ${n2})`);
  ok(Math.abs(L[0].fund[0].R + 0.01) < 1e-12, `LONG πληρώνει: ${L[0].fund[0].R.toFixed(4)}R (−0.0001·100/1)`);
  ok(!L[1].fund, "SHORT που έκλεισε πριν την πληρωμή: χωρίς funding");
  ok(Math.abs(L[2].fund[0].R - 0.02) < 1e-12, `SHORT εισπράττει: +${L[2].fund[0].R.toFixed(4)}R`);
  ok(!L[3].fund, "setup χωρίς είσοδο: χωρίς funding");
}

async function runServer(dir, port, hookPort, secs) {
  const env = { ...process.env, DATA_DIR: dir, PORT: String(port), DISCORD_WEBHOOK_INTEL: `http://127.0.0.1:${hookPort}/hook`, NODE_USE_ENV_PROXY: "1", NODE_EXTRA_CA_CERTS: "/root/.ccr/ca-bundle.crt", BINANCE_REST_HOST: "www.binance.com", BINANCE_FAPI: "https://www.binance.com" };
  delete env.BACKUP_REPO; delete env.BACKUP_TOKEN;
  const p = spawn(process.execPath, ["--no-warnings", path.join(SRV, "index.js")], { env, stdio: ["ignore", "pipe", "pipe"] }); let log = ""; p.stdout.on("data", d => log += d); p.stderr.on("data", d => log += d);
  await sleep(secs * 1000);
  const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json(), st = await (await fetch(`http://127.0.0.1:${port}/state?sym=BTCUSDT`)).json();
  p.kill("SIGTERM"); await new Promise(z => p.on("exit", z)); return { h, st, log };
}
async function testLive() {
  const posts = []; let first = true;
  const hook = await listen(async (req, res) => { const b = JSON.parse(await body(req)); if (first) { first = false; res.writeHead(429); return res.end('{"retry_after":0.5}') } posts.push(b.content); res.writeHead(204); res.end() });
  const dir = path.join(TMP, "live"), hp = hook.address().port;
  const A = await runServer(dir, 18901, hp, 70);
  ok(A.h.ok && A.h.markets.length === 4 && A.h.markets.every(m => m.wsOpen && m.dataAgeMs < 5000), `ζωντανά 4 αγορές: ${A.h.markets.map(m => m.sym.replace("USDT", "") + " " + m.dataAgeMs + "ms").join(", ")}`);
  ok(A.st.setups.every(x => x.env === "prod"), `setups στον server = prod (${A.st.setups.length})`);
  const n1 = posts.length; ok(n1 > 0, `ειδοποιήσεις έφτασαν στο Discord (ψεύτικο): ${n1}, και το 429 χειρίστηκε`);
  ok(posts.every(p => p.length <= 1900 && /όχι επενδυτική συμβουλή/.test(p)), "μήκος < 2000 και αποποίηση σε κάθε μήνυμα");
  const ids1 = new Set(A.st.setups.map(x => x.id + x.created));
  const B = await runServer(dir, 18902, hp, 45);
  const dup = posts.slice(n1).filter(p => posts.slice(0, n1).includes(p));
  ok(dup.length === 0, `επανεκκίνηση: καμία διπλή ειδοποίηση (νέες: ${posts.length - n1}, διπλές: ${dup.length})`);
  const ids2 = new Set(B.st.setups.concat(B.st.records || []).map(x => x.id + x.created)), lost = [...ids1].filter(k => !ids2.has(k) && !B.st.records.some(r => r.id + r.created === k));
  ok(lost.length === 0 || B.h.db.counts.setups >= ids1.size, `επανεκκίνηση: setups διατηρήθηκαν (πριν ${ids1.size}, βάση ${B.h.db.counts.setups})`);
  ok(B.h.sys && B.h.sys.disk && B.h.sys.rssMB > 0, `health: RAM ${B.h.sys.rssMB}MB, load ${B.h.sys.load[0]}, δίσκος ελεύθερος ${B.h.sys.disk.freeMB}MB`);
  hook.close();
}
(async () => {
  await testBackup(); testFunding(); require("./ntf.test.js")(ok); if (process.argv.includes("--live")) await testLive();
  console.log(fail ? `\n${fail} αποτυχίες` : "\nΟΛΑ ΠΕΡΑΣΑΝ"); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });

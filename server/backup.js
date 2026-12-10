// Αντίγραφα εκτός server: συμπιεσμένο αντίγραφο SQLite σε ΙΔΙΩΤΙΚΟ GitHub repo (δωρεάν), μέσω token με δικαίωμα μόνο σε εκείνο το repo.
// Επαναφορά: restore.js κατεβάζει το πιο πρόσφατο (ή συγκεκριμένη μέρα) και το επαναφέρει. Δοκιμάζεται στο test/backup.test.js.
"use strict";
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const API = process.env.GITHUB_API || "https://api.github.com";
function cfg() { const repo = process.env.BACKUP_REPO, tok = process.env.BACKUP_TOKEN; if (!repo || !tok) return null; return { repo, tok, dir: process.env.BACKUP_DIR || "backups" } }
const H = c => ({ authorization: "Bearer " + c.tok, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "tg-intel" });
async function put(c, file, buf, msg) {
  const url = `${API}/repos/${c.repo}/contents/${c.dir}/${file}`; let sha;
  const g = await fetch(url, { headers: H(c) }); if (g.ok) sha = (await g.json()).sha;
  const r = await fetch(url, { method: "PUT", headers: H(c), body: JSON.stringify({ message: msg, content: buf.toString("base64"), ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw new Error("backup PUT " + r.status + " " + (await r.text()).slice(0, 120));
}
async function run(store, workdir) {
  const c = cfg(); if (!c) return { skipped: "χωρίς BACKUP_REPO/BACKUP_TOKEN" };
  const tmp = path.join(workdir, "backup-tmp.db"); try { fs.unlinkSync(tmp) } catch (e) { }
  store.backupTo(tmp);
  const gz = zlib.gzipSync(fs.readFileSync(tmp), { level: 9 }); fs.unlinkSync(tmp);
  const day = new Date().toISOString().slice(0, 10), counts = store.counts();
  await put(c, `tgintel-${day}.db.gz`, gz, `backup ${day} ${JSON.stringify(counts)}`);
  await put(c, "LATEST.json", Buffer.from(JSON.stringify({ file: `tgintel-${day}.db.gz`, at: new Date().toISOString(), bytes: gz.length, counts })), "latest");
  return { ok: true, file: `tgintel-${day}.db.gz`, bytes: gz.length, counts };
}
async function fetchBackup(which) {
  const c = cfg(); if (!c) throw new Error("χωρίς BACKUP_REPO/BACKUP_TOKEN");
  const get = async f => { const r = await fetch(`${API}/repos/${c.repo}/contents/${c.dir}/${f}`, { headers: { ...H(c), accept: "application/vnd.github.raw+json" } }); if (!r.ok) throw new Error("GET " + f + " " + r.status); return Buffer.from(await r.arrayBuffer()) };
  const file = which || JSON.parse((await get("LATEST.json")).toString()).file;
  return { file, db: zlib.gunzipSync(await get(file)) };
}
module.exports = { run, fetchBackup };

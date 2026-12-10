// Μόνιμη αποθήκευση (SQLite, ενσωματωμένο στο Node 22 — χωρίς εξωτερικά πακέτα). WAL για ασφάλεια σε διακοπή ρεύματος.
"use strict";
const { DatabaseSync } = require("node:sqlite");
function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS kv (ns TEXT, key TEXT, val TEXT, upd INTEGER, PRIMARY KEY(ns,key));
    CREATE TABLE IF NOT EXISTS setups (id TEXT, created INTEGER, sym TEXT, ver TEXT, st TEXT, env TEXT, json TEXT, upd INTEGER, PRIMARY KEY(id,created));
    CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, sym TEXT, kind TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS sent (key TEXT PRIMARY KEY, ts INTEGER);
    CREATE TABLE IF NOT EXISTS funding (sym TEXT, ts INTEGER, rate REAL, setup TEXT, r REAL, PRIMARY KEY(sym,ts,setup));
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, val TEXT);`);
  const q = {
    kvGet: db.prepare("SELECT val FROM kv WHERE ns=? AND key=?"), kvSet: db.prepare("INSERT INTO kv(ns,key,val,upd) VALUES(?,?,?,?) ON CONFLICT(ns,key) DO UPDATE SET val=excluded.val, upd=excluded.upd"),
    kvDel: db.prepare("DELETE FROM kv WHERE ns=? AND key=?"),
    setup: db.prepare("INSERT INTO setups(id,created,sym,ver,st,env,json,upd) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id,created) DO UPDATE SET st=excluded.st, json=excluded.json, upd=excluded.upd"),
    ev: db.prepare("INSERT INTO events(ts,sym,kind,data) VALUES(?,?,?,?)"),
    sentGet: db.prepare("SELECT ts FROM sent WHERE key=?"), sentSet: db.prepare("INSERT OR REPLACE INTO sent(key,ts) VALUES(?,?)"),
    fund: db.prepare("INSERT OR IGNORE INTO funding(sym,ts,rate,setup,r) VALUES(?,?,?,?,?)"),
    metaGet: db.prepare("SELECT val FROM meta WHERE key=?"), metaSet: db.prepare("INSERT OR REPLACE INTO meta(key,val) VALUES(?,?)"),
  };
  let lastWrite = 0; const w = f => (...a) => { const r = f(...a); lastWrite = Date.now(); return r };
  return {
    db, lastWrite: () => lastWrite,
    // localStorage συμβατό με τον κώδικα της εφαρμογής (ένα namespace ανά αγορά) — ίδια λογική, μόνιμη αποθήκευση
    storage(ns) { return { getItem: k => { const r = q.kvGet.get(ns, k); return r ? r.val : null }, setItem: w((k, v) => q.kvSet.run(ns, k, String(v), Date.now())), removeItem: w(k => q.kvDel.run(ns, k)) } },
    saveSetup: w(s => q.setup.run(s.id, s.created, s.sym, s.ver || "SM-1", s.st || "", s.env || "", JSON.stringify(s), Date.now())),
    event: w((sym, kind, data) => q.ev.run(Date.now(), sym, kind, JSON.stringify(data))),
    wasSent: k => !!q.sentGet.get(k), markSent: w(k => q.sentSet.run(k, Date.now())),
    funding: w((sym, ts, rate, setup, r) => q.fund.run(sym, ts, rate, setup, r)),
    meta: { get: k => { const r = q.metaGet.get(k); return r ? r.val : null }, set: (k, v) => q.metaSet.run(k, String(v)) },
    counts() { const c = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; return { setups: c("setups"), events: c("events"), sent: c("sent"), funding: c("funding"), kv: c("kv") } },
    backupTo(file) { db.exec(`VACUUM INTO '${file.replace(/'/g, "")}'`) },
  };
}
module.exports = { open };

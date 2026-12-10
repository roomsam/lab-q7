// Επαναφορά βάσης από το αντίγραφο εκτός server.
// Χρήση (στον server): sudo systemctl stop tgintel && sudo -u tgintel node /opt/tgintel/server/restore.js [tgintel-YYYY-MM-DD.db.gz] && sudo systemctl start tgintel
// Κρατά το τρέχον αρχείο ως .before-restore (δεν σβήνεται τίποτα).
"use strict";
const fs = require("fs"), path = require("path");
const { fetchBackup } = require("./backup.js");
(async () => {
  const DB = process.env.DB_FILE || "/var/lib/tgintel/tgintel.db";
  const { file, db } = await fetchBackup(process.argv[2]);
  if (fs.existsSync(DB)) { const keep = DB + ".before-restore-" + Date.now(); fs.renameSync(DB, keep); for (const x of ["-wal", "-shm"]) try { fs.renameSync(DB + x, keep + x) } catch (e) { } console.log("κράτησα το τρέχον ως", keep) }
  fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, db);
  const { open } = require("./store.js"); const s = open(DB); console.log("επαναφορά από", file, "→", DB, JSON.stringify(s.counts()));
})().catch(e => { console.error("ΑΠΟΤΥΧΙΑ:", e.message); process.exit(1) });

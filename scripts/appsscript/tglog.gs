/**
 * TG Πρόβλεψη · καταγραφή στο ιδιωτικό Sheet (Apps Script, δεμένο στο Sheet «TG Πρόβλεψη · Αρχείο συμβάντων»).
 * Το καλεί το notify/tglog.js από το GitHub (TG_LOG_URL + TG_LOG_TOKEN).
 *
 * Κανόνες ασφάλειας δεδομένων:
 *  - ΠΟΤΕ δεν σβήνει γραμμές και ΠΟΤΕ δεν γράφει κενό πάνω σε κελί που έχει τιμή.
 *  - Νέα γραμμή = προσθήκη στο τέλος. Υπάρχουσα (ίδιο key/ms) = συμπληρώνονται μόνο τα πεδία που στάλθηκαν.
 *  - Το token ζει μόνο στις Script Properties (και στο GitHub Secret). Δεν γράφεται πουθενά αλλού.
 *
 * Εγκατάσταση (μία φορά): 1) setup()  2) Deploy → Web app  3) installWatchdog()
 */

const KEY_FIELD = { "Συμβάντα": "key", "Στιγμιότυπα": "ms", "Σύνοψη": "ms" };
const STALE_MIN = 30;          // αν δεν γραφτεί τίποτα για 30′ → ειδοποίηση
const ALERT_EVERY_H = 3;       // το πολύ μία ειδοποίηση ανά 3 ώρες

/** 1. Τρέξ' το μία φορά: φτιάχνει τυχαίο token και το δείχνει ΜΟΝΟ σε σένα (Execution log). */
function setup() {
  const P = PropertiesService.getScriptProperties();
  if (!P.getProperty("TOKEN")) P.setProperty("TOKEN", Utilities.getUuid() + Utilities.getUuid().slice(0, 8));
  Logger.log("Αντέγραψε αυτό στο GitHub Secret TG_LOG_TOKEN:\n" + P.getProperty("TOKEN"));
}

/** 3. Τρέξ' το μία φορά μετά το Deploy: έλεγχος ζωής κάθε 15′ με email αν σταματήσει η καταγραφή. */
function installWatchdog() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "watchdog").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("watchdog").timeBased().everyMinutes(15).create();
  PropertiesService.getScriptProperties().setProperty("LAST_WRITE", String(Date.now()));
  Logger.log("Watchdog ενεργό (κάθε 15′).");
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out({ ok: false, err: "bad json" }); }
  const P = PropertiesService.getScriptProperties();
  if (!b || !b.token || b.token !== P.getProperty("TOKEN")) return out({ ok: false, err: "unauthorized" });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return out({ ok: false, err: "busy" });
  try {
    if (b.op === "upsert") { const n = upsert(b.sheet, b.rows || []); P.setProperty("LAST_WRITE", String(Date.now())); return out({ ok: true, n: n }); }
    if (b.op === "pending") return out({ ok: true, rows: pending(b.horizons || [30, 60, 120, 240]) });
    if (b.op === "ping") { P.setProperty("LAST_PING", String(Date.now())); return out({ ok: true, at: new Date().toISOString() }); }
    return out({ ok: false, err: "unknown op" });
  } catch (x) {
    return out({ ok: false, err: String(x && x.message || x) });
  } finally { lock.releaseLock(); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error("δεν υπάρχει καρτέλα " + name);
  return sh;
}

function headers_(sh) {
  const lc = Math.max(1, sh.getLastColumn());
  return sh.getRange(1, 1, 1, lc).getValues()[0].map(String);
}

function upsert(name, rows) {
  if (!KEY_FIELD[name]) throw new Error("καρτέλα εκτός λίστας: " + name);
  if (!rows.length) return 0;
  const sh = sheet_(name), kf = KEY_FIELD[name];
  let H = headers_(sh);
  // νέες στήλες προστίθενται στο τέλος (δεν μετακινείται καμία υπάρχουσα)
  const need = [];
  rows.forEach(r => Object.keys(r).forEach(k => { if (H.indexOf(k) < 0 && need.indexOf(k) < 0) need.push(k); }));
  if (H.indexOf("ενημέρωση") < 0 && need.indexOf("ενημέρωση") < 0) need.push("ενημέρωση");
  if (need.length) {
    if (sh.getMaxColumns() < H.length + need.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length + need.length - sh.getMaxColumns());
    sh.getRange(1, H.length + 1, 1, need.length).setValues([need]);
    H = H.concat(need);
  }
  const ki = H.indexOf(kf), ui = H.indexOf("ενημέρωση");
  const last = sh.getLastRow();
  const keys = last > 1 ? sh.getRange(2, ki + 1, last - 1, 1).getValues().map(x => String(x[0])) : [];
  const idx = {}; keys.forEach((k, i) => { if (k !== "") idx[k] = i + 2; });
  const now = new Date();
  const appends = [];
  rows.forEach(r => {
    const k = String(r[kf]);
    if (idx[k]) {
      const rowN = idx[k];
      const cur = sh.getRange(rowN, 1, 1, H.length).getValues()[0];
      let changed = false;
      Object.keys(r).forEach(f => {
        const c = H.indexOf(f), v = r[f];
        if (c < 0 || v === "" || v === null || v === undefined) return;     // ποτέ κενό πάνω σε τιμή
        if (String(cur[c]) !== String(v)) { cur[c] = v; changed = true; }
      });
      if (changed) { cur[ui] = now; sh.getRange(rowN, 1, 1, H.length).setValues([cur]); }
    } else {
      const line = H.map(h => (h === "ενημέρωση" ? now : (r[h] === undefined || r[h] === null ? "" : r[h])));
      appends.push(line); idx[k] = -1;
    }
  });
  if (appends.length) sh.getRange(sh.getLastRow() + 1, 1, appends.length, H.length).setValues(appends);
  return rows.length;
}

function pending(horizons) {
  const sh = sheet_("Συμβάντα"), last = sh.getLastRow();
  if (last < 2) return [];
  const H = headers_(sh), V = sh.getRange(2, 1, last - 1, H.length).getValues();
  const c = n => H.indexOf(n);
  const now = Date.now(), res = [];
  V.forEach(v => {
    const ms = Number(v[c("αναφορά_ms")]), p0 = Number(v[c("τιμή_αναφοράς")]);
    if (!(ms > 0) || !(p0 > 0) || now - ms > 3 * 864e5) return;
    const miss = horizons.filter(h => c("τιμή_" + h) >= 0 && v[c("τιμή_" + h)] === "" && now >= ms + h * 6e4 + 6e4);
    const prim = c("κύρια_μέτρηση") >= 0 && v[c("κύρια_μέτρηση")] === "";
    if (miss.length || prim) res.push({ key: String(v[c("key")]), ms: ms, dir: String(v[c("πλευρά")]), p0: p0, miss: miss, prim: prim });
  });
  res.sort((a, b) => a.ms - b.ms);
  return res;
}

/** Τρέχει κάθε 15′: αν δεν έχει γραφτεί τίποτα για STALE_MIN λεπτά, στέλνει email στον ιδιοκτήτη. */
function watchdog() {
  const P = PropertiesService.getScriptProperties();
  const lw = Number(P.getProperty("LAST_WRITE") || 0), la = Number(P.getProperty("LAST_ALERT") || 0), now = Date.now();
  const me = Session.getEffectiveUser().getEmail();
  if (now - lw > STALE_MIN * 6e4) {
    if (now - la > ALERT_EVERY_H * 36e5) {
      MailApp.sendEmail(me, "⚠️ TG Πρόβλεψη: η καταγραφή σταμάτησε",
        "Καμία εγγραφή στο Sheet για " + Math.round((now - lw) / 6e4) + " λεπτά (τελευταία: " + (lw ? new Date(lw).toLocaleString("el-GR", { timeZone: "Europe/Athens" }) : "ποτέ") + ").\n" +
        "Έλεγξε στο GitHub: Actions → load-alerts (τελευταία εκτέλεση, γραμμή «log»).");
      P.setProperty("LAST_ALERT", String(now)); P.setProperty("ALERT_OPEN", "1");
    }
  } else if (P.getProperty("ALERT_OPEN") === "1") {
    MailApp.sendEmail(me, "✅ TG Πρόβλεψη: η καταγραφή ξανάρχισε", "Τελευταία εγγραφή: " + new Date(lw).toLocaleString("el-GR", { timeZone: "Europe/Athens" }));
    P.deleteProperty("ALERT_OPEN");
  }
}

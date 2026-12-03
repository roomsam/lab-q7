// TG Πρόβλεψη · ανάλυση ειδήσεων. Διαβάζει το κανάλι Discord όπου έρχονται τα νέα του Watcher Guru (Follow),
// ρωτάει το Claude (API) τι επηρεάζει κάθε σημαντικό νέο, το διασταυρώνει με την αγορά crypto και το στέλνει στο κανάλι σημάτων.
// Μόνο διαβάζει και γράφει μηνύματα. Κλειδιά μόνο από GitHub Secrets (DISCORD_BOT_TOKEN, ANTHROPIC_API_KEY, DISCORD_WEBHOOK).
const fs = require("fs"), path = require("path");
const TOKEN = process.env.DISCORD_BOT_TOKEN, CH = process.env.NEWS_CHANNEL_ID, AKEY = process.env.ANTHROPIC_API_KEY, HOOK = process.env.DISCORD_WEBHOOK;
const DRY = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true", TEST = +(process.env.TEST_LAST || 0);
const STATE = process.env.STATE_FILE || ".notify/news.json", RUN_MIN = +(process.env.RUN_MIN || 330), EVERY = +(process.env.EVERY_SEC || 75);
const FAST = process.env.MODEL_FAST || "claude-haiku-5-5", DEEP = process.env.MODEL_DEEP || "claude-sonnet-5-5";
const BIN = "https://www.binance.com";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tA = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
let st = {}; try { st = JSON.parse(fs.readFileSync(STATE, "utf8")) } catch (e) { }
const save = () => { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(st)) };

async function discord(u) { for (let a = 0; a < 3; a++) { const r = await fetch("https://discord.com/api/v10" + u, { headers: { authorization: "Bot " + TOKEN, "user-agent": "TGNews (lab-q7, 1)" } }); if (r.status === 429) { await sleep(3000); continue } if (!r.ok) throw new Error("discord " + r.status); return r.json() } return [] }
function textOf(m) { const p = [m.content || ""]; for (const e of m.embeds || []) { if (e.title) p.push(e.title); if (e.description) p.push(e.description); for (const f of e.fields || []) p.push(f.name + ": " + f.value) } return p.join("\n").replace(/\n{3,}/g, "\n\n").trim() }

async function J(u) { try { const r = await fetch(u, { headers: { "user-agent": "tg-news/1" } }); return r.ok ? await r.json() : null } catch (e) { return null } }
async function market() {
  const [k, oi, pr, tp] = await Promise.all([J(`${BIN}/fapi/v1/klines?symbol=BTCUSDT&interval=5m&limit=13`), J(`${BIN}/futures/data/openInterestHist?symbol=BTCUSDT&period=5m&limit=13`), J(`${BIN}/fapi/v1/premiumIndex?symbol=BTCUSDT`), J(`${BIN}/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=5m&limit=1`)]);
  if (!k || k.length < 13) return null; const c = k.map(x => +x[4]), P = c[12], ch = (a, b) => (b / a - 1) * 100;
  const o = oi && oi.length >= 13 ? oi.map(x => +x.sumOpenInterest) : null;
  return { btc: P, btc15: ch(c[9], P), btc60: ch(+k[0][1], P), oi15: o ? ch(o[9], o[12]) : null, oi60: o ? ch(o[0], o[12]) : null, funding: pr ? +pr.lastFundingRate * 100 : null, topLS: tp && tp[0] ? +tp[0].longShortRatio : null };
}

async function claude(model, system, user, max = 700, prefill = "") {
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": AKEY, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model, max_tokens: max, system, messages: prefill ? [{ role: "user", content: user }, { role: "assistant", content: prefill }] : [{ role: "user", content: user }] }) });
  if (!r.ok) throw new Error("claude " + r.status + " " + (await r.text()).slice(0, 200)); const j = await r.json(); if (!(j.content || []).some(x => x.text)) console.log("claude κενό:", model, j.stop_reason); return (prefill + (j.content || []).map(x => x.text || "").join("")).trim();
}

const TRIAGE = `Είσαι φίλτρο ειδήσεων για έναν trader (crypto, χρυσός, forex, δείκτες ΗΠΑ). Απάντησε ΜΟΝΟ με JSON: {"kind":"news|price|other","importance":0-3}.
"price" = απλή αναφορά τιμής ή ρευστοποιήσεων («Bitcoin falls under $X», «$Y longs liquidated»). "news" = πραγματικό γεγονός (πολιτική, κεντρικές τράπεζες, ρυθμιστικά, hack, ETF, εταιρείες, γεωπολιτικά, δηλώσεις που κινούν αγορές). "other" = διαφήμιση, μιμίδιο, ασήμαντο.
importance: 0 ασήμαντο, 1 μικρό/τοπικό, 2 μεσαίο, 3 υψηλό (μπορεί να κινήσει αγορές σε ώρες).
ΠΑΝΤΑ importance 3: οτιδήποτε απειλεί την ασφάλεια ή την εμπιστοσύνη στο bitcoin/crypto — κρυπτογράφηση, κβαντικοί υπολογιστές, κενά ασφαλείας, hack ανταλλακτηρίου ή stablecoin, πτώχευση/πάγωμα αναλήψεων, απαγόρευση από μεγάλη χώρα, depeg stablecoin, προειδοποιήσεις κυβερνήσεων/κεντρικών τραπεζών/μεγάλων εταιρειών τεχνολογίας για τέτοιους κινδύνους. Επίσης 3: αποφάσεις/δηλώσεις Fed-ΕΚΤ-BoJ, δασμοί/κυρώσεις, πόλεμος, ETF εγκρίσεις/απορρίψεις.`;
const DEEPSYS = `Γράφεις σύντομη ανάλυση ειδήσεων για τον Δημήτρη, trader (BTC, ETH, χρυσός XAUUSD, forex, δείκτες ΗΠΑ). Ελληνικά. Κανόνες:
- Ειλικρίνεια: αν το νέο είναι κακό για μια αγορά, γράψ' το καθαρά. Αν είναι ασαφές, γράψε «ασαφές» — μη μαντεύεις. Μη σβήνεις τη γνώμη για να είσαι καλυμμένος.
- Αναφέρεις ΜΟΝΟ τις αγορές που επηρεάζει πραγματικά το νέο (π.χ. USD, JPY, EUR, χρυσός, πετρέλαιο, Nasdaq/S&P, συγκεκριμένη μετοχή, BTC, ETH, συγκεκριμένο coin), η καθεμία με 🟢 καλό / 🔴 κακό / 🟡 ουδέτερο-ασαφές και μισή γραμμή «γιατί».
- Χωρίζεις γεγονός από ερμηνεία. Δεν δίνεις εντολή αγοράς/πώλησης· μιλάς για «πιθανή πίεση / πιθανή στήριξη».
- Χρησιμοποιείς τα δεδομένα αγοράς που σου δίνονται (BTC, OI, funding) μόνο για το crypto και λες τι δείχνουν ΤΩΡΑ (π.χ. «νέα short: τιμή ↓ με OI ↑», «καθάρισμα long: τιμή ↓ με OI ↓»). Για τις άλλες αγορές γράφεις «χωρίς έλεγχο τιμής».
- Ορίζοντας: λεπτά/ώρες/μέρες/μήνες. Πόσο σημαντικό: μικρό/μεσαίο/υψηλό.
- Αν η σημασία από το φίλτρο είναι 3, μην το γράψεις «μικρό»: τουλάχιστον «μεσαίο». Νέα για την ασφάλεια/κρυπτογράφηση του bitcoin (κβαντικοί, «σπασμένα» πρωτόκολλα), hacks, πτωχεύσεις, απαγορεύσεις είναι κίνδυνος ΑΦΗΓΗΜΑΤΟΣ: η αγορά αντιδρά στον φόβο πριν αποδειχθεί οτιδήποτε. Πες το καθαρά («πιθανή πίεση από φόβο») — και αν η αγορά ήδη πέφτει ή οι μεγάλοι είναι φορτωμένοι long, γράψε ότι τέτοια νέα συνήθως επιταχύνουν την πτώση.
- Αν είναι αναφορά ρευστοποιήσεων/τιμής: μία γραμμή κατάστασης + τον κανόνα «μην πουλάς μέσα στο καθάρισμα, μην αγοράζεις πριν τελειώσει (OI να σταματήσει να πέφτει, ανάκτηση επιπέδου σε 1–3 ώρες)».
- Μορφή Discord, ΚΑΤΩ από 1.300 χαρακτήρες· σύντομες γραμμές, χωρίς περιττές εξηγήσεις. Πρώτη γραμμή: emoji + **έντονη ετικέτα** (π.χ. «🔴 **Σημαντικό · πιθανή πίεση στα crypto**»). Μετά: «📰 Νέο:» μία γραμμή στα ελληνικά. «Επίδραση (εκτίμηση):» λίστα. «Πόσο σημαντικό · Ορίζοντας». «Η αγορά τώρα:» (μόνο crypto). Τελευταία γραμμή πάντα: «⚠️ Εκπαιδευτικό — όχι οικονομική συμβουλή. Η εκτίμηση μπορεί να είναι λάθος.»`;

async function handle(m) {
  const txt = textOf(m); if (!txt || txt.length < 8) return "κενό";
  let tri = { kind: "other", importance: 0 };
  try { let a = await claude(FAST, TRIAGE, txt.slice(0, 1500), 1500); if (!a) a = await claude(FAST, TRIAGE, txt.slice(0, 1500), 1500); if (!a) a = await claude(DEEP, TRIAGE, txt.slice(0, 1500), 1500); if (process.env.DEBUG_TRIAGE) console.log("triage>", JSON.stringify(a).slice(0, 200)); const m = a.match(/\{[\s\S]*?\}/); if (m) tri = JSON.parse(m[0]); else { if (!a) return "triage κενή απάντηση"; const k = (a.match(/news|price|other/) || ["other"])[0], im = +((a.match(/importance\D*(\d)/) || [0, 0])[1]); tri = { kind: k, importance: im } } } catch (e) { return "triage σφάλμα: " + e.message }
  const big = tri.kind === "news" && tri.importance >= 2;
  const liq = tri.kind === "price" && /liquidat/i.test(txt) && /\$\s?([2-9]\d{2}|\d,\d{3}),?\d{3},?\d{3}|billion/i.test(txt); // ρευστοποιήσεις ≥ ~200 εκ. $
  if (!big && !liq) return `παράλειψη (${tri.kind}/${tri.importance})`;
  const mk = await market();
  const md = mk ? `BTC ${mk.btc.toFixed(0)} · 15′ ${mk.btc15.toFixed(2)}% · 60′ ${mk.btc60.toFixed(2)}% · OI 15′ ${mk.oi15 == null ? "—" : mk.oi15.toFixed(2) + "%"} · OI 60′ ${mk.oi60 == null ? "—" : mk.oi60.toFixed(2) + "%"} · funding ${mk.funding == null ? "—" : mk.funding.toFixed(4) + "%"} · μεγάλοι L/S ${mk.topLS == null ? "—" : mk.topLS.toFixed(2)}` : "δεν διαβάστηκαν δεδομένα αγοράς";
  const out = await claude(DEEP, DEEPSYS, `Νέο (Watcher Guru, ${tA(Date.parse(m.timestamp))} ώρα Ελλάδας):\n${txt.slice(0, 2500)}\n\nΤύπος: ${tri.kind}, σημασία ${tri.importance}/3.\nΑγορά crypto τώρα (Binance): ${md}`, 3000);
  const msg = out.length > 1950 ? out.slice(0, 1940) + "\n…" : out;
  if (DRY) console.log("DRY>\n" + msg + "\n");
  else { const r = await fetch(HOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: msg, allowed_mentions: { parse: [] } }) }); if (!r.ok) return "discord " + r.status }
  (st.log = st.log || []).push({ t: Date.now(), id: m.id, kind: tri.kind, imp: tri.importance, btc: mk ? mk.btc : null, head: txt.slice(0, 140) }); st.log = st.log.slice(-500);
  return `στάλθηκε (${tri.kind}/${tri.importance})`;
}

(async () => {
  if (!TOKEN || !CH || !AKEY || (!HOOK && !DRY)) { console.log("news: λείπει κάποιο κλειδί ή το κανάλι (DISCORD_BOT_TOKEN / NEWS_CHANNEL_ID / ANTHROPIC_API_KEY / DISCORD_WEBHOOK)"); return }
  const end = Date.now() + RUN_MIN * 6e4;
  if (TEST) { const a = await discord(`/channels/${CH}/messages?limit=${TEST}`); for (const m of a.reverse()) { console.log(tA(Date.parse(m.timestamp)), "|", textOf(m).replace(/\s+/g, " ").slice(0, 110)); console.log("   →", await handle(m)) } return }
  if (!st.last) { const a = await discord(`/channels/${CH}/messages?limit=1`); st.last = a[0] ? a[0].id : "0"; save(); console.log("news: ξεκίνημα από το τελευταίο μήνυμα, χωρίς παλιά") }
  while (Date.now() < end) {
    try {
      const a = await discord(`/channels/${CH}/messages?after=${st.last}&limit=50`);
      for (const m of a.sort((x, y) => (BigInt(x.id) < BigInt(y.id) ? -1 : 1))) { let r; try { r = await handle(m) } catch (e) { r = "σφάλμα " + e.message } console.log(tA(Date.parse(m.timestamp)), "→", r); st.last = m.id; save() }
    } catch (e) { console.log("news: " + e.message) }
    await sleep(EVERY * 1000);
  }
  console.log("news: τέλος βάρδιας");
})().catch(e => { console.log("news error: " + e.message); process.exitCode = 0 });

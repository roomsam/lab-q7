// Κρυπτογραφεί το νέο μοντέλο με τον ίδιο τρόπο που το αποκρυπτογραφεί η σελίδα (PBKDF2-SHA256 → AES-GCM, gzip JSON).
// Ο κωδικός έρχεται ΜΟΝΟ από το GitHub Secret TG_MODEL_KEY· δεν τυπώνεται πουθενά.
// Χρήση: node encrypt.js <model.json> <out.enc> <key_name>
const fs = require("fs"), zlib = require("zlib"); const { webcrypto } = require("crypto");
(async () => {
  const [MJ, OUT, NAME] = process.argv.slice(2); const pw = process.env.TG_MODEL_KEY;
  if (!pw) throw new Error("λείπει το TG_MODEL_KEY");
  const plain = zlib.gzipSync(Buffer.from(JSON.stringify({ [NAME]: JSON.parse(fs.readFileSync(MJ, "utf8")) })));
  const salt = webcrypto.getRandomValues(new Uint8Array(16)), iv = webcrypto.getRandomValues(new Uint8Array(12)), iter = 250000;
  const base = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  const key = await webcrypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const data = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const b64 = a => Buffer.from(a).toString("base64");
  fs.writeFileSync(OUT, JSON.stringify({ v: 2, iter, salt: b64(salt), iv: b64(iv), data: b64(data) }));
  // έλεγχος: αποκρυπτογράφηση ξανά με το ίδιο κλειδί
  const back = JSON.parse(zlib.gunzipSync(Buffer.from(await webcrypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data))).toString());
  if (!back[NAME] || !back[NAME].trees) throw new Error("έλεγχος αποκρυπτογράφησης απέτυχε");
  console.log("κρυπτογραφήθηκε", OUT, "δέντρα", back[NAME].trees.length);
})().catch(e => { console.error(e.message); process.exit(1) });

// Πρόσφατο funding (τελευταία 1000 ανά σύμβολο) από το API — καλύπτει τον τρέχοντα μήνα που δεν έχει ακόμα αρχείο στο data.binance.vision.
const fs = require("fs");
const API = process.env.BINANCE_BASE || "https://www.binance.com";
const SYMS = ["AAVEUSDT","ADAUSDT","AVAXUSDT","BCHUSDT","BNBUSDT","BTCUSDT","DOGEUSDT","DOTUSDT","ETHUSDT","HYPEUSDT","LINKUSDT","LTCUSDT","NEARUSDT","PUMPUSDT","RUNEUSDT","SOLUSDT","SUIUSDT","TONUSDT","TRXUSDT","XAUUSDT","XMRUSDT","XRPUSDT","ZECUSDT"];
(async () => { const o = {};
  for (const s of SYMS) { for (let a = 0; a < 3; a++) { try { const r = await fetch(`${API}/fapi/v1/fundingRate?symbol=${s}&limit=1000`); if (r.ok) { o[s] = (await r.json()).map(x => [+x.fundingTime, +x.fundingRate]); break } } catch (e) { } await new Promise(r => setTimeout(r, 1500)) } }
  fs.writeFileSync(process.argv[2], JSON.stringify(o)); console.log("funding", Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.length])));
})();

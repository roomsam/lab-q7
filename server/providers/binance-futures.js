// Provider «binance-futures»: δημόσια δεδομένα μόνο (ΚΑΝΕΝΑ API key, καμία δυνατότητα συναλλαγών).
// Τα δεδομένα αγοράς για την engine τα τραβά ο ίδιος ο κώδικας της εφαρμογής· εδώ ό,τι χρειάζεται ο server επιπλέον (funding).
"use strict";
const FAPI = process.env.BINANCE_FAPI || "https://fapi.binance.com";
async function j(u) { const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json() }
module.exports = {
  id: "binance-futures",
  async funding(sym) { const x = await j(`${FAPI}/fapi/v1/premiumIndex?symbol=${sym}`); return { rate: +x.lastFundingRate, next: +x.nextFundingTime, mark: +x.markPrice } },
  async fundingHistory(sym, startTime) { const a = await j(`${FAPI}/fapi/v1/fundingRate?symbol=${sym}&startTime=${startTime}&limit=50`); return a.map(x => ({ t: +x.fundingTime, rate: +x.fundingRate })) },
};

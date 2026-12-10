// Ειδοποιήσεις Discord (webhook μόνο στο /etc/tgintel/env). Dedup μόνιμο στη βάση: ίδιο setup+κατάσταση δεν ξαναστέλνεται.
"use strict";
const fmtT = t => new Date(t).toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Athens" });
async function discord(text) {
  const url = process.env.DISCORD_WEBHOOK_INTEL; if (!url) return { skipped: true };
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: text.slice(0, 1900), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10000) });
  if (r.status === 429) { const j = await r.json().catch(() => ({})); await new Promise(z => setTimeout(z, Math.ceil((j.retry_after || 2) * 1000))); return discord(text) }
  if (!r.ok) throw new Error("discord " + r.status); return { ok: true };
}
const ICON = { APPROACHING: "🟠", ARMED: "🟧", TRIGGERED: "🟢", INVALIDATED: "⛔", "TOO LATE": "⏱", COMPLETED: "🏁" };
function text(sym, a, su) {
  const st = a.key.split("|")[1], ver = su && su.ver || "SM-1", e = su && su.entry;
  let m = `${ICON[st] || "•"} **${sym.replace("USDT", "")}** ${ver}${ver === "SM-2" ? " (shadow)" : ""} · ${a.txt}\n${a.why}\n🕒 ${fmtT(a.t)}`;
  if (st === "TRIGGERED" && e) m += `\nΕίσοδος ${e.px} · stop ${e.stop} · TP1 ${e.tp} (R/R ${e.rr.toFixed(2)})${e.tp2 ? ` · TP2 ${e.tp2}` : ""}`;
  return m + "\n_Πειραματικό · υποθετικό trade · όχι επενδυτική συμβουλή_";
}
module.exports = { discord, text };

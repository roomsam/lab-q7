#!/bin/bash
# Εισαγωγή μυστικών από ΕΣΕΝΑ, στον server. Δεν εμφανίζονται στην οθόνη, δεν γράφονται σε ιστορικό,
# αποθηκεύονται μόνο στο /etc/tgintel/env (δικαιώματα 640, root:tgintel).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "τρέξε με sudo"; exit 1; }
F=/etc/tgintel/env
setv() { grep -v "^$1=" "$F" > "$F.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$F.tmp"; cat "$F.tmp" > "$F"; rm -f "$F.tmp"; }
ask() { local v; read -r -s -p "$2 (Enter = παράλειψη): " v; echo; [ -n "$v" ] && setv "$1" "$v" && echo "  ✓ $1 αποθηκεύτηκε"; return 0; }
echo "== TG Intel: ρυθμίσεις =="
read -r -p "Domain για το HTTPS (π.χ. intel.salvanosmetafores.com, Enter = παράλειψη): " D
if [ -n "$D" ]; then sed "s/{\$TG_DOMAIN}/$D/" /opt/tgintel/server/install/Caddyfile > /etc/caddy/Caddyfile && systemctl reload caddy && echo "  ✓ Caddy για $D (το DNS A record πρέπει να δείχνει εδώ)"; fi
ask DISCORD_WEBHOOK_INTEL "Discord webhook για το κανάλι Intel"
read -r -p "Ιδιωτικό repo για backups (π.χ. roomsam/tgintel-backup, Enter = παράλειψη): " R; [ -n "$R" ] && setv BACKUP_REPO "$R" && echo "  ✓ BACKUP_REPO"
ask BACKUP_TOKEN "GitHub fine-grained token ΜΟΝΟ για εκείνο το repo (Contents: Read & write)"
chown root:tgintel "$F"; chmod 640 "$F"
systemctl restart tgintel && sleep 3 && curl -s localhost:8787/health | head -c 300; echo

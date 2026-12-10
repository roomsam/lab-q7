#!/bin/bash
# Τραβά ΜΟΝΟ το branch που ορίζεται (TG_BRANCH, προεπιλογή main). Επανεκκίνηση μόνο αν άλλαξε κάτι
# και μόνο αν ο νέος κώδικας περνά έλεγχο σύνταξης — αλλιώς μένει η παλιά έκδοση.
set -euo pipefail
cd /opt/tgintel
BR=$(grep -s '^TG_BRANCH=' /etc/tgintel/env | cut -d= -f2 || true); BR=${BR:-main}
OLD=$(sudo -u tgintel git rev-parse HEAD)
sudo -u tgintel git fetch -q origin "$BR"
NEW=$(sudo -u tgintel git rev-parse "origin/$BR")
[ "$OLD" = "$NEW" ] && exit 0
TMP=$(mktemp -d); sudo -u tgintel git archive "origin/$BR" | tar -x -C "$TMP"
for f in "$TMP"/server/*.js "$TMP"/server/*/*.js "$TMP"/tgintel.js "$TMP"/tgrt.js; do node --check "$f" || { echo "συντακτικό λάθος στο $f — παραμένει η $OLD"; rm -rf "$TMP"; exit 1; }; done
rm -rf "$TMP"
sudo -u tgintel git reset -q --hard "origin/$BR"
sed -i "s/^APP_REV=.*/APP_REV=${NEW:0:7}/" /etc/tgintel/env
systemctl restart tgintel
echo "ενημέρωση $OLD → $NEW"

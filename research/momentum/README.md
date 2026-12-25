# Momentum Intelligence — Φάση 1 (έρευνα, 25/12/2026)

Απομονωμένος ερευνητικός κώδικας. **Δεν φορτώνεται από τη σελίδα, τα workflows ή τον notifier.** Κανένα αρχείο παραγωγής δεν άλλαξε.

Ετυμηγορία: **REJECT** για ενσωμάτωση στο μοντέλο 4H και στην κάρτα Market Transition· **INCONCLUSIVE** μόνο για το GOLD (ιστορικό 1 έτους).

| Αρχείο | Τι κάνει |
|---|---|
| `momentum.js` | Momentum Engine: M, NM (ATR), επιτάχυνση, persistence, αποκλίσεις με επιβεβαιωμένα swing (3/3), BOS/CHoCH, επιβεβαιώσεις order flow |
| `t_nolook.js` | Έλεγχος ότι καμία τιμή δεν αλλάζει όταν προστεθούν μελλοντικά κεριά (15.900 έλεγχοι, 0 διαφορές) |
| `build_mom.js` | Σύνολο δεδομένων 4H: χαρακτηριστικά v2/v3 από το αμετάβλητο `features.js` + momentum + αποτέλεσμα συναλλαγής ανά γραμμή |
| `wf.py` | Walk-forward (8 περίοδοι 2023 – 9/2026) + ανέγγιχτο holdout 1/10 – 24/12/2026, παράμετροι ίδιες με `scripts/train/train.py` |
| `evalx.py` | Αξιολόγηση: κόστος 16 bp + πραγματικό funding, διαστήματα εμπιστοσύνης με bootstrap ανά εβδομάδα, καθεστώτα, LONG/SHORT |
| `mtf.py`, `dl2.py` | Αυτόνομος έλεγχος momentum σε BTC/ETH/SOL/GOLD × 1m…1D × k = 3, 5, 10, 14, 20 |
| `results/` | Τα αριθμητικά αποτελέσματα (JSON) |

Εκτέλεση: `python3 scripts/train/dl.py d` → `python3 dl2.py` → `node build_mom.js d ../../features.js k ds d/fund.json` → `python3 wf.py ds pred A,B all` κ.λπ.

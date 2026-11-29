# Changelog

## 0.1.1 (2026-11-29)
- B03, D14, D15: un endpoint per tabella **e per pubblico** (pubblico, cliente, gestione), ognuno dalla sua base con filtro nel `get_queryset()`; nomi fissi dei permessi `PublicReadOnly`, `IsCompanyMember`, `IsStaff`; `IsStaffOrReadOnly` non si usa più.
- Tabella dei permessi in `PROGETTO.md` e test dei permessi obbligatori prima di spostare o cambiare un endpoint.
- `/fmc:nuova-entita` chiede quali pubblici usano la tabella.

## 0.1.0 (2026-11-29)
- Prima versione: regole in `rules/` dai fogli Regole, Struttura e Strumenti.
- Agenti: explorer, architect, backend, frontend, tester, reviewer, auditor, updater.
- Comandi: standardizza, task, verifica, commit, aggiorna-standard, nuovo-sito, nuova-entita.
- Controlli automatici: blocchi di sicurezza, ruff/eslint dopo ogni modifica, test a fine risposta, aggiornamento giornaliero delle skill di Angular.

---
name: commit
description: Prepara il commit di un progetto FMC - controlla che non ci siano segreti, scrive il messaggio e fa commit e push dopo l'approvazione dell'utente (senza push durante una standardizzazione).
disable-model-invocation: true
---

# /fmc:commit

Prima di ogni push, unione su `main` o rilascio leggi la sezione **In attesa** di `HANDOFF.md`: se c'è un fermo che riguarda l'azione, fermati e ricordalo all'utente (Q14). Se l'utente ti dice di aspettare, scrivilo subito lì, con data e motivo.

1. Lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/commit-prep.mjs"` dalla radice del progetto: elenca i file che entrano nel commit raggruppati per area, i file da lasciare fuori (con quelli che `.gitignore` non copre ancora) e quelli bloccati. Esce con `1` se qualcosa è bloccato. I punti qui sotto sono le regole che lo script applica: a te restano le decisioni.
   - **File da lasciare fuori**: elenca a parte i file non tracciati che non devono entrare (screenshot nella radice, `.playwright-mcp/`, `.claude/visual-check/`, `.claude/ux-varianti/`, `.claude/dev-servers/`, `docs/ux-review/`, esportazioni di dati, file di prova): non entrano mai, e si aggiungono sempre per nome (mai `git add -A` né `git add .`). Se uno di questi non è in `.gitignore`, proponi di aggiungerlo.
   - **Lavori mescolati**: se il diff mette insieme lavori diversi (strumenti e una funzione, due funzioni indipendenti, una correzione e un refactoring), proponi commit separati, uno per lavoro, con i file di ciascuno.
2. **Controllo segreti** (sezione BLOCKED di `commit-prep`). Fermati se nel diff ci sono: file `.env` (non `.env.example`), chiavi private, token (`ghp_`, `github_pat_`, `sk-`, `AKIA`), password scritte nel codice, file `.pyc`, `node_modules/`, `db.sqlite3`, cartelle `media/` con dati reali. Segnala il problema e non procedere.
3. **Messaggio.** In italiano, prima riga sotto i 72 caratteri che dice cosa cambia; nel corpo il perché e le fasi coperte.
4. Mostra all'utente file e messaggio e attendi l'approvazione esplicita.
5. Dopo l'approvazione: `git add` dei soli file elencati, `git commit`, `git push` sul ramo corrente. Mai push forzati. Se il ramo corrente è `main` e il lavoro era lungo, chiedi prima se aprire un ramo.
   - **Standardizzazione in corso**: se `docs/standardizzazione.md` dice `Stato: in corso`, fai solo il commit, **senza push**: il ramo `std/N` lo invia il coordinatore a fine macro-parte, dopo il sì dell'utente (Q26). Dillo nel riepilogo.
6. Riporta l'hash del commit e il ramo.

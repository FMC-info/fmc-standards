---
name: rilascio
description: Porta in produzione il lavoro approvato su main di un progetto FMC - controlli, rapporto dei rischi, prova delle migrazioni, tag release-*, build delle immagini, aggiornamento del server e controllo finale. Si ferma al primo passo che non torna.
disable-model-invocation: true
---

# /fmc:rilascio

Regole: `.claude/standards/production.md` (P06-P11). Nessun passo verso il server, il registro o i tag parte senza un sì esplicito dell'utente (H06), e mai in modo autonomo (Q08). Al primo passo che non torna ti fermi e lo dici.

## 1. Punto di partenza
- Prima di ogni push, unione su `main` o rilascio leggi la sezione **In attesa** di `HANDOFF.md`: se c'è un fermo che riguarda l'azione, fermati e ricordalo all'utente (Q14). Se l'utente ti dice di aspettare, scrivilo subito lì, con data e motivo.
- Ramo `main`, `git status` pulito, `git fetch` e nessun commit da scaricare o da inviare. Se non è così, fermati.
- Nome del sito e del dominio da `PROGETTO.md`.

## 2. Rapporto dei rischi e controllo delle regole (H07)
In parallelo:
- `fmc:release-checker` (migrazioni, `.env`, servizi, dipendenze, CI);
- `/fmc:verifica rilascio`: check-rules, test e un revisore per ogni area toccata dall'ultimo rilascio.

Mostra all'utente i due rapporti così come sono. **Se `/fmc:verifica` riporta errori o problemi gravi, il rilascio si ferma qui**: proponi le correzioni con `/fmc:task` e rilancia `/fmc:rilascio` dopo. Gli avvisi li mostri e chiedi se procedere.
- `NON PRONTO`: fermati e proponi le correzioni (con `/fmc:task`).
- Variabili `.env` nuove: chiedi all'utente di aggiungerle al `.env` del server e aspetta la sua conferma.
- Migrazioni irreversibili (dal rapporto): partono da sole all'avvio dell'immagine. Prima del tag l'utente fa il backup del database di produzione e te lo conferma; senza conferma il rilascio si ferma.
- Servizi aggiuntivi da installare, aggiornare o togliere (P12, dal rapporto): per ognuno scrivi all'utente il comando `deploy/services/<servizio>/install.sh` da lanciare sul server **prima** del rilascio e aspetta che ti confermi che il servizio risponde. Quelli `da togliere` si tolgono dopo il passo 7.
- Attendi l'approvazione esplicita del rapporto.

## 3. Prova delle migrazioni sui dati di produzione (P08)
Se il rilascio contiene migrazioni, la prova si fa sul server, su una copia temporanea del database del sito. Finché lo script non esiste, chiedi all'utente di farla a mano e aspetta l'esito. Senza migrazioni, dillo e passa oltre.

## 4. Tag e note di rilascio (P06)
- Nome: `release-AAAA-MM-GG-HHMM` con data e ora attuali (es. `release-2026-12-01-1530`).
- Note: dal rapporto del passo 2, raggruppate per argomento, in italiano.
- Mostra nome e note e, dopo il sì, crea il tag annotato e invialo: `git tag -a <nome> -m "<note>"`, poi `git push origin <nome>`. L'hook chiede conferma: è voluto.

## 5. Immagini
Segui la build di GitHub Actions (`gh run watch` o `gh run list --limit 3`) fino all'esito. Se fallisce, riporta il passo e l'errore essenziale e fermati: il tag resta, la produzione non è toccata. Annota il tag delle immagini (P05) e quello del rilascio precedente, che serve per tornare indietro.

## 6. Aggiornamento del server (P09)
Per ora lo fa l'utente a mano. Scrivigli il comando esatto da lanciare su FMCprod01 (`update-site.sh` con il sito e il tag dell'immagine) e ricordagli che lo script fa il backup del database prima di `migrate`. Attendi che ti dica che ha finito e incolli l'output.

## 7. Controllo finale (P10)
- `https://<dominio>/api/health/` deve rispondere `200` con `{"status": "ok"}`.
- La home del sito e la pagina di login dell'area riservata rispondono, nelle due lingue.
- Se qualcosa non va: riporta cosa non risponde e prepara il comando per tornare all'immagine precedente (P11). Il backup del database si ripristina solo se tornare all'immagine precedente non basta, e solo su richiesta dell'utente.

## 8. Chiusura
Aggiorna `HANDOFF.md` (data, tag del rilascio, cosa è andato in produzione, eventuali passi fatti a mano) e lo **stato in produzione** della tabella Servizi di `PROGETTO.md`: `installato <immagine:versione> il <data>` per ogni servizio installato o aggiornato, riga cancellata per ogni servizio tolto. Poi proponi il commit con `/fmc:commit`. Riporta: fatto / da fare / fallito.

---
name: task
description: Esegue un lavoro in un progetto FMC con il flusso standard - esplora, progetta se serve, scrive backend e frontend, testa, rivede, mostra il diff e fa il commit dopo l'approvazione.
argument-hint: "<descrizione del lavoro>"
disable-model-invocation: true
---

# /fmc:task

Lavoro richiesto: $ARGUMENTS

Segui questi passi. Tieni la conversazione principale corta: il lavoro di lettura e scrittura lo fanno gli agenti, tu coordini e riporti.

**Lavoro piccolo** (1-3 file di una sola app, niente migrazioni, permessi o autenticazione): fallo direttamente nella conversazione principale, senza agenti; restano obbligatori test, diff e approvazione (passi 4, 6, 7).

0. **Fermi.** Prima di ogni push, unione su `main` o rilascio leggi la sezione **In attesa** di `HANDOFF.md`: se c'è un fermo che riguarda l'azione, fermati e ricordalo all'utente (Q14). Se l'utente ti dice di aspettare, scrivilo subito lì, con data e motivo. Prima di unire o inviare su `main`, anche se l'utente lo chiede, lancia `/fmc:verifica main` sul lavoro committato: si unisce solo con esito `PULITO` o `SOLO AVVISI` (Q24; il guard lo controlla). Se `docs/standardizzazione.md` dice `Stato: in corso`, non proporre mai `main`: quando le fasi del ramo sono finite, chiudi il ramo come dice Q26 di `workflow.md` (fmc-check, `/fmc:verifica <ramo precedente>`, pulizia dei documenti Q07, CI, push, riga in `HANDOFF.md`) e proponi il ramo successivo del piano, che parte da questo.
0. **Ripresa.** Se `HANDOFF.md` dice che un lavoro è in corso o `git status` mostra modifiche non committate, è una ripresa: leggi In corso di `HANDOFF.md` e l'ultimo commit, ricontrolla la fase lasciata a metà (diff e test) prima di proseguire, e dillo all'utente.
0. **Ambiente.** Prima di tutto controlla, in un solo giro di comandi: `git status` (pulito, o modifiche note all'utente), ramo corrente, virtualenv del progetto con `python` e `ruff`, `node` e `angular/node_modules`, e se il lavoro li richiede `docker` e `gh`. Se manca qualcosa, dillo subito e chiedi come procedere invece di scoprirlo a metà.

1. **Capire.** Lancia `fmc:explorer` per sapere dove si trova il codice coinvolto (più esploratori in parallelo se le domande sono indipendenti). Se la richiesta è ambigua in un modo che cambia il risultato, chiedi all'utente: tutte le domande insieme, **prima** del piano (Q09).
2. **Progettare (solo se il lavoro è grande).** Se tocca più di 3-4 file, più app, migrazioni con dati, autenticazione o entrambi i lati, lancia `fmc:architect` e mostra all'utente **il piano completo e le domande aperte** dell'architetto. Le domande le chiude l'utente, non tu. Attendi l'approvazione del piano, **anche in modo autonomo** (Q08, Q09).
3. **Scrivere.** Per ogni fase lancia `fmc:backend` e/o `fmc:frontend` con le istruzioni della fase. Se i due lati sono indipendenti, lanciali in parallelo. **Impegno per fase (T13)**: avvia backend, frontend e tester con `effort: high` quando la fase tocca almeno uno di questi casi: migrazioni con conversione di dati; autenticazione, permessi o sessioni; URL pubblici o API che cambiano; codice dei pacchetti condivisi (`fmc-django`, `@fmc/ui`). Negli altri casi non passare `effort`: vale quello del file dell'agente. Il modello non si cambia mai. Nel riepilogo della fase di' quali agenti hanno usato `high` e perché.
4. **Testare.** Se la fase ha aggiunto codice senza test, `fmc:tester` scrive quelli che mancano (con la prova che falliscono, Q12). Poi lancia tu `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs"` dalla radice del progetto: una riga per controllo e solo gli errori essenziali, senza agente. Se qualcosa fallisce, rimanda la correzione all'agente che ha scritto il codice e ritesta, finché è verde; **al massimo 3 giri**, poi fermati e riporta all'utente l'errore, cosa hai provato e cosa proponi.
5. **Rivedere.** Ogni fase che cambia codice passa da `fmc:reviewer`; se tocca un file elencato accanto a un'invariante di dominio di `PROGETTO.md` (Q29), in parallelo anche da `fmc:domain-reviewer`, con lo stesso comando del diff; basta il tester solo per la formattazione automatica (Prettier, `ruff format`) e per i documenti. Passa al revisore il comando esatto per vedere le modifiche (`git diff <commit di partenza>..HEAD -- <file>` o `git diff -- <file>` per quelle non committate), l'elenco dei file e l'ultimo esito di `fmc-check` del punto 4 (le righe `PASS`/`FAIL`/`SKIP`): il revisore non ricontrolla ciò che gli script coprono. Fai correggere i problemi segnalati all'agente che ha scritto il codice; se le correzioni sono più di qualche riga, **rilancia il reviewer** sul diff corretto: una correzione può introdurre un problema nuovo.
   - Mentre tester e revisore lavorano **non modificare file**: leggerebbero una versione a metà. Aspetta il loro esito.
   - **Non fidarti dei rapporti sui test**: quando un agente dice di non aver cambiato asserzioni o di non aver tolto test, controlla tu con `git diff` sui file di test (righe con `assert`, `expect`, `def test_`, `it(`) prima di approvare la fase.
   - Le correzioni più lunghe di qualche riga le scrive l'agente del suo lato, non la sessione principale.
6. **Approvare.** Mostra all'utente il diff completo della fase (`git diff`) e una spiegazione breve del codice nuovo. Se la fase aggiunge, cambia o toglie un servizio in un container proprio, dillo esplicitamente: andrà installato sul server al prossimo rilascio (P12). Attendi l'approvazione.
7. **Committare.** Dopo l'approvazione segui `/fmc:commit` per il commit della fase. Poi passa alla fase successiva.

Se l'utente ha chiesto il **modo autonomo** (`workflow.md`, Q08): lavora su un ramo, fai il commit di ogni fase con test verdi senza fermarti per l'approvazione, aggiornando nello stesso commit la sezione In corso di `HANDOFF.md` (fase fatta, prossima fase, decisioni prese), e chiedi una sola approvazione finale prima di portare il ramo su `main`. Mai migrazioni distruttive, deploy, push su `main` o modifiche al `.env` in modo autonomo.

Alla fine aggiorna `HANDOFF.md` se lo stato del progetto è cambiato e riporta: fatto / da fare / fallito.

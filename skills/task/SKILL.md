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

0. **Ripresa.** Se `HANDOFF.md` dice che un lavoro è in corso o `git status` mostra modifiche non committate, è una ripresa: leggi In corso di `HANDOFF.md` e l'ultimo commit, ricontrolla la fase lasciata a metà (diff e test) prima di proseguire, e dillo all'utente.
0. **Ambiente.** Prima di tutto controlla, in un solo giro di comandi: `git status` (pulito, o modifiche note all'utente), ramo corrente, virtualenv del progetto con `python` e `ruff`, `node` e `angular/node_modules`, e se il lavoro li richiede `docker` e `gh`. Se manca qualcosa, dillo subito e chiedi come procedere invece di scoprirlo a metà.

1. **Capire.** Lancia `fmc:explorer` per sapere dove si trova il codice coinvolto (più esploratori in parallelo se le domande sono indipendenti). Se la richiesta è ambigua in un modo che cambia il risultato, chiedi all'utente: tutte le domande insieme, **prima** del piano (Q09).
2. **Progettare (solo se il lavoro è grande).** Se tocca più di 3-4 file, più app, migrazioni con dati, autenticazione o entrambi i lati, lancia `fmc:architect` e mostra all'utente il piano a fasi. Attendi l'approvazione del piano.
3. **Scrivere.** Per ogni fase lancia `fmc:backend` e/o `fmc:frontend` con le istruzioni della fase. Se i due lati sono indipendenti, lanciali in parallelo.
4. **Testare.** Lancia `fmc:tester`. Se qualcosa fallisce, rimanda la correzione all'agente che ha scritto il codice e ritesta, finché è verde; **al massimo 3 giri**, poi fermati e riporta all'utente l'errore, cosa hai provato e cosa proponi.
5. **Rivedere (attività invasive).** Se la fase tocca più file o app, migrazioni, autenticazione e permessi, pacchetti condivisi o produzione, lancia `fmc:reviewer` e fai correggere i problemi segnalati. Se le correzioni sono più di qualche riga, **rilancia il reviewer** sul diff corretto: una correzione può introdurre un problema nuovo.
6. **Approvare.** Mostra all'utente il diff completo della fase (`git diff`) e una spiegazione breve del codice nuovo. Se la fase aggiunge, cambia o toglie un servizio in un container proprio, dillo esplicitamente: andrà installato sul server al prossimo rilascio (P12). Attendi l'approvazione.
7. **Committare.** Dopo l'approvazione segui `/fmc:commit` per il commit della fase. Poi passa alla fase successiva.

Se l'utente ha chiesto il **modo autonomo** (`workflow.md`, Q08): lavora su un ramo, fai il commit di ogni fase con test verdi senza fermarti per l'approvazione, aggiornando nello stesso commit la sezione In corso di `HANDOFF.md` (fase fatta, prossima fase, decisioni prese), e chiedi una sola approvazione finale prima di portare il ramo su `main`. Mai migrazioni distruttive, deploy, push su `main` o modifiche al `.env` in modo autonomo.

Alla fine aggiorna `HANDOFF.md` se lo stato del progetto è cambiato e riporta: fatto / da fare / fallito.

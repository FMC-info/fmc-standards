---
name: task
description: Esegue un lavoro in un progetto FMC con il flusso standard - esplora, progetta se serve, scrive backend e frontend, testa, rivede, mostra il diff e fa il commit dopo l'approvazione.
argument-hint: "<descrizione del lavoro>"
disable-model-invocation: true
---

# /fmc:task

Lavoro richiesto: $ARGUMENTS

Segui questi passi. Tieni la conversazione principale corta: il lavoro di lettura e scrittura lo fanno gli agenti, tu coordini e riporti.

1. **Capire.** Lancia `fmc:explorer` per sapere dove si trova il codice coinvolto (più esploratori in parallelo se le domande sono indipendenti). Se la richiesta è ambigua in un modo che cambia il risultato, fai una sola domanda all'utente.
2. **Progettare (solo se il lavoro è grande).** Se tocca più di 3-4 file, più app, migrazioni con dati, autenticazione o entrambi i lati, lancia `fmc:architect` e mostra all'utente il piano a fasi. Attendi l'approvazione del piano.
3. **Scrivere.** Per ogni fase lancia `fmc:backend` e/o `fmc:frontend` con le istruzioni della fase. Se i due lati sono indipendenti, lanciali in parallelo.
4. **Testare.** Lancia `fmc:tester`. Se qualcosa fallisce, rimanda la correzione all'agente che ha scritto il codice; al massimo due giri, poi riporta il problema all'utente.
5. **Rivedere (attività invasive).** Se la fase tocca più file o app, migrazioni, autenticazione e permessi, pacchetti condivisi o produzione, lancia `fmc:reviewer` e fai correggere i problemi segnalati.
6. **Approvare.** Mostra all'utente il diff completo della fase (`git diff`) e una spiegazione breve del codice nuovo. Attendi l'approvazione.
7. **Committare.** Dopo l'approvazione segui `/fmc:commit` per il commit della fase. Poi passa alla fase successiva.

Alla fine aggiorna `HANDOFF.md` se lo stato del progetto è cambiato e riporta: fatto / da fare / fallito.

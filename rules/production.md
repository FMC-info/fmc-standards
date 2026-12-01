# Produzione

## Immagini
- Due immagini per progetto: `<progetto>-backend` e `<progetto>-frontend`. (P01)
- Backend (`django/Dockerfile`): Python slim con versione fissata, utente non root, entrypoint (`clearsessions`); all'avvio `migrate`, `collectstatic` e gunicorn. (P02)
- Frontend (`angular/Dockerfile`): due stadi, build con Node, poi solo i file compilati, copiati nel volume del nginx condiviso. (P03)
- Registro privato `ghcr.io/fmc-info`. (P04)
- Tag: data e ora + hash breve del commit, `AAAA-MM-GG-HHMM-<hash>` (es. `2026-11-29-0530-a1b2c3d`). (P05)

## Build e rilascio
- GitHub Actions costruisce e pubblica le immagini quando si crea un tag `release-AAAA-MM-GG-HHMM` (es. `release-2026-12-01-1530`), solo con la CI verde. Le note di rilascio si scrivono dai commit dall'ultimo tag. Nessun token sul PC; `create_docker.cmd` va dismesso. (P06)
- `.env` solo sul server, permessi `600`, escluso dall'immagine (`.dockerignore`). (P07, G06)
- Prima del deploy: immagini reali su un database temporaneo partendo dallo stato di produzione; migrazioni di dati quando servono. La prova si fa **sul server**: copia del database del sito in un database temporaneo, `migrate` con l'immagine nuova, esito, cancellazione del temporaneo. I dati personali non escono dal server e il PC non ha dati di produzione (G07). Finché lo script non c'è, la prova la fa l'utente a mano. (P08, Q05)
- Rilascio con `update-site.sh` su FMCprod01: backup del database, scarica l'immagine, riavvia, controlla. Per ora lo lancia l'utente a mano; Claude prepara il comando, poi controlla il risultato. (P09)
- **Ritorno indietro**: `update-site.sh` accetta il tag dell'immagine precedente. Le migrazioni restano compatibili con la versione precedente del codice (prima si aggiunge; la rimozione di campi e tabelle arriva in un rilascio successivo), così basta rimettere l'immagine vecchia senza toccare il database. Il ripristino del backup è l'ultima risorsa. (P11)
- Il flusso si esegue con `/fmc:rilascio`; i comandi verso il server, il registro e i tag chiedono sempre conferma (H06) e non partono mai in modo autonomo (Q08).
- Il controllo dopo il riavvio chiama `/api/health/` (deve rispondere `200` entro pochi tentativi); se non risponde lo script lo segnala e non considera il rilascio riuscito. (P10)

## Protezione del server
- Il blocco degli IP malevoli vale per tutti i siti e sta sul server, prima di Django: `limit_req` di nginx (solo sugli URL delle azioni anonime: login, reset, contatti, registrazione) + fail2ban che legge i log di nginx e banna l'IP nel firewall. Il limite ai tentativi dentro Django resta per sito (`django.md`). (D22)
- Ogni sito ha il proprio database e il proprio utente nel PostgreSQL condiviso; nessun sito legge i dati degli altri.

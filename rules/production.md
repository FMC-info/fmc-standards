# Produzione

## Immagini
- Due immagini per progetto: `<progetto>-backend` e `<progetto>-frontend`. (P01)
- Backend (`django/Dockerfile`): Python slim con versione fissata, utente non root, entrypoint (`clearsessions`); all'avvio `migrate`, `collectstatic` e gunicorn. (P02)
- Frontend (`angular/Dockerfile`): due stadi, build con Node, poi solo i file compilati, copiati nel volume del nginx condiviso. (P03)
- Registro privato `ghcr.io/fmc-info`. (P04)
- Tag: data e ora + hash breve del commit, `AAAA-MM-GG-HHMM-<hash>` (es. `2026-11-29-0530-a1b2c3d`). (P05)

## Build e rilascio
- GitHub Actions costruisce e pubblica le immagini quando si crea un tag di versione, solo con la CI verde. Nessun token sul PC; `create_docker.cmd` va dismesso. (P06)
- `.env` solo sul server, permessi `600`, escluso dall'immagine (`.dockerignore`). (P07, G06)
- Prima del deploy: immagini reali su un database temporaneo partendo dallo stato di produzione; migrazioni di dati quando servono. (P08, Q05)
- Rilascio con `update-site.sh` su FMCprod01: scarica l'immagine, riavvia, controlla. (P09)
- Il controllo dopo il riavvio chiama `/api/health/` (deve rispondere `200` entro pochi tentativi); se non risponde lo script lo segnala e non considera il rilascio riuscito. (P10)

## Protezione del server
- Il blocco degli IP malevoli vale per tutti i siti e sta sul server, prima di Django: `limit_req` di nginx + fail2ban che legge i log di nginx e banna l'IP nel firewall. Il limite ai tentativi dentro Django resta per sito (`django.md`). (D22)
- Ogni sito ha il proprio database e il proprio utente nel PostgreSQL condiviso; nessun sito legge i dati degli altri.

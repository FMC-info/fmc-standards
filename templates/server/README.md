# Server dei siti FMC: modelli

Modelli da cui nasce un server nuovo (regole P02-P11 di `production.md`). Su un server già esistente `/fmc:rilascio` chiede di incollare i suoi `update-site.sh` e `compose.yml` e li confronta con questi.

I comandi qui sotto si lanciano **sul server**, che è Linux: non ci sono versioni per Windows. Dal PC (Windows o Linux) ci si collega con `ssh`, uguale sui due sistemi.

## Com'è fatto

| Cosa | Dove |
|---|---|
| Rete Docker comune | `app_net` (`docker network create app_net`) |
| nginx condiviso | container `shared-nginx`; file dei siti in `~/sites/shared-nginx/conf.d/<sito>.conf`, snippet in `conf.d/snippets/` |
| PostgreSQL condiviso | container `shared-postgres` (utente amministratore `postgres`); un database e un utente per sito |
| Servizi condivisi | `shared-<servizio>` sulla rete `app_net` (P12) |
| Un sito | `~/sites/<sito>/`: `compose.yml`, `.env` (permessi `600`), `site.env`, `image.env`, `www/`, `backups/`, `prev/`, `releases.log` |
| Script | `~/sites/update-site.sh`, uno per tutti i siti |

- `site.env` si scrive una volta: `DOMAIN=<dominio>`, `DB_NAME=<database>`, `DB_USER=<utente del database>`.
- `image.env` lo scrive `update-site.sh`: il tag delle immagini in produzione. È il dato che `/fmc:rilascio` riporta nella riga `In produzione:` di `PROGETTO.md`.
- `www/frontend`, `www/static` e `www/media` del sito compaiono in `shared-nginx` come `/var/www/<sito>/frontend`, `static` e `media`: nel compose di `shared-nginx` un volume `~/sites/<sito>/www:/var/www/<sito>` per ogni sito. `NGINX.CONF` del progetto usa quei percorsi.
- `prev/` tiene le copie per il ritorno indietro (immagini, compose, file nginx); `www/frontend.prev` i file del frontend di prima.
- Dopo un aggiornamento riuscito `update-site.sh` cancella le immagini vecchie del sito: restano solo quelle di `image.env` e di `prev/image.env`, le immagini degli altri siti e dei servizi comuni non si toccano (P21). Le immagini senza tag di un servizio comune si tolgono a mano dopo averlo aggiornato. Cosa ha cancellato e lo spazio liberato sono nell'output e in `releases.log`. Il ritorno indietro scarica dal registro l'immagine di `prev/` se sul server non c'è più.
- I percorsi e i nomi dei container si cambiano con le variabili in cima a `update-site.sh` (`SITES_DIR`, `NGINX_CONTAINER`, `POSTGRES_CONTAINER`, `NETWORK`...).

## Primo avvio di un sito
1. `mkdir -p ~/sites/<sito>/www/static ~/sites/<sito>/www/media` e copia `compose.yml` in `~/sites/<sito>/`.
2. `.env` dal `django/.env.example` del progetto, con i valori veri: `chmod 600 ~/sites/<sito>/.env`. `DB_HOST=shared-postgres`.
3. `site.env` con `DOMAIN`, `DB_NAME`, `DB_USER`; database e utente creati in `shared-postgres`.
4. Volume `~/sites/<sito>/www:/var/www/<sito>` nel compose di `shared-nginx` e certificato del dominio.
5. `~/sites/update-site.sh <sito> <tag> --nginx <NGINX.CONF del progetto> --snippet <snippet>`.

## Rilascio
Prima la prova delle migrazioni su una copia del database (P08), a sito acceso:
```
~/sites/update-site.sh <sito> <tag> --test-migrations
```
Poi l'aggiornamento, con i file nginx solo se sono cambiati:
```
~/sites/update-site.sh <sito> <tag> [--nginx <file>] [--snippet <file>]...
```
Scarica le immagini (se manca qualcosa si ferma senza toccare niente), tiene le copie per il ritorno indietro, prepara i file del frontend in una cartella nuova, copia i file nginx e li prova con `nginx -t`, ferma il backend, fa il backup del database, avvia l'immagine nuova (che esegue `migrate`), scambia i file del frontend, ricarica nginx e aspetta che `/api/health/` risponda `200`.

## Correzione urgente di una sola immagine (P18)
Quando una correzione urgente cambia solo il frontend o solo il backend:
```
~/sites/update-site.sh <sito> <tag> --only frontend
~/sites/update-site.sh <sito> <tag> --only backend
```
Con `--only frontend` scarica solo il frontend e scambia i suoi file: backend e database non si toccano. Con `--only backend` fa fermo, backup, immagine nuova (`migrate`) e controllo, e lascia i file del frontend come sono. L'altra immagine tiene il suo tag: `image.env` ha `IMAGE_TAG` (backend) e `FRONTEND_TAG`, e la riga per `PROGETTO.md` stampata alla fine li dice tutti e due. Il ritorno indietro è lo stesso. Mai file copiati a mano nelle cartelle del sito.

## Ritorno indietro
```
~/sites/update-site.sh <sito> --rollback
```
Rimette immagini, compose, file nginx e file del frontend di prima e ricarica nginx; il database resta com'è (P11). Il backup in `backups/` si ripristina solo come ultima risorsa.

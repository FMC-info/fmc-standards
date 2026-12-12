# Produzione

## Immagini
- Due immagini per progetto: `<progetto>-backend` e `<progetto>-frontend`. (P01)
- Backend (`django/Dockerfile`): Python slim con versione fissata, utente non root, senza `CMD`: avvia tutto `docker-entrypoint.sh` (modello in `templates/django/` del plugin), che fa `migrate`, `createcachetable`, `collectstatic` (saltabili con `RUN_MIGRATIONS=False`), `clearsessions` e poi il server dell'applicazione. Il compose del server non definisce né `command:` né `entrypoint:`. (P02)
- **Server dell'applicazione** scelto nel `.env` con `APP_SERVER`: `gunicorn` (WSGI, `config.wsgi`, default) oppure `daphne` (ASGI, `config.asgi`, solo per WebSocket e Django Channels). Il server scelto sta in `requirements.txt` a versione fissata; se manca l'entrypoint si ferma con un messaggio chiaro. Cambiare server richiede solo il `.env` e un riavvio. `WEB_CONCURRENCY` (worker di gunicorn) e `APP_PORT` dal `.env`. La scelta si scrive nei Fatti di `PROGETTO.md`. (P13)
- Frontend (`angular/Dockerfile`): due stadi, build con Node, poi solo i file compilati, copiati nel volume del nginx condiviso. (P03)
- Registro privato `ghcr.io/fmc-info`. (P04)
- Tag: data e ora + hash breve del commit, `AAAA-MM-GG-HHMM-<hash>` (es. `2026-11-29-0530-a1b2c3d`). (P05)

## Servizi aggiuntivi di un sito
Servizi che girano in un container proprio oltre a backend, frontend, nginx e PostgreSQL condivisi (es. Photon per bartolomeo, un motore di ricerca, una coda). (P12)
- **Si dichiarano** nella tabella Servizi di `PROGETTO.md`: servizio, immagine con versione fissata, a cosa serve, istanza (del sito o condivisa sul server), dati e volumi, memoria e disco, variabili del `.env`, **stato in produzione**. Un servizio che non è nella tabella non si installa; un sito senza righe non ne ha.
- **In qualunque momento**, non solo alla nascita del sito: il lavoro che introduce un servizio (o ne cambia l'immagine, o lo toglie) aggiorna nello stesso commit la riga di `PROGETTO.md` e gli script in `deploy/services/`. Il revisore lo controlla.
- **Lo stato in produzione** (per i servizi del solo sito; per quelli condivisi vedi sotto) dice cosa c'è davvero sul server, ed è ciò che il controllo prima del rilascio confronta con la tabella:
  - `da installare`: dichiarato, non ancora sul server (lo scrive chi aggiunge il servizio o cambia l'immagine);
  - `installato <immagine:versione> il <data>`: lo scrive `/fmc:rilascio` dopo che l'utente ha installato e il servizio risponde;
  - `da togliere`: non serve più; la riga si cancella solo dopo che il container è stato tolto dal server.
  Al rilascio si installa ogni riga `da installare` e ogni riga la cui versione installata è diversa da quella dichiarata, e si toglie ogni riga `da togliere`.
- **Si installano con script nel repository**, in `deploy/services/<servizio>/`:
  - `compose.yml`: il container, con immagine a versione fissata, rete del server, volumi con nome, limite di memoria, `restart: unless-stopped`;
  - `install.sh`: crea volumi e dati iniziali (es. l'estratto di Photon per l'Italia) e avvia il container; si può rilanciare senza danni;
  - `README.md`: requisiti (RAM, disco, tempo del primo avvio), come si aggiorna, come si toglie.
  Script in inglese e LF (G09, G12). Per ora li lancia l'utente sul server, come `update-site.sh`.
- **In sviluppo**, due modi, scritti nella colonna Istanza della tabella Servizi:
  - servizio che il sito **legge soltanto** (mai POST, PUT, PATCH o DELETE dal sito: mappe, indirizzi, elenchi, cataloghi, es. Photon): si usa il container del server con un tunnel SSH, così i dati sono gli stessi della produzione e un'istanza sola basta per tutti; niente installazione sul PC. Le risposte non si copiano in fixture, test o log del progetto: i test usano risposte finte. Script del tunnel in `deploy/services/<servizio>/`, per Windows e per Linux (es. `tunnel.cmd` e `tunnel.sh`, stessa porta locale); nel `.env` di sviluppo l'indirizzo è `localhost:<porta del tunnel>`. È l'unica eccezione a G07;
  - servizio in cui il sito scrive (database, code, archivi di file): si avvia in locale con lo stesso `compose.yml`, oppure resta spento (indirizzo vuoto), mai l'istanza di produzione (G07).
- **Il codice parla col servizio solo da `common/integrations/<servizio>/`** (D31), con le variabili del `.env` chiamate per integrazione e non per fornitore (`GEOCODER_ACT`, `GEOCODER_DRIVER=photon`, `GEOCODER_URL`, `GEOCODER_TIMEOUT`), scritte in `.env.example`. Indirizzo vuoto o servizio che non risponde: la funzione si spegne o mostra un avviso, il resto del sito funziona; il guasto si logga `S`.
- **L'integrazione** di un servizio che il sito legge soltanto sta nei pacchetti da subito (`fmc-django` e `@fmc/ui`, I07, K03).
- Un servizio nuovo, tolto o con l'immagine cambiata si riporta nel rapporto prima del rilascio e si installa sul server **prima** del rilascio del codice che lo usa.

## Servizi condivisi fra più siti (P12)
Un servizio che serve a più siti ha una sola istanza sul server: oggi Photon, usato da fmcinfo e poi da bartolomeo.
- **Chi lo installa e lo aggiorna**: l'utente, sul server, con gli script di fmc-standards in `templates/services/<servizio>/`: `compose.yml` con l'immagine a versione fissata, `install.sh` rilanciabile, `README.md` con requisiti, aggiornamento, rimozione e manutenzione (per Photon la reindicizzazione periodica). La versione si decide **una volta**, in quegli script, e vale per tutti i siti; un aggiornamento si prova prima con un sito, poi si estende. Nessun sito lo installa, lo aggiorna o lo toglie da solo: `/fmc:rilascio` controlla soltanto che sia installato alla versione dichiarata e che risponda; se manca, si ferma e mostra il comando di installazione.
- **Dove sta**: cartella e container `shared-<servizio>` (oggi `shared-photon`), come `shared-nginx` e `shared-postgres`.
- **Rete**: la rete Docker comune dei siti (`app_net`), senza porte pubblicate verso l'esterno. In sviluppo si raggiunge con il tunnel SSH del sito (G07).
- **Nome con cui lo raggiungono i backend**: il nome del container sulla rete comune, `http://shared-<servizio>:<porta>` nel `.env` di produzione di ogni sito (es. `GEOCODER_URL=http://shared-photon:2322`); in sviluppo `http://localhost:<porta del tunnel>`.
- **Ogni sito che lo usa ha la sua riga** nella tabella Servizi di `PROGETTO.md`: istanza `condivisa (shared-<servizio>)`, immagine e versione uguali a quelle degli script di fmc-standards, variabili del `.env`, stato in produzione come per gli altri servizi. Nel sito restano solo gli script del tunnel (`deploy/services/<servizio>/tunnel.cmd` e `tunnel.sh`); `compose.yml` e `install.sh` stanno solo in fmc-standards.
- Si toglie dal server solo quando nessun sito ha più una riga che lo usa.

## Log di accesso e IP del visitatore (P14)
- I token nei link (reset della password, attivazione) stanno nel frammento dell'URL (AU05) e non devono mai finire in un log; per sicurezza anche i log non scrivono query string e referer. Il log di accesso di gunicorn non scrive né la query string né il referer (`--access-logformat` del modello `docker-entrypoint.sh`); il `log_format` di nginx del sito usa `$uri` (senza query) al posto di `$request` e non scrive `$http_referer`. Nota: dopo `try_files`, `$uri` è il file servito (`/it/index.csr.html`), non la pagina chiesta: finché un token sta ancora nel percorso (prima di AU05) va bene così, perché lo nasconde. Quando i token sono tutti nel frammento, si può loggare il percorso chiesto senza query con `map $request_uri $request_path { ~^(?<p>[^?]*) $p; }` e `$request_path` nel `log_format`.
- I servizi di terze parti (Analytics, tracciamenti) non si caricano sulle pagine con un token nell'indirizzo.
- L'IP del visitatore: nginx del sito passa `X-Forwarded-For $remote_addr`, mai `$proxy_add_x_forwarded_for` (il visitatore potrebbe aggiungere un IP falso e aggirare limiti e log); Django conta un solo proxy (`NUM_PROXIES=1`).
- `check-production.mjs` (copiato in `.claude/standards/`) controlla senza AI questa sezione, l'utente non root del backend (P02) e il `.env` fuori dalle immagini (P07); gira in `fmc-check`, nella CI e prima di ogni rilascio.

## Build e rilascio
- GitHub Actions costruisce e pubblica le immagini quando si crea un tag `release-AAAA-MM-GG-HHMM` (es. `release-2026-12-01-1530`), solo con la CI verde. Le note di rilascio si scrivono dai commit dall'ultimo tag. Nessun token sul PC; `create_docker.cmd` va dismesso. Il workflow, prima di costruire, verifica che il commit del tag sia già su `main` (`git merge-base --is-ancestor "$GITHUB_SHA" origin/main`) e altrimenti si ferma: un tag messo per errore su un altro ramo non pubblica immagini né sposta `latest`. (P06)
- `.env` solo sul server, permessi `600`, escluso dall'immagine (`.dockerignore`). (P07, G06)
- Prima del deploy: immagini reali su un database temporaneo partendo dallo stato di produzione; migrazioni di dati quando servono. La prova si fa **sul server**: copia del database del sito in un database temporaneo, `migrate` con l'immagine nuova, esito, cancellazione del temporaneo. I dati personali non escono dal server e il PC non ha dati di produzione (G07). Finché lo script non c'è, la prova la fa l'utente a mano. (P08, Q05)
- Rilascio con `update-site.sh` su FMCprod01: backup del database, scarica l'immagine, riavvia, controlla. Per ora lo lancia l'utente a mano; Claude prepara il comando, poi controlla il risultato. (P09)
- **Ritorno indietro**: `update-site.sh` accetta il tag dell'immagine precedente. Le migrazioni restano compatibili con la versione precedente del codice (prima si aggiunge; la rimozione di campi e tabelle arriva in un rilascio successivo), così basta rimettere l'immagine vecchia senza toccare il database. Il ripristino del backup è l'ultima risorsa. (P11)
  - Togliere `null` a una colonna (`NOT NULL`) rompe l'immagine precedente, che può ancora scrivere `NULL`: si fa in due rilasci, prima il `default` con `null` ancora ammesso, poi il `NOT NULL`. Lo stesso vale per un campo nuovo obbligatorio senza default e per un campo tolto (prima smetti di usarlo, poi lo togli).
  - Una migrazione si annulla solo con l'immagine che la contiene: se il ritorno indietro richiede `migrate`, va lanciato con l'immagine nuova **prima** di cambiarla, e va scritto in `docs/prossimo-rilascio.md`.
- Il flusso si esegue con `/fmc:rilascio`; i comandi verso il server, il registro e i tag chiedono sempre conferma (H06) e non partono mai in modo autonomo (Q08).
- Il controllo dopo il riavvio chiama `/api/health/` (deve rispondere `200` entro pochi tentativi); se non risponde lo script lo segnala e non considera il rilascio riuscito. (P10)

## Header di sicurezza (P15)
- Il file nginx del sito aggiunge a ogni risposta, comprese quelle dei file statici del frontend: `Content-Security-Policy` con almeno `frame-ancestors 'none'` (più `X-Frame-Options: DENY` per i browser vecchi), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (o un valore più restrittivo, come `same-origin` o `no-referrer`: va bene senza deroga), `Strict-Transport-Security` sul blocco HTTPS. Così nessun altro sito può incorniciare le pagine (clickjacking) e il browser non indovina i tipi dei file.
- La CSP completa (script, stili, font, immagini, connessioni) elenca solo le origini usate dalle integrazioni accese (iubenda, Google, mappe); si prova prima in `Content-Security-Policy-Report-Only` e si guarda la console del browser su tutte le pagine.
- `add_header` dentro un `location` cancella quelli del blocco `server`: gli header si mettono in un file incluso (`include snippets/security-headers.conf`) in ogni `location` che ne aggiunge altri.
- Lo snippet aggiunge anche `Permissions-Policy: camera=(), microphone=(), geolocation=()`; si allarga solo per una funzione che li usa, scritta in `PROGETTO.md`. Gli header li mette nginx, anche su `/api/` e sull'admin: nessun middleware di Django li ripete. (P16)
- **Documenti riservati** (D50): una `location` `internal` sulla cartella privata, raggiungibile solo dall'`X-Accel-Redirect` di Django, mai da un indirizzo del browser.

## Protezione del server
- Il blocco degli IP malevoli vale per tutti i siti e sta sul server, prima di Django: `limit_req` di nginx (solo sugli URL delle azioni anonime: login, reset, contatti, registrazione) + fail2ban che legge i log di nginx e banna l'IP nel firewall. Il limite ai tentativi dentro Django resta per sito (`django.md`). (D22)
- Ogni sito ha il proprio database e il proprio utente nel PostgreSQL condiviso; nessun sito legge i dati degli altri.

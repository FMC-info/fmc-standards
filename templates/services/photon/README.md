# Photon condiviso (`shared-photon`)

Ricerca degli indirizzi su dati OpenStreetMap, usata dai siti con l'integrazione geocoding (I07). Un'istanza sola sul server per tutti i siti (P12): container `shared-photon` sulla rete `app_net`, senza porte pubblicate.

I comandi si lanciano **sul server** (Linux): non ci sono versioni per Windows. Dal PC si arriva al server con `ssh`, uguale su Windows e su Linux.

## Impostazioni
`compose.yml` è allineato a `shared-photon` del server attuale (Q45, 15/12/2026): `IMPORT_MODE=jsonl`, `REGION=italy`, `LANGUAGES=it`, heap Java `-Xms256m -Xmx1g`, limite del container 1,5 GB senza swap in più (`mem_limit` e `memswap_limit`), priorità della CPU più bassa dei siti (`cpu_shares: 256`). Due differenze volute rispetto al server attuale:
- **versione fissata** (`rtuszik/photon-docker:2.4.0`) al posto di `latest`, che cambia immagine a ogni riavvio;
- **nessuna ricostruzione all'avvio**: l'indice si costruisce una volta, quando il volume è vuoto, e si rifà solo con `install.sh --reindex` (`FORCE_UPDATE=TRUE`). `UPDATE_STRATEGY=DISABLED` vale solo per la modalità `db` dell'immagine; resta scritto perché un passaggio futuro a `db` non aggiorni da solo.

Perché `jsonl`: per la sola Italia il server degli indici non ha un indice già pronto (modalità `db`), quindi l'immagine lo costruisce nel container dai dati OpenStreetMap. Per l'immagine la modalità `jsonl` è sperimentale.

## Requisiti: memoria e disco
**Da decidere** con la scelta del server nuovo. Da tenere presente:
- **Disco**: l'indice costruito, più lo spazio per i dati scaricati durante la costruzione e per una ricostruzione (`--reindex`). `install.sh` avvisa sotto gli 8 GB liberi.
- **Memoria**: il limite del container (1,5 GB, sopra l'heap di 1 GB) più la memoria che il sistema usa per tenere in cache i file dell'indice, più siti e PostgreSQL.

## Prima di installare
- Docker con `docker compose`, rete `app_net` già creata (`templates/server/README.md`).
- Il primo avvio scarica i dati e costruisce l'indice: può richiedere molto tempo, e fino ad allora Photon non risponde.

## Installazione e aggiornamento
1. Copia questa cartella sul server in `~/sites/shared-photon/`.
2. `~/sites/shared-photon/install.sh`

Lo script si può rilanciare: il volume `shared_photon_data` resta, il container si ricrea solo se sono cambiati il compose o l'immagine. Finisce quando `http://shared-photon:2322/status` risponde.

**Cambiare versione**: si cambia `image:` in `compose.yml` (in fmc-standards, per tutti i siti), si prova prima con un sito, poi si rilancia `install.sh` e si aggiorna la colonna «Immagine e versione» della tabella Servizi di ogni `PROGETTO.md` che lo usa.

## Nei siti
- `.env` di produzione: `GEOCODER_URL=http://shared-photon:2322` (mai `localhost`, che nel container è il backend stesso).
- Tabella Servizi di `PROGETTO.md`: istanza `condivisa (shared-photon)`, immagine e versione di `compose.yml`.
- In sviluppo: tunnel SSH verso il container (`deploy/services/photon/tunnel.cmd` e `tunnel.sh` del sito), `GEOCODER_URL=http://localhost:<porta del tunnel>`.

## Aggiornare l'indice (operazione pianificata)
Un riavvio, anche del server, non ricostruisce l'indice: si costruisce solo con il volume vuoto o con `FORCE_UPDATE=TRUE`. Ogni qualche mese:
```
~/sites/shared-photon/install.sh --reindex
```
Lo script ricostruisce l'indice con `FORCE_UPDATE=TRUE`, aspetta che Photon risponda e poi ricrea il container con `FORCE_UPDATE=FALSE`: se restasse `TRUE`, ogni riavvio ricostruirebbe l'indice da capo. Se Photon non risponde entro l'attesa, lo script lo dice: quando risponde si rilancia `install.sh` senza `--reindex`. Durante la ricostruzione Photon non risponde: i siti mostrano il campo indirizzo scrivibile a mano (I07). È un'operazione pianificata del server: si elenca come le altre in `docs/prossimo-rilascio.md` dei siti (P17).

## Togliere
Solo quando nessun sito ha più una riga che lo usa (P12):
```
docker compose --project-name shared-photon -f ~/sites/shared-photon/compose.yml down
docker volume rm shared_photon_data
```

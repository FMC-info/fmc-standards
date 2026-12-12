# Photon condiviso (`shared-photon`)

Ricerca degli indirizzi su dati OpenStreetMap, usata dai siti con l'integrazione geocoding (I07). Un'istanza sola sul server per tutti i siti (P12): container `shared-photon` sulla rete `app_net`, senza porte pubblicate.

I comandi si lanciano **sul server** (Linux): non ci sono versioni per Windows. Dal PC si arriva al server con `ssh`, uguale su Windows e su Linux.

## Requisiti
- Docker con `docker compose`, rete `app_net` già creata (`templates/server/README.md`).
- Disco: alcuni GB per l'indice dell'Italia (`REGION=it`); `install.sh` avvisa sotto gli 8 GB liberi.
- Memoria: limite del container 1 GB e heap Java 768 MB (`PHOTON_MEM_LIMIT`, `PHOTON_HEAP`). Su un server da 2 GB non si alzano senza togliere memoria agli altri servizi.
- Il primo avvio scarica l'indice: può richiedere molto tempo, e fino ad allora Photon non risponde.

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
L'aggiornamento automatico è spento (`UPDATE_STRATEGY=DISABLED`): un riavvio non riscarica mai l'indice. Ogni qualche mese:
```
~/sites/shared-photon/install.sh --reindex
```
Durante il nuovo scaricamento Photon non risponde: i siti mostrano il campo indirizzo scrivibile a mano (I07). È un'operazione pianificata del server: si elenca come le altre in `docs/prossimo-rilascio.md` dei siti (P17).

## Togliere
Solo quando nessun sito ha più una riga che lo usa (P12):
```
docker compose --project-name shared-photon -f ~/sites/shared-photon/compose.yml down
docker volume rm shared_photon_data
```

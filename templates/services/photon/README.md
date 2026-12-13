# Photon condiviso (`shared-photon`)

Ricerca degli indirizzi su dati OpenStreetMap, usata dai siti con l'integrazione geocoding (I07). Un'istanza sola sul server per tutti i siti (P12): container `shared-photon` sulla rete `app_net`, senza porte pubblicate.

I comandi si lanciano **sul server** (Linux): non ci sono versioni per Windows. Dal PC si arriva al server con `ssh`, uguale su Windows e su Linux.

## Versione provvisoria
`compose.yml` fissa `rtuszik/photon-docker:2.4.0`, `REGION=it` e i limiti di memoria **in modo provvisorio**: la versione viene dal Docker Hub, non dal server. Si sostituiscono con quelli di `shared-photon` che gira oggi (domanda Q45 del foglio delle regole), letti sul server con:
```
docker inspect shared-photon --format '{{.Config.Image}} {{json .Config.Env}} {{.HostConfig.Memory}}'
```
Da sapere: per Photon 1.x il server degli indici di GraphHopper non elenca un indice già pronto per la sola Italia, ma solo quello dell'Europa (e l'indice mondiale). L'Italia da sola si ottiene con la modalità `jsonl` dell'immagine (`IMPORT_MODE=jsonl`, che costruisce l'indice nel container ed è sperimentale) o con un indice preparato a parte: quale delle due usa il server attuale lo dice il comando qui sopra.

## Requisiti: memoria e disco
Servono per scegliere la taglia del server nuovo. Numeri pubblici, dalla pagina degli indici di GraphHopper e dalla documentazione di Photon (12/12/2026):

| Indice | Scaricamento (compresso) | Disco dopo l'estrazione | Memoria consigliata |
|---|---|---|---|
| Mondo | circa 61 GB | circa 95 GB (fino a circa 220 GB secondo la documentazione di Photon) | 64 GB per un uso pieno; si può con meno alzando l'heap |
| Europa | circa 31 GB | non indicato (in proporzione, circa 50 GB) | non indicata |
| Italia | nessun indice già pronto per 1.x | da misurare sul server attuale | da misurare sul server attuale |

Regole pratiche, valide per qualunque indice:
- **Disco**: l'indice estratto, più lo spazio per scaricare quello nuovo quando lo si rinnova (con `UPDATE_STRATEGY=PARALLEL` il doppio dell'indice; con il rinnovo pianificato di questo modello, l'archivio scaricato più l'indice). `install.sh` avvisa sotto gli 8 GB liberi.
- **Memoria**: l'heap Java (`PHOTON_HEAP`, oggi 768 MB) più la memoria che il sistema usa per tenere in cache i file dell'indice: più l'indice sta in memoria, più le ricerche sono veloci. Il limite del container (`PHOTON_MEM_LIMIT`, oggi 1 GB) deve stare sopra l'heap.

**Misure dell'Italia sul server attuale** (da aggiungere all'uscita di Q45, poi si scrivono qui):
```
docker system df -v | grep shared_photon_data
docker stats --no-stream shared-photon
```
La prima dà lo spazio occupato dall'indice, la seconda la memoria usata da Photon in quel momento (meglio dopo qualche ricerca). Per il server nuovo: disco almeno il doppio dell'indice misurato, più gli altri servizi; memoria almeno il limite del container di Photon più quella dei siti e di PostgreSQL.

- Docker con `docker compose`, rete `app_net` già creata (`templates/server/README.md`).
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

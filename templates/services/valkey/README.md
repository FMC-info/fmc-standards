# Valkey condiviso (`shared-valkey`)

Valkey 9: fork di Redis con licenza BSD-3-Clause, stesso protocollo e indirizzo `redis://`. Redis 8 non ha più una licenza permissiva (C09). Serve **solo come canale della chat** dei siti che ne hanno una (P19): porta i messaggi WebSocket da un processo all'altro del backend con `channels_redis`. Cache e contatori dei limiti restano nel database del sito (D22), e qui non va nient'altro. Un'istanza sola sul server per tutti i siti (P12): container `shared-valkey` sulla rete `app_net`, senza porte pubblicate.

I comandi si lanciano **sul server** (Linux): non ci sono versioni per Windows. Dal PC si arriva al server con `ssh`, uguale su Windows e su Linux.

## Un database, un utente e un prefisso per sito
Ogni sito ha il suo numero di database, il suo utente con la sua password e le sue chiavi sotto `<sito>:`. L'utente vede **solo** le chiavi con quel prefisso, **anche nei nomi**: ha solo i comandi che usa `channels_redis` (`RedisChannelLayer`), scritti uno per uno in `install.sh`, e nessun altro. Un elenco di permessi tolti (`+@all` meno i comandi pericolosi) non basta: `SCAN` e `RANDOMKEY` restituiscono i nomi delle chiavi di tutti i siti, perché i prefissi delle ACL non li filtrano, e `FUNCTION`, `SCRIPT`, `DBSIZE`, `MEMORY` e `INFO` mostrano o cambiano quello che hanno gli altri. Sono negati anche il pub/sub, `KEYS`, `FLUSHALL`, `CONFIG` e ogni altro comando; i comandi chiamati da uno script `EVAL` passano dallo stesso elenco. L'utente `default` risponde solo a `PING`, che serve al controllo di salute. I numeri di database tengono in ordine le chiavi; la barriera vera sono gli utenti.

| Database | Sito | Utente e prefisso | `REDIS_URL` di produzione |
|---|---|---|---|
| 0 | nessuno: è quello che si usa quando il numero manca, resta vuoto | | |
| 1-15 | liberi: un sito nuovo prende il primo libero e aggiunge la riga qui | | |

Nel sito:
- `.env` di produzione: `REDIS_URL=redis://<sito>:<password>@shared-valkey:6379/<database>`. La password è la stessa di `sites.env` e si genera con `openssl rand -hex 32`, uguale su Windows (Git Bash) e su Linux: solo lettere e cifre, almeno 32 caratteri.
- `CHANNEL_LAYERS`: `channels_redis.core.RedisChannelLayer` (mai `RedisPubSubChannelLayer`, che usa il pub/sub negato), con `"prefix": "<sito>:"` nella configurazione. Senza il prefisso `channels_redis` scrive sotto `asgi` e Valkey risponde `NOPERM`.
- Tabella Servizi di `PROGETTO.md`: istanza `condivisa (shared-valkey)`, immagine e versione di `compose.yml`, variabile `REDIS_URL`.
- `channel_layer.flush()`, che usa `KEYS`, non si usa contro questa istanza: serve solo nei test, con il canale in memoria.

## Requisiti
- Memoria: al massimo 128 MB di dati (`--maxmemory`), container limitato a 256 MB senza swap. A memoria piena Valkey scarta prima le chiavi più vicine alla scadenza (`volatile-ttl`): i messaggi in transito (60 secondi) prima dei gruppi (un giorno).
- Disco: solo l'immagine (circa 50 MB). Nessun volume: le chat stanno in PostgreSQL, qui passano soltanto.
- Docker con `docker compose` e la rete `app_net` già creata (`templates/server/README.md`).
- Primo avvio: pochi secondi.

## Installazione e aggiornamento
1. Copia questa cartella sul server in `~/sites/shared-valkey/`.
2. Crea `~/sites/shared-valkey/sites.env` da `sites.env.example`, con una riga `<sito>=<password>` per sito. Poi `chmod 600 sites.env`: il file contiene le password e non va mai in git.
3. `bash ~/sites/shared-valkey/install.sh`

`install.sh` si può rilanciare. Fa questi passi:
- scrive `users.acl` da `sites.env`, con solo l'impronta SHA-256 delle password;
- ricrea il container quando gli utenti cambiano;
- controlla che `default` risponda solo a `PING`;
- controlla che ogni sito scriva sotto il suo prefisso e da nessun'altra parte;
- controlla che ogni sito non veda i nomi delle chiavi degli altri (`SCAN`, `RANDOMKEY`, `KEYS`, `DBSIZE` rifiutati).

Rifiuta un `sites.env` senza permessi `600`, un nome o una password non validi e i siti ripetuti.

**Aggiungere un sito**: una riga in `sites.env`, una riga nella tabella qui sopra, `install.sh`, poi `REDIS_URL` e il prefisso nel sito. Lo stesso per **cambiare una password**: va cambiata nei due posti.

**Cambiare versione**: si cambia `image:` in `compose.yml` (in fmc-standards, per tutti i siti), si copia la cartella sul server, si rilancia `install.sh` e si aggiorna la tabella Servizi di ogni `PROGETTO.md` che lo usa.

**`channels_redis` e Valkey**: la documentazione di `channels_redis` chiede un server Redis 5 o successivo e non dichiara Valkey. Con `valkey/valkey:9.2.2-alpine` e `channels_redis` 4.3.0 funziona: provato con il test di P19 di fmc-standards (`tests/server.test.mjs`, un Valkey vero con gli utenti scritti da `install.sh`). Il test si rilancia prima di ogni cambio di versione di Valkey o di `channels_redis`.

## Se non risponde
Una chat scritta secondo P19 continua con l'aggiornamento periodico del browser, e i messaggi si salvano lo stesso perché stanno nel database. Con `REDIS_URL` vuota il sito usa il canale in memoria, che basta finché il backend gira in un processo solo.

## In sviluppo
`REDIS_URL` resta vuota: canale in memoria. Mai l'istanza del server, perché il sito ci scrive (P12). Per provare più processi sul PC servono `docker network create app_net`, `sites.env` e `install.sh` in locale, poi il backend dalla sua immagine in due container sulla stessa rete. La porta di Valkey non è pubblicata, quindi `runserver` non lo raggiunge.

## Togliere
Solo quando nessun sito ha più una riga nella tabella qui sopra:
```
docker compose --project-name shared-valkey -f ~/sites/shared-valkey/compose.yml down
```

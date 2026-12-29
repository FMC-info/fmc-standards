# Log di audit

Fonte: scheda "Log di audit" del foglio (L01-L24). Struttura e codici di bartolomeo, formato dei dati e visualizzazione di fmcinfo.

## Dove sta
- **Scrittura**: modulo unico `common/logging/` (vocabolario, costanti, `log_event()`, aiuti per record, molti-a-molti e blocchi). È l'unica via per scrivere un log. [fmc: un solo modo di scrivere i log] (L01)
- **`common` non conosce il modello dei log** (D02): `log_event()` valida codice e dati e invia il segnale `audit_event` di `common/signals.py` con tutto il contenuto della riga; il receiver in `apps/system/log/` salva la riga nella stessa transazione. Il segnale si invia con `send()`, non `send_robust()`: se la riga non si salva l'errore risale, come con una scrittura diretta. Un test verifica che il receiver sia collegato. Con il pacchetto, segnale `audit_event` e receiver stanno in `fmc_django.system.log`: `common/signals.py` non serve più per il log. [fmc: app indipendenti] (L01, D02)
- **Codici propri del progetto** (numeri 04-89, L05): un file unico `common/log_codes.py`, con le costanti raggruppate per app e oggetto, sia prima sia dopo il pacchetto. Il pacchetto contiene solo i codici riservati (01-03, 90-99). Sono costanti: `common` le può tenere senza conoscere modelli o app (D02). [fmc: codici in un posto solo] (L01)
- **Modello, API, pagina di gestione, svecchiamento e test del registro**: `apps/system/log/` (label `core` dove esisteva già) finché il pacchetto `fmc-django` non c'è; poi l'app `fmc_django.system.log` del pacchetto, con etichetta **`fmc_log`** e tabelle sue, che contiene anche codici e `log_event()`: da lì `common/logging/` sparisce e tutte le app scrivono con `from fmc_django.system.log import log_event` (Q25). Un progetto con log già scritti li copia una volta nella tabella nuova con una migrazione di dati del progetto, provata su PostgreSQL temporaneo (P08); la tabella vecchia si toglie in un rilascio successivo, dopo il backup (P11). Pagina dei log in `@fmc/ui/log`. [fmc: registro uguale in ogni sito] (L01, K09)
- Quando esisterà `fmc-django`, il modulo e l'app stanno nel pacchetto; le sigle delle app e degli oggetti propri (L33) restano nei settings del progetto. [fmc: niente codice di un solo progetto nei pacchetti] (K06)

## Il codice
Otto caratteri, sempre: `APP OG NN S`, per esempio `REGCL02I` (app anagrafiche, tabella clienti, record modificato, informazione). [Nei pacchetti da: fmc-django 0.8.0, K10]: fino ad allora un sito tiene il formato di prima (`DOM SS NN S`, con i sottosistemi `DB`, `FL`, `ML`, `AU`, `EX`) e non lo cambia a mano. [fmc: codici brevi e filtrabili] (L02)

| Parte | Lunghezza | Significato |
|---|---|---|
| App | 3 | chi emette: l'app Django (`REG`, `PLN`, `ACC`, `SYS`...). Una sigla per app, dichiarata da ogni progetto |
| Oggetto | 2 | su cosa: una **tabella** dell'app, oppure un **sottosistema** per ciò che non è una tabella. Sigle dall'elenco unico (L33) |
| Numero | 2 | **quale** operazione; i numeri riservati sono uguali per tutti gli oggetti |
| Severità | 1 | **com'è andata**: vedi sotto |

- Lo stesso numero indica la stessa operazione: `PLNML04I` riepilogo inviato, `PLNML04E` invio fallito. [fmc: codici prevedibili] (L04)
- Numeri riservati, uguali per ogni app e per ogni oggetto: [fmc: codici prevedibili] (L05, L12)

  | Numero | Severità | Operazione |
  |---|---|---|
  | 01 | I | record creato |
  | 02 | I | record modificato |
  | 03 | I | record eliminato |
  | 04-89 | | operazioni proprie dell'oggetto |
  | 90 | W | dati rifiutati dalla validazione (400) |
  | 91 | W | vincolo del database violato |
  | 92 | W | cancellazione bloccata da record collegati |
  | 93 | W | accesso negato (401, 403) |
  | 94 | W | risorsa inesistente (404) |
  | 95 | W | richiesta non ammessa (405, 409, 429, altri 4xx) |
  | 99 | E | eccezione non gestita (500) |

  - `01`-`03` valgono solo per le tabelle: un sottosistema parte da `04`.
  - Dal `90` in su sono le anomalie. L'oggetto è la tabella della vista che ha rifiutato la richiesta (il modello del suo queryset); una vista senza tabella usa il sottosistema `RQ`, e l'accesso negato prima di arrivare a una vista `AU`.
  - Per `01`-`03` e `90`-`99` non si scrivono costanti: il codice si compone dalla sigla dell'app, da quella della tabella e dal numero. Le costanti servono solo ai numeri propri (`04`-`89`).

  Le richieste rifiutate di utenti **anonimi** vanno sulla console, non nel database, salvo i `4xx` che una vista con un limite di richieste suo produce **dopo** il conteggio del limite (sotto): sono soprattutto scanner e bot, che proverebbero gli endpoint di gestione e riempirebbero il log. Nel database finiscono solo i rifiuti di utenti autenticati. I tentativi di login e i codici della doppia chiave sbagliati non passano di qui: la vista risponde senza sollevare un'eccezione e la riga, una sola per tentativo, la scrive il ricevente del segnale (`login_failed`, `mfa_failed` di `fmc_django.auth`) con il codice del dominio dell'account. Una vista che registra da sé un rifiuto lo restituisce così, senza sollevarlo, perché il gestore non scriva una seconda riga generica. [Conv: owasp-logging] (L12)
  - **Sempre sulla console**, con ogni metodo: `401`, `403`, `404`, `406` e `429`. Possono arrivare senza limite di numero: il `429` è proprio la risposta a chi ha superato il limite, e il `403` del CSRF e il `406` arrivano prima del conteggio. [Conv: owasp-logging] (L12)
  - **Sollevati prima del controllo del limite**: ogni `4xx` che DRF solleva mentre controlla la richiesta, prima del metodo della vista (nell'`initial()` della vista: formato della risposta, versione, autenticazione, permessi, il limite stesso), va sulla console, qualunque sia il codice: quella richiesta non ha consumato il limite, quindi niente ne limita il numero. Vale anche per un permesso che rifiuta con un `400` (B-16 di bartolomeo, il `406`). [fmc: database non riempito da attacchi] (L12)
  - **Anonimo in lettura** (`GET`, `HEAD`, `OPTIONS`): **ogni** `4xx` solo sulla console. Un elenco pubblico non ha limite di richieste: con i filtri che rispondono `400` (D41), un anonimo scriverebbe una riga nel database a ogni richiesta. [fmc: database non riempito da attacchi] (L12)
  - **Anonimo in scrittura** (`POST`, `PUT`, `PATCH`, `DELETE`): un `4xx` resta nel database **solo se lo produce il metodo della vista**, dopo il conteggio, **e la vista ha un limite di richieste suo**, letto dal codice della vista al momento dell'errore e non da un elenco scritto a mano. Per esempio il `400` di un modulo contatti non valido, o di una richiesta di login senza email (il serializer solleva l'errore): lì il limite fa da tetto. Tutti gli altri `4xx` anonimi, anche in scrittura, vanno solo nella console: per esempio un `405` su `/api/company/…` o su `/api/health/`, che non hanno limite e non devono riempire il log. [fmc: database non riempito da attacchi] (L12)
    - **Limite della vista**: senza un limite globale (`DEFAULT_THROTTLE_CLASSES` vuoto in `REST_FRAMEWORK`, solo scope per vista, D22, come fmcinfo) basta `throttle_classes` non vuoto. Se il progetto ha un limite globale, conta solo un limite dichiarato nella vista stessa (`throttle_classes` o `throttle_scope` scritti nella classe, non ereditati dalle impostazioni): il limite globale c'è su tutte e non distinguerebbe niente. Uno `ScopedRateThrottle` conta solo se la vista ha il suo scope: senza, DRF lascia passare tutto. [fmc: database non riempito da attacchi] (L12)
    - **Tetto**: al massimo tante righe per IP al giorno quante ne permette il limite più alto fra le viste anonime in scrittura che tengono il `4xx` nel database, escluse quelle che vanno sempre nella console (i report CSP, sotto). Per esempio in fmcinfo `THROTTLE_MFA_VERIFY` e `THROTTLE_CONTACT` a 10/min: 10 per 1.440 minuti, circa 14.400 righe. Il tetto vale **per IP e per vista**: ogni vista anonima con limite ha il suo contatore, quindi le viste si sommano e il massimo per IP è la somma dei limiti di tutte quelle che tengono il `4xx` nel database; nella riga di `PROGETTO.md` si scrivono il tetto per vista e la somma. Si calcola per progetto e si scrive nella riga di L12 nella tabella Scelte e deroghe di `PROGETTO.md`, con la vista e il limite da cui viene; chi alza un limite o aggiunge una vista anonima in scrittura aggiorna la riga. [fmc: database non riempito da attacchi] (L12)
    - **Eccezione, report CSP**: i `4xx` della vista che riceve i report della Content-Security-Policy (P15) vanno sempre nella console, anche se la vista ha un limite: un report malformato è rumore dei browser, non un tentativo da tracciare. La vista lo dichiara con `anonymous_rejections_in_console = True`. [fmc: report CSP leggibili] (L12)
  - Quando un `4xx` va nella console e la richiesta ha fatto fallire un ricevente di segnale (D42), la console mostra il traceback completo, scritto da chi chiama `send_robust()`; nel database, quando la riga c'è, basta il tipo di errore, senza traceback. [fmc: errori dei riceventi non persi] (L12)
  - Lo applica il gestore delle eccezioni comune di fmc-django, `fmc_django.common.exceptions.exception_handler` [Nei pacchetti da: fmc-django 0.6.0, K10]; nei progetti con una versione precedente, il gestore del progetto (fmcinfo lo fa già). [fmc: una sola copia nel pacchetto] (L12)

- L'entità (la tabella con il nome intero, `app_label.Model`) resta anche nel suo campo, filtrabile: la sigla nel codice serve a leggere e a filtrare in fretta, il campo a non dipendere dall'elenco delle sigle. [fmc: tabelle filtrabili] (L05)
- Un codice ha un solo significato. Un test di integrità del registro fallisce se app, oggetto, severità o numero non sono nel vocabolario, se una tabella tracciata non ha la sigla, se una sigla vale per due oggetti, o se due costanti hanno lo stesso codice con significati diversi. [fmc: un codice, un significato] (L11, L20)
- L'elenco leggibile dei codici lo stampa il comando del pacchetto `python manage.py log_codes` (riservati e propri del progetto, con il significato): nessun elenco committato. [Nei pacchetti da: fmc-django 0.5.0, K10] [fmc: elenco dei codici sempre attuale] (L26)

- **Elenco unico delle sigle degli oggetti** (L33). Una sigla ha un solo significato in tutto il progetto: [fmc: un codice, un significato] (L33)

  | Sigla | Oggetto |
  |---|---|
  | `FL` | file |
  | `ML` | posta |
  | `AU` | accesso |
  | `EX` | servizi esterni |
  | `RQ` | richiesta a una vista senza tabella |
  | `DB` | **vietata**: era «scritture» nel formato di prima, così un codice vecchio non coincide mai con uno nuovo |

  - Queste sono le sigle comuni a tutti i siti; le tabelle delle app del pacchetto prendono la loro sigla qui quando esce la versione che le usa.
  - Le tabelle del progetto hanno la sigla in un elenco solo, nei settings del progetto accanto alle sigle delle app (`FMC_LOG_DOMAINS`): `FMC_LOG_OBJECTS`, un dizionario scritto per esteso con una riga per tabella, `"app_label.Model": "CL"`: mai sparse nelle app, mai una sigla per due tabelle, mai una sigla comune riusata. `python manage.py log_codes` stampa l'elenco intero (L26).
  - Una tabella tracciata senza sigla fa fallire il test di integrità (L11).
  - `check-rules` dà errore se in `FMC_LOG_OBJECTS` due tabelle hanno la stessa sigla, se una sigla non è di due lettere maiuscole o se riusa una sigla comune o `DB`.
- **I log già scritti non si convertono** (siti in preproduzione, deciso il 23/12/2026): le righe con il formato di prima restano leggibili nella pagina e si filtrano per entità; il codice vecchio non si riscrive e nessuna migrazione lo tocca. [fmc: nessuna conversione prima della produzione] (L02)

## Severità
| Lettera | Nome | Quando |
|---|---|---|
| `I` | informazione | operazione riuscita, cancellazioni comprese (L06) |
| `W` | avviso | anomalia gestita: richiesta rifiutata, login fallito, dato scartato |
| `E` | errore | un'operazione non è riuscita (invio email, PDF, chiamata esterna) |
| `S` | grave | il sito funziona ma una funzione non è utilizzabile (es. le chiamate a reCAPTCHA falliscono) |
| `F` | fatale | il sito o un servizio non funziona |

 [fmc: codici prevedibili] (L03)

## Cosa si logga
- **Creazione, modifica e cancellazione** di ogni record gestito, dai signal dell'app (`signals.py`): le modifiche si catturano in `pre_save` e si scrive **una riga sola** in `post_save`, così un salvataggio fallito non lascia righe orfane. [fmc: tracciamento trasversale: cattura ogni salvataggio] (L17)
- **Una modifica che non cambia nulla non si logga.** [fmc: log senza rumore] (L07)
- **Molti-a-molti**: aggiunte, rimozioni e svuotamenti (`m2m_changed`). [fmc: tracciamento completo] (L15)
- **Operazioni in blocco**: una riga di riepilogo con i conteggi, dentro `bulk_operation()`, che sospende le righe per singolo record. [fmc: operazioni in blocco tracciate] (L16)
- **Niente scorciatoie sui modelli tracciati**: `bulk_create`, `bulk_update`, `queryset.update()` e `queryset.delete()` saltano `save()`, `delete()` e i segnali, quindi il log, senza errori visibili; `queryset.delete()` salta anche le protezioni scritte nel `delete()` del modello. Su un modello registrato con `track_model()` si salva record per record, oppure si lavora dentro `bulk_operation()` con la riga di riepilogo (L16), o si scrive a mano la riga dell'evento (L27). Vale anche quando la scorciatoia arriva da un consiglio di prestazioni. `check-rules` dà errore per `bulk_create` e `bulk_update` su un modello tracciato fuori da `bulk_operation()`, e un avviso per `update()` e `delete()` su un suo queryset. [fmc: nessuna modifica non tracciata] (L30)
- **Un evento, una riga**, scritta da chi conclude l'operazione; chi la avvia scrive solo il fallimento (un PDF riuscito lo registra chi lo archivia). Un elenco di righe figlie sostituito in blocco (`delete` + `bulk_create`, che non emettono segnali) si confronta prima: identico, nessuna scrittura e nessuna riga; altrimenti una riga con aggiunti, rimossi e invariati. [fmc: un evento, una riga] (L27)
- **Richieste rifiutate ed errori**: il gestore delle eccezioni comune (D20) logga ogni esito con i numeri 90-99, attribuendolo al dominio dell'app che serviva la richiesta. [Conv: owasp-logging] (L12)
- **Login fallito**: avviso `W` con il motivo; la password non compare mai. [Conv: owasp-logging] (L13)
- **Operazioni proprie** (email inviate, PDF generati, chiamate esterne, ricalcoli): un codice dal 04 in su.
- **Chi ha chiesto l'azione**: ogni riga dice quale utente l'ha chiesta (`created_by`, `created_by_name`, L22), preso dal contesto della richiesta e non passato a mano. Una riga scritta fuori da una richiesta dice chi l'ha avviata: il comando di management con il suo nome, un utente anonimo come «anonimo»; mai un autore vuoto. [Nei pacchetti da: fmc-django 0.8.0, K10] [fmc: ogni azione ha un autore] (L32)
- **Ogni anomalia dice qual è il problema e su quale record**: una riga dal `90` in su porta il motivo leggibile (i campi rifiutati con il loro messaggio, il vincolo violato, i record collegati che bloccano con il loro numero) e, quando la richiesta riguarda un record, la tabella e la chiave (`entity`, `object_id`) con il nome secondo L31. I valori restano oscurati come dice L10. [Nei pacchetti da: fmc-django 0.8.0, K10] [fmc: anomalie comprensibili] (L32)

## Il contenuto
Ogni riga ha un testo di sintesi per la lettura rapida e un JSON strutturato per il dettaglio. [fmc: lettura rapida e dettaglio] (L08, L18)

```json
{
  "action": "update",
  "info": "Contract 'Rossi 2026'",
  "changes": [{ "field": "status", "label": "Status", "old": "Bozza", "new": "Accettato" }],
  "data": null
}
```

- `action`: verbo da un elenco fisso (`create`, `update`, `delete`, `m2m_add`, `m2m_remove`, `m2m_clear`, `bulk`, `login`, `login_failed`, `logout`, `rejected`, `error`, più quelli propri del progetto). [fmc: azioni da un elenco fisso] (L18)
- `changes`: un elemento per campo cambiato; i campi a scelta con l'**etichetta leggibile**, non il valore grezzo. [fmc: modifiche leggibili] (L14)
- `data`: alla cancellazione, **copia intera dei dati** del record con le FK risolte, recuperabile a mano. I file caricati non si copiano: si registra il percorso (il file segue D27). [fmc: cancellazioni recuperabili] (L09)
- Testo di sintesi: `VERBO | 'nome' | Tabella | percorso` (per i record con dati personali, `Model #id` al posto del nome) più una riga per dettaglio, al massimo 2.000 caratteri; generato da `log_event()`, non scritto a mano. [fmc: lettura rapida] (L08)
- Il `__str__` dei modelli tracciati descrive l'identità stabile del record, mai uno stato che cambia: in una riga vecchia mostrerebbe quello di oggi. Se `__str__` fallisce, il log usa `Model #id` e la riga si scrive comunque. [fmc: identità stabile dei record] (L28)
- **Il nome del record, non l'id**: testo di sintesi e frase mostrata nella pagina nominano il record con il suo nome (`__str__`, L28), mai con il solo id. Nelle **eliminazioni** si mostra anche l'id, accanto al nome: `«Rossi 2026» (#128)`. Per un record il cui nome è un dato personale (L10: lo dichiara il modello) nella riga salvata resta `Model #id`; il nome lo aggiunge la pagina dei log quando mostra la riga, leggendolo dal record se esiste ancora, così il nome di una persona non resta scritto nel log. Per un record eliminato il nome si legge dalla copia salvata alla cancellazione (L09), dai campi che la copia non ha oscurato (L10); se il nome sta in campi oscurati resta `Model #id`. I **campi automatici** (`created_by`, `created_at`, `updated_by`, `updated_at`) non compaiono mai fra le modifiche, nel testo e nel dettaglio mostrato dalla pagina, e una modifica che cambia solo quelli non si logga (L07); restano solo dentro la copia salvata alla cancellazione, che serve a recuperare il record (L09). [Nei pacchetti da: nome letto dal record e id nelle eliminazioni: fmc-django 0.8.0, K10] [fmc: messaggi parlanti] (L31)
- **Messaggi parlanti**: il testo dice l'azione, il tipo di record (nome leggibile del modello, non la tabella) con il nome del record e i campi cambiati con la loro etichetta, mai i nomi tecnici; sempre nel rispetto di L10 (dati personali oscurati, `Model #id` per i record con dati personali). [fmc: messaggi parlanti] (L29)

## Dati personali
- **Ogni sito dichiara quali campi sono personali, modello per modello**, in `gdpr_sensitive_fields`: solo i dati di una persona fisica (nome e cognome, email, telefono, indirizzo di casa, codice fiscale). Il nome di un condominio o di un'azienda non è un dato personale: non si elenca, e resta leggibile nella copia alla cancellazione e nella pagina dei log. Fa eccezione il nome che è quello di una persona (una ditta individuale): si elenca. Il **nome del record** (L31) si nasconde dietro `Model #id` solo se il modello dichiara che il suo `__str__` mostra un dato personale (`gdpr_str_is_personal = True`), non per il solo fatto di avere altri campi personali: un condominio con il telefono del referente fra i campi oscurati si legge con il suo nome. [Nei pacchetti da: fmc-django 0.8.0, K10; oggi il pacchetto scrive `Model #id` per ogni modello con almeno un campo personale] [Conv: owasp-logging] (L10)
- I campi elencati in `gdpr_sensitive_fields` del modello diventano `[REDACTED]` nella copia alla cancellazione e nelle modifiche. [Conv: owasp-logging] (L10)
- Si oscurano anche i **dati derivati**: i campi che contengono un dato oscurato in un'altra forma (un link della mappa con le coordinate, un URL con l'indirizzo, un nome di file con il nome della persona) entrano nello stesso elenco. [Conv: owasp-logging] (L10)
- Nei dati delle richieste rifiutate si redigono le chiavi sensibili (`password`, `token`, `secret`, `key` e simili). [Conv: owasp-logging] (L10)
- Mai segreti in nessun campo del log, **in nessuna forma**: password e loro hash, token, chiavi, codici della doppia chiave e campi cifrati si escludono sempre dalla copia alla cancellazione, dalle modifiche e dal testo, anche se il modello non li elenca in `gdpr_sensitive_fields`. L'elenco è comune (nomi e tipi di campo, in `common/logging/`) e un test lo verifica cancellando e modificando un utente. [Conv: owasp-logging] (L10)

## Modello `Log`
| Campo | Contenuto |
|---|---|
| `service` | app (3) |
| `subsystem` | oggetto: tabella o sottosistema (2) |
| `code` | codice completo (8) |
| `type` | severità (1) |
| `entity` | tabella (`app_label.Model`), vuoto per le operazioni senza tabella |
| `object_id` | chiave del record, se c'è |
| `action` | verbo |
| `summary` | testo di sintesi (max 2.000) |
| `detail` | JSON (`action`, `info`, `changes`, `data`) |
| `created_by`, `created_by_name`, `created_at` | chi e quando, salvati alla creazione (L22) |

Indici su `-created_at`, `service`, `subsystem`, `code`, `entity`, `created_by`. Ordinamento per `-created_at`. [fmc: ricerche veloci] (L19)

**Nomi nel codice e nomi delle colonne** (fmc-django 0.8.0, K10): nel modello Django e nell'API i primi campi si chiamano `domain`, `object_code` e `severity`; le colonne del database restano `service`, `subsystem` e `type` (`db_column`), che sono i nomi della tabella qui sopra e quelli da usare in una query SQL scritta a mano. Le colonne non si rinominano: romperebbe le migrazioni già committate che copiano i log vecchi e il ritorno all'immagine precedente (P11). L'API accetta i nomi vecchi per una versione.

## Conservazione
Comando `cleanup_old_logs` schedulato, con una durata per tipo di riga: informazioni, avvisi ed errori (`W`, `E`, `S`, `F`), log del dominio di sistema. Le tre durate sono **parametri del sito** (P20): si regolano dalla scheda Manutenzione delle Impostazioni e partono dai valori del `.env`, che di default sono 365, 730 e 1825 giorni; nessuna durata è scritta nel codice [Nei pacchetti da: fmc-django, versione dopo la 0.7.2, K10; fino ad allora restano esclusi dallo svecchiamento]. [fmc: svecchiamento automatico] (L21)

## Visualizzazione
Pagina dei log nell'area di gestione, solo staff, con filtri per app, oggetto, severità, entità, utente e periodo. Il dettaglio usa il componente `log-detail`: le modifiche si leggono campo per campo, valore vecchio e nuovo; alla cancellazione si vede la copia del record. [fmc: log solo allo staff] (L24)
- Il filtro del codice accetta i caratteri jolly (lookup `ilike`, D47: `REGCL0*` trova creazioni, modifiche ed eliminazioni dei clienti), con la sintassi nel segnaposto; la ricerca libera resta `icontains`. [fmc: ricerca uniforme nei gestionali] (L25)

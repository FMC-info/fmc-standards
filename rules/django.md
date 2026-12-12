# Backend Django + DRF

## Dove va ogni cosa

| Cosa stai scrivendo | Dove va |
|---|---|
| Impostazioni | `config/settings/base.py` (valori da `.env`), `dev.py`, `prod.py`. `config/` contiene solo configurazione |
| URL radice (admin, lingue, include) | `config/urls.py`, con `i18n_patterns` per `/it/` e `/en/` |
| Endpoint | `apps/<dominio>/urls.py` (router DRF), incluso da `config/urls.py` sotto `/api/<dominio>/`; un prefisso per pubblico (vedi API) |
| Modello di dominio | `apps/<dominio>/models.py` |
| Base astratta comune (date e utente di creazione e modifica) | `common/models.py` |
| Base astratta condivisa da due domini (es. una fotografia ereditata da contabilità e archivio) | `common/models.py` del progetto, mai nel pacchetto (K06): le app non si importano (D02) |
| Scelte di un campo | `apps/<dominio>/choices.py` come `TextChoices`/`IntegerChoices`; se servono a più app, `common/choices.py` |
| Query di lettura | Metodi di `QuerySet`/`Manager` personalizzati in `models.py` (o `managers.py` se diventano tanti) |
| Operazione con regole su più modelli | `apps/<dominio>/services.py` (solo in quel caso) |
| Serializer | `apps/<dominio>/api/serializers.py` |
| ViewSet | `apps/<dominio>/api/views.py`, eredita da `common/viewsets.py` |
| Effetto dopo un salvataggio (log, email, file) | `apps/<dominio>/signals.py`, mai in view o serializer |
| Comunicazione fra app | Segnale dichiarato in `common/signals.py` |
| Permesso riusabile | `common/permissions.py` (`PublicReadOnly`, `IsClient`, `IsStaff`); di un solo dominio in `apps/<dominio>/permissions.py` |
| Validatore riusabile | `common/validators.py` |
| Utilità senza dominio | `common/utils/<area>.py` (`dates.py`, `files.py`...), mai un `utils.py` unico |
| Servizio esterno | `common/integrations/<servizio>/`: è l'unico codice che va in rete. Con un solo fornitore basta un modulo; interfaccia + un driver per fornitore quando arriva il secondo (D31) |
| Scrittura del log | `common/logging/` (vedi `audit-log.md`) |
| Eccezioni, middleware, paginazione, metadata | `common/exceptions.py`, `middleware.py`, `paginations.py`, `metadata.py` |
| PDF | Contenuto in `apps/<dominio>/pdf.py` (ReportLab); aiuti comuni in `common/utils/pdf.py` |
| Email | Classe in `apps/<dominio>/emails.py`; testi in `apps/<dominio>/templates/<dominio>/email/` |
| Template e statici di un'app | `apps/<app>/templates/<app>/`, `apps/<app>/static/<app>/`. `common` è un'app installata (`INSTALLED_APPS`, con il suo `AppConfig`), così i suoi template e comandi si trovano senza `DIRS` |
| Comando di manutenzione | `apps/<dominio>/management/commands/`; quelli di sistema in `apps/system/` |
| App tecniche (log, impostazioni, manutenzione) | `apps/system/<app>/`, label invariato. Vietati nomi vaghi (`core`, `backend`, `misc`). Con il pacchetto: `fmc_django.system.log`, `fmc_django.system.settings`, `fmc_django.system.health` (etichette `fmc_log`, `fmc_settings`); `common` resta il codice di base senza tabelle né pagine (Q25) |
| Utenti e autenticazione | `apps/account/` (il modello Utente è del progetto) |
| Contenuti tradotti nel database | `apps/<dominio>/translation.py` (modeltranslation), solo nei progetti multilingua |
| Test | `apps/<dominio>/tests/` (`test_models`, `test_services`, `test_api`) |
| Aiuti per i test | Utente e login in `common/testing.py`; record di prova in `apps/<dominio>/tests/factories.py` |
| Traduzioni dell'interfaccia | `django/locale/<lingua>/` |

(B01-B28, D01, D03, D10, D11, D12, D31, D32, D33, D34, V05-V08)

## App e dipendenze
- Le app non si importano mai fra loro. Le FK verso un'altra app usano il riferimento per stringa (`ForeignKey('registry.Customer')`); ogni scambio passa da un segnale in `common/signals.py`. (D02)
  - Vietati anche gli equivalenti dinamici: `apps.get_model()`, `get_app_config()`, `get_registered_model()`, `import_module()`, `import_string()` verso un'altra app.
  - Una lista di scelta con i record di un'altra app (es. il cliente in un contratto) arriva dalla FK per stringa (metadati `OPTIONS`) o dall'API dell'altra app, non da un import.
  - Eccezione: i test possono importare le factory di altre app.
  - `common` non importa nessuna app. Lo controlla il test `test_dependencies.py` (vedi `quality.md`).
- **Ogni segnale** in `common/signals.py` ha sopra un commento con chi lo emette, gli argomenti, chi lo riceve e cosa risponde. Le risposte si leggono con una funzione accanto al segnale (`find_<cosa>`, `collect_<cosa>`), mai ripetendo il ciclo nelle app. `send()` quando un errore del ricevente deve annullare l'operazione (stessa transazione, D39); `send_robust()` solo per letture e operazioni accessorie, e allora la funzione scrive nel log ogni risposta che è un'eccezione, perché `send_robust()` la nasconde. (D42)
- Se un'app si sposta, `AppConfig.label` resta invariato e si scrive nel docstring dell'`AppConfig`. Poi si cercano e si aggiornano tutti i riferimenti per stringa e si lancia `makemigrations --check`. (D04, D05, D29)

## Dove va la logica
- Letture nei metodi di QuerySet/Manager; regole su più modelli in `services.py`; serializer e view sottili; effetti dopo il salvataggio nei signal. (D06)

## Modelli
- Campi con `verbose_name` in `_()`, parametri espliciti, FK sempre con `related_name`. (D09)
- Basi astratte in `common/models.py`. (D10)
- Trappole dell'ORM: due `Sum` su relazioni diverse nella stessa query moltiplicano i totali (usa subquery); `first()` e `filter()` su un queryset con prefetch rifanno la query e ignorano il prefetch; le date e ore lette dal database sono in UTC, quindi prima di anno, mese, giorno, ora o formattazione (`.year`, `.month`, `.strftime()`, `.date()`) passano da `timezone.localtime()`, con un test su un'ora vicina alla mezzanotte. (D07)
- `USE_TZ = True`; `False` solo come deroga motivata. (D36)
  - Un progetto con `USE_TZ = False` passa a `True` in una fase a sé. Su PostgreSQL i dati non si convertono: le date sono già salvate con il fuso (guida di Django sui fusi orari). Un database SQLite di sviluppo invece si converte o si ricrea. Il lavoro è nel codice: date senza fuso dai form, confronti con `date.today()`, `localtime()` (D07).

## API
- **Un endpoint per tabella e per pubblico**, mai un endpoint unico che serve pubblici diversi. Si creano solo quelli che servono, ognuno dalla sua base in `common/viewsets.py` e con il suo prefisso: (B03, D15)

  | Pubblico | Base | Permesso | Filtro nella base | Esempio |
  |---|---|---|---|---|
  | Sito pubblico | pubblica | `PublicReadOnly` (sola lettura, anche anonimi) | solo record attivi | `/api/company/team/` |
  | Cliente | cliente | `IsClient` (login) | solo i record dell'utente o della sua società (campo proprietario nella base) | `/api/crm/client/contracts/` |
  | Gestione | gestione | `IsStaff` (lettura e scrittura) | nessuno | `/api/crm/manage/contracts/` |

- La base pubblica eredita da `ReadOnlyModelViewSet`: una scrittura risponde `405` senza codice in più.
- **Azioni anonime** (login, richiesta e conferma del reset password, form contatti, registrazione): non sono tabelle e non usano le basi qui sopra. Vista dedicata con `AllowAny` esplicito, solo `POST`, sempre con uno scope di throttling e rate da `.env`; la risposta contiene solo l'esito. La richiesta di reset risponde sempre allo stesso modo, che l'email esista o no. `PublicReadOnly` resta sola lettura e non si allarga mai. (D14, D22)
- Le API della sezione Sistema (log, impostazioni, utenti e le altre pagine di sistema) sono solo per lo staff anche in lettura: `IsStaff` su ogni metodo. (U19)
- Le email delle azioni anonime (reset, registrazione, contatti) partono **fuori dalla richiesta**, dopo il commit (`transaction.on_commit` + thread, poi `django.tasks` quando disponibile): così il tempo di risposta non rivela se l'email esiste. (D14)
- **Conferma a chi scrive da un form pubblico** (contatti, richieste): solo l'oggetto e la data della richiesta, mai il testo inviato. Un form che manda testo libero a un indirizzo scelto da chi scrive si può usare per lo spam. (D53)
- `GET` con `AllowAny` ammesso anche per `/api/health/` e per gli endpoint pubblici di sola lettura che non sono tabelle (es. dati aziendali, configurazione pubblica). (D14)
- `permission_classes` sempre esplicito. I nomi dei permessi sono `PublicReadOnly`, `IsClient`, `IsStaff`, più `AllowAny` solo per le azioni anonime e i casi sopra; `IsStaffOrReadOnly` non si usa (ambiguo). (D14)
- Il filtro del pubblico (record attivi, società dell'utente) sta nel `get_queryset()` della base, non nelle singole viste.
- `docs/permessi.md` contiene la **tabella dei permessi**: per ogni tabella, chi legge, chi scrive e con quale filtro, più le azioni anonime. Si legge e si aggiorna prima di aggiungere o cambiare un endpoint. Sta fuori da `PROGETTO.md`, che si carica in ogni sessione: in un gestionale la tabella è lunga e serve solo quando si toccano le API; in `PROGETTO.md` resta un rimando di una riga.
- Gli URL della tabella valgono per gli endpoint nuovi (`/api/<dominio>/<pubblico>/<tabella>/`), anche nei progetti esistenti. Un progetto esistente tiene gli URL che ha già (es. `/api/manage/<tabella>/`) e scrive lo schema in `PROGETTO.md`. Per tenerli senza un router unico, l'`urls.py` dell'app espone una lista per pubblico (`urlpatterns`, `client_urlpatterns`, `manage_urlpatterns`) e `config/urls.py` le include ognuna sotto il suo prefisso.
- Prima di spostare, unire o cambiare il permesso di un endpoint si scrivono i **test dei permessi**: anonimo, cliente sul proprio record, cliente su un record di un'altra società, staff. Spostare il codice non cambia gli URL e i test restano verdi. (D14)
- Serializer con `fields` espliciti (mai `__all__`), mai password o token in uscita, validazione in `validate()`. I testi in ingresso hanno gli a capo uniformati a `\n`: i form con un file partono in multipart e il browser li manda come `\r\n`; lo fa `fmc-django` (dalla 0.3.3) per tutti i `ModelSerializer`, i testi già salvati si correggono con una migrazione di dati. (D13)
- FK nei form generici: `<nome>_id` in scrittura, `<nome>` annidato in lettura. (D17)
- **Campi URL**: accettano l'indirizzo con o senza `https://`; senza schema, il backend aggiunge `https://` prima di validarlo e salvarlo. Il testo d'aiuto del campo mostra un esempio (`www.esempio.it`). (D54)
- Filtri con `filter_map` dichiarativo, dal `FilterMapMixin` di `fmc-django` (una sola copia); booleani come `1`/`0`. Un valore che non si converte (data, numero, id) risponde `400` sul parametro, mai ignorato in silenzio. Niente django-filter. (D16, D41)
- **Ricerca con caratteri jolly**: lookup `ilike` di `fmc-django` (`*` qualsiasi sequenza, `%` un carattere, `_` letterale; pattern ancorato; `UPPER() LIKE`, che funziona anche su SQLite), dove l'utente cerca codici (log, numeri di documento), con la sintassi nel segnaposto del campo. La ricerca libera resta `icontains`. (D47)
- **Durate**: testo `HH:MM` in entrata e in uscita, con il campo serializer comune di `fmc-django`; nel database `DurationField`, nel frontend la formattazione di `@fmc/ui/format`. (D48)
- `url_path` delle `@action` con i trattini (`reset-password`). (D18)
- Paginazione con envelope `{count, results}`; metadata `OPTIONS` con le choices delle FK. (D19)
- Ogni lista dell'API ha un **ordinamento totale**, che finisce con `pk` (es. `('-year', 'pk')`): senza, due righe con lo stesso valore possono scambiarsi fra una pagina e l'altra, e un record si ripete o sparisce. (D19)
- Gestore delle eccezioni comune: `400` per `ValidationError` e `ProtectedError` (con il numero di record collegati), `409` per le richieste di conferma, log di ogni esito. (D20)
- In produzione solo `JSONRenderer`, impostato in `prod.py`; l'interfaccia navigabile di DRF solo in `dev.py`. Mai deciso dal valore di `DEBUG` (D08). (D24)
- Throttling DRF con scope per vista e rate da `.env`; contatori nella cache su tabella del database del sito (`DatabaseCache`), mai condivisa fra siti. La tabella si crea con `createcachetable`, lanciato dall'entrypoint e nella preparazione dei test. Obbligatorio su ogni vista `AllowAny` che accetta scritture (login, reset password, contatti, registrazione). (D22)
- **Login con due limiti insieme**: per indirizzo IP (`THROTTLE_LOGIN_IP`, default `5/min`), contro chi prova molte password da un computer solo, e per nome utente (`THROTTLE_LOGIN_USER`, default `10/hour`), contro chi prova le password di un account da tanti indirizzi diversi (botnet). Il contatore per utente conta il nome inviato, anche se l'utente non esiste, e la risposta è la stessa in tutti i casi, così non rivela quali account esistono. Un blocco per utente finisce da solo alla scadenza della finestra; intanto il recupero password resta disponibile. (D22)
- Anche il **cambio password** (`THROTTLE_PASSWORD_CHANGE`, per utente) e la **richiesta di reset** (`THROTTLE_PASSWORD_RESET_IP` e `THROTTLE_PASSWORD_RESET_EMAIL`) hanno i loro limiti: chi ha rubato una sessione non prova password all'infinito, e nessuno riempie di email la casella di un altro. (D22)
- **Scritture su più tabelle in una transazione**: un salvataggio che scrive più righe (un preventivo con le sue voci, un serializer con righe annidate, un'operazione di `services.py`) sta tutto in `transaction.atomic()`. Un test fa fallire una scrittura a metà e verifica che non sia cambiato niente. (D39)
- **Numeri progressivi** (preventivi, fatture, protocolli): si assegnano dentro la transazione con `select_for_update()` sull'ultimo numero (o su una riga contatore) e un vincolo unico sul numero, così due salvataggi contemporanei non prendono lo stesso. (D40)
- **Ordine di visualizzazione**: un campo di posizione nel modello, che non entra nel form, e un'azione di riordino (`@action` `reorder`, con gli id nel nuovo ordine) che riscrive le posizioni in una transazione (D39) e lascia una riga sola nel log (L27). (U21)
- **Valori unici senza maiuscole e minuscole**: un vincolo unico su testo scritto dagli utenti (nomi, codici, indirizzi) è un `UniqueConstraint` su `Lower()` dei campi; il serializer fa lo stesso controllo prima, per un `400` sul campo, e il vincolo resta la garanzia. Come l'email (AU07). (D45)
- Validatori italiani (partita IVA, SDI, telefono, CAP, provincia), validatori della password (D23), arrotondamento e formattazione di importi e date ed elenco delle province (sigla e nome) stanno in `fmc-django`: i progetti non li ricopiano. (D49)

## Settings e dipendenze
- Settings divisi in `base`/`dev`/`prod`; `LOGGING` su console; `check --deploy` senza avvisi. (D08)
  - Unica eccezione di tutti i progetti, senza deroga: `SECURE_HSTS_PRELOAD` spento di default e `SILENCED_SYSTEM_CHECKS = ["security.W021"]` in `prod.py`, con un commento. Chiunque può iscrivere alla lista HSTS dei browser un dominio che manda `preload`, e uscirne è lento: con `includeSubDomains` obbliga a https anche i sottodomini dei clienti. L'iscrizione si decide a parte e si scrive in `PROGETTO.md`; solo allora si accende il valore, prima in nginx e poi in Django, e si toglie il silenzio. (D08)
- Il modulo si sceglie con `DJANGO_SETTINGS_MODULE`, mai dal valore di `DEBUG`: `manage.py` → `config.settings.dev`, `wsgi.py` e `asgi.py` → `config.settings.prod`; test e CI lo dichiarano esplicitamente. Così un `DEBUG=True` dimenticato sul server accende solo il debug, non la configurazione di sviluppo (email in console, cookie non `Secure`, niente protezioni). (D08)
- **Settings dei test**: ogni progetto ha `config/settings/test.py` (modello `templates/django/settings_test.py` del plugin), che eredita da `base.py` e isola tutto ciò che i test toccano: SQLite in memoria, email in memoria (`locmem`), cache in memoria, hash delle password MD5 (D46). Il file non legge mai il `.env` (solo le variabili d'ambiente vere) e dà valori finti alle chiavi che `base.py` legge senza default, così i test girano anche su un PC senza `.env`. Database: SQLite in memoria di default; PostgreSQL quando la CI imposta `DB_ENGINE=postgres` e i `DB_*` del suo servizio nel YAML (`env:`), mai davanti al comando. I test si lanciano con `python <radice>/django/manage.py test <radice>/django --settings=config.settings.test` (il secondo percorso è l'etichetta: `manage.py test` cerca i test nella cartella corrente), senza variabili davanti al comando (G15); fine risposta, `fmc-check` e la CI li lanciano da `django/` con `--settings=config.settings.test`. `djangoTestEnv` di `.claude/fmc.json` serve solo ai progetti che non hanno ancora `test.py`. Un'esecuzione che trova **0 test** è un errore, anche se Django esce con 0: fine risposta, `fmc-check` e la CI falliscono con un messaggio chiaro. (D55)
- **Test che richiedono PostgreSQL** (concorrenza con `select_for_update`, lunghezze delle colonne): su SQLite si saltano **con il motivo**, `@skipUnlessDBFeature(...)` o `@skipUnless(connection.vendor == "postgresql", "<motivo>")`, così il risultato dice `skipped`; mai un `return` silenzioso su una condizione del database (check-rules lo blocca). Girano davvero nel job PostgreSQL della CI. (D56)
- `requirements.txt` solo produzione con versioni esatte; `requirements-dev.txt` per gli strumenti di sviluppo. (D30)

## Email e file
- **Email**: tutte partono da un modello base unico (intestazione con il logo, che ha come testo alternativo il nome dell'azienda; colori del marchio scritti negli stili in linea, perché i client email ignorano le variabili CSS, ma presi dagli stessi valori dei token `--brand-*` del sito: una sola fonte, mai ricopiati a mano; piè di pagina con dati aziendali, social e link alla privacy, letti sempre dal database del sito (U13), mai scritti nei modelli delle email), a blocchi. Il modello base sta in `common/templates/common/email/base.html` (poi nel pacchetto `fmc-django`); ogni email lo estende in `apps/<dominio>/templates/<dominio>/email/`. Invio dal signal dentro `try/except`, link al frontend con il dominio da `.env`. L'oggetto non contiene mai a capo (Django rifiuta l'email): un oggetto che arriva da un dato si pulisce con `' '.join(subject.splitlines())`. (D26)
- **Due famiglie di email, con stili distinti**: di sistema (reset della password, verifica, doppia chiave, avvisi), dalla mail sistemistica, e applicative (notifiche, riepiloghi, documenti), dalla posta dell'applicazione. Ogni famiglia ha il suo modello base, che estende le parti comuni (logo, piè di pagina con i dati aziendali). **Anteprima locale di tutte**: un comando le genera con dati di prova in file HTML da aprire dal PC, in `design/preview/email/` (non committata, come S11). (D51)
- **Mail sistemistica**: la casella di default di ogni sito, nel `.env` (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL`...). Funziona sempre, anche a database vuoto: invia le email dell'account (reset, verifica, doppia chiave), gli errori agli `ADMINS` e tutto ciò per cui l'applicazione non ha una casella sua. (D37)
- **Posta dell'applicazione**: quando il sito invia email di lavoro (report, analisi, riepiloghi, avvisi ai clienti), casella, mittente e destinatari si impostano dal gestionale, nelle Impostazioni (D38). Finché non sono compilati si usa la mail sistemistica. Il backend di posta comune mette il mittente in copia (prova dell'invio) e ha l'interruttore **simula invio**: le email partono davvero ma arrivano al mittente invece che al destinatario, per provarle in produzione senza disturbare nessuno. Porta SMTP ammessa solo fra 25, 465, 587 e 2525; un errore di invio si mostra allo staff (log di audit, pagine) solo in forma generica, il dettaglio va nella console del server: tipo d'errore e messaggio dicono cosa c'è in ascolto nella rete interna. (D37)
- **Impostazioni dal gestionale**: app standard `apps/system/settings/` (label `settings`), una riga sola letta da `get_settings()`, pagina Impostazioni nell'area di gestione, solo staff. Contiene ciò che lo staff deve poter cambiare senza uno sviluppatore: posta dell'applicazione, credenziali dei servizi del cliente (FTP, calendari...), valori di default dei moduli. Restano **solo nel `.env`** le cose che servono per avviare il sito: `SECRET_KEY`, database, mail sistemistica, chiavi delle integrazioni del sito (reCAPTCHA), indirizzi dei servizi aggiuntivi. Le modifiche si loggano senza i valori dei campi segreti. (D38)
- **Segreti nel database** (password, client secret, token salvati nelle Impostazioni o in altri modelli): (D38)
  - si salvano **cifrati** con un campo comune di `common/fields.py` (`EncryptedTextField`, Fernet della libreria `cryptography`) e la chiave `SETTINGS_ENCRYPTION_KEY` del `.env`: un backup o una copia del database non li rivela. Per cambiare chiave si mette la nuova in testa e la vecchia dopo (`SETTINGS_ENCRYPTION_KEY=nuova,vecchia`) e un comando li ricifra; senza la chiave i segreti vanno reinseriti;
  - nell'API sono **solo in scrittura** (`write_only`), tutti: si impostano, non si rileggono mai. Un campo inviato vuoto lascia il valore salvato; la risposta dice solo se il valore c'è (`<campo>_set: true`);
  - mai nel log, nei messaggi di errore o nelle risposte; nel log della modifica compare solo il nome del campo.
  - Un test delle regole fallisce se un serializer espone in lettura un campo cifrato.
- **File caricati**: quando un file viene sostituito o il record cancellato, di default **il file vecchio si cancella**, per tenere pulito il server. Per i campi in cui serve conservare lo storico (documenti, contratti...) si dichiara la conservazione sul campo: il file si rinomina e si registra nella tabella di sistema `apps/system/files/` (percorso, file originale, record, data); il comando schedulato `cleanup_retained_files` lo cancella dopo `FILE_RETENTION_DAYS` giorni (da `.env`). Un file con dati personali (foto di una persona, documento; il campo è in `gdpr_sensitive_fields`) si salva con un nome casuale, `upload_to=RandomName("<cartella>")` di `common/utils/files.py`: il nome scelto dall'utente può contenere nome e cognome e i file di `/media/` hanno un indirizzo pubblico. (D27)
- **Documenti riservati**: i file con dati di clienti, fiscali o personali (fatture, contratti, preventivi, documenti, PDF generati per i clienti) stanno in uno spazio privato fuori da `MEDIA_ROOT` e si scaricano solo dall'API, con il permesso della vista e una riga di log. nginx serve i byte con `X-Accel-Redirect` verso una `location` `internal` (`production.md`), così Django non li legge in memoria. `/media/` resta per le immagini e i file pubblici del sito. (D50)
- **Stato del sito**: `GET /api/health/` in `apps/system/`, `AllowAny`, risponde `200 {"status": "ok"}` se database e cache rispondono, altrimenti `503`; nessun altro dato. Lo usa `update-site.sh` dopo il riavvio. (P10)

## Esportazioni
- Il formato si sceglie con il parametro `output` (`xlsx`, `pdf`, `zip`), mai `format`: DRF lo usa per scegliere il renderer e risponde `404`. (D43)
- **Elenchi per le persone** (report, totali per il commercialista): xlsx e PDF a tabella con le utilità di `fmc-django` (openpyxl come dipendenza facoltativa del pacchetto). Importi come numeri veri (`Decimal`), etichette delle choices passate da `str()`, intestazioni leggibili nella lingua del sito. Il file si genera in memoria e non si archivia. (D44)
- **Esportazione per la migrazione**: il cliente deve poter portare i suoi dati in un altro software. Un archivio ZIP con un file CSV per tabella e uno `schema.json`. CSV secondo RFC 4180: UTF-8, separatore virgola, punto decimale, date e ore ISO 8601, prima riga con i nomi dei campi del modello; ogni riga con la sua chiave `id` e le FK come id, così le relazioni si ricostruiscono. `schema.json` descrive per ogni tabella i campi, il tipo, l'etichetta leggibile, i valori ammessi delle choices e le relazioni. Mai password, segreti o campi cifrati (D38). Solo staff, dalla pagina Impostazioni, con una riga di log; vista e comando comuni in `fmc-django`, il progetto dichiara le tabelle che esporta. (D52)

## Migrazioni
- Compatibili con la versione precedente del codice: un campo o una tabella si rimuove in un rilascio successivo a quello in cui il codice smette di usarli; un campo nuovo obbligatorio nasce con un default o in due passi. Così il ritorno indietro è solo un cambio di immagine (P11).
- Mai modificate a mano una volta committate; mai cancellare database e migrazioni di un progetto in uso. Una migrazione di dati appena generata (`makemigrations --empty`) si completa a mano prima del commit. Una migrazione di dati usa solo i modelli storici (`apps.get_model()` dentro la funzione) e non importa codice dell'app (modelli, servizi, costanti, choices): quel codice cambia, la migrazione deve girare uguale anche fra un anno Vale per le migrazioni nuove: una già committata che importa codice dell'app resta com'è, senza deroga, finché gira (i test creano il database da zero a ogni esecuzione, quindi la CI si accorge se smette di funzionare); se smette, la correzione si propone all'utente. (D29)

# Backend Django + DRF

## Dove va ogni cosa

| Cosa stai scrivendo | Dove va |
|---|---|
| Impostazioni | `config/settings/base.py` (valori da `.env`), `dev.py`, `prod.py`. `config/` contiene solo configurazione |
| URL radice (admin, lingue, include) | `config/urls.py`, con `i18n_patterns` per `/it/` e `/en/` |
| Endpoint | `apps/<dominio>/urls.py` (router DRF), incluso da `config/urls.py` sotto `/api/<dominio>/`; un prefisso per pubblico (vedi API) |
| Modello di dominio | `apps/<dominio>/models.py` |
| Base astratta comune (date e utente di creazione e modifica) | `common/models.py` |
| Scelte di un campo | `apps/<dominio>/choices.py` come `TextChoices`/`IntegerChoices`; se servono a più app, `common/choices.py` |
| Query di lettura | Metodi di `QuerySet`/`Manager` personalizzati in `models.py` (o `managers.py` se diventano tanti) |
| Operazione con regole su più modelli | `apps/<dominio>/services.py` (solo in quel caso) |
| Serializer | `apps/<dominio>/api/serializers.py` |
| ViewSet | `apps/<dominio>/api/views.py`, eredita da `common/viewsets.py` |
| Effetto dopo un salvataggio (log, email, file) | `apps/<dominio>/signals.py`, mai in view o serializer |
| Comunicazione fra app | Segnale dichiarato in `common/signals.py` |
| Permesso riusabile | `common/permissions.py` (`PublicReadOnly`, `IsCompanyMember`, `IsStaff`); di un solo dominio in `apps/<dominio>/permissions.py` |
| Validatore riusabile | `common/validators.py` |
| Utilità senza dominio | `common/utils/<area>.py` (`dates.py`, `files.py`...), mai un `utils.py` unico |
| Servizio esterno | `common/integrations/<servizio>/`: un'interfaccia e un driver per fornitore; è l'unico codice che va in rete |
| Scrittura del log | `common/logging/` (vedi `audit-log.md`) |
| Eccezioni, middleware, paginazione, metadata | `common/exceptions.py`, `middleware.py`, `paginations.py`, `metadata.py` |
| PDF | Contenuto in `apps/<dominio>/pdf.py` (ReportLab); aiuti comuni in `common/utils/pdf.py` |
| Email | Classe in `apps/<dominio>/emails.py`; testi in `apps/<dominio>/templates/<dominio>/email/` |
| Template e statici di un'app | `apps/<app>/templates/<app>/`, `apps/<app>/static/<app>/` |
| Comando di manutenzione | `apps/<dominio>/management/commands/`; quelli di sistema in `apps/system/` |
| App tecniche (log, impostazioni, manutenzione) | `apps/system/<app>/`, label invariato. Vietati nomi vaghi (`core`, `backend`, `misc`) |
| Utenti e autenticazione | `apps/account/` (il modello Utente è del progetto) |
| Contenuti tradotti nel database | `apps/<dominio>/translation.py` (modeltranslation), solo nei progetti multilingua |
| Test | `apps/<dominio>/tests/` (`test_models`, `test_services`, `test_api`) |
| Aiuti per i test | Utente e login in `common/testing.py`; record di prova in `apps/<dominio>/tests/factories.py` |
| Traduzioni dell'interfaccia | `django/locale/<lingua>/` |

(B01-B27, D01, D03, D10, D11, D12, D31, D32, D33, D34, V05-V08)

## App e dipendenze
- Le app non si importano mai fra loro. Le FK verso un'altra app usano il riferimento per stringa (`ForeignKey('registry.Customer')`); ogni scambio passa da un segnale in `common/signals.py`. `get_model()` non si usa. (D02)
- Se un'app si sposta, `AppConfig.label` resta invariato e si scrive nel docstring dell'`AppConfig`. Poi si cercano e si aggiornano tutti i riferimenti per stringa e si lancia `makemigrations --check`. (D04, D05, D29)

## Dove va la logica
- Letture nei metodi di QuerySet/Manager; regole su più modelli in `services.py`; serializer e view sottili; effetti dopo il salvataggio nei signal. (D06)

## Modelli
- Campi con `verbose_name` in `_()`, parametri espliciti, FK sempre con `related_name`. (D09)
- Basi astratte in `common/models.py`. (D10)
- Trappole dell'ORM: due `Sum` su relazioni diverse nella stessa query moltiplicano i totali (usa subquery); `first()` e `filter()` su un queryset con prefetch rifanno la query e ignorano il prefetch. (D07)
- `USE_TZ = True`; `False` solo come deroga motivata. (D36)

## API
- **Un endpoint per tabella e per pubblico**, mai un endpoint unico che serve pubblici diversi. Si creano solo quelli che servono, ognuno dalla sua base in `common/viewsets.py` e con il suo prefisso: (B03, D15)

  | Pubblico | Base | Permesso | Filtro nella base | Esempio |
  |---|---|---|---|---|
  | Sito pubblico | pubblica | `PublicReadOnly` (sola lettura, anche anonimi) | solo record attivi | `/api/company/team/` |
  | Cliente | cliente | `IsCompanyMember` (login) | solo la società dell'utente | `/api/crm/client/contracts/` |
  | Gestione | gestione | `IsStaff` (lettura e scrittura) | nessuno | `/api/crm/manage/contracts/` |

- **Azioni anonime** (login, richiesta e conferma del reset password, form contatti, registrazione): non sono tabelle e non usano le basi qui sopra. Vista dedicata con `AllowAny` esplicito, solo `POST`, sempre con uno scope di throttling e rate da `.env`; la risposta contiene solo l'esito. La richiesta di reset risponde sempre allo stesso modo, che l'email esista o no. `PublicReadOnly` resta sola lettura e non si allarga mai. (D14, D22)
- `permission_classes` sempre esplicito. I nomi dei permessi sono `PublicReadOnly`, `IsCompanyMember`, `IsStaff`, più `AllowAny` solo per le azioni anonime; `IsStaffOrReadOnly` non si usa (ambiguo). (D14)
- Il filtro del pubblico (record attivi, società dell'utente) sta nel `get_queryset()` della base, non nelle singole viste.
- `PROGETTO.md` contiene la **tabella dei permessi**: per ogni tabella, chi legge, chi scrive e con quale filtro. Si aggiorna prima di aggiungere o cambiare un endpoint.
- Gli URL della tabella sono esempi per i progetti nuovi (`/api/<dominio>/<pubblico>/<tabella>/`). Un progetto esistente tiene i suoi URL (es. `/api/manage/<tabella>/`) e scrive lo schema in `PROGETTO.md`. Per tenerli senza un router unico, l'`urls.py` dell'app espone una lista per pubblico (`urlpatterns`, `client_urlpatterns`, `manage_urlpatterns`) e `config/urls.py` le include ognuna sotto il suo prefisso.
- Prima di spostare, unire o cambiare il permesso di un endpoint si scrivono i **test dei permessi**: anonimo, cliente sul proprio record, cliente su un record di un'altra società, staff. Spostare il codice non cambia gli URL e i test restano verdi. (D14)
- Serializer con `fields` espliciti (mai `__all__`), mai password o token in uscita, validazione in `validate()`. (D13)
- FK nei form generici: `<nome>_id` in scrittura, `<nome>` annidato in lettura. (D17)
- Filtri con `filter_map` dichiarativo; booleani come `1`/`0`. (D16)
- `url_path` delle `@action` con i trattini (`reset-password`). (D18)
- Paginazione con envelope `{count, results}`; metadata `OPTIONS` con le choices delle FK. (D19)
- Gestore delle eccezioni comune: `400` per `ValidationError` e `ProtectedError` (con il numero di record collegati), `409` per le richieste di conferma, log di ogni esito. (D20)
- In produzione solo `JSONRenderer`. (D24)
- Throttling DRF con scope per vista e rate da `.env`; contatori nella cache su tabella del database del sito (`DatabaseCache`), mai condivisa fra siti. Obbligatorio su ogni vista `AllowAny` che accetta scritture (login, reset password, contatti, registrazione). (D22)

## Settings e dipendenze
- Settings divisi in `base`/`dev`/`prod`; `LOGGING` su console; `check --deploy` senza avvisi. (D08)
- `requirements.txt` solo produzione con versioni esatte; `requirements-dev.txt` per gli strumenti di sviluppo. (D30)

## Email e file
- **Email**: tutte partono da un modello base unico (intestazione con logo, colori `--brand-*`, piè di pagina con dati aziendali e link alla privacy), a blocchi. Il modello base sta in `common/templates/common/email/base.html` (poi nel pacchetto `fmc-django`); ogni email lo estende in `apps/<dominio>/templates/<dominio>/email/`. Invio dal signal dentro `try/except`, link al frontend con il dominio da `.env`. (D26)
- **File caricati**: quando un file viene sostituito o il record cancellato, di default **il file vecchio si cancella**, per tenere pulito il server. Per i campi in cui serve conservare lo storico (documenti, contratti...) si dichiara la conservazione sul campo: il file si rinomina e si registra nella tabella di sistema `apps/system/files/` (percorso, file originale, record, data); il comando schedulato `cleanup_retained_files` lo cancella dopo `FILE_RETENTION_DAYS` giorni (da `.env`). (D27)
- **Stato del sito**: `GET /api/health/` in `apps/system/`, `AllowAny`, risponde `200 {"status": "ok"}` se database e cache rispondono, altrimenti `503`; nessun altro dato. Lo usa `update-site.sh` dopo il riavvio. (P10)

## Migrazioni
- Mai modificate a mano; mai cancellare database e migrazioni di un progetto in uso. (D29)

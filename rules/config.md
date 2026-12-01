# Configurazione (.env)

- Nel `.env` stanno tutte le variabili esterne al codice: segreti e token, indirizzi dei servizi esterni, domini (`ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, indirizzo del frontend), regole delle password, caselle email con le password, database, limiti di tentativi, durata della sessione, doppia chiave. (E01)
- `.env.example` nel repository con tutte le chiavi, valori finti e un commento per ognuna. Il `.env` vero solo sul PC e sul server. Ogni variabile letta nel codice deve comparire in `.env.example`. (E02)
- Le variabili si leggono solo in `config/settings/` con python-decouple e default sicuri: `config('PASSWORD_MIN_LENGTH', default=12, cast=int)`. Mai `os.environ` sparsi nel codice. (E03)
- reCAPTCHA: `RECAPTCHA_API_KEY`, `RECAPTCHA_PROJECT_ID`, `RECAPTCHA_MIN_SCORE`, `RECAPTCHA_ACT` (vedi `integrations.md`). Gli ID pubblici di iubenda e Analytics stanno in `src/environments/`, non nel `.env`. La chiave del sito di reCAPTCHA sta in `src/environments/`; `RECAPTCHA_SITE_KEY` nel `.env` è ammessa quando serve al backend.
- File conservati: `FILE_RETENTION_DAYS` (giorni prima che un file rinominato venga cancellato, vedi D27 in `django.md`).
- Validatori password: lunghezza minima da `.env` (default 12), maiuscole, minuscole, numeri e caratteri speciali. (D23)
- Frontend: niente `.env`; i valori pubblici che cambiano fra sviluppo e produzione stanno in `src/environments/`. (F17)

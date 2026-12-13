# Autenticazione

## Meccanismo
- Sessione Django + CSRF come standard unico. JWT solo per client che non sono un browser (app mobile, integrazioni). (D21)
- **Durata della sessione dal `.env`**: `SESSION_COOKIE_AGE` (secondi, default `28800` = 8 ore) con `SESSION_SAVE_EVERY_REQUEST = True`, quindi la sessione scade dopo quel tempo **senza attività**, non dal login. Cookie `HttpOnly`, `Secure` (da `.env`, `False` solo in sviluppo) e `SameSite=Strict`. Al posto della durata dei token JWT, nei progetti che li usavano. (D21)
- Frontend senza token: protezione XSRF nativa di Angular. (A15)
- Il pacchetto di autenticazione (`fmc_django.auth`) contiene: login e logout, registrazione, verifica dell'email, cambio e recupero password, limite ai tentativi, doppia chiave. Lavora con il modello Utente del progetto senza imporlo. [Nei pacchetti da: registrazione e verifica dell'email: fmc-django, versione con bartolomeo, K10] (AU01, K03)
- **Utente personalizzato dalla prima migrazione.** Ogni progetto ha `AUTH_USER_MODEL = "account.CustomUser"`, creato prima della prima `migrate`: dopo, Django non permette di passarci senza un intervento pesante. Il modello eredita da una delle due basi astratte di `fmc-django`, login con l'email o con un alias (username): gerarchia dei superuser (AU06), email senza maiuscole doppie (AU07), doppia chiave e attivazione stanno nella base, uguali ovunque. Il progetto aggiunge solo i suoi campi (la società, obbligatoria per tutti: AU10; partita IVA, telefono...). `/fmc:nuovo-sito` chiede all'installazione il tipo di login e i campi in più e genera modello e prima migrazione. Profilo e gestione utenti del frontend leggono i campi dai metadati, quindi si adattano da soli. (AU08)
- **Stessa struttura in tutti i siti, dettagli per progetto.** Il campo di accesso (`username` o `email`) viene dalla base scelta (AU08); la registrazione (attiva o no) si sceglie nei settings del progetto (K06). Se l'accesso è con l'email, la registrazione chiede la verifica dell'email prima di attivare l'utente. (AU01)
- Pagine del frontend uguali ovunque, nel pacchetto `@fmc/ui`: login, registrazione, verifica dell'email, recupero e nuova password, profilo, gestione della doppia chiave (codice da app e passkey, codici di riserva). Ogni progetto cambia solo testi, logo e campo di accesso. (AU01)
- **Login**: nessuna lunghezza minima della password nel frontend (i requisiti valgono quando la si sceglie, li controlla il backend); niente casella del consenso, ma sotto il pulsante la frase «Accedendo accetti la Privacy Policy e la Cookie Policy» con i link di iubenda (I03). (AU09)
- **Ogni utente appartiene a una società**, compresi staff e superuser: il campo società del modello Utente è obbligatorio, anche per `createsuperuser` e per gli utenti creati dallo staff. (AU10)
- Email di recupero password e di verifica dell'email dal modello base comune (`django.md`, Email). (AU01, D26)
- **Token nei link sempre nel frammento dell'URL**: `https://<dominio>/<lingua>/reset-password#uid=<uid>&token=<token>` (lo stesso per verifica dell'email e attivazione). Il browser non manda mai il frammento al server, quindi il token non finisce nei log di nginx e gunicorn né nel referer; la pagina lo legge, lo toglie subito dalla barra degli indirizzi (`history.replaceState`) e lo invia nel corpo della POST. I vecchi link con il token nel percorso si accettano finché scadono, poi la rotta si toglie. (AU05, P14)
- **Gerarchia degli utenti**: chi non è superuser non crea, modifica, disattiva, elimina né promuove un superuser, e non dà a nessuno `is_superuser`; solo un superuser concede o toglie `is_staff` (anche creando un utente): un account staff rubato non deve potersi creare altri accessi staff; nessuno disattiva o elimina sé stesso. Si controlla nel serializer o nel servizio, non solo nel frontend, con un test per ogni caso. (AU06)
- **Email senza maiuscole e minuscole**: l'email è unica senza distinguere maiuscole e minuscole (vincolo su `Lower('email')`, più la normalizzazione in minuscolo al salvataggio); login, reset e registrazione la cercano con `iexact`. Così `A@x.it` e `a@x.it` non diventano due account e il reset trova sempre quello giusto. In un progetto con dati, prima del vincolo si cercano i doppioni nel database di produzione (sulla copia di P08, o con una query che l'utente lancia sul server): li risolve l'utente, uno per uno; la migrazione con il vincolo arriva solo dopo. (AU07)
- **Limite ai tentativi anche da autenticati**: il cambio password (che chiede la password attuale) ha uno scope di throttling per utente; la richiesta di reset ne ha uno per IP e uno per email, come il login (D22).

## Doppia chiave
Due metodi, predisposti in ogni sito e accendibili dal `.env` (E05, E06). (AU02)
- **Codice da app (TOTP)**: dopo la password chiede il codice a 6 cifre (Google Authenticator, Microsoft Authenticator...). Calcolo del codice con django-otp, ma il segreto TOTP sta in un modello del pacchetto con il campo cifrato (D38): il plugin `otp_totp` lo salverebbe in chiaro. Attivare il codice da app richiede quindi `SETTINGS_ENCRYPTION_KEY`; attivazione con un QR code da inquadrare una volta.
- **Passkey (WebAuthn)**: dopo la password chiede l'impronta, il volto o il PIN del telefono o del PC (Windows Hello, Face ID). Resistente al phishing (vale solo sul dominio vero) e nel database restano solo chiavi pubbliche. La passkey è legata al dominio: se un sito cambia dominio, gli utenti la registrano di nuovo.
- Un utente può registrare **tutti e due** i metodi e a ogni accesso sceglie quale usare; può registrare più passkey (telefono e PC).
- **Recupero**: codici di riserva monouso, salvati **solo come hash** (come le password, mai `otp_static`, che li tiene in chiaro), una seconda passkey, oppure lo sblocco da parte dello staff, registrato nel log.
- Interruttori dei metodi per tutto il sito: `MFA_TOTP_ACT`, `MFA_PASSKEY_ACT`. Un metodo spento non si offre e non si chiede: chi aveva solo quello entra con la sola password, e il controllo all'avvio `fmc_auth.W002` lo segnala con il numero di utenti.
- **Tentativi limitati anche per utente**, non solo per ticket: al massimo `MFA_USER_MAX_FAILURES` codici sbagliati in `MFA_USER_FAILURE_SECONDS` (default 10 in un'ora), sommando tutti i login. Oltre, il secondo passo si rifiuta anche con il codice giusto fino alla fine della finestra; un accesso riuscito o lo sblocco dello staff azzerano il contatore. Il superamento scrive una riga nel log e avvisa l'utente per email: chi arriva al secondo passo conosce la sua password.
- **Avviso all'utente** a ogni cambio della sua doppia chiave: metodo aggiunto o tolto, codici di riserva rinnovati, sblocco dello staff. Email dalla mail sistemistica, dopo il commit, nella lingua del sito, con data e ora italiane, senza codici né link con token; un errore della posta non annulla la modifica.

Per ognuno dei tre gruppi di utenti il `.env` dice **se** la doppia chiave è obbligatoria e **quali metodi** sono ammessi: (AU03)

| Gruppo | Obbligatoria | Metodi ammessi | Esempio |
|---|---|---|---|
| `is_superuser` | `MFA_REQUIRED_SUPERUSER` | `MFA_METHODS_SUPERUSER` | `True`, `totp,passkey` |
| `is_staff` | `MFA_REQUIRED_STAFF` | `MFA_METHODS_STAFF` | `True`, `passkey` |
| tutti gli altri | `MFA_REQUIRED_USERS` | `MFA_METHODS_USERS` | `False`, `totp,passkey` |

- Metodi ammessi: `totp`, `passkey` o `totp,passkey`. Con un metodo solo, quello è imposto (per esempio solo passkey per lo staff); con tutti e due, sceglie l'utente e può registrarli entrambi. Un metodo spento dall'interruttore del sito vale come non ammesso.
- `True` = obbligatoria: chi non ha ancora un metodo ammesso lo configura al primo accesso e non può toglierlo finché non ne ha un altro.
- `False` = facoltativa: l'utente la attiva e la disattiva quando vuole; finché è attiva la usa a ogni accesso.

## Admin di Django
- Spento salvo necessità. Se acceso: percorso da `.env` (mai `admin/`) e accesso limitato per indirizzo IP su nginx. (AU04, D25)

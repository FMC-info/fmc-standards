# Autenticazione

## Meccanismo
- Sessione Django + CSRF come standard unico. JWT solo per client che non sono un browser (app mobile, integrazioni). (D21)
- Frontend senza token: protezione XSRF nativa di Angular. (A15)
- Il pacchetto di autenticazione (`fmc_django.auth`) contiene: login e logout, registrazione, verifica dell'email, cambio e recupero password, limite ai tentativi, doppia chiave. Lavora con il modello Utente del progetto senza imporlo. (AU01, K03)
- **Stessa struttura in tutti i siti, dettagli per progetto.** Il campo di accesso (`username` o `email`) e la registrazione (attiva o no) si scelgono nei settings del progetto (K06). Se l'accesso è con l'email, la registrazione chiede la verifica dell'email prima di attivare l'utente. (AU01)
- Pagine del frontend uguali ovunque, nel pacchetto `@fmc/ui`: login, registrazione, verifica dell'email, recupero e nuova password, profilo, attivazione e disattivazione della doppia chiave. Ogni progetto cambia solo testi, logo e campo di accesso. (AU01)
- Email di recupero password e di verifica dell'email dal modello base comune (`django.md`, Email). (AU01, D26)

## Doppia chiave
- Facoltativa: ogni utente può attivarla dal proprio profilo. Dopo la password chiede il codice a 6 cifre da app (TOTP: Google Authenticator, Microsoft Authenticator...). (AU02)
- Libreria: django-otp, plugin `otp_totp` per l'app, `otp_static` per i codici di riserva monouso. Attivazione con un QR code da inquadrare una volta. (AU02)
- Passkey (WebAuthn): possibile aggiunta futura, non ora. (AU02)
- Tre variabili in `.env` decidono per quali gruppi è obbligatoria: (AU03)

  | Variabile | Gruppo | Valore di esempio |
  |---|---|---|
  | `MFA_REQUIRED_SUPERUSER` | `is_superuser` | `True` |
  | `MFA_REQUIRED_STAFF` | `is_staff` | `False` |
  | `MFA_REQUIRED_USERS` | tutti gli altri | `False` |

- `True` = obbligatoria: chi non l'ha ancora attivata la configura al primo accesso e non può disattivarla.
- `False` = facoltativa: l'utente la attiva e la disattiva quando vuole; finché è attiva la usa a ogni accesso.

## Admin di Django
- Spento salvo necessità. Se acceso: percorso da `.env` (mai `admin/`) e accesso limitato per indirizzo IP su nginx. (AU04, D25)

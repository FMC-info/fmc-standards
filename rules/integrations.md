# Integrazioni: iubenda, Google Analytics, reCAPTCHA, indirizzi

Righe I01-I07 della scheda Struttura. iubenda e tracker valgono per i siti pubblici; il gestionale non carica tracker.

## Dove sta il codice
- Frontend: `core/consent/` (iubenda, Consent Database, initializer degli script), `core/analytics/` (Google Analytics e altri tracker), `core/recaptcha/`. (I01)
- Backend: `common/integrations/recaptcha/`, l'unico codice che chiama Google (D31: un modulo, finché il fornitore è uno).

## Script esterni: un solo `index.html`
- `index.html` non contiene script di servizi esterni. Contiene solo i font, che si caricano per primi; le icone arrivano da `src/styles.css` (C06). (I02)
- Gli ID sono valori pubblici e stanno in `src/environments/`, mai nel `.env`: vuoti in `environment.ts` (sviluppo, `ng serve`), compilati in `environment.prod.ts` (`ng build`). In sviluppo quindi nessun servizio esterno (G07).
  ```ts
  iubenda: { siteId: 0, cookiePolicyId: 0, consentPublicKey: '' },
  analytics: { gaMeasurementId: '', metricoolHash: '' },
  recaptcha: { siteKey: '', enabled: false },
  ```
- Un initializer in `core/consent/` (`provideAppInitializer`) aggiunge gli script al `<head>` solo se il loro ID c'è, in quest'ordine: autoblocking di iubenda, Cookie Solution, Consent Database, script di Analytics e degli altri tracker bloccati fino al consenso (I04). Con il prerender gli script finiscono già nell'HTML generato.

## Privacy e cookie policy (iubenda)
- I testi stanno su iubenda, non nel sito. (I03)
- Il footer ha i link a privacy e cookie policy con le classi `iubenda-embed` (non modificarle: le usa lo script) e un pulsante Preferenze cookie che riapre il banner.
- Ogni form con dati personali ha la casella di accettazione della privacy obbligatoria e, al submit, registra la prova nel Consent Database (`ConsentService.logConsent`, con la versione della privacy accettata). Alla prova vanno solo i dati che identificano chi accetta (nome, email) e le caselle accettate: mai il testo del messaggio né gli altri campi del form. Se iubenda non risponde, il form prosegue. (I03)

## Google Analytics 4 e altri tracker
- Gli script si aggiungono con `type="text/plain"` e classe `_iub_cs_activate-inline`: iubenda li attiva solo dopo il consenso alle statistiche. (I04)
- `AnalyticsService` registra la pagina vista a ogni cambio di rotta (l'app non ricarica la pagina) e gli eventi con `trackEvent()`. Se il consenso manca, le funzioni dei tracker non esistono e il servizio non fa nulla, senza errori.
- Altri tracker (Metricool o simili) seguono lo stesso schema, con il loro ID in `environments`.
- **Solo sul sito pubblico**: Analytics e gli altri tracker non si caricano e non registrano pagine nell'area riservata, nel gestionale, nel login e nelle pagine dell'account (recupero password, profilo, doppia chiave), anche con il consenso: i loro indirizzi descrivono dati di lavoro e di clienti. Il servizio controlla la rotta prima di ogni invio. (I04)

## reCAPTCHA
- reCAPTCHA Enterprise a punteggio, invisibile, su **ogni form che inserisce dati senza richiedere il login** (contatti, registrazione, richieste pubbliche...). Si aggiunge al limite di richieste, non lo sostituisce (D14, D22). (I05)
- Chiave del sito in `environments` (pubblica); può stare anche nel `.env` (`RECAPTCHA_SITE_KEY`) quando il backend la espone al frontend o la usa per la verifica. Chiave API, ID del progetto Google Cloud e punteggio minimo nel `.env` (`RECAPTCHA_API_KEY`, `RECAPTCHA_PROJECT_ID`, `RECAPTCHA_MIN_SCORE`); `RECAPTCHA_ACT=False` in sviluppo.
- Lo script si carica solo nelle pagine con un form protetto, non all'avvio dell'app.
- Il frontend manda il token con i dati; il serializer lo verifica tramite `common/integrations/recaptcha/`. Token rifiutato o punteggio basso: `400` e log `W`. Google che non risponde: log `S` (grave) e il form si blocca, perché senza verifica non si accettano inserimenti anonimi.

## Contenuti esterni incorporati
- Mappe, video e altri iframe esterni restano bloccati da iubenda finché non c'è il consenso: al loro posto un riquadro con il pulsante per acconsentire. (I06)

## Ricerca degli indirizzi
- Geocoding con Photon: integrazione in `common/integrations/geocoding/` (interfaccia + driver, D31) e campo di ricerca con suggerimenti in `@fmc/ui`. Nasce da bartolomeo; diventa comune quando serve a un secondo progetto, e da lì in poi si usa solo quella. Photon è un servizio aggiuntivo: si dichiara e si installa come dice P12 di `production.md` (oggi solo in bartolomeo). (I07)

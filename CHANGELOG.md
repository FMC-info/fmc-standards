# Changelog

## Non ancora pubblicato
- Corretto: i test a fine risposta saltavano quando il primo file modificato era una modifica non ancora aggiunta a git (caso più comune): l'output di `git status` veniva accorciato e il percorso del primo file perdeva una lettera. Riguardava Linux e Windows.
- `visual-check.mjs`: Chrome parte anche come root su Linux (container, CI).
- Test degli hook in `tests/hooks.test.mjs` e CI su Linux e Windows (`.github/workflows/test.yml`).
- Comandi: lo script delle icone si lancia con `python` su Windows e `python3` su Linux.
- Corretto: su Windows i test Angular a fine risposta fallivano sempre. `run()` metteva tra virgolette anche i comandi senza percorso come `npm.cmd`, e cmd.exe allora cercava npm in `angular/node_modules`. Ora le virgolette si mettono solo ai percorsi con spazi.

## 0.4.0 (2026-11-29)
- `styles.md`: icone solo con Bootstrap Icons installata con npm, anche nel gestionale; PrimeIcons non si usa (C06).
- `styles.md` e `ui.md`: nei progetti con sito pubblico e gestionale, DaisyUI nelle pagine pubbliche e PrimeNG nell'area riservata, con le stesse variabili `--brand-*`.
- `styles.md`: scritto in chiaro che Bootstrap non si usa più (C01) e si toglie nella fase grafica.

## 0.3.0 (2026-11-29)
- Nuova regola `audit-log.md` dalla scheda Log di audit (L01-L24): codici di 8 caratteri dominio-sottosistema-numero-severità, numeri riservati 01-03 e 90-99, severità I/W/E/S/F, una riga sola per salvataggio, niente log delle modifiche vuote, JSON con copia intera alla cancellazione, redazione dei dati personali, conservazione per severità, pagina dei log con `log-detail`.
- Il modello di `django/CLAUDE.md` rimanda alla regola del log.
- Agenti `backend` e `reviewer` e comando `/fmc:nuova-entita` applicano la regola del log e i test dei permessi.
- Hook: Python e ruff cercati anche nel virtualenv della cartella che contiene il progetto; impostazioni facoltative per progetto in `.claude/fmc.json` (`djangoTestEnv` per le variabili dei test Django, `angularTests` per spegnere i test Angular a fine risposta).
- `/fmc:standardizza` sostituisce i segnaposto dei modelli, aggiunge `.claude/visual-check/` al `.gitignore` e crea `.claude/fmc.json` quando i test ne hanno bisogno.
- Guida e README: installazione dall'app desktop, aggiornamento automatico del marketplace da attivare, impostazioni per progetto.
- `.claude/CLAUDE.md` del repository: fonte delle decisioni, regole di pubblicazione, struttura.
- Tolto il controllo programmato delle versioni (A01): l'agente `updater` si usa su richiesta.
- Nuova regola `ui.md` (U01-U10): scheletri del gestionale su PrimeNG, siti su DaisyUI; pagina di gestione da configurazione, tabella con scorrimento orizzontale su mobile e schede solo su richiesta, form dai metadati DRF, finestre uniche, menu laterale da `admin-menu.config.ts` con permesso per voce, navbar da configurazione, schede, pulsanti e stati gestiti dagli scheletri. Letta da `angular/CLAUDE.md` e dagli agenti `frontend` e `stylist`.
- `ui.md` estesa (U11-U16): griglia di schede da configurazione, footer da configurazione con riga legale, dati aziendali solo nel database (app `company`), pulsanti flottanti, selettore della lingua, pagine di errore.
- Nuova regola `integrations.md` (I01-I06): un solo `index.html` con gli ID in `environments` e script aggiunti da un initializer solo in produzione; privacy e cookie policy su iubenda con prova del consenso; Analytics attivato solo dopo il consenso; reCAPTCHA su ogni inserimento senza login; mappe e video bloccati fino al consenso.
- AU01: autenticazione con la stessa struttura ovunque e campo di accesso (username o email) scelto nei settings; verifica dell'email alla registrazione con email; pagine di accesso e email comuni.
- D26: modello base unico per tutte le email.
- D27 cambiata: di default il file sostituito o del record cancellato si cancella; conservazione solo per i campi che la dichiarano, con tabella di sistema e cancellazione dopo `FILE_RETENTION_DAYS`.
- U17: campo unico per il caricamento di immagini e file nel form generato.
- I07: ricerca indirizzi con Photon come integrazione comune.
- P10: `GET /api/health/` e controllo in `update-site.sh`.
- Script `scripts/generate-assets.py` (da fmcinfo): favicon, icone e immagine per i social dal logo in `design/logo/`, usato da `/fmc:nuovo-sito` e `/fmc:importa-stile`.
- Le domande aperte stanno solo nella scheda Domande del foglio.
- `/fmc:aggiorna-standard` aggiunge ai `CLAUDE.md` del progetto le regole nuove importate dai modelli.

## 0.2.0 (2026-11-29)
- Cartella `design/` nei progetti (`reference/`, `logo/`, `images/`, `brief.md`) per i materiali grafici (regola R06).
- Agente `fmc:stylist` e comando `/fmc:importa-stile`: portano la grafica dell'HTML di riferimento nel progetto e la confrontano con gli screenshot.
- Script `scripts/visual-check.mjs` (da project-skeleton): screenshot a 390, 768 e 1440 px con Chrome o Edge headless, blocco degli host esterni, controllo di scorrimento orizzontale, `h1` e `alt`.
- `/fmc:nuovo-sito` parte dai materiali in `design/`, con piano dei contenuti (sezioni fisse o da database) da approvare prima del codice; modelli `templates/brief.md` e `templates/content-plan.md`.

## 0.1.4 (2026-11-29)
- `/fmc:nuovo-sito`: parte da un progetto di riferimento già standardizzato (parti generiche copiate finché non esistono `fmc-django` e `@fmc/ui`, poi installate) e, se c'è, da un HTML di riferimento: ne ricava token e sezioni e confronta gli screenshot a desktop e mobile fino a tre giri.

## 0.1.3 (2026-11-29)
- D14: azioni anonime (login, reset password, contatti, registrazione) con `AllowAny` esplicito, solo POST, throttling obbligatorio e risposta con il solo esito; il reset non rivela se l'email esiste. `PublicReadOnly` resta sola lettura.
- D22: throttling obbligatorio su ogni vista `AllowAny` che accetta scritture.
- Modello di `PROGETTO.md`: elenco delle azioni anonime.

## 0.1.2 (2026-11-29)
- B03: gli URL di esempio valgono per i progetti nuovi; un progetto esistente tiene i suoi e li scrive in `PROGETTO.md`. L'`urls.py` dell'app può esporre una lista per pubblico, inclusa da `config/urls.py` sotto il suo prefisso, così non serve un router unico.

## 0.1.1 (2026-11-29)
- B03, D14, D15: un endpoint per tabella **e per pubblico** (pubblico, cliente, gestione), ognuno dalla sua base con filtro nel `get_queryset()`; nomi fissi dei permessi `PublicReadOnly`, `IsCompanyMember`, `IsStaff`; `IsStaffOrReadOnly` non si usa più.
- Tabella dei permessi in `PROGETTO.md` e test dei permessi obbligatori prima di spostare o cambiare un endpoint.
- `/fmc:nuova-entita` chiede quali pubblici usano la tabella.

## 0.1.0 (2026-11-29)
- Prima versione: regole in `rules/` dai fogli Regole, Struttura e Strumenti.
- Agenti: explorer, architect, backend, frontend, tester, reviewer, auditor, updater.
- Comandi: standardizza, task, verifica, commit, aggiorna-standard, nuovo-sito, nuova-entita.
- Controlli automatici: blocchi di sicurezza, ruff/eslint dopo ogni modifica, test a fine risposta, aggiornamento giornaliero delle skill di Angular.

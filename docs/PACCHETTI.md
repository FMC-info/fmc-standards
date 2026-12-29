# Pacchetti condivisi: `fmc-django` e `@fmc/ui`

Decisa il 2026-12-02 (domande Q21-Q23) per la fase 14 di fmcinfo (K08). Le regole sono K03-K09 in `rules/shared-code.md`; qui c'è come sono fatti i due pacchetti. L'elenco delle parti di `@fmc/ui` è nella scheda **Pacchetti UI** del foglio.

## 1. Cosa va nei pacchetti e cosa resta nel progetto

| Nel pacchetto (uguale ovunque) | Nel progetto (cambia da sito a sito) |
|---|---|
| Basi dei modelli, permessi (`PublicReadOnly`, `IsClient`, `IsStaff`), viewset, paginazione, metadata, gestore delle eccezioni, filtri, aiuti per i test | Modello Utente, modelli di dominio, tabella dei permessi |
| Log di audit: codici, `log_event`, segnale `audit_event`, oscuramento, app con modello, API, svecchiamento, pagina dei log | Domini e sottosistemi del log (`FMC_LOG_DOMAINS`), conservazione |
| Autenticazione: basi astratte del CustomUser (login con email o alias), login, logout, recupero password, doppia chiave (TOTP e passkey), limiti di frequenza, gerarchia dei superuser | `account.CustomUser` con i campi in più scelti all'installazione (AU08), registrazione sì o no, obbligo della doppia chiave per gruppo (`.env`) |
| Impostazioni dal gestionale, segreti cifrati, posta dell'applicazione | Valori, credenziali dei servizi del cliente |
| Integrazioni comuni (reCAPTCHA) | Integrazioni di un solo sito, finché non servono a un secondo (I07) |
| Scheletri UI: tabella, form da metadati, campi per tipo, pagina CRUD, finestre, menu, stati, dashboard e grafici, catalogo | Configurazioni delle pagine (`<dominio>.config.ts`), eccezioni della feature (K02), token del sito |
| Pagine comuni: login, recupero password, profilo, doppia chiave, log | Pagine pubbliche e grafica del sito |

Un pacchetto non legge mai il `.env` (E03): espone impostazioni `FMC_*` con un default; i settings del progetto le leggono dal `.env` e le passano.

## 2. `fmc-django`

```
fmc-django/
  pyproject.toml          nome fmc-django, modulo fmc_django, dipendenze con intervalli (Django 6.0 e 6.1, DRF)
  src/fmc_django/
    common/               basi, permessi, viewset, paginazione, metadata, eccezioni, filtri, testing (niente tabelle né pagine)
    system/
      log/                app del log (etichetta fmc_log): modello, codici, log_event, oscuramento, API, svecchiamento
      settings/           Impostazioni e segreti cifrati (etichetta fmc_settings, fase 16)
      health/             stato del sito (/api/health/)
    auth/                 app dell'autenticazione e della doppia chiave (fase 15)
    integrations/recaptcha/
    locale/               traduzioni dei testi del pacchetto (.po compilati nel pacchetto)
  tests/                  progetto Django minimo (tests/settings.py) e test, lanciati con il test runner di Django
  CHANGELOG.md, README.md
  .github/workflows/      ci.yml (ruff, test) e release.yml (sul tag vX.Y.Z costruisce e pubblica)
```

- Le app si aggiungono a `INSTALLED_APPS` per nome (`fmc_django.system.log`, `fmc_django.auth`): il progetto prende solo quelle che usa.
- Tutto ciò che è del sistema (log, Impostazioni, stato del sito) sta in `fmc_django.system`, con lo stesso schema dei progetti (`apps/system/`); il richiamo è uguale ovunque: `from fmc_django.system.log import log_event`. Un pacchetto si può importare: D02 vale fra le app del progetto (Q25).
- Migrazioni nel pacchetto, mai nel progetto (K05). Una migrazione che cancella dati segue le regole di sempre: ferma e approvazione (D28, P11).
- Testi in inglese dentro `_()`, `.po` e `.mo` nel pacchetto: il progetto non li rigenera.
- ruff e formattazione con le stesse regole dei progetti (D35); test con il test runner di Django, come nei progetti.

## 3. `@fmc/ui`

```
fmc-ui/
  package.json            nome @fmc/ui; peerDependencies su @angular/* della stessa versione principale dei progetti, @angular/cdk, daisyui, chart.js
  projects/fmc-ui/src/
    crud/  table/  form/  dialog/  layout/  states/      scheletri (punti di ingresso separati: @fmc/ui/crud, @fmc/ui/dialog...)
    log/  auth/  consent/                               pagine e servizi comuni
  .github/workflows/      ci.yml (lint, test, build) e release.yml (sul tag vX.Y.Z costruisce con ng-packagr e pubblica)
```

- Punti di ingresso separati: il progetto importa solo ciò che usa e il pacchetto iniziale resta leggero (C07).
- **Campi del form**: un componente per tipo di campo, con struttura e stati comuni e aspetto dai token `--brand-field-*` (S10). Nessun form preconfezionato: un form contatti si compone con i campi, il consenso e reCAPTCHA.
- **Dashboard** (`@fmc/ui/dashboard`): scheletro a griglia, `fmc-stat-card` e `fmc-chart` (su Chart.js), con le classi DaisyUI. I progetti non importano librerie di grafici dirette; la libreria sotto `fmc-chart` si può cambiare dentro il pacchetto (C08).
- **Pagina-catalogo** (`@fmc/ui/catalog`): ogni componente in ogni stato. Lo script lanciato da `prestart` ne fa il prerender con percorsi relativi in `design/preview/`, da aprire dal PC come file (S11, A19, X03).
- Grafica solo con i token `--brand-*` (S03) e le classi `fmc-`: ogni sito tiene i suoi colori.
- Testi con `$localize` e id `@@fmc.<area>.<chiave>`. **Da provare all'inizio della fase 14:** che `ng extract-i18n` del progetto raccolga anche i testi della libreria; se no, le traduzioni stanno nel pacchetto e il progetto le unisce ai suoi XLIFF.

## 4. Distribuzione e versioni

- Versioni `MAJOR.MINOR.PATCH` con changelog: MAJOR quando un progetto deve cambiare il suo codice (compreso il passaggio a una versione principale nuova di Angular o Django), MINOR per funzioni nuove, PATCH per correzioni.
- **Come si installano** (K04, deciso con Q21; dal 29/12/2026 dal file scaricato in `vendor/`): sul tag `vX.Y.Z` la CI del pacchetto costruisce il file (wheel per Python, `.tgz` per npm) e lo allega alla release di GitHub con `SHA256SUMS`. I repository dei pacchetti si trattano come privati anche finché sono pubblici, quindi i progetti non installano più dall'indirizzo della release:
  - `django/requirements.txt`: `./vendor/fmc_django-1.0.0-py3-none-any.whl` (senza `--hash`: una sola riga con l'hash obbliga pip a volerlo su tutte le dipendenze, provato il 2026-12-02; `pip` si lancia da `django/`, perché il percorso è relativo alla cartella di lavoro, provato il 2026-12-29)
  - `angular/package.json`: `"@fmc/ui": "file:vendor/fmc-ui-1.0.0.tgz"` (`package-lock.json` scrive l'hash, ma `npm ci` non lo verifica su un file locale, provato il 2026-12-29: l'integrità la controlla lo script)
  - `node .claude/standards/fetch-packages.mjs` scarica i due file con un token, li controlla con `SHA256SUMS` e li mette in `django/vendor/` e `angular/vendor/`, fuori da Git. Opzioni: `--only django|angular`, `--force` (riscarica), `--json`.

  | Dove | Token | Quando si lancia |
  |---|---|---|
  | PC (Windows e Linux, stesso comando) | accesso di `gh` (`gh auth login`), o la credenziale di git per github.com, o `FMC_PACKAGES_TOKEN` | dopo un clone e dopo aver cambiato una versione |
  | CI del sito | solo il segreto `FMC_PACKAGES_TOKEN` del repository (anche fra i segreti di Dependabot) | prima di ogni installazione e di ogni build di immagine |
  | Build Docker | nessuno: il Dockerfile copia `vendor/` | mai dentro la build |
  | Server | nessuno: scarica solo le immagini | mai |

  Perché non direttamente da Git: npm da Git ricostruirebbe la libreria Angular a ogni installazione, con tutti gli strumenti di sviluppo; pip da Git richiede `git` e un token nell'immagine Docker. Il registro npm di GitHub vorrebbe il nome dell'organizzazione nel pacchetto e non copre Python. Una release pubblicata non si sostituisce mai.
- **Passaggio a repository privati** (deciso il 29/12/2026, data da decidere): prima ogni sito adotta `vendor/` e il segreto; poi una prova generale con un solo repository reso privato per un'ora (installazione sul PC, CI e build di un sito); poi i tre repository diventano privati. Sul PC, per gli aggiornamenti del plugin da un repository privato: `gh auth login` e `gh auth setup-git`. I minuti di GitHub Actions dei repository privati consumano la quota del piano.
- **In sviluppo** (K08): `pip install -e ../fmc-django` e `"@fmc/ui": "file:../fmc-ui/dist/fmc-ui"` (con `ng build --watch` nel pacchetto). Prima del commit il progetto torna alla versione numerata (il file in `vendor/`): lo controlla `/fmc:verifica` (configurazione).
- **Aggiornamento**: `/fmc:aggiorna-standard` cambia la versione nei progetti, uno alla volta, con test e diff (K07).

## 5. Progetti su versioni diverse

Non sempre si possono tenere tutti i progetti sulla stessa versione (oggi bartolomeo è su Angular 22, fmcinfo su 21 e passa alla 22). Regola K09 (deciso con Q22, uguale per Django):

- `@fmc/ui` si costruisce con la versione principale di Angular **più vecchia** ancora usata da un progetto. Angular garantisce che un'app usi librerie costruite fino a 2 versioni principali prima, non dopo. `peerDependencies` da quella versione a +2. Oggi la 0.3.0 è costruita con Angular 21 (`>=21 <24`); dalla 0.4.0, dopo il passaggio di fmcinfo alla 22, con Angular 22 (`>=22 <25`). Nelle versioni 0.x l'alzata della base è una versione media.
- La CI del pacchetto prova un'app di prova con ogni versione principale dichiarata (oggi 21 e 22).
- Quando l'ultimo progetto lascia la versione più vecchia, si alza la base: nuova MAJOR del pacchetto.
- Un progetto rimasto indietro di più di 2 versioni usa un ramo di manutenzione della sua MAJOR, con sole correzioni, e mette in programma l'aggiornamento.
- Angular CDK ha una versione per ogni Angular: la CI le prova con le versioni abbinate.
- Stesso schema per `fmc-django`: intervallo di Django e Python dichiarato e provato in CI; base alzata con una MAJOR.
- Tabella di compatibilità nel README di ogni pacchetto.

L'elenco dettagliato delle parti di `@fmc/ui` è nella scheda **Pacchetti UI** del foglio.

## 6. Log di audit: il passaggio dei progetti esistenti

L'app del log nel pacchetto ha un'etichetta sua (L01, deciso con Q23): `fmc_log`, con tabelle nuove. Un progetto che ha già i suoi log (fmcinfo `core_log`, bartolomeo `apps/system/log`) li copia una volta nella tabella nuova con una migrazione di dati del progetto, provata su PostgreSQL temporaneo (P08); la tabella vecchia si toglie in un rilascio successivo (P11), dopo il backup. Così ogni progetto nuovo nasce già con lo stesso nome e nessuno porta con sé l'etichetta di un altro.

## 7. Ordine dei lavori nella fase 14

1. CI del pacchetto con le versioni di Angular dei progetti (oggi 21 e 22).
2. Repository `fmc-django` e `fmc-ui` creati dai modelli di `templates/packages/` di fmc-standards, con CI e release vuote ma funzionanti: release `0.1.0` di prova installata in fmcinfo.
3. `common/` e `logging/` + app `log` e pagina dei log scritti nei pacchetti; fmcinfo li installa in sviluppo dalla cartella locale.
4. Copia dei log vecchi, test, verifica, release `0.x`; poi fasi 15 e 16; confronto con bartolomeo e `1.0.0`.

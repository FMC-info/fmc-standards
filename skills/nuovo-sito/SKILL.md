---
name: nuovo-sito
description: Crea un nuovo progetto FMC Django + Angular già conforme alle regole fmc-standards, partendo dai materiali in design/ (HTML di riferimento, logo, foto, brief) e da un progetto di riferimento per le parti generiche.
argument-hint: "<nome-progetto> [riferimento=<progetto>]"
disable-model-invocation: true
---

# /fmc:nuovo-sito

Richiesta: $ARGUMENTS

## 0. Materiali
**Prima di tutto chiedi all'utente dove salvare il progetto**: il nome della cartella o il percorso completo. Proposta di default: `website_<nome>` accanto alla cartella da cui è aperto Claude Code (mostra il percorso intero che ne risulta, con i separatori del sistema in uso, Windows o Linux). Un nome senza percorso va accanto alla cartella corrente; un percorso relativo parte dalla cartella corrente. Non inventare percorsi e non scriverne di fissi.
- Cartella che non esiste: la crei tu, dopo la risposta.
- Cartella che esiste con dentro solo `design/` (o vuota): si usa quella.
- Cartella che esiste con altri file: **fermati** e chiedi se usarne un'altra; non sovrascrivere niente.

Nella cartella scelta l'utente prepara la cartella dei materiali `design/`:

```
design/
  reference/   index.html (e altre pagine) con css/, js/, img/, fonts/ come li usa l'HTML
  logo/        logo, facoltativo
  images/      foto vere che sostituiscono quelle del riferimento, facoltativo
  brief.md     facoltativo: sezioni fisse e da database, dati aziendali, integrazioni, richieste extra
```

Se `design/reference/` non c'è, spiega all'utente cosa metterci e fermati. Un modello del brief è in `${CLAUDE_PLUGIN_ROOT}/templates/brief.md`: se manca, copialo in `design/brief.md` e chiedi all'utente di compilarlo (o raccogli le stesse informazioni in chat).

## 1. Domande
Una volta sola, tutte insieme, solo ciò che non si ricava da `design/brief.md` e dall'HTML: cliente, dominio, tipo (sito pubblico, gestionale o entrambi), lingue (multilingua di default), integrazioni, servizi aggiuntivi in container propri (P12: per ognuno riga in `PROGETTO.md` e script in `deploy/services/`, o l'istanza condivisa se esiste già), **progetto di riferimento** (un progetto FMC già standardizzato: proponi quello con la versione delle regole più recente).

Sempre, anche se il brief non ne parla:
- **modello degli accessi** (AU12), le cinque domande, con le risposte nella sezione «Accessi» di `PROGETTO.md`: campo di accesso (email, il default, o nome utente); l'email è obbligatoria per tutti o può mancare (solo con l'accesso per nome utente; se può mancare, pannello dello staff con password provvisoria obbligatorio, AU13), ed è personale o aziendale; registrazione autonoma o utenti creati solo dallo staff; permessi (ruoli o gruppi, o chi è collegato può fare tutto); doppia chiave (accesa, spenta, facoltativa);
- **utente** (AU08): quali campi in più (nome, tipo, obbligatorio sì o no)? Ne nasce `account.CustomUser`, con la base del campo di accesso scelto in AU12, creato prima della prima `migrate`;
- **backup e manutenzioni** (P20): nome del sito sul server (cartella `~/sites/<sito>/`, va in `PROGETTO.md`), database se diverso da `DB_NAME` di `site.env` (o `none`), cartelle da salvare se diverse da `www/media`, conservazione se diversa da 7 giorni, 4 settimane e 12 mesi. Ne nasce `deploy/schedule.yml` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/deploy/schedule.yml`: con i soli default le sezioni restano commentate;
- **aspetto dei campi del form** (S10): colore del testo, del segnaposto, del bordo, dello sfondo, del focus e dell'errore, arrotondamento. Valori proposti dall'HTML di riferimento, se c'è; finiscono nei token `--brand-field-*` e si vedono nella pagina di esempio (S11).

## 2. Piano dei contenuti (stop obbligatorio)
Analizza l'HTML (sezioni in ordine, testi, immagini, form, meta e SEO) e compila `docs/content-plan.md` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/content-plan.md`. Per ogni sezione decidi, seguendo il brief:
- **FISSA**: testo nel template Angular con `i18n`, tradotto nello XLIFF;
- **DATABASE**: tabella Django con pagina di gestione e API, con i pubblici che la leggono (regola B03 di `django.md`), i campi tradotti e il contenuto iniziale preso dall'HTML con una migrazione di dati.
Se il brief non lo dice: elenchi ripetuti (servizi, team, partner, FAQ, prezzi) → DATABASE; hero, testi istituzionali, inviti all'azione → FISSA.

Lancia `fmc:architect` sul piano dei contenuti per la struttura del progetto. Mostra all'utente piano e struttura e **attendi l'approvazione**: nessun codice prima.

## 3. Parti generiche dal progetto di riferimento
- Se i pacchetti `fmc-django` e `@fmc/ui` esistono, installali a versione fissata e **non copiare** il loro codice.
- Finché non esistono, copia dal progetto di riferimento solo le parti generiche che i pacchetti conterranno: `django/common/`, il meccanismo di autenticazione di `apps/account/` (non il modello Utente, che si scrive per il nuovo cliente), `apps/system/`, e lato Angular `core/auth/`, `core/http/`, `shared/ui/`. Se il riferimento ha una deroga in `PROGETTO.md`, nel progetto nuovo vale la regola, non la deroga.
- Togli tutto ciò che è del cliente di riferimento: testi, dati, domini, immagini, codici e domini del log, valori nel `.env.example`.
- Scrivi in `PROGETTO.md`, sezione Fatti: "Parti generiche copiate da <progetto> (regole <versione>) il <data>; da sostituire con `fmc-django` / `@fmc/ui` quando esistono".

## 4. Progetto
- **Backend** (`django/`): `config/settings/{base,dev,prod}.py` letti da `.env` con python-decouple, `config/settings/test.py` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/django/settings_test.py` (D55), `.github/workflows/ci.yml`, `.github/workflows/release.yml` e `.github/dependabot.yml` dai modelli `${CLAUDE_PLUGIN_ROOT}/templates/github/` (ricorda all'utente di accendere gli aggiornamenti di sicurezza di Dependabot nelle impostazioni del repository, Q02) (`{{PROJECT_NAME}}` sostituito; i due Dockerfile con `ARG REVISION` e `LABEL org.opencontainers.image.revision=$REVISION`, P05; frontend che svuota `/output` prima di copiare, P03), `.env.example` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/django/.env.example` (solo i blocchi che servono, E04-E05), `docker-entrypoint.sh` dal modello con il server scelto in `APP_SERVER` (P13), `apps/account/` con il modello Utente del progetto, `requirements.txt` e `requirements-dev.txt` con versioni esatte (driver `psycopg[binary]` 3.3.x, mai psycopg2, D64; `fmc-django` e `@fmc/ui` dal file in `vendor/` scaricato con `node "${CLAUDE_PLUGIN_ROOT}/scripts/fetch-packages.mjs"`, con `django/vendor/` e `angular/vendor/` in `.gitignore` e `COPY vendor/ vendor/` nei due Dockerfile prima dell'installazione, K04; ricorda all'utente il segreto `FMC_PACKAGES_TOKEN` del repository, senza il quale la CI non scarica i pacchetti), `django/ruff.toml` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/django/ruff.toml` e `angular/eslint.config.js` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/angular/eslint.config.js` (D35, X54). Tutte le funzioni standard predisposte e spente dove non servono (E06): doppia chiave con codice e passkey, `apps/system/settings/` con i segreti cifrati, mail sistemistica e posta dell'applicazione (D37, D38). Poi le tabelle del piano dei contenuti, ognuna come in `/fmc:nuova-entita`.
- **Frontend** (`angular/`): `ng new` standalone, zoneless e strict seguendo le skill ufficiali di Angular, Tailwind v4, DaisyUI e `@fmc/ui` (con Angular CDK), alias `@core` e `@shared`, `engines` + `.npmrc`, Vitest, i18n con sorgente italiano, proxy verso il backend.
- **Test delle regole**: copia `${CLAUDE_PLUGIN_ROOT}/templates/tests/*.py` in `django/common/tests/`: in un progetto nuovo devono essere tutti verdi.
- **Radice**: `CLAUDE.md`, `django/CLAUDE.md`, `angular/CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md`, `docs/permessi.md` e `docs/decisioni.md` (registro delle decisioni, con le prime voci prese dal brief e dalle risposte alle domande) da `${CLAUDE_PLUGIN_ROOT}/templates/`, con `{{SITE_NAME}}` di `PROGETTO.md` sostituito dal nome del sito sul server; `deploy/schedule.yml` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/deploy/schedule.yml` con le risposte alle domande (P20); `.mcp.json` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/mcp.json` (Context7 per la documentazione aggiornata delle librerie, Playwright per aprire le pagine nel browser, tutti e due a versione fissata; su Windows ogni server si lancia con `"command": "cmd"` e `"args": ["/c", "npx", ...]`, su Linux con `npx` come nel modello); regole, `rules/VERSION`, `check-rules.mjs` e `check-production.mjs` copiati dal plugin in `.claude/standards/`; `.claude/settings.json` dal modello `${CLAUDE_PLUGIN_ROOT}/templates/claude-settings.json` (niente lettura del `.env` vero, G06), `.gitattributes`, `.gitignore` (con `.claude/visual-check/`, `.claude/ux-varianti/`, `.claude/dev-servers/`, `.claude/agents-log.jsonl*`, `.playwright-mcp/`, `docs/ux-review/`), `.github/workflows/ci.yml` (job backend e frontend), Dockerfile dei due lati secondo `production.md`.

## 5. Grafica
Prima di tutto `npm start` deve rigenerare la pagina di esempio in `design/preview/` (S11, A19): mostrala all'utente con i token scelti prima di lanciare lo stylist.

Lancia l'agente `fmc:stylist`, passandogli il percorso dello script di confronto `${CLAUDE_PLUGIN_ROOT}/scripts/visual-check.mjs`. Porta token, font, layout e sezioni da `design/reference/` e confronta gli screenshot fino a tre giri. Le sezioni DATABASE caricano i dati solo nel browser e si nascondono se vuote.

Se in `design/logo/` ci sono `logo_dark.png` e `logo_transparent.png`, genera favicon, icone e immagine per i social con il Python del virtualenv del progetto (`python` su Windows, `python3` su Linux) `"${CLAUDE_PLUGIN_ROOT}/scripts/generate-assets.py" --project . --bg "<colore scuro del tema>"` (serve Pillow nel virtualenv del progetto).

## 6. Verifica e commit
- Lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs"`: il progetto deve passare ruff, test, `makemigrations --check`, lint, test e build del frontend, check-rules e check-production (file di produzione e `check --deploy`).
- Lancia `fmc:reviewer`.
- Mostra il riepilogo (piano dei contenuti realizzato, screenshot affiancati, esito dei controlli, cosa resta da fare) e attendi l'approvazione prima del primo commit. `design/` si committa con il progetto.

Usa sempre le ultime versioni stabili, verificandole prima di scriverle.

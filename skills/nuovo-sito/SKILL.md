---
name: nuovo-sito
description: Crea un nuovo progetto FMC Django + Angular già conforme alle regole fmc-standards, partendo da un progetto di riferimento e, se c'è, da un HTML di riferimento per la grafica.
argument-hint: "<nome-progetto> [riferimento=<progetto>] [html=<file, cartella o URL>]"
disable-model-invocation: true
---

# /fmc:nuovo-sito

Richiesta: $ARGUMENTS

## 1. Domande
Una volta sola, tutte insieme, solo quelle che mancano:
- nome del cliente, dominio, tipo (sito pubblico, gestionale o entrambi), lingue (multilingua di default), servizi esterni previsti;
- **progetto di riferimento**: un progetto FMC già standardizzato (con `.claude/standards/VERSION`) da cui prendere le parti generiche. Proponi quello con la versione delle regole più recente;
- **HTML di riferimento** per la grafica, se c'è: un file, una cartella con `index.html` o un URL (per esempio un sito vetrina già fatto o un modello del cliente).

## 2. Piano
Lancia `fmc:architect` con le risposte. Il piano deve dire:
- la struttura iniziale secondo le tabelle "Dove va ogni cosa" di `${CLAUDE_PLUGIN_ROOT}/rules/django.md` e `angular.md`;
- **cosa si prende dal progetto di riferimento** (sezione 3) e cosa si scrive da zero;
- se c'è l'HTML: le sezioni e le pagine che ne derivano e i token di stile ricavati (sezione 5).
Mostra il piano e attendi l'approvazione.

## 3. Parti generiche dal progetto di riferimento
- Se i pacchetti `fmc-django` e `@fmc/ui` esistono, installali a versione fissata e **non copiare** il loro codice.
- Finché non esistono, copia dal progetto di riferimento solo le parti generiche che i pacchetti conterranno: `django/common/` (basi, permessi, viewset, paginazione, eccezioni, log), il meccanismo di autenticazione di `apps/account/` (non il modello Utente, che si scrive per il nuovo cliente), `apps/system/`, e lato Angular `core/auth/`, `core/http/`, `shared/ui/` (scheletri). Prima di copiare, controlla che ciò che copi rispetti le regole: se il riferimento ha una deroga in `PROGETTO.md`, nel progetto nuovo vale la regola, non la deroga.
- Togli tutto ciò che è del cliente di riferimento: testi, dati, domini, immagini, codici e domini del log, valori nel `.env.example`.
- Scrivi in `PROGETTO.md`, sezione Fatti: "Parti generiche copiate da <progetto> (regole <versione>) il <data>; da sostituire con `fmc-django` / `@fmc/ui` quando esistono".

## 4. Progetto
- **Backend** (`django/`): `config/settings/{base,dev,prod}.py` letti da `.env` con python-decouple, `.env.example` commentato, `apps/account/` con il modello Utente del progetto, `requirements.txt` e `requirements-dev.txt` con versioni esatte, ruff configurato.
- **Frontend** (`angular/`): `ng new` standalone, zoneless e strict seguendo le skill ufficiali di Angular, Tailwind v4 e (per i gestionali) PrimeNG, alias `@core` e `@shared`, `engines` + `.npmrc`, Vitest, i18n con sorgente italiano, proxy verso il backend.
- **Radice**: `CLAUDE.md`, `django/CLAUDE.md`, `angular/CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md` da `${CLAUDE_PLUGIN_ROOT}/templates/`; regole copiate in `.claude/standards/` con `VERSION`; `.gitattributes`, `.gitignore`, `.github/workflows/ci.yml` (job backend e frontend), Dockerfile dei due lati secondo `production.md`.

## 5. Grafica dall'HTML di riferimento (se c'è)
1. **Analisi.** Leggi l'HTML e i suoi CSS e ricava: palette, font, dimensioni dei testi, spaziature, raggi e ombre, larghezza del contenuto, punti di rottura; elenco delle sezioni e dei componenti ripetuti (barra di navigazione, schede, piè di pagina, form).
2. **Token.** Scrivi i valori come token `--brand-*` nel blocco `@theme` di `src/styles.css` (e nel tema PrimeNG per i gestionali). Niente colori o font scritti a mano nei componenti.
3. **Struttura.** Barra di navigazione e piè di pagina in `shared/layout/`, sezioni delle pagine in `features/public/<pagina>/`, componenti ripetuti in `shared/<tema>/`. Testi in italiano con `i18n`, immagini in `public/img/`. Non copiare il markup così com'è: rifallo con le utility di Tailwind e le classi `fmc-`.
4. **Confronto.** Avvia il frontend e apri, nel browser disponibile in questa sessione (browser integrato o Claude in Chrome), l'HTML di riferimento e la pagina corrispondente del nuovo sito. Fai gli screenshot di tutti e due a larghezza desktop (1440 px) e mobile (390 px) e confrontali sezione per sezione: colori, font, spaziature, allineamenti, ordine dei blocchi, comportamento su mobile.
5. **Correzione.** Correggi le differenze e ripeti il confronto, al massimo tre giri. Alla fine mostra all'utente gli screenshot affiancati e l'elenco delle differenze rimaste, con il motivo (per esempio una regola di accessibilità che impone un contrasto diverso).

## 6. Verifica e commit
- Lancia `fmc:tester`: il progetto deve passare lint, test e build.
- Mostra il riepilogo e attendi l'approvazione prima del primo commit.

Usa sempre le ultime versioni stabili, verificandole prima di scriverle.

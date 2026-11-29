# Changelog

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

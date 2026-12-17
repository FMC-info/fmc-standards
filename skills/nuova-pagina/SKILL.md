---
name: nuova-pagina
description: Ricetta per aggiungere una pagina su misura al frontend Angular di un progetto FMC - componente nella feature, rotta lazy con titolo e guard, voce di menu, classi e token del sito, spec e controllo nel browser. Una pagina di gestione di una tabella si fa con crud(CONFIG) in /fmc:nuova-entita.
argument-hint: "<nome-pagina> <percorso della rotta> [ruolo o pubblico]"
disable-model-invocation: true
---

# /fmc:nuova-pagina

Pagina richiesta: $ARGUMENTS

Questa ricetta dà **l'ordine** e i punti che si dimenticano; le regole stanno in `.claude/standards/` (`angular.md`, `ui.md`, `styles.md`) e si citano per codice.

## 0. Prima di scrivere
1. **Serve una pagina su misura?** Una pagina di gestione di una tabella è una config montata con `crud(CONFIG)` (`ui.md`, A10): in quel caso `/fmc:nuova-entita`. Una pagina su misura dice perché i generici non bastano (tabella di `angular.md`).
2. **Per chi.** Quale pubblico o ruolo la vede: le invarianti di dominio (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è) dicono chi vede cosa. Una pagina per un solo ruolo ha la sua guard. Se non è chiaro dalla richiesta, chiedilo.
3. **È una pagina o una scheda** di una pagina esistente (sezioni attaccate al contenuto, U20)?
4. Percorso della rotta nella lingua del sito; nomi di cartelle, file e classi in inglese (G01, V01).

## 1. Il componente (con `fmc:frontend`)
- Cartella `features/<area>/<dominio>/` con `.ts`, `.html`, `.css` (A08, V01): file senza suffisso di tipo, selettore `app-`, `input()`/`output()`, `inject()`, signal per lo stato (A12), richieste che si sovrappongono annullate (A18).
- Nel template i componenti e le classi del sito: intestazione, stati vuoto, di caricamento e di errore dagli scheletri (U10), pulsanti con `type` (A09) e con testo o `aria-label`; niente stili in linea, colori solo dai token (S04), classi proprie con `fmc-` (S02, S05).
- Testi nella lingua del sito, con `i18n` se il frontend è multilingua (G03).

## 2. Il collegamento
1. **Rotta** in `src/app/app.routes.ts`, lazy con `loadComponent`, con `title` (X02) e la guard in `canActivate` (A17).
2. **Menu**: se è una voce di menu, nella configurazione del layout (`admin-menu.config.ts`, U06), con il permesso richiesto.
3. Pagina pubblica: titolo, descrizione e canonical (X02).

## 3. Test e verifica
- Spec Vitest accanto al componente (Q01): almeno la creazione e il caso principale; HTTP con `HttpTestingController`.
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs" --only frontend` dalla radice del progetto.
- **`fmc:ui-check`** sulla nuova rotta, a 390 e 1280 px, con l'utente del ruolo giusto; per una pagina riservata anche con un altro ruolo, per vedere che la guard lo rimanda altrove.

## 4. Chiusura
Prosegui dal passo 5 di `/fmc:task` (revisione, diff, approvazione, commit). Riassumi: rotta, guard, chi la vede, voce di menu, file toccati, esito di spec e `fmc:ui-check`.

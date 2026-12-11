---
name: standardizza
description: Mette un progetto FMC esistente sotto le regole fmc-standards - copia le regole, crea CLAUDE.md, PROGETTO.md e HANDOFF.md, lancia il controllo di conformità e prepara le correzioni a fasi. Si usa una volta per progetto.
disable-model-invocation: true
---

# /fmc:standardizza

Porta il progetto corrente sotto le regole. Nulla viene modificato senza approvazione esplicita dell'utente.

## 1. Controlli iniziali
- Verifica di essere nella radice del progetto (`django/` e/o `angular/` presenti) e che `git status` sia pulito. Se ci sono modifiche non committate, fermati e chiedi se committarle prima.
- Controlla l'ambiente in un solo giro: virtualenv con `python` e `ruff`, `node` e `angular/node_modules`, `docker` e `gh` se presenti nel progetto. Riporta cosa manca prima di proseguire.
- Crea un ramo `fmc/standardizza` (`git switch -c fmc/standardizza`).

## 2. Regole nel progetto
- Copia `${CLAUDE_PLUGIN_ROOT}/rules/*.md`, `${CLAUDE_PLUGIN_ROOT}/rules/VERSION`, `${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs` e `${CLAUDE_PLUGIN_ROOT}/scripts/check-production.mjs` in `.claude/standards/` con Bash (`cp`). `.claude/standards/` si cambia solo copiando dal plugin: non scrivere i file a mano, il controllo dei comandi lo blocca.

## 3. File del progetto
Partendo dai modelli in `${CLAUDE_PLUGIN_ROOT}/templates/`:
- **`CLAUDE.md`** (radice), **`django/CLAUDE.md`**, **`angular/CLAUDE.md`**: se esistono già, NON sovrascriverli. Leggili e separa il contenuto in tre gruppi:
  - regole generiche già coperte da `.claude/standards/` → si tolgono;
  - fatti del progetto (cliente, domini, servizi, scelte particolari) → vanno in `PROGETTO.md`;
  - regole che contraddicono gli standard → righe della tabella Scelte e deroghe di `PROGETTO.md`, da confermare con l'utente.
  Poi riscrivi i `CLAUDE.md` dal modello, sostituendo `{{PROJECT_NAME}}` con il nome del progetto.
- **`docs/permessi.md`**: dal modello `templates/docs/permessi.md`, con la tabella dei permessi del progetto (se `PROGETTO.md` ne ha già una, si sposta qui e in `PROGETTO.md` resta il rimando).
- **`PROGETTO.md`**: dal modello, compilato con i fatti trovati (servizi aggiuntivi compresi: container in compose, script, variabili come `GEOCODER_URL`) (anche da un eventuale `REGOLE-PROGETTO.md` o `docs/`). Solo ciò che il codice non dice: niente elenchi di file, modelli o comandi.
- **Controllo veloce**: lancia `node .claude/standards/check-rules.mjs --all`. Gli errori vanno nel controllo di conformità; le regole che saranno sistemate da una fase successiva vanno in `skipRules` di `.claude/fmc.json` (chiedi all'utente, motivo in `PROGETTO.md`), così hook e CI restano verdi. Il passo nella CI si aggiunge solo quando check-rules finisce senza errori.
- **Test delle regole**: lancia `${CLAUDE_PLUGIN_ROOT}/templates/tests/*.py` sul codice del progetto. Quelli verdi si copiano in `django/common/tests/` (crea `__init__.py` se manca, senza sovrascrivere file con lo stesso nome); quelli rossi non si copiano, perché bloccherebbero CI e hook: i problemi trovati vanno nel controllo di conformità (passo 4) e il test si aggiunge nella fase che li corregge. Un test rosso senza una violazione vera è un difetto del modello: segnalalo all'utente.
- **`HANDOFF.md`**: se esiste ed è lungo, sposta lo storico in `docs/HISTORY.md` e lascia solo lo stato attuale.
- **`.env.example` e avvio dell'immagine**: confronta `django/.env.example` con `${CLAUDE_PLUGIN_ROOT}/templates/django/.env.example` (struttura E04, interruttori `_ACT` E05) e `django/docker-entrypoint.sh` con il modello (`APP_SERVER`, P13): le differenze vanno nel controllo di conformità, non si correggono qui. Nel controllo entra anche ogni funzione standard che manca (E06: doppia chiave, Impostazioni, mail sistemistica, segreti cifrati), da aggiungere spenta.
- **`.claude/settings.json`**: unisci le regole `permissions.deny` di `${CLAUDE_PLUGIN_ROOT}/templates/claude-settings.json` a quelle che ci sono, senza togliere niente: impediscono a Read, Grep e Glob di leggere il `.env` vero (G06), oltre al controllo del plugin. Un `.claudeignore` del progetto si toglie: Claude Code non lo legge; le voci che servono passano in `permissions.deny` (X21).
- **`.gitattributes`**: aggiungi `* text=auto eol=lf` e `*.sh eol=lf` se mancano.
- **`.gitignore`**: aggiungi `.claude/visual-check/` se manca.
- **`.claude/fmc.json`**: se i test del backend hanno bisogno di variabili particolari (per esempio `DB_ENGINE=` vuoto per usare SQLite al posto di PostgreSQL, come si vede dai comandi scritti nei vecchi `CLAUDE.md`), crealo con `{"djangoTestEnv": {"DB_ENGINE": ""}}`: lo usano i test lanciati a fine risposta. Con `"angularTests": false` i test Angular a fine risposta si spengono.
Mostra il diff completo di questa fase e attendi l'approvazione. Dopo l'approvazione fai il commit.

## 4. Controllo di conformità
Lancia l'agente `fmc:auditor` sull'intero progetto. Se il progetto è grande, lancia in parallelo un auditor per il backend e uno per il frontend.
Salva il risultato dell'auditor così com'è in `docs/standardizzazione.md`, con in cima la riga `Stato: in corso` (Q26: finché c'è, `main` non riceve niente) (se ha consegnato solo un riassunto, richiedigli le tabelle complete prima di salvare) e mostra all'utente il riepilogo: quante regole violate per area, e l'ordine delle fasi proposto.

## 5. Correzioni
Proponi all'utente come raggruppare le fasi in **rami in fila** per area (Q26 di `workflow.md`: es. `std/1-aggiorna-standard`, `std/2-django`, `std/3-angular`, `std/4-produzione`), scrivilo nel piano dopo la sua approvazione e crea il primo ramo da `main`. Non correggere nulla in questo comando. Spiega all'utente che ogni fase si esegue con `/fmc:task` (es. `/fmc:task fase 1 di docs/standardizzazione.md`), una alla volta, con diff e approvazione.

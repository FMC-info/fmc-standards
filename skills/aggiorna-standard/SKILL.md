---
name: aggiorna-standard
description: Porta in un progetto FMC la versione nuova delle regole fmc-standards e dei pacchetti condivisi, lancia i test e mostra il diff prima del commit.
disable-model-invocation: true
---

# /fmc:aggiorna-standard

0. **Plugin all'ultima versione.** Lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/plugin-version.mjs"`, che confronta il plugin installato sul PC con l'ultima versione pubblicata su GitHub (`main`):
   - esce con `1` (c'è una versione nuova): **fermati** prima di toccare il progetto. Di' all'utente quale versione ha e quale è uscita, e di lanciare `/plugin marketplace update fmc-standards`, poi chiudere e riaprire Claude Code e rilanciare il comando. Non aggiornare il plugin da qui: questa sessione continuerebbe a usare comandi, agenti e regole della versione vecchia;
   - esce con `2` (GitHub non risponde): dillo e chiedi se proseguire con la versione installata;
   - esce con `0`: prosegui.
1. Leggi la versione in `.claude/standards/VERSION` e quella del plugin in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. Se sono uguali e i pacchetti condivisi sono all'ultima versione, dillo e fermati.
2. Lavora su un ramo `fmc/aggiorna-standard`.
3. **Regole.** Mostra cosa cambia: `diff -u .claude/standards/ ${CLAUDE_PLUGIN_ROOT}/rules/`. Spiega in breve ogni regola nuova o cambiata. Poi copia con `cp` i file nuovi in `.claude/standards/`, insieme a `${CLAUDE_PLUGIN_ROOT}/rules/VERSION` e `${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs`. Non scrivere a mano nessun file di `.claude/standards/`, `VERSION` compreso: il controllo dei comandi ammette solo la copia dal plugin. Lancia i modelli nuovi di `${CLAUDE_PLUGIN_ROOT}/templates/tests/` sul codice del progetto: quelli **verdi** si copiano in `django/common/tests/` (senza sovrascrivere); quelli **rossi** non si copiano, perché bloccherebbero CI e hook, e diventano un punto del piano in `docs/standardizzazione.md` ("correggere X e aggiungere il test Y nello stesso commit"), con il numero di problemi trovati. Se un test è rosso per un motivo che non è una violazione vera, è un difetto del modello: segnalalo all'utente invece di correggere il progetto o il test Poi, in quest'ordine:
   1. lancia `node .claude/standards/check-rules.mjs --all` e conta gli errori per regola;
   2. se ci sono errori, **prima di toccare la CI** chiedi all'utente, regola per regola (codice, numero di errori, fase del piano che li sistema), se correggerli ora o metterli in `skipRules` di `.claude/fmc.json` fino a quella fase, con il motivo nella tabella Scelte e deroghe di `PROGETTO.md`. Proposta di default: `skipRules` per le regole sistemate da una fase successiva, correzione subito per gli errori di pochi file;
   3. solo quando check-rules su tutto il progetto finisce senza errori, aggiungi alla CI il passo `node .claude/standards/check-rules.mjs --all` (se manca). La CI non deve diventare rossa per l'aggiornamento.

Alla fine ricorda all'utente di **chiudere e riaprire Claude Code**: script e regole copiati valgono subito, ma comandi e agenti del plugin restano quelli caricati all'apertura della sessione. Se i modelli `${CLAUDE_PLUGIN_ROOT}/templates/django-CLAUDE.md` e `angular-CLAUDE.md` importano regole che i `CLAUDE.md` del progetto non importano (es. `ui.md`), aggiungi le righe mancanti senza toccare il resto. Se il modello `${CLAUDE_PLUGIN_ROOT}/templates/PROGETTO.md` ha sezioni che `PROGETTO.md` non ha (es. Permessi delle tabelle), aggiungile e, quando possibile, compilale dal codice esistente. Se una regola cambiata rende inutile una deroga di `PROGETTO.md`, proponi di toglierla. Se a `.claude/settings.json` mancano le regole `permissions.deny` di `${CLAUDE_PLUGIN_ROOT}/templates/claude-settings.json` (niente lettura del `.env` vero, G06), aggiungile senza togliere quelle che ci sono.
4. **Pacchetti condivisi** (quando esistono): aggiorna la versione fissata di `fmc-django` in `django/requirements.txt` e di `@fmc/ui` in `angular/package.json`, leggendo il changelog e segnalando le modifiche incompatibili.
5. Lancia `fmc:auditor` solo sulle regole cambiate, per vedere se il codice va adeguato. Le correzioni si fanno dopo, con `/fmc:task`.
6. Lancia `fmc:tester`.
7. Mostra il diff completo e attendi l'approvazione, poi segui `/fmc:commit`.

Un progetto alla volta.

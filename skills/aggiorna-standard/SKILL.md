---
name: aggiorna-standard
description: Porta in un progetto FMC la versione nuova delle regole fmc-standards e dei pacchetti condivisi, lancia i test e mostra il diff prima del commit.
disable-model-invocation: true
---

# /fmc:aggiorna-standard

1. Leggi la versione in `.claude/standards/VERSION` e quella del plugin in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. Se sono uguali e i pacchetti condivisi sono all'ultima versione, dillo e fermati.
2. Lavora su un ramo `fmc/aggiorna-standard`.
3. **Regole.** Mostra cosa cambia: `diff -u .claude/standards/ ${CLAUDE_PLUGIN_ROOT}/rules/`. Spiega in breve ogni regola nuova o cambiata. Poi copia i file nuovi in `.claude/standards/`, insieme a `${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs`, e aggiorna `VERSION`. Lancia i modelli nuovi di `${CLAUDE_PLUGIN_ROOT}/templates/tests/` sul codice del progetto: quelli **verdi** si copiano in `django/common/tests/` (senza sovrascrivere); quelli **rossi** non si copiano, perché bloccherebbero CI e hook, e diventano un punto del piano in `docs/standardizzazione.md` ("correggere X e aggiungere il test Y nello stesso commit"), con il numero di problemi trovati. Se un test è rosso per un motivo che non è una violazione vera, è un difetto del modello: segnalalo all'utente invece di correggere il progetto o il test e, se la CI del progetto non lancia ancora `node .claude/standards/check-rules.mjs --all`, aggiungi il passo. Lancia check-rules su tutto il progetto: se trova molti errori di una regola che il progetto sistemerà in una fase successiva (es. colori scritti a mano prima della fase grafica), proponi di metterla in `skipRules` di `.claude/fmc.json` con il motivo in `PROGETTO.md`, invece di bloccare ogni risposta. Se i modelli `${CLAUDE_PLUGIN_ROOT}/templates/django-CLAUDE.md` e `angular-CLAUDE.md` importano regole che i `CLAUDE.md` del progetto non importano (es. `ui.md`), aggiungi le righe mancanti senza toccare il resto. Se il modello `${CLAUDE_PLUGIN_ROOT}/templates/PROGETTO.md` ha sezioni che `PROGETTO.md` non ha (es. Permessi delle tabelle), aggiungile e, quando possibile, compilale dal codice esistente. Se una regola cambiata rende inutile una deroga di `PROGETTO.md`, proponi di toglierla.
4. **Pacchetti condivisi** (quando esistono): aggiorna la versione fissata di `fmc-django` in `django/requirements.txt` e di `@fmc/ui` in `angular/package.json`, leggendo il changelog e segnalando le modifiche incompatibili.
5. Lancia `fmc:auditor` solo sulle regole cambiate, per vedere se il codice va adeguato. Le correzioni si fanno dopo, con `/fmc:task`.
6. Lancia `fmc:tester`.
7. Mostra il diff completo e attendi l'approvazione, poi segui `/fmc:commit`.

Un progetto alla volta.

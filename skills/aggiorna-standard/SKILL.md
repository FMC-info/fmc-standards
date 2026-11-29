---
name: aggiorna-standard
description: Porta in un progetto FMC la versione nuova delle regole fmc-standards e dei pacchetti condivisi, lancia i test e mostra il diff prima del commit.
disable-model-invocation: true
---

# /fmc:aggiorna-standard

1. Leggi la versione in `.claude/standards/VERSION` e quella del plugin in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. Se sono uguali e i pacchetti condivisi sono all'ultima versione, dillo e fermati.
2. Lavora su un ramo `fmc/aggiorna-standard`.
3. **Regole.** Mostra cosa cambia: `diff -u .claude/standards/ ${CLAUDE_PLUGIN_ROOT}/rules/`. Spiega in breve ogni regola nuova o cambiata. Poi copia i file nuovi in `.claude/standards/` e aggiorna `VERSION`. Se i modelli `${CLAUDE_PLUGIN_ROOT}/templates/django-CLAUDE.md` e `angular-CLAUDE.md` importano regole che i `CLAUDE.md` del progetto non importano (es. `ui.md`), aggiungi le righe mancanti senza toccare il resto. Se il modello `${CLAUDE_PLUGIN_ROOT}/templates/PROGETTO.md` ha sezioni che `PROGETTO.md` non ha (es. Permessi delle tabelle), aggiungile e, quando possibile, compilale dal codice esistente. Se una regola cambiata rende inutile una deroga di `PROGETTO.md`, proponi di toglierla.
4. **Pacchetti condivisi** (quando esistono): aggiorna la versione fissata di `fmc-django` in `django/requirements.txt` e di `@fmc/ui` in `angular/package.json`, leggendo il changelog e segnalando le modifiche incompatibili.
5. Lancia `fmc:auditor` solo sulle regole cambiate, per vedere se il codice va adeguato. Le correzioni si fanno dopo, con `/fmc:task`.
6. Lancia `fmc:tester`.
7. Mostra il diff completo e attendi l'approvazione, poi segui `/fmc:commit`.

Un progetto alla volta.

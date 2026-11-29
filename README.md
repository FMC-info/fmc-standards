# fmc-standards

Regole comuni e plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. Il plugin porta in ogni progetto le stesse regole, gli agenti che le applicano, i comandi del lavoro quotidiano e i controlli automatici (formattazione, blocchi di sicurezza, test).

## Installazione (una volta sul PC)

In Claude Code:

```
/plugin marketplace add FMC-info/fmc-standards
/plugin install fmc@fmc-standards
```

Poi una volta sola: `/model opus` (modello di base della sessione). Serve anche Node.js sul PC (c'è già per Angular).

Guida all'uso: [`docs/GUIDA.md`](docs/GUIDA.md).

## Contenuto

| Cartella | Cosa contiene |
|---|---|
| `rules/` | Le regole decise, una per area (vedi `rules/README.md`) |
| `agents/` | Gli agenti, ciascuno con modello e livello di impegno |
| `skills/` | I comandi `/fmc:...` |
| `hooks/`, `scripts/` | I controlli automatici |
| `templates/` | I modelli di `CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md`, del brief e del piano dei contenuti |

## Come si cambia una regola

1. Si modifica il file in `rules/` (e la riga del foglio delle regole).
2. Si alza `version` in `.claude-plugin/plugin.json` e si scrive la modifica in `CHANGELOG.md`.
3. Commit e push. In ogni progetto, `/fmc:aggiorna-standard` porta la versione nuova.

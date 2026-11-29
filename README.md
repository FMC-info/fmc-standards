# fmc-standards

Regole comuni e plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. Il plugin porta in ogni progetto le stesse regole, gli agenti che le applicano, i comandi del lavoro quotidiano e i controlli automatici (formattazione, blocchi di sicurezza, test).

## Installazione (una volta sul PC)

Passi completi, anche per l'app desktop, in [`docs/GUIDA.md`](docs/GUIDA.md). In breve, da terminale:

```
/plugin marketplace add FMC-info/fmc-standards
/plugin install fmc@fmc-standards
```

poi `/plugin` → Marketplaces → `fmc-standards` → **Enable auto-update**. Serve Node.js sul PC (c'è già per Angular).

## Contenuto

| Cartella | Cosa contiene |
|---|---|
| `rules/` | Le regole decise, una per area (vedi `rules/README.md`) |
| `agents/` | Gli agenti, ciascuno con modello e livello di impegno |
| `skills/` | I comandi `/fmc:...` |
| `hooks/`, `scripts/` | I controlli automatici |
| `templates/` | I modelli di `CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md`, del brief e del piano dei contenuti |

## Come si cambia una regola

Vedi `.claude/CLAUDE.md` di questo repository: le modifiche si accumulano e si pubblicano insieme, con un solo numero di versione.

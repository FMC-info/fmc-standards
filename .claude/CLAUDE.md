# fmc-standards

Repository delle regole comuni e del plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. È pubblico: niente segreti, dati dei clienti, indirizzi IP o accessi.

## Fonte delle decisioni
Le regole nascono dal foglio Google "Regole, Struttura, Strumenti, Log di audit" (Drive, FMCinfo/Web_project). Ogni regola porta il codice della sua riga (es. `D22`, `B03`). Quando cambi una regola, aggiorna anche la riga del foglio, e viceversa: foglio e `rules/` devono dire la stessa cosa.

Le domande per l'utente stanno **solo** nella scheda **Domande** (ID, argomento, domanda, proposta, risposta), mai sparse nelle altre schede. Quando l'utente ha risposto: applica la risposta alle schede interessate e alle regole, cancella la riga dalla scheda Domande e aggiungi le domande nuove, se ce ne sono.

## Pubblicazione
- Le modifiche **non** si committano una alla volta: si accumulano in locale e si annotano in `CHANGELOG.md` sotto "Non ancora pubblicato".
- Si pubblica solo quando l'utente dice "pubblica": un commit solo, `version` alzata una volta in `.claude-plugin/plugin.json` (minor per regole o strumenti nuovi, patch per correzioni), titolo del changelog con versione e data, push su `main`.
- Prima di pubblicare: `claude plugin validate .` senza errori, `node --check scripts/*.mjs`, prova degli hook su un progetto finto quando cambiano gli script.

## Come è fatto
| Cartella | Contenuto |
|---|---|
| `rules/` | Regole, una per area; `rules/README.md` è l'indice. Scritte per Claude: corte, imperative |
| `agents/` | Agenti con `model` ed `effort` decisi nella scheda Strumenti |
| `skills/` | Comandi `/fmc:...`, tutti con `disable-model-invocation: true` |
| `hooks/hooks.json`, `scripts/` | Controlli automatici in Node.js (devono funzionare su Windows) |
| `templates/` | Modelli dei file di progetto, del brief e del piano dei contenuti |
| `docs/GUIDA.md` | Guida all'uso per l'utente |

## Scrittura
- Regole, agenti, comandi e guida in italiano; script con codice, messaggi e commenti in inglese.
- Ogni strumento nuovo (agente, comando, controllo) va prima proposto nella scheda Strumenti del foglio.
- Gli hook di formattazione e test agiscono solo nei progetti con `.claude/standards/`; i blocchi di sicurezza ovunque.

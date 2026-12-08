# fmc-standards

Repository delle regole comuni e del plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. È pubblico: niente segreti, dati dei clienti, indirizzi IP o accessi.

## Fonte delle decisioni
Le regole nascono dal foglio Google "Regole, Struttura, Strumenti, Log di audit" (Drive, FMCinfo/Web_project). Ogni regola porta il codice della sua riga (es. `D22`, `B03`). Quando cambi una regola, aggiorna anche la riga del foglio, e viceversa: foglio e `rules/` devono dire la stessa cosa.

Le domande per l'utente stanno **solo** nella scheda **Domande** (ID, argomento, domanda, proposta, risposta), mai sparse nelle altre schede. Quando l'utente ha risposto: applica la risposta alle schede interessate e alle regole, cancella la riga dalla scheda Domande e aggiungi le domande nuove, se ce ne sono.

## Pubblicazione
- Le modifiche **non** si committano una alla volta: si accumulano in locale e si annotano in `CHANGELOG.md` sotto "Non ancora pubblicato".
- Si pubblica a **versioni medie** (minor: regole o strumenti nuovi). Una correzione (patch) si pubblica da sola solo se è strettamente necessaria, cioè se blocca un progetto o è un problema di sicurezza; altrimenti aspetta la prossima versione media. Quando una modifica è pronta, dillo all'utente e proponi di tenerla per la versione media, salvo che sia urgente.
- Si pubblica solo quando l'utente dice "pubblica": un commit solo, `version` alzata una volta in `.claude-plugin/plugin.json` (minor per regole o strumenti nuovi, patch per correzioni), titolo del changelog con versione e data, push su `main`. Tag `vX.Y.Z` e release su GitHub li crea da sola la CI (`.github/workflows/release.yml`) dopo l'unione, con i test verdi: non si creano a mano.
- Prima di pubblicare: `claude plugin validate .` senza errori e `node --test tests/hooks.test.mjs` verde. La CI (`.github/workflows/test.yml`) ripete i test su Linux e su Windows: si pubblica solo con tutti e due verdi.

## Come è fatto
| Cartella | Contenuto |
|---|---|
| `rules/` | Regole, una per area; `rules/README.md` è l'indice. Scritte per Claude: corte, imperative |
| `agents/` | Agenti con `model` ed `effort` decisi nella scheda Strumenti |
| `skills/` | Comandi `/fmc:...`, tutti con `disable-model-invocation: true` |
| `hooks/hooks.json`, `scripts/` | Controlli automatici e script: **devono funzionare su Linux e su Windows** |
| `tests/` | Test degli hook su progetti finti, eseguiti dalla CI su Linux e Windows |
| `templates/` | Modelli dei file di progetto, del brief e del piano dei contenuti |
| `docs/GUIDA.md` | Guida all'uso per l'utente |

## Scrittura
- Regole, agenti, comandi e guida in italiano; script con codice, messaggi e commenti in inglese.
- Istruzioni per l'utente (guida, README, messaggi di comandi e script) sempre per Windows **e** per Linux: se i comandi sono diversi, due blocchi separati; se sono uguali, dillo.
- Script per Linux e Windows: percorsi con `path`, mai separatori scritti a mano; `.cmd` su Windows lanciati con la shell e senza virgolette sui nomi senza percorso; output di comandi da analizzare mai passato a `trim()` se gli spazi iniziali contano; ogni correzione a uno script porta un test in `tests/`.
- Ogni strumento nuovo (agente, comando, controllo) va prima proposto nella scheda Strumenti del foglio.
- Gli hook di formattazione e test agiscono solo nei progetti con `.claude/standards/`; i blocchi di sicurezza ovunque.

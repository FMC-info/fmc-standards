# fmc-standards

Repository delle regole comuni e del plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. Oggi è pubblico e diventerà privato (decisione del 29/12/2026): in ogni caso niente segreti, dati dei clienti, indirizzi IP o accessi.

## Fonte delle decisioni
Le regole nascono dal foglio Google "Regole, Struttura, Strumenti, Log di audit" (Drive, FMCinfo/Web_project). Ogni regola porta il codice della sua riga (es. `D22`, `B03`). Quando cambi una regola, aggiorna anche la riga del foglio, e viceversa: foglio e `rules/` devono dire la stessa cosa.

Le domande per l'utente stanno **solo** nella scheda **Domande** (ID, argomento, domanda, proposta, risposta), mai sparse nelle altre schede. Quando l'utente ha risposto: applica la risposta alle schede interessate e alle regole, cancella la riga dalla scheda Domande e aggiungi le domande nuove, se ce ne sono.

## Pubblicazione
- Le modifiche **non** si committano una alla volta: si accumulano in locale e si annotano in `CHANGELOG.md` sotto "Non ancora pubblicato".
- Si pubblica a **versioni medie** (minor: regole o strumenti nuovi). Una correzione (patch) si pubblica da sola solo se è strettamente necessaria, cioè se blocca un progetto o è un problema di sicurezza; altrimenti aspetta la prossima versione media. Quando una modifica è pronta, dillo all'utente e proponi di tenerla per la versione media, salvo che sia urgente.
- Si pubblica solo quando l'utente dice "pubblica": un commit solo, `version` alzata una volta in `.claude-plugin/plugin.json` (minor per regole o strumenti nuovi, patch per correzioni), titolo del changelog con versione e data, push su `main`. Tag `vX.Y.Z` e release su GitHub li crea da sola la CI (`.github/workflows/release.yml`) dopo l'unione, con i test verdi: non si creano a mano.
- **Fino alla fine delle standardizzazioni in corso** (bartolomeo, pharmastaff) le versioni 0.21.x si preparano su `next3` senza pubblicarle: un commit per versione, con `version` in `plugin.json` e `rules/VERSION` già alzati e il titolo `## 0.21.x (non pubblicata)` nel changelog. Si pubblicano in fila, una pull request per versione, solo quando l'utente dice che le standardizzazioni sono finite; la data va nel titolo al momento della pubblicazione.
- Nel frattempo una **correzione urgente** esce come 0.20.x da un ramo che parte da `origin/main`, mai da `next3` (che ha le 0.21.x non pubblicate). Dopo la pubblicazione `main` si unisce in `next3`: nei conflitti su `plugin.json`, `rules/VERSION` e titoli del changelog vince `next3`, e la voce 0.20.x resta nel changelog sotto le 0.21.x.
- Prima di ogni rilascio: `check-rules --all` su website_bartolomeo e website_pharmastaff, e all'utente quante violazioni nuove trova rispetto alla versione precedente.
- Prima di pubblicare: `claude plugin validate .` senza errori e `node tests/run.mjs` verde (lancia `node --test --test-concurrency=1` su tutti i file e salva sempre l'output in `tests/output/<data>_<ora>.log`, con i nomi dei test falliti in fondo; un test fallito anche una volta sola si annota fra i test instabili di `docs/lavori-futuri.md`) (prima, una volta, `npm ci --prefix tests/lint` per il test di ESLint; uguale su Windows e su Linux). La CI (`.github/workflows/test.yml`) ripete i test su Linux e su Windows: si pubblica solo con tutti e due verdi.

## Come è fatto
| Cartella | Contenuto |
|---|---|
| `rules/` | Regole del codice, una per area; `rules/README.md` è l'indice. Valgono per chiunque scriva il codice: corte, imperative |
| `process/` | Istruzioni per Claude Code e gli agenti (`workflow.md`: fasi, modo autonomo, fermate, rami, commit); nei progetti si copiano accanto alle regole |
| `agents/` | Agenti con `model` ed `effort` decisi nella scheda Strumenti |
| `skills/` | Comandi `/fmc:...`, tutti con `disable-model-invocation: true` |
| `hooks/hooks.json`, `scripts/` | Controlli automatici e script: **devono funzionare su Linux e su Windows** |
| `tests/` | Test su progetti finti, un file per script (`<script>.test.mjs`) con gli aiuti comuni in `helpers.mjs`; eseguiti dalla CI su Linux e Windows |
| `templates/` | Modelli dei file di progetto, del brief e del piano dei contenuti |
| `docs/GUIDA.md` | Guida all'uso per l'utente |
| `docs/lavori-futuri.md` | Lavori dei pacchetti e del plugin decisi ma non ancora legati a una versione |

## Scrittura
- Regole, agenti, comandi e guida in italiano; script con codice, messaggi e commenti in inglese.
- Istruzioni per l'utente (guida, README, messaggi di comandi e script) sempre per Windows **e** per Linux: se i comandi sono diversi, due blocchi separati; se sono uguali, dillo.
- Script per Linux e Windows: percorsi con `path`, mai separatori scritti a mano; `.cmd` su Windows lanciati con la shell e senza virgolette sui nomi senza percorso; output di comandi da analizzare mai passato a `trim()` se gli spazi iniziali contano; ogni correzione a uno script porta un test in `tests/`.
- Ogni strumento nuovo (agente, comando, controllo) va prima proposto nella scheda Strumenti del foglio.
- Gli hook di formattazione e test agiscono solo nei progetti con `.claude/standards/`; i blocchi di sicurezza ovunque.

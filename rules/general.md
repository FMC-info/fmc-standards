# Regole generali

## Lingua
- Codice in inglese: variabili, funzioni, classi, file, app, stringhe interne, docstring, migrazioni, **URL** (API e pagine). Commenti in italiano. Un progetto esistente con URL delle pagine in italiano li porta in inglese con un redirect permanente dai vecchi, per non perdere link e indicizzazione. [fmc: codice leggibile da chiunque] (G01)
- Con l'utente si parla in italiano: risposte, domande, esiti e riepiloghi, anche dopo una compattazione della sessione e quando i risultati degli agenti o dei comandi arrivano in inglese. [fmc: l'utente parla italiano] (G13)
- Se nel codice trovi nomi italiani (`cliente`, `fattura`), segnalalo e proponi il nome inglese.
- Backend sempre multilingua: stringhe per l'utente in inglese dentro `_()`. Claude aggiorna i `.po` (`makemessages`) e li compila (`compilemessages`). [Conv: dj-i18n] (G02)
  - `makemessages` sempre con `--no-location --no-obsolete` e le stesse esclusioni, su ogni sistema: senza le righe `#: percorso:riga` i `.po` cambiano solo quando cambia un testo, non quando si rigenera da Windows o da Linux o si sposta il codice. Lo script del progetto che lo lancia esiste per Windows e per Linux (es. `create_message.cmd` e `create_message.sh`) con le stesse opzioni.
  - Un testo ambiguo prende il contesto con `pgettext("contesto", "Testo")`, che finisce nel `.po`.
- Frontend multilingua di default: sorgente in italiano con `i18n`, file XLIFF, id `@@chiave`. Monolingua (testi nei template, niente i18n) solo come deroga in `PROGETTO.md`. **Ogni testo di `@fmc/ui` è traducibile** (`$localize` o `i18n` con un id fisso, mai un testo scritto nel codice senza id, anche nei default delle finestre come «Close without saving?», «Cancel», «Confirm»): `ng extract-i18n` del progetto li porta nel suo XLIFF e il progetto li traduce come i propri. Un testo del pacchetto senza traduzione ferma la build (Q02): non deve uscire niente in inglese per sbaglio. [Conv: ng-i18n] (G03)
- Nomi propri non traducibili (marchi, città, unità come `kg`, `GB`): stringa semplice, mai in `_()` o `i18n`. [fmc: nomi propri non si traducono] (G04)

## Prima di scrivere
- Cerca nella struttura standard (`django.md`, `angular.md`) dove va la cosa e verifica se esiste già, nel progetto o nei pacchetti condivisi. [fmc: niente doppioni] (G05)
- **Mai chiedere all'utente un dato che il software può ricavare.** Coordinate dal geocoder (Photon, I07) a partire dall'indirizzo; dati per i motori di ricerca (JSON-LD, `openingHours`) generati dagli altri campi; tipo della zona servita (`City`, `Place`) dal geocoder. Nel form restano solo i dati che conosce solo l'utente. [fmc: meno errori di inserimento] (G14)

## Segreti e ambienti
- Segreti solo in `.env` (python-decouple), escluso da Git e dalle immagini Docker; in produzione permessi `600`. Mai segreti nel codice, nei commit o nei log. Anche `.claude/settings.local.json` (permessi e cartelle del PC di chi lavora) sta nel `.gitignore`. [Conv: twelve-factor] (G06)
- In sviluppo nessun dato, link o servizio di produzione. Unica eccezione: i servizi aggiuntivi che il sito legge soltanto, raggiunti con un tunnel SSH (P12). [fmc: nessun rischio sui dati veri] (G07)

## Commenti
- Spiegano il perché, non il cosa. Un blocco unico in cima al file; nel corpo al massimo 1-2 avvisi, messi dove servono a chi legge quel punto. Nei file lunghi un indice in cima. Mai numeri di fase o nomi di rami nei commenti: chi legge il codice dopo la standardizzazione non li ritrova più; `check-rules` li segnala come avviso (`fase N`, `phase N`, `std/N-…`). Le migrazioni già committate restano come sono (D29). [fmc: commenti che invecchiano bene] (G08)

## File di testo
- LF e UTF-8. `.gitattributes` nella radice del repository con almeno `* text=auto eol=lf` e `*.sh eol=lf`. [Conv: git-attributes] (G09)
- Eseguibile (permesso `100755` in git) solo un file con lo shebang (`#!`) o con un'estensione da script (`.sh`, `.bash`, `.cmd`, `.bat`, `.ps1`): un documento o un file di configurazione eseguibile è rumore e torna a ogni copia. `check-rules` segnala gli altri come avviso; il permesso si toglie con `git update-index --chmod=-x <file>`, uguale su Windows e su Linux. [fmc: permessi di esecuzione voluti] (G09)

## Regole non ancora applicate
- Una regola nuova (o la standardizzazione di un progetto esistente) non si applica tutta in una volta: ogni differenza va in `docs/standardizzazione.md` con la fase che la corregge, o in `docs/lavori-futuri.md` quando la standardizzazione è chiusa e la correzione è rinviata a un rilascio successivo (P11), con il motivo. Finché la fase o il lavoro non arriva, la differenza è **pianificata**: vale come deroga temporanea, senza riga in `PROGETTO.md`, e `/fmc:verifica` la elenca a parte senza contarla fra i problemi gravi. Una differenza senza fase è una violazione. Una differenza di sicurezza (segreti, permessi, dati personali esposti) si mette nella prima fase utile, non in fondo al piano. [fmc: cambi graduali e verificabili] (G11)

## Documenti del progetto
| Cosa | Dove |
|---|---|
| Regole comuni | `.claude/standards/` (questa cartella) |
| Istruzioni per Claude | `CLAUDE.md` corto; `django/CLAUDE.md` e `angular/CLAUDE.md` solo con le eccezioni |
| Fatti del progetto e deroghe | `PROGETTO.md`, con la tabella Scelte e deroghe; solo ciò che il codice non dice (scelte, motivi, eccezioni), mai l'elenco di file o modelli |
| Permessi delle API (chi legge e chi scrive ogni tabella, azioni anonime) | `docs/permessi.md`, letto quando si tocca un endpoint (B03) |
| Stato del lavoro | `HANDOFF.md` corto; storico in `docs/HISTORY.md` |
| Documentazione per persone | `docs/` |
| Materiali grafici di riferimento (HTML e file collegati, logo, foto, brief) | `design/` (`reference/`, `logo/`, `images/`, `brief.md`); si committa, non entra nelle immagini Docker |

(G10, G11, R01-R05, Q07)

# Regole generali

## Lingua
- Codice in inglese: variabili, funzioni, classi, file, app, stringhe interne, docstring, migrazioni, **URL** (API e pagine), **commenti** e `db_comment` (G08, D62). Le spiegazioni discorsive in italiano stanno in `docs/codice/` (G16). Un progetto esistente con URL delle pagine in italiano li porta in inglese con un redirect permanente dai vecchi, per non perdere link e indicizzazione. [fmc: codice leggibile da chiunque] (G01)
- Con l'utente si parla in italiano: risposte, domande, esiti e riepiloghi, anche dopo una compattazione della sessione e quando i risultati degli agenti o dei comandi arrivano in inglese. [fmc: l'utente parla italiano] (G13)
- Se nel codice trovi nomi italiani (`cliente`, `fattura`), segnalalo e proponi il nome inglese.
- Backend sempre multilingua: stringhe per l'utente in inglese dentro `_()`. Claude aggiorna i `.po` (`makemessages`) e li compila (`compilemessages`). [Conv: dj-i18n] (G02)
  - `makemessages` sempre con `--no-location --no-obsolete` e le stesse esclusioni, su ogni sistema: senza le righe `#: percorso:riga` i `.po` cambiano solo quando cambia un testo, non quando si rigenera da Windows o da Linux o si sposta il codice. Lo script del progetto che lo lancia esiste per Windows e per Linux (es. `create_message.cmd` e `create_message.sh`) con le stesse opzioni.
  - Un testo ambiguo prende il contesto con `pgettext("contesto", "Testo")`, che finisce nel `.po`.
- Frontend multilingua di default: sorgente in italiano con `i18n`, file XLIFF, id `@@chiave`. Monolingua (testi nei template, niente i18n) solo come deroga in `PROGETTO.md`. [Conv: ng-i18n] (G03)
  - **Testi di `@fmc/ui`**: il pacchetto non usa `$localize`; i testi arrivano da token tipizzati (`FMC_CRUD_TEXTS`, `FMC_TABLE_TEXTS`, `FMC_FORM_TEXTS`, …) con default in inglese. Il progetto li fornisce **tutti, in un file solo** (es. `core/ui/fmc-texts.ts`), e **mai si affida ai default**: un testo nuovo del pacchetto è un errore di compilazione finché il progetto non lo fornisce.
  - Nei progetti **multilingua** quel file scrive ogni testo con `$localize` e un id fisso (es. ``$localize`:@@fmc.crud.cancel:Annulla` ``), così passa dal file XLIFF come gli altri e `i18nMissingTranslation: error` (Q02) ferma la build se manca una traduzione. Nei progetti monolingua (deroga G03) il file ha i testi nella lingua del sito.
  - I token si forniscono **a livello dell'applicazione** (`app.config.ts`), dove li vedono anche le finestre aperte da servizi di applicazione, non solo nel layout dell'area riservata (forniti lì, una finestra aperta da un servizio `providedIn: 'root'` mostra i default inglesi). Per non appesantire il caricamento iniziale il file dei testi importa i token dal punto di ingresso leggero `@fmc/ui/texts`, che contiene solo i token e i loro tipi.
  - **Un test del progetto** monta i componenti e le finestre del pacchetto con i token forniti come nell'app e fallisce se compare un default inglese in un sito italiano (o, in generale, un testo uguale al default del pacchetto in una lingua diversa dall'inglese).
  - **Nel pacchetto, nessun testo scritto fisso in un componente**: ogni testo visibile, `aria-label`, `title`, segnaposto e messaggio (finestre, paginatore, toast, dettaglio del log compresi) passa dai token, mai da un valore predefinito in inglese scritto nel componente o nel suo template. Un **test del pacchetto** lo verifica: monta ogni componente con token di prova riconoscibili (es. ogni testo `«chiave»`) e fallisce se compare un testo, un `aria-label` o un `title` che non viene dai token. Causa vera dell'«Annulla» in inglese di bartolomeo: alcuni testi del pacchetto non passavano dai token. [Nei pacchetti da: @fmc/ui 0.7.0, con `@fmc/ui/texts`, K10]
- Nomi propri non traducibili (marchi, città, unità come `kg`, `GB`): stringa semplice, mai in `_()` o `i18n`. [fmc: nomi propri non si traducono] (G04)

## Prima di scrivere
- Cerca nella struttura standard (`django.md`, `angular.md`) dove va la cosa e verifica se esiste già, nel progetto o nei pacchetti condivisi. [fmc: niente doppioni] (G05)
- **Mai chiedere all'utente un dato che il software può ricavare.** Coordinate dal geocoder (Photon, I07) a partire dall'indirizzo; dati per i motori di ricerca (JSON-LD, `openingHours`) generati dagli altri campi; tipo della zona servita (`City`, `Place`) dal geocoder. Nel form restano solo i dati che conosce solo l'utente. [fmc: meno errori di inserimento] (G14)

## Segreti e ambienti
- Segreti solo in `.env` (python-decouple), escluso da Git e dalle immagini Docker; in produzione permessi `600`. Mai segreti nel codice, nei commit o nei log. Anche `.claude/settings.local.json` (permessi e cartelle del PC di chi lavora) sta nel `.gitignore`. [Conv: twelve-factor] (G06)
- In sviluppo nessun dato, link o servizio di produzione. Unica eccezione: i servizi aggiuntivi che il sito legge soltanto, raggiunti con un tunnel SSH (P12). [fmc: nessun rischio sui dati veri] (G07)

## Commenti
- **Pochi, brevi, in inglese.** Nei progetti grandi i commenti discorsivi costano molti token a Claude Code a ogni lettura. Niente commenti discorsivi né docstring lunghe (una docstring, se serve, è una riga). Restano, **su una riga**, solo i commenti che servono a Claude Code per non sbagliare: una trappola, un'invariante, una scelta che sembra un errore; ognuno con il **codice della regola** che lo giustifica (`# D29: copy of the function, the import broke the migration`). Il cosa lo dice il codice, il perché lungo sta in `docs/codice/` (G16). Mai numeri di fase o nomi di rami nei commenti: chi legge il codice dopo la standardizzazione non li ritrova più; `check-rules` li segnala come avviso (`fase N`, `phase N`, `std/N-…`). Le migrazioni già committate restano come sono (D29). Nei progetti esistenti i commenti si portano a questa regola quando si tocca il file, o in una fase della standardizzazione. `check-rules` avvisa (mai errore) per un blocco di più di due righe di commento, un commento oltre 120 caratteri e una docstring su più righe, solo sui file cambiati; su tutti i file (`--all`, CI) solo quando il progetto dichiara chiusa la fase dei commenti con `"checkRules": {"commentsStandardized": true}` in `.claude/fmc.json`. [fmc: commenti che invecchiano bene] (G08)
- **Spiegazioni del codice in `docs/codice/`**, in italiano, in markdown, **un capitolo per area** (`01-architettura.md`, `02-autenticazione.md`, `03-<dominio>.md`, …, più `indici.md` per le scelte degli indici, D63): cosa fa ogni parte, perché è fatta così, come si collega alle altre. Ci va ciò che prima stava nei commenti discorsivi. La descrizione di tabelle e colonne non si ripete qui: sta nei `db_comment` (D62). Si aggiorna nello stesso commit del codice che spiega. [fmc: spiegazioni fuori dal codice] (G16)
  - **PDF al rilascio**: `/fmc:rilascio` genera da `docs/codice/` un PDF in italiano, con indice, il più esplicativo possibile e senza limite di pagine, con in più il capitolo delle tabelle generato dai `db_table_comment` e `db_comment` dei modelli (`code-docs.mjs` del plugin, con Chrome o Edge del PC: uguale su Windows e su Linux). Il PDF **non si committa**: si genera fuori dalla cartella del progetto e si allega alla **release su GitHub che `/fmc:rilascio` crea sul tag del rilascio**, solo con il sì dell'utente in quel momento; `release.yml` resta solo per le immagini. Se il PDF manca, `/fmc:rilascio` lo dice e chiede se procedere senza.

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

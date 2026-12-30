# Changelog

## Non ancora pubblicato

- **`release.yml`, permesso di scrittura dei pacchetti**: quando il registro rifiuta la scrittura il passo ora stampa il messaggio con il pacchetto e dove dare il ruolo Write, invece di fermarsi con un nudo «exit code 1» (primo rilascio di bartolomeo, 30/12/2026). Non provato contro il registro vero.
- **CI pianificata ogni tre mesi** (Q02, X14; decisione dell'utente del 30/12/2026): nel modello `ci.yml` la CI su `main` non rigira più ogni notte e l'audit non è più del lunedì. Un solo giro il 1 gennaio, aprile, luglio e ottobre, completo e con l'audit; fra un giro e l'altro coprono gli avvisi di sicurezza di Dependabot; in più la CI con l'audit si lancia a mano dalla pagina Actions (`workflow_dispatch`). Motivo: nei repository privati i minuti si contano (un giro completo di bartolomeo costa circa 26 minuti di macchina, cioè 900-1.000 al mese con il modello di prima).
- **Controlli proporzionati** (Q26, X39; decisione dell'utente del 30/12/2026): il giro su PostgreSQL si chiede solo a un ramo che tocca ciò che il database vede (codice del backend che non è un test, migrazioni, requisiti), e di nuovo solo se uno di quei file cambia dopo il giro. `branch-close-check.mjs` non lo chiede più a un ramo di frontend, traduzioni, documenti o test. Dopo un giro completo verde una correzione rilancia solo i controlli della parte toccata.

## 0.26.0 (2026-12-29)

- **Pacchetti condivisi dal file in `vendor/`, repository trattati come privati** (K04, X59; decisione dell'utente del 29/12/2026): i tre repository diventeranno privati, e i progetti si comportano già come se lo fossero.
  - `fmc-django` e `@fmc/ui` non si installano più dall'indirizzo della release: `django/requirements.txt` porta `./vendor/fmc_django-X.Y.Z-py3-none-any.whl`, `angular/package.json` porta `"@fmc/ui": "file:vendor/fmc-ui-X.Y.Z.tgz"`.
  - **`fetch-packages.mjs`** (nuovo, copiato in `.claude/standards/` con le regole): legge le due righe, scarica i file e `SHA256SUMS` dalla release con le API di GitHub, controlla lo SHA-256, scrive in `vendor/` e toglie le versioni vecchie. Un file già scaricato non chiede né rete né token. Sempre con un token: nella CI solo il segreto `FMC_PACKAGES_TOKEN` (mai il token del workflow), sul PC `FMC_PACKAGES_TOKEN`, l'accesso di `gh` o la credenziale di git. `--only django|angular`, `--force`, `--json`.
  - `vendor/` fuori da Git e dentro la build: i Dockerfile la copiano prima di installare, nell'immagine non entra nessun token.
  - Modelli `ci.yml` e `release.yml`: passo «Shared packages» prima di ogni installazione e di ogni build di immagine, `secrets: inherit` nella chiamata della CI dal rilascio, `pip-audit` lanciato da `django/`.
  - `check-rules` (K04): errore per un pacchetto installato da un indirizzo, `vendor/` non ignorata da git o committata, Dockerfile che installa prima di copiare `vendor/`, `vendor/` in `.dockerignore`. `env-check` avvisa se il file fissato manca.
  - Provato: pip installa il percorso relativo solo dalla cartella `django/`; `npm ci` non verifica l'hash di un `.tgz` locale, quindi l'integrità la controlla lo script. Lo script è provato contro un server che fa le veci di GitHub, non ancora contro GitHub vero.
  - **Anche `fmc-standards` come privato**: `plugin-version.mjs` (X08) non legge più la versione da un indirizzo pubblico ma dalle API di GitHub con l'accesso del PC (`FMC_STANDARDS_TOKEN`, `gh auth token` o la credenziale di git); senza accesso, o con un accesso che non legge il repository, esce con 2 e lo dice. Guida e README: `gh auth login` e `gh auth setup-git` prima di aggiungere il marketplace.
  - **Nei siti**: `/fmc:aggiorna-standard` passa a `vendor/` senza cambiare versione; l'utente crea il segreto `FMC_PACKAGES_TOKEN` nel repository di ogni sito (e fra i segreti di Dependabot), altrimenti la CI non scarica i pacchetti. Il passaggio dei repository a privati è in `docs/lavori-futuri.md`.
- **Pulizie generiche, parametri nel sito** (P20, L21; decisione dell'utente del 29/12/2026): nessuna durata scritta nel codice. Il meccanismo di una pulizia è uguale per tutti (anteprima, `--dry-run`, esecuzione a mano, report, riga nel log); durate e interruttore sono parametri del sito nella scheda Manutenzione, uno per ogni tipo di dato con una vita diversa. L21 non dice più «durate da `.env`»: il `.env` dà solo i valori di partenza. Base comune nei pacchetti fra i lavori futuri.
- **django-allauth rinviato** (K10, AU01; decisione dell'utente del 27/12/2026): la 0.9.0 dei pacchetti esce con `fmc_django.auth` come codice proprio. La prova nel pacchetto ha trovato due criteri non ottenibili (codici di riserva solo come hash, nessun segreto in chiaro) e diversi che chiedono codice nostro attorno ad allauth; esito e criteri per rifarla in `docs/lavori-futuri.md`. `shared-code.md` aggiornato nelle due righe che lo davano per la 0.9.0.
- **Migrazioni in autonomia, con la copia del database** (D28; decisione dell'utente del 26/12/2026): Claude genera e applica le migrazioni sul database di sviluppo anche in modo autonomo, senza un ordine per ogni migrazione; prima di `migrate` su un SQLite con dati dell'utente ne fa una copia accanto, fuori da Git (`db.sqlite3.*` in `.gitignore`). Un fermo in `HANDOFF.md` vince finché l'utente non lo toglie. Da allineare nel foglio (riga D28).
- **Dal secondo giro di bartolomeo** (24/12/2026):
  - **shell-guard, una `>` fra virgolette è testo** (H03, D29; B-30 e B-34 di bartolomeo): `git commit -m "… <noreply@anthropic.com>" -- <migrazione>` e una ricerca di sola lettura con `>` dentro l'espressione non sono più scambiati per una scrittura su file; una redirezione vera, anche passata a un'altra shell (`bash -c "… > file"`), resta bloccata. Una migrazione è «committata» solo se è in `HEAD`: una nuova, solo in stage, non blocca più il proprio commit.
  - **Test-modello `test_compiled_messages.py`** (G02; B-35 e B-36 di bartolomeo): fallisce se un `.mo` committato non dice ciò che dice il suo `.po`. Legge i due file da solo, senza `msgfmt`: gira uguale su Windows, su Linux e nella CI, quindi il modello `ci.yml` non deve installare `gettext`. Senza nessun `.mo` committato si salta.
  - **Q30, test delle viste**: il test di una vista usata da una pagina chiama l'API come la chiama la pagina, con tutti i parametri insieme e i valori nel tipo che il frontend manda.
  - **`/fmc:verifica`, controlli non eseguiti**: un controllo bloccato a un revisore non si aggira e non si perde; va nella sezione «Non eseguiti» del rapporto e l'esito non può essere `PULITO`.
  - **`fmc:ui-check` senza Playwright**: controllo ridotto con `visual-check.mjs` invece di fermarsi, dichiarato in testa al rapporto. `/fmc:standardizza` lo dice all'inizio.
  - **`/fmc:standardizza` in un worktree**: lo dice prima di tutto, con le conseguenze (`.env`, `.venv`, percorsi relativi dei pacchetti), e chiede se continuare.
  - **L19, nomi del modello Log**: `domain`, `object_code` e `severity` nel codice, colonne `service`, `subsystem` e `type` nel database (B-37).
  - **G03**: cosa serve sapere per passare un sito italiano al sorgente inglese (B-40).
  - **D26**: un gestionale interno mette comunque i dati aziendali nel piè delle email (B-41).
  - **docs/lavori-futuri.md**: correzioni 0.8.1 dei pacchetti; le regole rimaste fuori dalla 0.8.0 hanno una versione, prima del rilascio dei siti; django-allauth è nella 0.9.0 (tolta la frase rimasta alla 0.8.0); scheda aperta da due persone; `migration-roundtrip.mjs` e le migrazioni dei pacchetti; falso positivo di G15; comandi dei revisori in sola lettura; sessione partita in un worktree.
- **L10, campi personali dichiarati modello per modello** (precisazione del 23/12/2026): ogni sito elenca in `gdpr_sensitive_fields` solo i dati di persone fisiche; il nome di un condominio o di un'azienda non lo è e resta leggibile nella copia alla cancellazione e nella pagina dei log. Il nome del record si nasconde solo se il modello dichiara `gdpr_str_is_personal = True` (fmc-django 0.8.0: oggi basta un campo personale).
- **Test del plugin, output sempre salvato**: `node tests/run.mjs` lancia tutti i test come prima e scrive l'output in `tests/output/<data>_<ora>.log` (ultimi dieci giri, non committati), con i nomi dei test falliti in fondo. Lo usa anche la CI. In `docs/lavori-futuri.md` il test fallito una volta il 23/12/2026 dopo l'avvio di Docker, non identificato.

## 0.25.0 (2026-12-23)

- **Regole dalle prove a mano di bartolomeo** (23/12/2026). Dove serve una funzione dei pacchetti la regola porta `[Nei pacchetti da: … 0.8.0, K10]` e fino ad allora vale come pianificata (G11); il lavoro dei pacchetti è in `docs/lavori-futuri.md`.
  - **Form**: U33 salvataggio di una scheda tutto o niente (una richiesta, una transazione, errore sul campo giusto, «Salva» riattivato; D39 lo richiama); U34 campo in errore con bordo più spesso ed etichetta colorata; U35 mese e anno in un campo solo, anni da -2 a +2; U36 importi con due decimali all'uscita dal campo; D65 telefono salvato senza spazi; U37 griglia a 12 colonne anche nelle righe ripetute e importo sempre intero; U38 casella allineata alla riga dei campi; U39 voci delle tendine mai tagliate; U40 «creato da» e «aggiornato da» nel dettaglio e nella scheda di modifica.
  - **Pulsanti e messaggi**: U41 suggerimento su ogni pulsante e colore dal ruolo; U10 messaggio in testa **e** toast dopo ogni azione; U42 schede della dashboard con un conteggio come link alla pagina filtrata.
  - **Log**: L31 nome del record al posto dell'id (id anche nelle eliminazioni, campi automatici mai mostrati); L32 autore in ogni riga, motivo e record in ogni anomalia; **L02, L05, L33 codice nuovo** `APP OG NN S` (3 di app, 2 di oggetto, 2 di numero, 1 di severità), numeri riservati uguali per ogni oggetto, elenco unico delle sigle, `DB` vietata, log già scritti non convertiti. Risposte a Q88-Q90 (23/12/2026): sigle comuni nelle regole e sigle delle tabelle in `FMC_LOG_OBJECTS` nei settings di ogni sito; per un record eliminato il nome si legge dalla copia salvata alla cancellazione; i campi automatici restano solo in quella copia.
  - **check-rules, L33** (X58): errore se in `FMC_LOG_OBJECTS` due tabelle hanno la stessa sigla, se una sigla non è di due lettere maiuscole o se riusa una sigla comune o `DB`. Con `--all` o quando cambia un file dei settings.
  - **Pacchetti in due versioni** (K10, `docs/lavori-futuri.md`): la 0.8.0 di `fmc-django` e `@fmc/ui` porta queste regole; django-allauth e le password senza composizione (D23) passano alla 0.9.0.
  - **`fmc:stylist`**: i font si tengono nel sito (S08), non più con un `<link>`.
  - **Design**: R07, le grafiche delle email fanno parte del design del sito (`design/reference/email/`); `/fmc:importa-stile` e `fmc:stylist` le portano nei modelli base delle email.
- **Risposte alle domande del 22/12/2026 (Q61-Q84)**:
  - **G03, sorgente del frontend in inglese** (Q81): come il backend; l'italiano è una lingua tradotta come le altre. **Nei siti**: il passaggio è una fase del piano, gli id restano e i testi italiani di oggi diventano la traduzione `it`.
  - **D23, password senza composizione obbligatoria** (Q80, con OWASP letto il 22/12/2026): lunghezza minima da `.env` (default 12, 15 dove manca la doppia chiave) e i quattro validatori di Django; maiuscole, numeri e caratteri speciali restano facoltativi da `.env`. Nel pacchetto con la versione che passa a django-allauth.
  - **D61 riscritta** (Q75): dice ciò che il pacchetto controlla, cioè che ogni vista DRF porta il blocco del cambio obbligato della password (`fmc_auth.E005`); permessi e filtri restano ai test di D14 e D15.
  - **Q31, limiti di leggibilità come avvisi** (nuova regola, Q76): complessità 10, funzioni di 60 righe (50 istruzioni in Python), file di 400 righe, type hint in Python. ESLint li segnala come `warn` nel modello; `fmc-check` ha un passo nuovo `ruff (advisory)` che li conta senza fallire; `check-rules` avvisa per un file Python oltre le 400 righe. Diventano errori quando il sito chiude la sua fase.
  - **X01**: obiettivo dichiarato WCAG 2.2 livello AA; i 44 px delle aree cliccabili sono una scelta fmc, non la convenzione (che ne chiede 24).
  - **Commit e rami** (Q83): messaggio `<tipo>(<area>): <cosa cambia>` in inglese; rami `feat/<nome>` e `fix/<nome>` oltre a `std/` e `hotfix/`.
  - **D14, email in uscita** (Q79): decisa la tabella delle email in uscita con un comando che riprova, in `fmc-django`; fino ad allora resta il thread.
  - **P20** (Q70, Q71): un comando di un pacchetto si avvolge in un comando del sito con `call_command`; il file mancante resta un avviso.
  - **docs/lavori-futuri.md**: forma delle regole nella 0.26.0 (Q74), nomi del modello Log (Q84), validatore `DigitPasswordValidator` (Q67), schema OpenAPI (Q83), controllo dei tipi, copertura e accessibilità automatica (Q76), regole del rilascio per il server nuovo (Q82); limite dell'accesso e caratteri speciali da valutare con django-allauth (Q65, Q66).
- **Dependabot solo per le action di GitHub** (Q02, approvato il 22/12/2026): modello nuovo `templates/github/dependabot.yml` (una pull request raggruppata al mese) e lo stesso file in questo repository. Le versioni di Python e npm restano una scelta (C04); per le vulnerabilità si accendono gli aggiornamenti di sicurezza di Dependabot nelle impostazioni del repository. **Nei siti**: il file lo crea `/fmc:standardizza`, l'impostazione la accende l'utente.
- **docs/lavori-futuri.md**: errori del frontend nel log di audit, con `@fmc/ui` e `fmc-django` (niente servizio esterno di raccolta degli errori).
- **Regole del codice separate dalle istruzioni per Claude** (approvato il 22/12/2026): `workflow.md` passa da `rules/` a `process/`; nei progetti arriva sempre in `.claude/standards/workflow.md`, quindi i `CLAUDE.md` esistenti non cambiano. Le due regole che valgono per chiunque scriva il codice escono da lì: G12 (script in inglese) va in `general.md`, Q10 (rinomine e test) in `quality.md`.
- **Un solo modo autonomo** (Q08): i tre modi (macro-parti, fila, profilo manutenzione) diventano uno, con due scelte, quando si chiede l'approvazione (una per ramo, o una sola alla fine) e quali fermate valgono. Le fermate sono un elenco solo, in tabella, con gli stessi codici di `stop-check.mjs` (`TEST`, `MIGRAZIONE`, `D29`, `SICUREZZA`, `INVARIANTE`, `CI`, più `DOMANDA` e `DEROGA` fuori dal profilo manutenzione). Nessun comportamento nuovo: è lo stesso contenuto, scritto una volta.
- **X54, controlli con ruff ed ESLint al posto di parte di `check-rules`** (approvato il 22/12/2026): ciò che un linter fa già esce da `check-rules.mjs`. In `templates/django/ruff.toml` entrano `N` (nomi PEP 8), `DTZ` (`date.today()`, `datetime.now()`, D07) e `T20` (`print`, ammesso nei test e nei comandi di manutenzione). Modello nuovo `templates/angular/eslint.config.js`: import con `../` (A05), `any` (A11), pulsanti senza `type` (A09), finestre native (U29), `Eager` (A24), `console.log`. A `check-rules` restano il giorno UTC e il frontend di D07, `beforeunload` di U29 e tutto ciò che è solo di fmc; in più controlla che le configurazioni del progetto abbiano le regole dei modelli (errore `D35` o `Q13` se mancano, avviso se una è spenta). Ruff ed ESLint giravano già a fine risposta, in `fmc-check` e nella CI. Test: i due modelli provati con ruff ed ESLint veri (`tests/linters.test.mjs`, ESLint con le versioni dei progetti in `tests/lint/`). **Nei siti**: `/fmc:aggiorna-standard` e `/fmc:standardizza` allineano `ruff.toml` ed `eslint.config.js` ai modelli; gli errori nuovi dei linter si contano nel rapporto.
- **A24 corretta**: da Angular 22 `OnPush` è il default (verificato nei tipi di `@angular/core` 22.3.3): la regola non chiede più di dichiararlo, vieta `ChangeDetectionStrategy.Eager`, che la migrazione di `ng update` ha scritto sui componenti esistenti.
- **Test del plugin divisi per script** (approvato il 22/12/2026): `tests/hooks.test.mjs` (4.302 righe) diventa dieci file `tests/<script>.test.mjs` più `tests/helpers.mjs` con gli aiuti comuni; stessi 165 test. La CI lancia `node --test --test-concurrency=1 "tests/*.test.mjs"`.
- **D02, dipendenze fra app a senso unico e dichiarate** (Q78, approvata il 22/12/2026; al posto del divieto totale): un'app importa solo le app di uno strato più basso dell'elenco `LAYERS` di `test_dependencies.py`; dal basso verso l'alto solo eventi (segnali, D42), che non si usano più per leggere dati nel codice nuovo. Con `LAYERS` vuoto vale il divieto di prima. Test di regola aggiornato, con il controllo dell'elenco. **Nei siti**: il test si ricopia dal modello; l'elenco degli strati lo approva l'utente.
- **U32, quando non usare la pagina di gestione generica** (nuova regola): oltre tre opzioni di eccezione o con un flusso a più passi la pagina si scrive su misura con i componenti di `@fmc/ui`.
- **S08, font nel sito**: i font stanno in `public/fonts/` con `@font-face` e `preload`, mai da un altro dominio; `check-rules` dà errore per un `<link>` di `index.html` che carica fogli di stile o font da fuori.
- **A24, `OnPush`** (nuova regola; testo corretto qui sopra).
- **Correzioni dal controllo delle regole (AN17, AN22, AN35, AN38)**: P06 non parla più di `latest`; la versione minima di Claude Code (2.1.354) sta solo nella guida; D13 ammette `validate_<campo>()` e i validatori, come DRF; L21 dà una durata anche ai log del dominio di sistema (nel pacchetto dopo la 0.7.2).
- **D64, driver di PostgreSQL** (nuova regola, risposta a Q73 del 22/12/2026): psycopg 3 (`psycopg[binary]` 3.3.x), mai psycopg2, che dichiara i server fino a PostgreSQL 18. Cinque controlli per il sito che cambia driver: dipendenza tolta, import diretti, SQL scritto a mano (`IN %s` con una tupla, più istruzioni con parametri, `copy_from`/`copy_expert`), pacchetti di terze parti, migrazioni da database vuoto e test su PostgreSQL 19. Comportamenti provati su PostgreSQL 19.0 con Django 6.0.11 e psycopg 3.3.10. `/fmc:standardizza` e `/fmc:nuovo-sito` la richiamano.
- **PostgreSQL 19**: modello di `PROGETTO.md` e valore predefinito del PostgreSQL temporaneo (`postgres-temp.mjs`, usato da `fmc-check --postgres` e `migration-roundtrip.mjs`) e della prova generale (`rehearsal.mjs`), ora scritto in un punto solo. La CI legge la versione da `PROGETTO.md` (D57) e non cambia. **Nei siti**: la riga «PostgreSQL in produzione» si aggiorna insieme al passaggio a psycopg 3.
- **Valkey 9.2.2** (`valkey/valkey:9.2.2-alpine`, prima 8.1.13) in `templates/services/valkey/`. `channels_redis` non dichiara Valkey fra i server supportati: provato con il test di P19 su un Valkey vero, annotato in P19 e nel README.
- **Photon 2.5.0** (`rtuszik/photon-docker:2.5.0`, prima 2.4.0) in `templates/services/photon/`. Le due immagini hanno lo stesso `photon.jar`: l'indice già costruito resta valido.
- **`/fmc:verifica`, l'argomento è la base** (da bartolomeo, dove `/fmc:verifica <ramo>` ha verificato la parte sbagliata): descrizione, testo d'aiuto e istruzioni dicono che si verifica sempre il ramo corrente e che l'argomento è la base del confronto. `diff-areas.mjs` scrive per prima riga l'intervallo controllato (`Range checked: <base>..<HEAD>, branch <ramo> since <base>, N commit(s)`, campo `range` nel `--json`) e avvisa quando l'argomento sembra il ramo da verificare (0 commit dopo la base): la verifica si ferma e dice come rilanciare. Il rapporto comincia con l'intervallo, poi l'esito.
- **G08, esempio di Tailwind** (da bartolomeo): Tailwind cerca le classi anche nei commenti, quindi un commento con «dropdown», «progress» o «steps» aggiunge alla build il CSS dei componenti DaisyUI con quel nome (e toglierlo lo toglie). La fase dei soli commenti lo vede come differenza vera: il commento si riscrive senza quelle parole, o la differenza si accetta nel commit dicendo perché.
- **comments-only-check.mjs (X53)**: per un CSS compilato che cambia elenca le regole in più (`+`) e in meno (`-`), con le at-rule intorno (`@media (hover:hover) .dropdown:hover ...`); nel `--json` i campi `cssAdded` e `cssRemoved`. Test con un Tailwind finto che legge i commenti.
- **docs/lavori-futuri.md**: sezione nuova per i lavori del plugin. I test che falliscono a volte: il PDF di `code-docs.mjs` (X48, «Browser start timed out» nella CI su Windows; per i test che avviano Chrome tempo di avvio più lungo nella CI e un solo nuovo tentativo dichiarato nel test, non nella CI) e `dev-servers.mjs` (C22, instabile in locale, causa da trovare). I template Django in `comments-only-check.mjs` (X53, B-29 di bartolomeo): da confrontare senza i commenti `{# #}` e `{% comment %}`. Lavori approvati il 22/12/2026: autenticazione dei pacchetti su django-allauth, controlli con ruff ed ESLint al posto di parte di `check-rules`, regole del codice separate dalle istruzioni per Claude, soglia della pagina di gestione generica, dipendenze fra app dichiarate (Q78), test del plugin divisi per script.

## 0.24.0 (2026-12-21)

- **P20, manutenzioni e backup dichiarati dal sito** (nuova regola, riscritta il 21/12/2026): il server esegue solo quello che il sito dichiara in `deploy/schedule.yml`. Tutto facoltativo: `backup` con `database` (default `DB_NAME` di `site.env`, `none` senza database), `paths` (default `[www/media]`, solo dati prodotti dal sito) e `retention` (default 7/4/12); `tasks` con nome kebab-case unico (`task-<sito>-<name>` al massimo 40 caratteri, sito scritto in `PROGETTO.md`), comando di management del sito con argomenti di soli lettere, cifre e `_ = . , : / @ + -`, cron di 5 campi in `Europe/Rome`, `timeout` da `1m` a `6h` (default `1h`). Comandi non interattivi, idempotenti, con codice d'uscita, riepilogo nel log e `--dry-run` quando modificano o cancellano; orari fuori dalla finestra dei backup 01:00-02:59. Modello `templates/deploy/schedule.yml` con le sezioni commentate; riga «Sito sul server» nel modello di `PROGETTO.md`. P17 rimanda a P20. `/fmc:standardizza` chiede all'utente l'elenco delle manutenzioni di oggi, `/fmc:nuovo-sito` crea il file, `/fmc:rilascio server` mostra le differenze del file.
- **check-rules, X51**: controlla `deploy/schedule.yml` con `--all` o quando cambiano il file o un comando di management: YAML valido nella forma di P20, solo le chiavi ammesse, nomi unici in kebab-case e lunghezza di `task-<sito>-<name>`, cron di 5 campi, `timeout` da 1m a 6h, ogni `command` un comando di management del progetto, argomenti con i soli caratteri ammessi, `paths` fuori dal repository e senza `.env`; avvisi per il file mancante e per un orario nella finestra dei backup. Test per ogni caso.
- **P21, pulizia delle immagini del sito** (nuova regola, `templates/server/update-site.sh`): dopo un aggiornamento riuscito, mai dopo un errore né nel ritorno indietro, restano solo le immagini di `image.env` e di `prev/image.env`; gli altri tag dei due repository del sito si cancellano, poi le immagini senza tag di quei repository (solo se tutti i loro digest sono del sito: niente `docker image prune` globale, che toccherebbe gli altri siti e i servizi comuni). Immagini cancellate e spazio liberato nell'output e in `releases.log`; una cancellazione fallita è un avviso. Il ritorno indietro (P11) scarica dal registro l'immagine precedente del backend se non c'è più, prima di toccare qualcosa, con un messaggio chiaro se il registro non ce l'ha: `docker compose up` la scaricherebbe da solo, ma dopo aver già rimesso compose, nginx e frontend e con il solo errore «denied» (provato). Test con un docker finto: aggiornamento normale, `--only backend`, `--only frontend`, cancellazione fallita, aggiornamento fallito, ritorno indietro con l'immagine presente, cancellata e assente dal registro; comandi provati anche su un Docker vero. Risposta a Q72 (21/12/2026): approvata la pulizia limitata al sito e il controllo con download dell'immagine prima del ritorno indietro; le immagini senza tag dei servizi comuni restano fuori da P21 e si tolgono a mano dopo l'aggiornamento di un servizio.
- **G08, prova di una fase dei soli commenti** (da bartolomeo, parte 7): un confronto che ignora gli spazi ha lasciato passare righe unite e rientri persi. Ora: per Python l'AST senza docstring identico prima e dopo, per il frontend la build di produzione con output compilato identico; con differenze la modifica del codice va in un commit suo.
- **comments-only-check.mjs (X53, nuovo)**: prova che fra due commit sono cambiati solo i commenti. Python: AST senza docstring di ogni file cambiato, con il Python del progetto. Frontend: build di produzione ai due commit in worktree di git dentro una cartella temporanea (la cartella di lavoro non si tocca), file compilati confrontati ignorando solo gli hash nei nomi e le sourcemap. Documentazione ignorata, ogni altro file cambiato è una differenza. Elenca i file diversi; esce con 0, 1 o 2 (uso sbagliato o build fallita). `/fmc:standardizza` chiude la fase dei commenti solo con lo script a 0. Test per Python (rientro perso, file non analizzabile, aggiunto, tolto) e per il frontend (hash e sourcemap ignorati, righe unite, build fallita, worktree tolti).
- **D62 su SQLite**: le migrazioni dei soli commenti generate da Django ricostruiscono la tabella (`new__<tabella>`) e cancellano le colonne tenute per il ritorno indietro (P11). Ora si chiamano `NNNN_db_comments` e mettono le operazioni in una `SeparateDatabaseAndState` che le esegue nel database solo su PostgreSQL (`PostgresOnly`, codice nella regola); test di guardia: `sqlmigrate` su SQLite non produce istruzioni. Test nel plugin con Django vero: senza la guardia la colonna sparisce, con la guardia resta.
- **code-docs.mjs**: i campi molti-a-molti non contano più come `db_comment` mancanti (non hanno una colonna) e nel capitolo delle tabelle sono descritti con la tabella di collegamento e il suo `db_table_comment`, o «creata da Django». Test con Django vero.
- **docs/lavori-futuri.md**: il guard delle modifiche non salvate di @fmc/ui 0.7.1 porta `@fmc/ui/dialog` nel pacchetto iniziale (circa 3 kB, B-26 di bartolomeo): da caricare solo quando serve nella prossima @fmc/ui.
- **Risposte alle domande Q59-Q60, Q62-Q64 (20/12/2026)**: file mancante solo come avviso; forma semplice di YAML; riepilogo dei comandi con il logging Python sulla console, nel log di audit solo i dati che traccia già (L30); P17 confermata. La finestra dei backup (Q59) e i comandi dei pacchetti (Q58) li ha cambiati la riscrittura di P20 del 21/12/2026: finestra 01:00-02:59, solo comandi del sito (niente `packageCommands`).
- **D55, variabili d'ambiente dei test** (da pharmastaff, dove un esecutore ha aggirato G15 con uno script esterno per passare gli indirizzi del test di Valkey): l'unica via sono `config/settings/test.py` (un'impostazione `TEST_<SERVIZIO>_URL` per servizio, con il servizio di sviluppo sul PC come default) e l'`env:` del job nel file della CI; mai davanti al comando, mai in uno script che imposta le variabili e lancia i test, mai nel `.env`. Un test il cui servizio non risponde si salta sul PC e fallisce nella CI (`TEST_SERVICES_REQUIRED` da `CI`). Modelli `settings_test.py` e `ci.yml` aggiornati.
- **G17, i blocchi non si aggirano** (nuova regola in `workflow.md`): un controllo che blocca (hook, controllo dei comandi, check-rules, test, CI, permesso negato) si segnala con il suo messaggio e ci si ferma; mai la stessa azione per un'altra strada; se il blocco sembra sbagliato si propone la correzione e si aspetta il sì. La stessa istruzione in tutti gli agenti.
- **AU14, password generate dal sistema** (nuova regola, da bartolomeo): ogni password generata (provvisoria o altro) si controlla con `validate_password` e i validatori del progetto e si rigenera finché passa, con un tetto di tentativi; un test per ogni generatore con i validatori attivi. Nella 0.7.1 di fmc-django il generatore lo faceva già (20 tentativi), ma con il separatore «-», rifiutato dal validatore dei caratteri speciali del pacchetto stesso, nessun tentativo poteva passare: il difetto vero è quello di K12. K10: fmc-django 0.7.x, dopo la 0.7.1.
- **AU13, conferme e avviso**: eliminazione di un utente e password provvisoria chiedono la password di chi agisce, con il limite dei tentativi solo sulle password sbagliate; a chi ha l'email arriva l'avviso del cambio, senza la password. K10: fmc-django 0.7.2, @fmc/ui 0.7.1.
- **K12, test dei pacchetti con le impostazioni raccomandate** (nuova regola): i test di un pacchetto condiviso girano con i validatori, i middleware e le impostazioni che il pacchetto raccomanda ai progetti, non con i default di Django; un test che ha bisogno di altro lo cambia per sé con `override_settings`. Il difetto di AU14 non l'hanno visto cinque revisioni perché i test giravano senza i validatori del pacchetto.
- **D61**: tolto «in arrivo, se il quarto revisore la conferma»: il controllo è in fmc-django 0.7.0. Dalla 0.7.1 un'eccezione si fa con `ForcedChangeMixin` davanti alla vista, non dichiarandola nei settings; allineata la riga di K10.
- **AU13**: un superuser può reimpostare la password di un altro superuser; uno staff che non è superuser non tocca un superuser; nessuno reimposta o disattiva sé stesso. È la decisione del piano di bartolomeo ed è come fa fmc-django 0.7.x.
- **`/fmc:stato`, stato dei rami `std/`** (B-24 di bartolomeo): un ramo risultava chiuso se in `HANDOFF.md` c'era una riga con il suo nome e «chiuso», «PULITO» o «SOLO AVVISI», senza guardare altro (e «non chiuso» contava come chiuso). Ora è `closed` solo se il commit verificato scritto nella riga è l'ultimo commit del ramo; `reopened (N commits after the verification)` se dopo ce ne sono altri, o se la riga dice «riaperto»; `open` se la riga non dice chiuso (es. DA CORREGGERE); `unknown` senza riga, senza commit nella riga o con un commit che non è sul ramo. Il ramo corrente si mostra accanto allo stato, non al posto. Un test per caso.
- **`migration-roundtrip.mjs`, falso PASS con `replaces`** (B-25 di bartolomeo): la migrazione a cui tornare veniva dal nome del file e poteva essere una migrazione già sostituita, con cui `migrate` esce con 0 senza tornare indietro. Ora viene dal grafo di Django (la dipendenza nella stessa app), dopo il passo indietro `showmigrations` controlla che la migrazione sia davvero tolta, e una migrazione sostituita chiesta per nome esce con 2 indicando quella che la sostituisce. Test su PostgreSQL con una migrazione `replaces`.
- **P11**: il ritorno indietro delle migrazioni si prova per tutte le app toccate dal rilascio, ognuna dalla sua prima migrazione nuova, non solo per quella cambiata per ultima; agente `migrator` allineato.

## 0.23.1 (2026-12-20)

Correzione di sicurezza.

- **P19, Valkey: un sito non vede più i nomi delle chiavi degli altri** (correzione di sicurezza, segnalata da pharmastaff). Con `+@all -@dangerous -@admin -@pubsub` un utente di sito poteva usare `SCAN` e `RANDOMKEY`, che restituiscono i nomi delle chiavi di tutti i siti (i prefissi delle ACL non li filtrano), e `DBSIZE`, `FUNCTION` (anche `FUNCTION FLUSH`), `SCRIPT` e `MEMORY STATS`. Ora `install.sh` dà a ogni sito solo i comandi di `channels_redis` (`RedisChannelLayer`), uno per uno; i comandi chiamati da `EVAL` passano dallo stesso elenco. `install.sh` controlla anche che `SCAN`, `RANDOMKEY`, `KEYS` e `DBSIZE` siano rifiutati. Test nuovo su un Valkey vero in Docker (Linux): un sito non vede chiavi, nomi, conteggi, script o funzioni dell'altro, in nessun database e nemmeno da uno script, e `channels_redis` funziona; la CI installa `channels-redis` per provarlo. **Sui server già installati**: copiare il nuovo `install.sh` e rilanciarlo (ricrea il container, le chat perdono solo le connessioni aperte).

## 0.23.0 (2026-12-19)

Da bartolomeo.

- **AU08 e AU07, campo di accesso scelto dal progetto**: email (default, come fmcinfo) o nome utente (bartolomeo: l'ufficio entra con il nome utente, l'email personale serve solo al recupero), scritto in `PROGETTO.md`. L'email resta sempre unica senza distinguere le maiuscole; con l'accesso per nome utente può mancare (`NULL`, vincolo solo fra le email presenti).
- **AU12, modello degli accessi deciso subito**: alla prima standardizzazione (questionario di `/fmc:standardizza`) e alla creazione di un sito (`/fmc:nuovo-sito`) cinque domande fisse: campo di accesso; email obbligatoria o può mancare, personale o aziendale; registrazione autonoma o utenti creati solo dallo staff; ruoli o gruppi, o chi è collegato può fare tutto; doppia chiave. Le risposte vanno nella nuova sezione «Accessi» di `PROGETTO.md` (modello aggiornato), prima di ogni codice di autenticazione.
- **AU13, gestione degli utenti da parte dello staff**: pannello per creare, disattivare (eliminare solo senza tracce, altrimenti `409`) e reimpostare la password, nessuno staff che reimposta o disattiva un superuser o sé stesso. Il reset dipende dal singolo utente: con l'email il link solito; senza email (solo con l'accesso per nome utente) password provvisoria casuale dallo staff, mostrata una volta, cambio obbligato al primo accesso, nel log senza la password, e «Password dimenticata» che rimanda all'amministratore senza rivelare se l'utente esiste; a chi ha l'email lo staff dà una provvisoria solo come ultima risorsa, con conferma e log. Il cambio della propria password chiede quella attuale e non usa l'email. Il pannello è obbligatorio quando l'email può mancare. Nei pacchetti da fmc-django 0.7.0 e @fmc/ui 0.7.0 (K10, `shared-code.md`).
- **U25 e U26, pagine del frontend**: pannello degli utenti per lo staff (azioni, provvisoria mostrata una volta in una finestra con il pulsante per copiarla, conferma per chi ha l'email) e pagina del cambio obbligato della password (unica rotta aperta finché il cambio non è fatto; dopo il cambio `fmc-django` chiude le sessioni e si torna alla pagina di accesso, dove si entra con la password nuova).
- **D23, requisiti della password**: nel frontend solo indicazione mentre si scrive, mai blocco dell'invio; l'autorità è il backend. In futuro il backend li espone nella configurazione pubblica (lavoro futuro dei due pacchetti). Da @fmc/ui 0.7.0.
- **K10**: l'accesso per nome utente con l'email facoltativa (AU07, AU08) e la gestione degli utenti dello staff (AU13, U25, U26) richiedono fmc-django 0.7.0 e @fmc/ui 0.7.0, non ancora uscite; con l'accesso per email bastano le 0.6.0. Questa versione si pubblica dopo le due 0.7.0 e prima che bartolomeo adotti il cambio.
- **Dalle prove a mano di bartolomeo, regole UI per tutti i siti**: U27 campo di ricerca delle liste senza etichetta visibile, solo il segnaposto, con il nome accessibile nascosto; U28 il pulsante che svuota i filtri si chiama «Reset»; U29 mai finestre native del browser (`confirm`, `alert`, `beforeunload` come conferma), sempre la conferma dell'app nella lingua del sito; U30 ogni campo indirizzo usa i suggerimenti del geocoder quando è acceso; U31 campi data con il selettore del giorno, mostrati nel formato del sito (gg/mm/aaaa in italiano), ISO solo verso l'API (collegata a D07). K10 confermate: U27 da @fmc/ui 0.7.0; U28 dalla 0.6.0 (il pacchetto dice già «Reset», il progetto non lo traduce); U29 dalla 0.7.0 con il guard; U30 dalla 0.6.0; U31 dalla 0.8.0 (campo data nuovo con calendario accessibile, anche con l'ora e come intervallo), fino ad allora campi data nativi come deroga temporanea in `docs/lavori-futuri.md`. U29: guard `CanDeactivate` pronto in @fmc/ui 0.7.0 (finestra di conferma dell'app, `beforeunload` alla chiusura della scheda), proposto per il pacchetto; nel progetto ammesso solo un `beforeunload` che non chiede conferma o quello del guard. `check-rules` (X47): errore per `confirm(`, `alert(`, `prompt(` (anche su `window`, `globalThis`, `self`) nel codice Angular, spec esclusi, salvo i metodi del progetto con lo stesso nome; avviso per un `beforeunload` che chiede conferma (`preventDefault` o `returnValue` nel suo gestore); ammesso un `beforeunload` che non chiede niente; eccezione con `check-rules: ignore U29` sulla riga.
- **Q30, test dei form con i metadati veri del backend**: istantanea dei metadati `OPTIONS` generata dai serializer e controllata in CI, mai metadati scritti a mano (in bartolomeo il form Clienti non salvava nessun cliente con tutti i test verdi).
- **G03 e Q02, testi di @fmc/ui**: arrivano solo dai token tipizzati (`FMC_CRUD_TEXTS`, `FMC_TABLE_TEXTS`, `FMC_FORM_TEXTS`, …), mai dai default inglesi: il progetto li fornisce tutti in un file solo, con `$localize` e id fissi nei progetti multilingua (così `i18nMissingTranslation: error` resta), a livello dell'applicazione perché li vedano anche le finestre aperte dai servizi; un test del progetto fallisce se compare un default inglese in un sito italiano. Nel pacchetto nessun testo visibile, `aria-label` o `title` scritto fisso in un componente: tutti dai token, con un test del pacchetto che lo verifica; i token si importano dal punto di ingresso leggero `@fmc/ui/texts` (K10: @fmc/ui 0.7.0). Causa vera dell'«Annulla» in inglese di bartolomeo: finestre, paginatore, toast e dettaglio del log avevano testi predefiniti in inglese scritti nei componenti.
- **G01 e G08, commenti pochi, brevi e in inglese**: via i commenti discorsivi e le docstring lunghe; restano su una riga solo quelli che servono a Claude Code per non sbagliare (trappole, invarianti, scelte che sembrano errori), con il codice della regola. Allineate D04, D42, G12 e l'agente backend.
- **G16, spiegazioni in `docs/codice/`**: in italiano, un capitolo per area; `/fmc:rilascio` ne genera un PDF con indice e il capitolo delle tabelle dai `db_comment`, allegato alla release su GitHub, mai committato. Nuovo `code-docs.mjs` (X48): Markdown in HTML e HTML in PDF con Chrome o Edge attraverso il DevTools Protocol, come `visual-check.mjs` (avvio del browser ora in `scripts/chrome.mjs`, comune ai due), senza pandoc né pacchetti npm; copertina, indice con i collegamenti, numeri di pagina, capitolo delle tabelle letto dai modelli con `manage.py shell` (solo le app del progetto, senza la chiave primaria automatica fra i commenti mancanti); mai dentro la cartella del progetto. `/fmc:rilascio` crea la release su GitHub sul tag del rilascio con il PDF allegato, solo con il sì dell'utente in quel momento, e se il PDF manca chiede se procedere senza; `release.yml` resta solo per le immagini.
- **X49, commenti lunghi in `check-rules`**: avviso G08 per blocchi di più di due righe di commento, commenti oltre 120 caratteri e docstring su più righe; solo sui file cambiati, su tutti (`--all`) solo con `"checkRules": {"commentsStandardized": true}`. Esclusi migrazioni, intestazione di licenza e righe con le sole direttive degli strumenti (`noqa`, `type: ignore`, `eslint-`).
- **D62, `db_table_comment` e `db_comment`** su ogni modello e campo, una frase breve in inglese, nei commenti di PostgreSQL.
- **D63, indici scelti con i dati veri**: dump di produzione su PostgreSQL locale dopo il primo rilascio, `EXPLAIN ANALYZE` sulle query vere, solo gli indici che migliorano (anche per la ricerca testuale), misure in `docs/codice/`; il dump mai in git né nella cartella del progetto, cancellato a fine prove.
- **D61, viste DRF solo dalle basi del pacchetto**: controllo di sistema all'avvio di `fmc-django`, eccezioni dichiarate con il motivo. In arrivo con fmc-django 0.7.0, se il quarto revisore la conferma.
- **P19, Valkey condiviso solo per le chat**: nuovo modello `templates/services/valkey/` (Valkey 8, BSD-3-Clause: Redis 8 non è più permissivo), dagli script di pharmastaff, con un database, un utente ACL e un prefisso delle chiavi per sito (`sites.env` sul server con le password, `users.acl` con le sole impronte scritto da `install.sh`, utente `default` solo `PING`), tetto di memoria, nessuna porta pubblicata, nessun disco. Si usa solo come canale della chat (`channels_redis`, prefisso `<sito>:`); cache e limiti restano nel database (D22). Provato con Valkey 8.1 e `channels_redis` 4.3 veri: messaggi a un gruppo con l'utente del sito, chiavi fuori dal prefisso e `KEYS` rifiutati.
- **K10, pacchetti usciti**: fmc-django 0.7.1 (Django fino alla 6.1) e @fmc/ui 0.7.0 (con `@fmc/ui/texts`) sono pubblicati; la riga «Oggi» non li dà più come in lavorazione. U31 resta su @fmc/ui 0.8.0. Il modello del `pyproject.toml` di fmc-django accetta Django 6.1.
- **K11, nuova regola**: un repository di pacchetto condiviso lo modifica una sola sessione alla volta; prima di ogni push, unione o tag la sessione ricontrolla il remoto (rami, pull request, tag) e si ferma se trova lavoro che non è suo. Nasce da fmc-django, dove due sessioni hanno lavorato sulla stessa cartella.
- **`docs/lavori-futuri.md`** (nuovo): lavori dei pacchetti senza versione, per primo i requisiti della password nella configurazione pubblica (D23).

## 0.22.0 (2026-12-18)

Versione media che riunisce le funzioni nuove uscite come correzioni nella 0.21.9 e nella 0.21.10: dovevano alzare la minor (regola di pubblicazione). Il codice è quello della 0.21.10, niente di nuovo da installare per chi l'ha già.

- Invarianti di dominio in `docs/invarianti.md` (Q29) e `/fmc:avvia-server lan` (0.21.9).
- OFL-1.1 ammessa per i font (C09, 0.21.9).
- `check-production` genera i segreti di prova; nessun segreto valido in `.env.example` (E02, 0.21.10).

## 0.21.10 (2026-12-17)

Da bartolomeo, parte 6.

- **E02, nessun segreto valido in `.env.example`**: `check-production` costruiva il `.env` di prova copiando `.env.example`, quindi obbligava a scriverci segreti validi (in bartolomeo una `SETTINGS_ENCRYPTION_KEY` Fernet vera); copiato sul server, il sito sarebbe partito con una chiave pubblica. Ora `check-production` genera da sé i segreti del `.env` di prova (`SECRET_KEY` casuale, per gli altri segreti una chiave Fernet valida) e dà errore E02 per un segreto in `.env.example` che sembra vero. Segreti con nomi diversi dai soliti: `"checkProduction": {"secretKeys": [...]}` in `.claude/fmc.json`.

## 0.21.9 (2026-12-17)

- **C09, OFL-1.1 ammessa per i font** (es. Inter in pharmastaff): si usano e si incorporano nel sito, non si vendono da soli.
- **Q29, invarianti di dominio in `docs/invarianti.md`**: quando sono tante e `PROGETTO.md` supererebbe i 20 KB (Q07), la tabella va in `docs/invarianti.md` (nuovo modello `templates/docs/invarianti.md`) e in `PROGETTO.md` resta solo il rimando, mai due copie. `fmc:domain-reviewer`, `fmc:tester`, `fmc:reviewer`, `fmc:ui-check`, l'esecutore e i comandi (`/fmc:task`, `/fmc:verifica`, `/fmc:nuovo-endpoint`, `/fmc:nuova-pagina`, `/fmc:ux-varianti`, `/fmc:ux-feedback`, `/fmc:standardizza`) leggono `docs/invarianti.md` quando c'è. All'apertura della sessione, con `PROGETTO.md` oltre il limite e invarianti dentro, il plugin propone lo spostamento.
- **`/fmc:avvia-server lan`**: server su `0.0.0.0` (`runserver 0.0.0.0:<porta>`, `npm start -- --host 0.0.0.0`), indirizzi del PC in rete stampati, avviso su `DJANGO_ALLOWED_HOSTS`/`CSRF_TRUSTED_ORIGINS` del `.env` (li cambia l'utente) e sulle porte del firewall; un server già acceso solo su `127.0.0.1` va fermato prima. Il comando legge anche «Avvio in sviluppo» di `PROGETTO.md` e segnala ciò che manca in `"devServers"` di `.claude/fmc.json`. Segnaposto `{host}` nei comandi su misura.

## 0.21.8 (2026-12-17)

Tre punti dalla correzione urgente in produzione di bartolomeo (grave 5, perdita di dati nel form dei clienti).

- **Correzioni urgenti solo con le immagini (nuova P18)**: in produzione arrivano solo le immagini Docker, mai file copiati a mano sul server (archivi da scompattare in `/var/www/…`, `docker cp`). Immagini costruite dal ramo `hotfix/`, solo quella che cambia, con un tag proprio; sul server l'aggiornamento abituale, lanciato dall'utente; nel rapporto il tag in produzione prima della correzione, per tornare indietro.
  - `update-site.sh` del modello: nuova opzione `--only frontend|backend`. `image.env` tiene i due tag (`IMAGE_TAG`, `FRONTEND_TAG`), la riga `In produzione:` li dice tutti e due quando sono diversi (P05); il ritorno indietro rimette ciò che c'era.
  - `release.yml` del modello: nuovo tag `hotfix-AAAA-MM-GG-HHMM` sul commit di un ramo `hotfix/`, che costruisce solo le immagini delle cartelle cambiate rispetto a `main`.
  - `/fmc:rilascio` ha la sezione per il ramo `hotfix/`.
- **Q26 esteso alle perdite di dati**: l'eccezione `hotfix/` vale per le correzioni urgenti di sicurezza **o di perdita di dati**. Senza CI su `main` (standardizzazione in corso) test e build si fanno in locale e si dichiarano nel rapporto e nella pull request; la pull request si unisce solo dopo la prova in produzione.
- **Nome delle immagini fissato (P01)**: nella riga `- Immagini:` di `PROGETTO.md` e in `PROJECT` del workflow, mai ricavato dalla cartella. Una build con uno script vecchio (es. `create_docker.cmd`) si fa da una cartella con lo stesso nome del progetto, oppure con `/fmc:rilascio immagini` dove c'è il workflow. `/fmc:standardizza` sostituisce gli script di build con il workflow del modello.

## 0.21.7 (2026-12-17)

Quattro punti dalle parti 3 e 4 di bartolomeo (`docs/problemi-regole.md`).

- **B-18, chiusura del ramo con PostgreSQL** (Q26): quando `PROGETTO.md` dice `PostgreSQL in produzione`, un ramo si chiude solo con `fmc-check --postgres` verde (in bartolomeo 5 test dei download erano verdi su SQLite in memoria e rossi solo nella CI). `fmc-check` salva l'esito di ogni giro in `.git/fmc-check-last.json` (commit, PostgreSQL sì o no, passi falliti), dove git non lo vede mai; `branch-close-check.mjs` risponde NO senza un giro con PostgreSQL verde su un commit del ramo. Senza `--postgres` `fmc-check` lo ricorda con una riga `NOTE`. L'esecutore, `/fmc:standardizza` e `/fmc:verifica` lo usano.
- **B-19, due falsi positivi di check-rules**: L30 riconosce `bulk_operation(` dentro un `with ( … )` su più righe, come lo scrive `ruff format` (e non scambia la firma di una funzione su più righe per un `with`); D07 non avvisa su una variabile assegnata da `timezone.localtime()` o da una funzione del progetto dichiarata in `"checkRules": {"localtimeHelpers": [...]}` di `.claude/fmc.json`. Nuovo commento `check-rules: ignore <codice>` sulla riga, per qualsiasi regola, con il motivo nello stesso commento.
- **B-20, @fmc/ui 0.6.0 pubblicata** (K10): `addressSearch`, `autocomplete`, `enableWhen` (I07, UI62, UI63), tabella e form dei metadati (UI64-UI66) e azione disabilitata con il motivo (UI65) passano a «@fmc/ui 0.6.0» in `shared-code.md`, `ui.md` e `integrations.md`; nuova riga per le durate del frontend (`formatDuration`, `formatHours`, `parseDuration`), citate anche in D48. UI64 (campo mese) c'era già dalla 0.5.0, come modo `year-month` di `fmc-date-field`. Restano «versione con bartolomeo»: scelta singola, interruttore, intervallo di date (S10), registrazione (AU01, AU11), modalità revisione (D60), orari di apertura (U24).
- **B-21, licenze** (C09): i pacchetti di FMC-info (`fmc-django`, `@fmc/ui`, K04), codice proprietario, sono esclusi dall'elenco delle licenze, senza riga in `PROGETTO.md`; le loro dipendenze seguono C09.

## 0.21.6 (2026-12-17)

Punto 1 della lista del 16/12: ogni regola dice da dove viene, e le scelte fmc contrarie alla documentazione ufficiale sono state ridiscusse.

- **Natura di ogni regola** (Q46): prima del codice, `[Conv: <chiave>]` per una convenzione ufficiale (Django, DRF, Angular, Tailwind, OWASP, WCAG, Docker, GitHub, Google Search Central) o `[fmc: <motivo>]` per una scelta fmc, su tutte le 323 righe di regola. Le chiavi e i loro link sono nella tabella di `rules/README.md`: il link completo non sta in ogni regola, perché le regole si leggono in ogni sessione. Nel foglio, colonna «Natura» nelle schede Regole, Struttura e Log di audit.
- **Segnali** (Q47, D06): un effetto dopo il salvataggio dentro la stessa app è una chiamata esplicita a una funzione del servizio, non un segnale `post_save`, come chiede la documentazione di Django; i segnali restano fra app (D02) e per il log di audit (L17). Solo per il codice nuovo, senza controllo automatico: bartolomeo e pharmastaff non cambiano. Le email partono dal servizio dopo il commit (D26).
- **Filtri** (Q48, D16): `FilterMapMixin` resta, come scelta fmc dichiarata; la documentazione di DRF presenta django-filter come una delle opzioni.
- **Pacchetti** (Q55): rapporti di conformità alla documentazione nel foglio, scheda «Pacchetti Django» (14 controlli: 11 conformi, uno conforme come eccezione dichiarata, uno da verificare e uno non conforme, Django `>=6.0,<6.1` contro K09) e in fondo a «Pacchetti UI» (12 controlli: 7 conformi, uno conforme con il drawer da verificare, 4 da verificare). Il codice dei pacchetti non è stato toccato.
- Nessuna scelta fmc nuova contraria alla documentazione: nessuna domanda nuova.
- **Correzione di `status.mjs`** (0.21.3), trovata nella prova su bartolomeo: un ramo `std/` è chiuso solo se `HANDOFF.md` ha la sua riga (`- <ramo>: ...` con l'esito), non una frase che lo cita; «nessuno» non è un fermo.

## 0.21.5 (2026-12-17)

Punto 4 della lista del 16/12: la manutenzione di un progetto già standardizzato va avanti da sola e si ferma solo per i problemi gravi.

- **Regole `allow` nel modello delle impostazioni** (Q49): script del plugin, `manage.py test`, `makemigrations`, `migrate`, `check`, `showmigrations`, ruff, `npm run`, `git add` e `git commit` (anche con `-C`), `gh run list` e `view`, per Bash e PowerShell. Il `*` copre il Python del virtualenv con qualsiasi percorso, su Windows e su Linux. `sync-standards.mjs` aggiunge ai progetti le regole che mancano, senza toccare le loro. I controlli del plugin che chiedono conferma (commit su `main`, push, tag, D29) restano: arrivano a fine fila.
- **Esecuzioni senza nessuno davanti** (Q49), nella guida: `claude --permission-mode acceptEdits` e `denyInsteadOfPrompting` nelle impostazioni dell'utente, perché Claude Code non la legge da quelle del progetto. Mai `bypassPermissions`.
- **«Allow» dall'hook** (Q50): non serve. Le regole coprono anche il Python del virtualenv, l'unico caso che si pensava di dare all'hook, quindi `shell-guard.mjs` non risponde «allow». `permission-probe.mjs` lo prova una volta sul PC: quattro `claude -p` su un progetto finto (regola del modello, hook di plugin in modo normale e in modo auto, controllo).
- **Profilo manutenzione** (C24) in `/fmc:aggiorna-standard` e in una nuova `/fmc:standardizza`: i default diventano decisioni (`skipRules` con la fase che sistema la regola, correzione subito fino a 5 file), modo autonomo della fila come normale, riepilogo unico.
- **Fermate chiuse** (Q57): ogni fermata è `- Fermata <CODICE>: <motivo>` in `HANDOFF.md`. Nel profilo manutenzione valgono solo `TEST`, `MIGRAZIONE`, `D29`, `SICUREZZA`, `INVARIANTE` e `CI`; nella prima standardizzazione anche `DOMANDA` e `DEROGA`. `stop-check.mjs` rifiuta gli altri codici, e il coordinatore decide quella fermata con la proposta prudente.
- **Regole all'ultima versione a fine standardizzazione**: l'ultima fase dell'ultima macro-parte fa `sync-standards --apply` e `check-rules --all`, mai a metà di una macro-parte.

## 0.21.4 (2026-12-17)

Punto 5 della lista del 16/12: agenti misurati, assenze verificate, un agente per le migrazioni.

- **Registro degli agenti** (Q51): una riga per evento in `.claude/agents-log.jsonl` (fuori da Git, solo nei progetti standardizzati): avvio con modello e impegno, durata e strumenti usati (hook `PostToolUse` sullo strumento `Agent`), fallimenti (`PostToolUseFailure`), riprese con `SendMessage`, fine con la durata da `SubagentStart` e la prima riga dell'ultimo messaggio (`agents-tracker.mjs`). `agents-report.mjs` fa il riepilogo per agente. I token sono solo un'indicazione: Claude Code riporta l'ultima richiesta dell'agente, non il totale.
- **`fmc:explorer` solo per «dove sta»** (T19): quello che non trova lo scrive come «non trovato» con le ricerche fatte, e l'assenza la conferma o la smentisce `fmc:auditor`.
- **Nuovo agente `fmc:migrator`** (Opus, impegno alto, Q52): scrive e prova solo le migrazioni con conversione di dati (avanti e indietro su PostgreSQL, P11) e fa la correzione D29 delle migrazioni committate, che passa a lui dal coordinatore (Q53). Modelli, servizi e test restano a `fmc:backend` e `fmc:tester`.
- **`migration-roundtrip.mjs <app> <migrazione>`**: PostgreSQL temporaneo della versione di produzione, migra tutto, torna alla migrazione prima, rimigra; esce con `3` se Docker non c'è, senza dire che la prova è passata. Il PostgreSQL temporaneo è in `postgres-temp.mjs`, lo stesso di `fmc-check --postgres`.
- La CI del plugin installa `psycopg`, così la prova vera su PostgreSQL gira su Linux.

## 0.21.3 (2026-12-17)

Punto 3 della lista del 16/12: due comandi nuovi, tutti e due script.

- **`/fmc:avvia-server [stato|stop]`** con `dev-servers.mjs`: trova il Python del virtualenv, avvia solo i server spenti (`runserver 127.0.0.1:8000` con `config.settings.dev`, `npm start` per A19), in background con i log in `.claude/dev-servers/`, aspetta che rispondano e stampa gli indirizzi. `stato` dice quali rispondono, `stop` li ferma (su Windows tutto l'albero con `taskkill /T`). Passi del sito in `"devServers"` di `.claude/fmc.json`: porte, comandi prima del backend, servizi da controllare. Un tunnel (Photon) non si apre da qui: lo script controlla la porta e stampa il comando (Q54). Mai `migrate`, mai `.env`: se manca `django/.env` lo dice e si ferma.
- `fmc:ui-check` e `fmc:stylist` avviano i server con lo script; la sezione «Avvio in sviluppo» di `PROGETTO.md` rimanda a `devServers`; `.claude/dev-servers/` entra nel `.gitignore` dei progetti.
- **`/fmc:stato`** con `status.mjs`: versione delle regole rispetto al plugin, rami `std/` in ordine con quelli chiusi, ultima verifica, CI dell'ultimo ramo, fermi di «In attesa».

## 0.21.2 (2026-12-17)

Punto 2 della lista del 16/12: quello che ha una sola risposta giusta lo fa uno script, il modello solo dove serve un giudizio. Tutti in inglese, provati su Linux e su Windows.

- **`commit-prep.mjs`** (passi 1-2 di `/fmc:commit`): file da includere raggruppati per area, file da lasciare fuori con quelli che `.gitignore` non copre ancora, file e righe bloccati (`.env`, chiavi, segreti con `secrets.mjs`, `node_modules`, `.pyc`, `db.sqlite3`, `media/`).
- **`wait-ci.mjs <ramo>`** (`/fmc:standardizza`, `/fmc:rilascio`): aspetta la CI dell'ultimo commit e risponde verde, rosso con il workflow, il job e il passo falliti, nessuna esecuzione o tempo scaduto.
- **`branch-close-check.mjs <ramo precedente> <ramo>`** (passo 6.2 di `/fmc:standardizza`): commit dichiarati presenti, albero pulito, riga del ramo e verifica in `HANDOFF.md`; sì o no e cosa manca.
- **`verify-stamp.mjs <riferimento> <esito>`** (passo 3 di `/fmc:verifica`): scrive la riga `Ultima verifica:` con commit e data, nel formato che legge `shell-guard`; rifiuta se ci sono modifiche non committate.
- **`update-report.mjs`** (passi 0-3 di `/fmc:aggiorna-standard`): versione del plugin, versioni delle regole e avanzamento, cosa copierebbe la sincronizzazione, test delle regole, errori di check-rules per regola, in un rapporto senza modifiche.
- **`env-check.mjs`** (passo 0c di `/fmc:task`): git, virtualenv con python e ruff, node, `node_modules`, docker e gh nel PATH. All'apertura della sessione `session-start.mjs` segnala solo quello che manca e serve a ogni lavoro.

## 0.21.1 (2026-12-17)

Punto 6 della lista del 16/12: `/fmc:task` consuma meno, con la stessa efficacia.

- **Giri di correzione con lo stesso agente**: `/fmc:task` e `fmc:executor` riprendono l'agente che ha scritto il codice con `SendMessage` e il suo ID, che ha ancora il contesto della fase, e gli passano solo l'errore di `fmc-check` e il diff da correggere; un agente nuovo solo se non si può riprendere, e allora con l'errore, il diff e i file, non tutta la fase.
- **`fmc:reviewer` con T13**: impegno `medium` nel file dell'agente, `high` solo nei casi a rischio di T13 (migrazioni con dati, autenticazione e permessi, URL e API che cambiano, pacchetti condivisi). Era il costo fisso più alto di ogni fase.
- **`fmc:explorer` solo quando serve**: si salta se la richiesta nomina i file o è la fase di un piano con `percorso:riga`.
- **`fmc:ui-check` solo per comportamento e permessi**: per i cambi solo di stile bastano le schermate di `visual-check.mjs --site`, senza agente.
- I primi tre passi di `/fmc:task` sono numerati 0a, 0b, 0c.

## 0.21.0 (2026-12-17)

Inizio della serie 0.21.x, che si pubblica in fila quando sono finite le standardizzazioni di bartolomeo e pharmastaff, per il secondo giro.

- Punto 7 della lista del 16/12: `/fmc:commit` senza push con standardizzazione in corso (Q26). Già uscito da solo nella 0.20.1, qui per completezza della serie.

## 0.20.1 (2026-12-16)

- **Correzione**: `/fmc:commit` non fa più push quando `docs/standardizzazione.md` dice `Stato: in corso`: il ramo `std/N` lo invia solo il coordinatore a fine macro-parte (Q26). Prima un `/fmc:task` su un ramo `std/` lo inviava fase per fase.

## 0.20.0 (2026-12-16)

Prevenzione e correzione standard delle migrazioni che importano codice del progetto (D29), per la parte 4 di bartolomeo e per ogni standardizzazione che rinomina o sposta un'app.

- **Prevenzione D29**: una migrazione non importa mai codice del progetto (solo `django.*`, libreria standard e dipendenze, `apps.get_model()` e funzioni copiate dentro la migrazione). `check-rules` segnala `from <codice del progetto> import …` (anche dentro una funzione e relativo) e un `import apps.x.y` usato dentro una funzione della migrazione: errore sulle migrazioni nuove, avviso su quelle committate. Gli `import apps.x.validators` scritti da `makemigrations` per validatori, `upload_to` e campi restano ammessi.
- **`/fmc:standardizza`**: l'analisi elenca le migrazioni committate che importano codice del progetto; la loro correzione (copia identica della funzione, conferma dell'utente, database da zero su SQLite e PostgreSQL, riga D29 in `PROGETTO.md`) è un passo standard del piano, prima di rinominare o spostare l'app, e la fa il coordinatore, non un esecutore (`fmc:executor` si ferma lì).
- D29 riscritta in tre punti: divieto, unica modifica ammessa, cosa fare dopo.
- **Correzione**: `check-rules`, `check-production`, `fmc-check` e `release-facts` con `--json` in una pipe perdevano tutto oltre i 64 KB su Linux e macOS (`process.exit()` prima che l'uscita fosse scritta): ora aspettano la fine della scrittura.

## 0.19.0 (2026-12-16)

Eccezione a D29 per la standardizzazione di bartolomeo (parte 4), valida per ogni progetto che rinomina o sposta un'app.

- **Eccezione stretta a D29** per le app rinominate o spostate: in una migrazione committata che importa codice del progetto si può sostituire quell'import con una copia identica della funzione importata, più un commento (e gli import della libreria standard o di Django che la copia usa). `guard.mjs` confronta la copia con la versione committata della funzione (`HEAD`, o l'ultimo commit che aveva il file), controlla che classe `Migration`, `dependencies`, `operations`, il resto del codice e i commenti esistenti siano uguali e, invece di bloccare, chiede la conferma dell'utente con il diff; ogni altra modifica resta bloccata, con il motivo. Dalla shell resta sempre bloccata. Dopo la modifica: database da zero su SQLite e su PostgreSQL e una riga D29 in Scelte e deroghe di `PROGETTO.md`.

## 0.18.0 (2026-12-16)

Seconda parte degli strumenti nati in website_pharmastaff.

- **`fmc:ui-check`** (Sonnet, impegno medio): apre con Playwright (`.mcp.json`) le pagine toccate a 1280 e 390 px con l'utente del ruolo giusto, e riporta scorrimento orizzontale, errori in console, chiamate `/api/` fallite, resa e testi, con la causa probabile in `percorso:riga`. Avvia i server spenti con i comandi della sezione «Avvio in sviluppo» di `PROGETTO.md`, non scrive mai la password, non conferma azioni che muovono denaro, mandano email o cancellano dati. `/fmc:task` lo lancia quando una fase cambia il frontend.
- **`/fmc:nuovo-endpoint`**: ricetta per un endpoint o un'azione su una vista esistente: chi lo chiama e cosa vede (invarianti di dominio), tabella dei permessi, serializer, vista, URL, test nello stesso commit (Q28), servizio Angular.
- **`/fmc:nuova-pagina`**: ricetta per una pagina su misura: componente nella feature, rotta lazy con titolo e guard, voce di menu, classi e token del sito, spec, `fmc:ui-check` anche con un ruolo che non deve vederla.
- **`/fmc:ux-varianti`**: 2-3 varianti affiancate di un punto dell'interfaccia, in una pagina con il CSS compilato del sito (cartella `.claude/ux-varianti/`, fuori da Git), commentate e scelte dall'utente prima di implementare.
- **`/fmc:ux-feedback`**: legge le note della modalità revisione (`docs/ux-review/*.json`), ritrova componente ed elemento, smista in chiare, da scegliere (a `/fmc:ux-varianti`) e di prodotto, corregge dopo la conferma. Il pannello e la ricezione delle note sono dei pacchetti (K10, con bartolomeo).
- **Modo piano di `/fmc:task`** (`/fmc:task piano <lavoro>`): solo esplorazione e piano, scritto in `docs/piani/<data>-<slug>.md` nel formato fisso che un'altra sessione implementa a freddo (contesto con `percorso:riga`, decisioni, fasi verificabili, da non toccare, verifica).
- **`fmc:tester`**: lancia anche i test di guardia delle invarianti toccate e li riporta a parte; con una suite lenta, durante le fasi solo i moduli pertinenti in un comando (la suite intera resta prima del push); riconosce un test rotto da una data fissa diventata passata (Q27).
- **`/fmc:commit`**: elenca a parte i file da lasciare fuori (screenshot, `.playwright-mcp/`, varianti, note di revisione) e propone di aggiungerli a `.gitignore`; propone commit separati per lavori mescolati. `/fmc:nuovo-sito` e `/fmc:standardizza` aggiungono quelle cartelle a `.gitignore`.

## 0.17.0 (2026-12-16)

Regole e strumenti generici nati in website_pharmastaff (che si standardizza senza regole proprie), più le correzioni già su next3.

- **«Oggi» in un modo solo** (D07): `timezone.localdate()`/`localtime()` nel backend, una funzione sola di `core/utils/dates.ts` nel frontend. `check-rules`: errore per `date.today()`, `datetime.now()`/`today()`/`utcnow()` senza fuso, `timezone.now().date()`/`.year`/`.month`/`.day` (anche nei test, non nelle migrazioni) e per la data presa da `toISOString().slice(0, 10)`/`.split('T')`; avviso per `new Date()` fuori da `core/utils/dates.ts` e dagli spec.
- **Niente scorciatoie sui modelli tracciati** (L30): `bulk_create`, `bulk_update`, `queryset.update()` e `queryset.delete()` saltano `save()`, `delete()` e i segnali, quindi il log. `check-rules` legge i modelli registrati con `track_model()` in tutto `django/`: errore per `bulk_create`/`bulk_update` fuori da `bulk_operation()` (L16), avviso per `update()`/`delete()` su un loro queryset; i test sono esclusi.
- **Date fisse nei test** (Q27): una data nel futuro sta nel 2099; le date vicine si calcolano da oggi. `check-rules`: errore nei test Python e negli spec per una data fissa successiva a oggi e prima del 2099 (le date passate restano passate e non si segnalano).
- **Regole nuove senza controllo automatico**: comandi dei dati di prova rifiutati fuori da `DEBUG` (D58), tipo dei file caricati controllato anche sui primi byte (D59, validatore comune in fmc-django dopo la 0.6.0, K10), strumenti di sviluppo dell'API sotto `/api/dev/` solo con `DEBUG` e con il test (D60), `LOCALE_ID` e locale del sito registrati (A22), test di un endpoint scritti con l'endpoint e con anonimo, altro ruolo o società e dati invalidi (Q28), invarianti di dominio in `PROGETTO.md` con il test di guardia (Q29).
- **CSP e build del frontend** (A23, P15): niente script in linea né `on…=` in `index.html`, `inlineCritical: false` nella build di produzione. `check-production` lo controlla. Nessun `localhost` nella build: passo nuovo del modello `ci.yml` (A14).
- **Modello `ci.yml`**: CI di notte su `main` (i test con date calcolate da oggi si rompono da soli) e audit delle dipendenze il lunedì (job `audit`: pip-audit, `npm audit --audit-level=high`). Il job `docker` non gira di notte.
- **`fmc:domain-reviewer`** (Opus, impegno alto, sola lettura): rilegge il diff contro le invarianti di dominio di `PROGETTO.md`, con regola, `percorso:riga`, scenario e correzione, e controlla che il test di guardia ci sia ancora. Lo lanciano `/fmc:task`, `/fmc:verifica` e l'esecutore di `/fmc:standardizza` quando il diff tocca i file di un'invariante. Per il controllo dei comandi è un agente di sola lettura.
- **Modello di `PROGETTO.md`**: sezioni «Invarianti di dominio» (ID, invariante, perché, dove vive, test di guardia) e «Avvio in sviluppo» (comandi per Windows e Linux, porte, utenze di prova senza password).
- **`templates/docs/decisioni.md`**: registro delle decisioni (decisione, perché, comporta; una voce superata si segna e non si cancella). Lo creano `/fmc:nuovo-sito` e `/fmc:standardizza`, che porta lì con `git mv` un registro già esistente.
- **`templates/mcp.json`**: Context7 e Playwright a versione fissata (`@upstash/context7-mcp@4.2.0`, `@playwright/mcp@0.0.83`), copiato da `/fmc:nuovo-sito` e `/fmc:standardizza`; su Windows con `cmd /c npx`, su Linux con `npx` (guida).
- **Registrazione con più tipi di account aperti al pubblico** (AU11): tipi dichiarati nei settings, ognuno con i suoi campi, il serializer, il gruppo e un'eventuale prima configurazione; il frontend chiede il tipo solo se ce n'è più di uno. Nel pacchetto con bartolomeo (K10).
- **Hook di fine risposta**: `check-rules` gira dalla copia del progetto in `.claude/standards/`, come `fmc-check` e la CI, così un controllo nuovo del plugin vale per un progetto quando `/fmc:aggiorna-standard` lo copia, non a metà del suo lavoro.

- **C09**: BlueOak-1.0.0 fra le licenze ammesse (permissiva; la usa `lru-cache`, trovata nella standardizzazione di bartolomeo).
- **L12** (da fmc-django 0.6.0, B-16 di bartolomeo): il testo diceva che le scritture anonime su una vista con limite restano nel database. Restano solo i `4xx` prodotti dal metodo della vista, dopo il conteggio del limite (il `400` di un modulo contatti non valido). `401`, `403`, `404`, `406` e `429` vanno sempre sulla console, con ogni metodo, perché arrivano senza limite di numero (il `429` è la risposta a chi l'ha superato, il `403` del CSRF e il `406` arrivano prima del conteggio), e così ogni `4xx` sollevato prima del controllo del limite. I report CSP lo dichiarano con `anonymous_rejections_in_console = True`. K10: il gestore è in fmc-django 0.6.0. I tentativi di login e i codici della doppia chiave sbagliati non passano dal gestore: le viste di `fmc_django.auth` rispondono senza sollevare eccezioni e la riga, una sola, la scrive il ricevente del segnale con il codice del dominio dell'account (verificato su `v0.6.0`).
- **K10**: in fmc-django 0.6.0 anche i validatori italiani, importi, date e province (D49), le esportazioni xlsx e PDF a tabella (D44) e `suggest()` con `GEOCODER_BIAS_*` (I07); l'archivio per la migrazione (D52) ha ora una riga sua, ancora «versione con bartolomeo», come il campo `addressSearch` di @fmc/ui.
- **C09**: MIT-CMU (Pillow) e Unlicense (django-otp, dipendenza obbligatoria di fmc-django) fra le licenze ammesse.
- **Modello `ci.yml`**: il passo dei test Angular dice che il modello presuppone Vitest (Q01), che gira senza browser. Un progetto ancora su Karma, fino al passaggio a Vitest, lancia i test con `--browsers=ChromeHeadless`: il runner non ha schermo e Karma con Chrome in finestra falliva (bartolomeo). Il passo sceglie da solo leggendo `angular/package.json`, così il file non cambia dopo il passaggio.

## 0.16.0 (2026-12-16)

Difetti degli strumenti trovati nella standardizzazione di bartolomeo con la 0.15.1 (B-1…B-12).

- **Sicurezza, controllo dei comandi**: gli agenti di sola lettura (explorer, auditor, reviewer, architect, updater) uscivano dal controllo dopo aver verificato che il comando fosse di lettura, senza passare dai blocchi del `.env`: `cat django/.env` o `grep -rn SECRET django` erano permessi a loro. Ora passano dagli stessi controlli di tutti (G06).
- **Test delle regole** (B-1, B-3): `test_client_viewsets` e `test_permission_classes` non si fermano più con un `ImportError` in un progetto senza area clienti o pagine pubbliche: le costanti `NO_CLIENT_AREA` e `NO_PUBLIC_PAGES` (motivo in `PROGETTO.md`) li fanno saltare con il motivo, senza costante falliscono dicendo quale mettere. `test_secret_fields` cerca anche i campi di testo dal nome di segreto (`password`, `secret`, `token`, `api_key`, `private_key`, `credential`) non cifrati, salvo la password dell'utente (un hash) e l'`EXEMPT` con il motivo; `test_personal_files` controlla ogni campo file, non solo quelli in `gdpr_sensitive_fields`: senza `RandomName` va in `EXEMPT` con il motivo, se non tiene mai dati personali (un nome costruito dai dati del cliente non basta). Tutti e due falliscono quando non trovano niente da controllare, come `test_field_groups` (`NO_STORED_SECRETS`, `NO_UPLOADS`). Nei progetti già standardizzati la prossima copia dei test può trovare campi da esentare (in fmcinfo i loghi).
- **`scripts/run-rule-tests.py`** (B-2, X31): lancia i test delle regole del plugin su un progetto senza copiarli e senza `.env`: con `config/settings/test.py` se c'è, altrimenti con settings temporanei fuori dal progetto e le chiavi finte del modello `settings_test.py` (`--set CHIAVE=valore` per le altre). Una riga per file, `PASS`/`FAIL`/`SKIP` con il motivo. `/fmc:standardizza` lo usa al passo 2 e prima di copiare i test.
- **check-rules** (B-6, B-7): niente G01 nelle migrazioni (ripetono i nomi dei modelli, e quelle committate non si cambiano, D29); i nomi nei test restano controllati. Una violazione ripetuta sulla stessa riga (due `any`) e un file nominato due volte davano righe doppie: ora una riga sola.
- **Controllo dei comandi** (B-8, B-10): si può controllare se un `.env` esiste (`test -e`, `[ -f ]`, `Test-Path`, `ls`), mai leggerlo né passarlo ad altri comandi; il messaggio di blocco dice come. Per gli agenti di sola lettura un `|` dentro le virgolette (`grep -E '^###|^## '`) non è più preso per un secondo comando.
- **Pacchetti condivisi** (B-4, B-11): nuova chiave `"packageRepositories"` in `.claude/fmc.json` con i percorsi dei repository di `fmc-django` e `@fmc/ui` (indipendente da `developsPackages`, che resta il permesso di modificarli). `fmc:auditor` e `fmc:explorer` cercano le funzioni nella versione installata e in quei repository, mai nello scheletro `templates/packages/`, che ora lo dice in cima; `/fmc:standardizza` chiede i percorsi se mancano.
- **Agenti** (B-5, B-9): auditor ed explorer scrivono tutto nell'ultimo messaggio, l'unico che arriva al coordinatore; i file che iniziano con un punto si leggono per percorso esatto, perché un Glob come `**/*.example` non li trova.
- **fmc-check, `auditIgnore`** (B-12): una voce può essere `{ "id", "reason", "until": "AAAA-MM-GG" }` oltre al solo ID; una voce scaduta fa fallire pip-audit, un ID che il rapporto non ha più viene segnalato da togliere. pip-audit gira in JSON e `auditIgnore` si applica in fmc-check.

## 0.15.1 (2026-12-15)

- **K10**: la riga sotto la tabella delle versioni dei pacchetti dice cosa c'è oggi: fmc-django 0.5.0 ha `FilterMapMixin`, `ilike`, `HH:MM` e `log_codes`; @fmc/ui 0.5.0 nessuna funzione dell'elenco; le righe «dopo la 0.5.0» e «con bartolomeo» non sono ancora pubblicate. Prima diceva che fmc-django 0.4.0 non aveva nessuna funzione, in contrasto con la tabella (collaudo di fmcinfo).
- **Photon condiviso** (Q45): `templates/services/photon/compose.yml` allineato a `shared-photon` del server attuale: `IMPORT_MODE=jsonl`, `REGION=italy`, `LANGUAGES=it`, heap `-Xms256m -Xmx1g`, `mem_limit` e `memswap_limit` 1,5 GB, `cpu_shares: 256`, log a rotazione. Restano la versione fissata (2.4.0, non `latest`) e `UPDATE_STRATEGY=DISABLED`, che però vale solo per la modalità `db`: in `jsonl` l'indice si costruisce con il volume vuoto o con `FORCE_UPDATE=TRUE`. Per questo `install.sh --reindex`, quando Photon risponde, ricrea il container con `FORCE_UPDATE=FALSE`: prima il container restava con `TRUE` e ogni riavvio, anche del server, ricostruiva l'indice. Memoria e disco del server nuovo restano da decidere; tolte le misure da fare sul server attuale.

## 0.15.0 (2026-12-14)

- **L12, errori 4xx degli anonimi**: in lettura (`GET`, `HEAD`, `OPTIONS`) ogni `4xx` va solo nella console, non solo `401`, `403`, `404` e `429` (con i filtri a `400` di D41 e il `406` sul formato un anonimo scriveva una riga di log a ogni richiesta su un elenco pubblico). In scrittura un `4xx` resta nel database solo se la vista ha un limite di richieste suo, letto dal codice (senza limite globale basta `throttle_classes` non vuoto; con un limite globale conta solo quello dichiarato nella vista): restano tracciati i tentativi falliti su login, recupero password, doppia chiave e contatti; gli altri (per esempio un `405` su `/api/health/`) vanno in console, e i `4xx` dei report CSP sempre in console. Il tetto di righe per IP al giorno viene dal limite più alto fra le viste anonime in scrittura che tengono il `4xx` nel log (i report CSP esclusi) e si scrive in Scelte e deroghe di `PROGETTO.md`. In console il traceback completo di un ricevente di segnale fallito, nel database solo il tipo di errore. Lo applicherà il gestore comune di fmc-django, versione dopo la 0.5.0 (K10).
- **UI65 e S05** (collaudo di fmcinfo, 17b): il motivo di un pulsante disabilitato è un testo visibile accanto o un `tooltip` su un contenitore che riceve il puntatore, perché DaisyUI toglie `pointer-events` ai `.btn` disabilitati e il `title` non compare (e sul telefono mai); una classe `fmc-<nome>` vince solo sulle proprietà che DaisyUI non imposta, per le altre prima la variabile di DaisyUI, poi una sua variante, poi `@utility` controllata nella pagina di esempio; il contenitore con il suggerimento entra nella tabella di @fmc/ui dopo la 0.5.0 (K10), fino ad allora lo fa il progetto. Il motivo sta anche in un testo `sr-only` collegato al pulsante con `aria-describedby` (il `data-tip` di DaisyUI è solo CSS e il lettore di schermo non lo legge), e il cursore «non consentito» va sul contenitore; `check-rules` avvisa quando un pulsante disabilitato riprende i `pointer-events` (CSS, `@utility` o `pointer-events-auto` nel template). L12: il tetto delle righe vale per IP e per vista, le viste con limite si sommano.
- **Controllo dei comandi**: Q24 e Q26 valgono solo per il `main` del repository del progetto. `gh pr merge` con `--repo`, `-R` o l'indirizzo di una pull request di un altro repository, e `git push` verso un remote GitHub diverso da `origin`, chiedono solo la solita conferma: prima la standardizzazione di fmcinfo bloccava l'unione di una pull request di fmc-django. Su una migrazione committata si può togliere il permesso di esecuzione (`chmod -x`, `chmod 644`; `git update-index --chmod=-x` passava già dalla 0.14.0), così l'avviso G09 si può risolvere (D29).

## 0.14.0 (2026-12-13)

Correzioni e aggiunte dal collaudo di `/fmc:standardizza` 0.13.0 su fmcinfo.

### Prima del server nuovo (gennaio)
- **`release-facts`** senza `--since` e senza la riga `In produzione:` di `PROGETTO.md` si ferma con codice 2 e il motivo, invece di partire dall'ultimo tag `release-*` e rispondere «Migrations: 0» (P06).
- **P11 in `check-rules`** guarda lo stato finale della colonna: una `AlterField` successiva con `db_default` o `null=True`, o la rimozione del campo, corregge una `AddField` già committata (D29). Con `--all`, quindi in CI, parte dal commit della riga `In produzione:`; se non può (riga assente, clone parziale) lo dice in una nota. Il modello `ci.yml` usa `fetch-depth: 0` nel job che lo lancia.
- **Photon condiviso**: `templates/services/photon/` con `compose.yml`, `install.sh` (rilanciabile, `--reindex` per il rinnovo pianificato dell'indice) e `README.md` con memoria e disco; versione 2.4.0 provvisoria fino ai valori del server attuale (Q45). I07 corretto: Photon è condiviso fra i siti.
- **Operazioni pianificate del server** (P17): ogni sito le elenca in una sezione fissa di `docs/prossimo-rilascio.md`; `/fmc:rilascio server` le mostra e chiede conferma che ci siano tutte.

### Comandi e agenti
- **`/fmc:standardizza`**: copia le regole nuove prima dell'analisi, sul ramo di lavoro e senza commit; numera le domande `DOM-1`, `DOM-2`… (non `D1`, come le regole D).
- **`fmc:executor`** si ferma prima del push (il controllo dei comandi glielo blocca); il sì all'approvazione della macro-parte vale come conferma del push di quel ramo, anche con un fermo in `HANDOFF.md`; il coordinatore fa il push e aspetta la CI (Q26).
- **Unione su `main` sempre con una pull request** (Q24), anche per gli hotfix: il job `docker` della CI gira solo lì e su `main`. `/fmc:rilascio immagini` apre la pull request e unisce con la CI verde.
- **`fmc:explorer`** afferma che qualcosa manca solo dopo una ricerca per nome esatto, settings compresi, e la cita come prova.
- **Controllo dei comandi**, falsi allarmi su comandi che leggono soltanto: `git tag` chiede conferma solo quando un tag si crea o si cancella, non per elencarli; `git push` solo per `--tags`, `--follow-tags`, `refs/tags/` e i tag `release-AAAA-MM-GG-HHMM`, non per un ramo come `release-0.13.0` (H06); le migrazioni committate si bloccano solo se il comando le scrive, non se le legge (D29); `write_text`, `writeFileSync` e simili contano solo se un interprete esegue lo script (H10, H13); `bash -n update-site.sh` non chiede conferma.

### Controlli e test
- **`check-rules`**, avvisi nuovi: «fase N» e `std/N` nei commenti (G08; migrazioni committate escluse); rotte con una pagina e senza `title` (X02); file eseguibili in git che non sono script, senza shebang né estensione da script (G09).
- **Test delle regole**: `test_field_groups` usa la forma `Meta.form_groups` di fmcinfo (Q47), dice quanti serializer ha controllato e fallisce con zero; `test_api_permissions_table` vuole il modello in una riga della tabella, non in un punto qualsiasi; `test_client_viewsets` segnala un `get_queryset()` che non chiama `super()`.

### Modelli
- `docker-entrypoint.sh`: con `RUN_MIGRATIONS=False` lancia `manage.py check`.
- `.env.example`: limiti di D22 (`THROTTLE_PASSWORD_RESET_IP` e `_EMAIL`, `THROTTLE_PASSWORD_CHANGE`, `THROTTLE_MFA_VERIFY`), `MFA_PASSKEY_*`, `MFA_TOTP_ISSUER`, `MFA_USER_*`, blocco `GEOCODER_*` con `shared-photon`.

### Regole precisate
- D35 nomina il gruppo `S` di ruff; D08 e P16 con la soluzione di fmcinfo (Django imposta gli header, nginx li nasconde con `proxy_hide_header` e aggiunge i suoi); D50 per i PDF generati al volo; U23 con la forma dei metadati (`form_groups`); D29 e G08 sui commenti delle migrazioni committate; X02 con titolo per ogni pagina, `noindex` sulle pagine non pubbliche e 404 vera per gli indirizzi pubblici; G09 sui file eseguibili.
- S05: un componente DaisyUI diverso in un punto solo si fa con una classe `fmc-<nome>` nel foglio globale (Q46); sostituisce la deroga a S02 di fmcinfo.
- K10: accanto a ogni regola che usa una funzione dei pacchetti, la versione da cui vale (fmc-django 0.5.0, oppure «versione con bartolomeo»); finché non c'è, la regola è pianificata (G11).

## 0.13.0 (2026-12-12)

- `/fmc:rilascio` in due modi (C09): `immagini` (verifiche, chiusura della standardizzazione sull'ultimo ramo prima dell'unione, unione su `main`, tag, immagini nel registro con il controllo di tutte e due) e `server` (elenco unico delle operazioni in quattro sezioni, prova generale, prova delle migrazioni sulla copia, `update-site.sh`, controllo finale, riga `In produzione:`); senza argomento i due di fila. Al primo rilascio con il workflow delle immagini: permesso Write per ogni pacchetto e `gh auth refresh -s read:packages`.
- Cosa gira in produzione in un posto solo (P05): riga `- In produzione: <tag> (<commit>), <data>` nei Fatti di `PROGETTO.md`, scritta solo dal modo `server`; `release-facts` parte da lì invece che dall'ultimo tag (P11 conta i rilasci arrivati in produzione). Immagini con `LABEL org.opencontainers.image.revision`, tag delle immagini ricavato dal tag `release-*`, niente `latest`: `check-production` controlla etichetta, `latest` nei workflow e nei compose, e il frontend che svuota `/output` prima di copiare (P03).
- P11: ogni colonna nuova non nullable di una tabella già in produzione ha `db_default`; `check-rules` lo controlla sulle migrazioni nuove (`AddField` su un modello non creato nelle migrazioni nuove della stessa app). Provato su fmcinfo dal commit in produzione: trova `service.highlights`, `service.hook` e `company.is_internal`.
- Modelli nuovi: `templates/server/` (`update-site.sh` con `--test-migrations` e `--rollback`, `compose.yml`, `README.md`) da cui nasce il server nuovo, provato con Docker su un server finto (aggiornamento, nginx, prova sulla copia, ritorno indietro); `templates/github/release.yml` per i progetti, con il controllo del permesso di scrittura su tutti i pacchetti prima del primo push; job `docker` nel modello `ci.yml` (solo pull request e `main`) che costruisce le immagini senza pubblicarle e controlla l'etichetta.
- `rehearsal.mjs` (X22): prova generale del rilascio sul PC con Docker e dati finti, `NGINX.CONF` vero senza TLS, controllo dell'immagine precedente sullo schema nuovo. `fmc-check --postgres` (X23): i test Django anche su un PostgreSQL usa e getta della versione di produzione.
- `release-facts`: tabella Servizi letta per colonna, cartella dal nome corto del servizio, nessuno script richiesto per i servizi condivisi (P12; prima segnalava a torto Photon di fmcinfo). `fmc:release-checker` rilegge `PROGETTO.md` dal disco e cita la riga di ogni bloccante; non afferma ciò che solo la prova con le immagini può dire.
- G11: vale come pianificata anche una differenza in `docs/lavori-futuri.md`. G15 e H13: `fmc-check`, i test e gli script di controllo non passano da un filtro (`| tail`), che nasconde il codice di uscita. Q07: `docs/prossimo-rilascio.md` in quattro sezioni fisse.
- `/fmc:standardizza` con un `docs/standardizzazione.md` già presente (in corso: riprendere o chiudere; completata: archiviare in `docs/HISTORY.md` e ripartire) e con una fila di rami `std/*` non ancora rilasciata: il primo ramo nuovo parte dalla punta della fila, non da `main`.

- `/fmc:rilascio`, dalla prima prova vera su fmcinfo: senza tag `release-*` il punto di partenza si ricava dalla produzione (immagine in uso, migrazioni applicate) e non da `HANDOFF.md`, e `fmc:release-checker` parte da quel commit; nuovo ordine tag, immagini, prova delle migrazioni sulla copia con l'immagine nuova, aggiornamento; configurazione nginx copiata subito prima dell'aggiornamento e ricaricata subito dopo; ritorno indietro con immagini backend e frontend precedenti e configurazione nginx `.prev`, controllo della salute che non fallisce sulle versioni senza `/api/health/` (P06, P08-P11); al primo rilascio con il workflow delle immagini lo dice e controlla la build con più attenzione; alla chiusura della standardizzazione le fasi non fatte vanno in `docs/lavori-futuri.md` (Q26, Q07).

## 0.12.0 (2026-12-12)

- S16: testo d'aiuto dei campi sotto il campo fino a 40 caratteri, oltre solo il pallino «?» con il tooltip; lo decide `@fmc/ui` in base al testo nella lingua della pagina.

- C12, T12: `/fmc:standardizza` esegue ogni macro-parte in un subagente nuovo, `fmc:executor` (Opus, impegno medium, nuovo `agents/executor.md`), che parte da `HANDOFF.md` e `docs/standardizzazione.md`, chiude il ramo e restituisce un riepilogo corto; la sessione principale fa solo da coordinatore, controlla senza leggere il codice che commit, CI del ramo e `HANDOFF.md` tornino prima di chiedere l'approvazione e, dopo una fermata, avvia un esecutore nuovo. Vale anche per il modo autonomo della fila. T13: impegno degli agenti per fase, mai il modello: backend, frontend e tester con `high` nelle fasi con migrazioni di dati, autenticazione o permessi, URL o API che cambiano, pacchetti condivisi; in `/fmc:task` e in `/fmc:standardizza`, con le fasi `high` nel riepilogo.

- D55: un'esecuzione dei test di Django con 0 test è un errore: fine risposta, `fmc-check` e il modello della CI falliscono con un messaggio chiaro (Django esce con 0). D57: la CI prova su PostgreSQL con la versione principale della produzione, scritta solo nella riga `- PostgreSQL in produzione: <versione>` dei Fatti di `PROGETTO.md` (nuova nel modello); un job `versions` la legge, e senza la riga la CI fallisce. P12: servizi condivisi fra più siti (oggi Photon): li installa e li aggiorna l'utente con gli script di fmc-standards `templates/services/<servizio>/`, versione decisa una volta per tutti, container `shared-<servizio>` sulla rete comune `app_net`, raggiunto dai backend con `http://shared-<servizio>:<porta>`, una riga nella tabella Servizi di ogni sito che lo usa.

- D55 corretta: `settings_test.py` non legge mai il `.env` (solo le variabili d'ambiente vere), dà valori finti alle chiavi che `base.py` legge senza default (provato sul backend di fmcinfo senza `.env`: 1104 test, i 10 che richiedono PostgreSQL saltati con il motivo) e usa SQLite in memoria salvo `DB_ENGINE=postgres` impostato dalla CI nel YAML. Da radice il comando porta l'etichetta: `python <radice>/django/manage.py test <radice>/django --settings=config.settings.test`. Nuovo modello della CI `templates/github/ci.yml` con il job PostgreSQL. D56: i test che richiedono PostgreSQL saltano con il motivo, mai con un `return` silenzioso: check-rules lo blocca.

- D55: ogni progetto ha `config/settings/test.py` (nuovo modello `templates/django/settings_test.py`: SQLite, email, cache in memoria, MD5) e i test si lanciano con `--settings=config.settings.test`, senza variabili davanti al comando; fine risposta e `fmc-check` lo usano da soli quando il file c'è (anche per `makemigrations --check`), `djangoTestEnv` resta solo per i progetti senza. `/fmc:standardizza` e `/fmc:nuovo-sito` creano il file. H13: il controllo dei comandi blocca, nei progetti standardizzati, `cd` seguito da altro, le variabili davanti a un comando (`VAR=... cmd`, `env`, `$env:`) e le modifiche in linea (`sed -i`, `perl -i`, `awk -i inplace`, script che scrivono) su qualunque file del progetto; redirezioni e `tee` anche sui documenti Markdown. U23: i gruppi del form sono un elenco unico `Meta.field_groups` nel serializer, con un test che ogni campo stia in un gruppo solo (nuovo modello `templates/tests/test_field_groups.py`).

- Decisioni del 12/12/2026 dalla prova di fmcinfo. S14: nessuna scritta «facoltativo» sotto i campi, basta l'asterisco sugli obbligatori. U23: form lunghi in gruppi per tipo dichiarati dal backend nei metadati. G14: mai chiedere all'utente dati che il software ricava (coordinate e tipo della zona dal geocoder, JSON-LD e `openingHours` generati). U24: orari di apertura come dati strutturati alla maniera di Google Business (intervalli, aperto 24 ore, oltre la mezzanotte, controllo delle sovrapposizioni, copia su altri giorni), testo e `openingHoursSpecification` generati. D54: campi URL con o senza `https://`, aggiunto dal backend, con un esempio nell'aiuto. S15: scheda selezionata con il colore dei token del brand. G15: comandi con percorsi assoluti, senza `cd` né variabili davanti, file modificati solo con Edit e Write, nella sessione e in tutti gli agenti.

- C11: `/fmc:standardizza` lavora a macro-parti: analisi in sola lettura con un rapporto unico (lacune, pacchetti condivisi, rischi su dati, URL e grafica), questionario unico con le proposte, piano a 4-5 macro-parti su rami `std/N` approvato insieme alle risposte, ogni macro-parte in modo autonomo con un'approvazione sola alla fine, dopo la chiusura del ramo (Q26) e con l'elenco delle prove manuali anche a 390 px. Q08: in nessun modo autonomo si decidono da soli una deroga nuova o una regola in `skipRules`. Il flusso una fase alla volta resta su richiesta. Guida aggiornata.

- Altre decisioni del 12/12/2026. U20: pagine con sezioni con schede attaccate al contenuto (`tabs-lift`) o menu orizzontale di @fmc/ui, sul telefono scorrono di lato, mai un select (accessibilità e link veri). U21: ordine di visualizzazione mai nel form, ma trascinando le righe o con i pulsanti su e giù; nel backend campo di posizione e azione `reorder` in una transazione con una riga di log. U22: immagini con un formato ritagliate al caricamento con la proporzione dichiarata dal backend. U18: il logo porta alla homepage, Impostazioni solo nel menu utente. L29: messaggi del log parlanti, nel rispetto di L10.

- Decisioni del 12/12/2026. D26: nelle email colori dagli stessi valori dei token `--brand-*` del sito (una sola fonte), logo con il nome dell'azienda come testo alternativo, dati aziendali e social sempre dal database, mai scritti nei modelli. D53: la conferma a chi scrive da un form pubblico contiene solo oggetto e data, mai il testo inviato (contro lo spam). U18: logo sopra la barra laterale, centrato rispetto a lei.

- Risposte a Q35-Q41 dal confronto con bartolomeo. Django: filtri solo con `filter_map` di fmc-django e `400` sul valore non valido, niente django-filter (D41); segnali documentati, funzioni `find_*`/`collect_*`, `send` o `send_robust` (D42); esportazioni con il parametro `output` (D43), xlsx e PDF per le persone (D44), ZIP di CSV RFC 4180 con `schema.json` per la migrazione a un altro software (D52); vincoli unici senza maiuscole (D45); MD5 nei test (D46); lookup `ilike` (D47); durate `HH:MM` (D48); validatori e formattazione in fmc-django (D49); documenti riservati fuori da `/media/` con `X-Accel-Redirect` (D50); base condivisa da due domini in `common/models.py` (B28); passaggio a `USE_TZ = True` senza conversione su PostgreSQL (D36). Angular: `outputPath.media = 'assets'` senza prefisso di lingua (A21). Log: `ilike` sul codice (L25), comando `log_codes` (L26), un evento una riga (L27), `__str__` stabile (L28). Produzione: `Permissions-Policy` (P16), Photon e i servizi in sola lettura nei pacchetti da subito (I07, P12). Interfaccia: crud-page incorporata, tabella, form a sezioni, campo mese, menu, finestre sovrapposte (UI62-UI68). K09: @fmc/ui 0.3.0 costruita con Angular 21, 0.4.0 con 22. `/fmc:standardizza` toglie `.claudeignore` (X21).

- Decisioni dell'11/12/2026 dalla prova di fmcinfo. X03: tutti i progetti usabili da telefono, ogni pagina controllata a 390 px. U18: area riservata uguale ovunque (barra in alto con il logo, lingua solo se multilingua; barra laterale sempre, con in fondo l'utente e il menu Profilo, Impostazioni (solo staff), Esci). U19: sezione Sistema solo per lo staff, anche in lettura. AU09: login senza lunghezza minima nel frontend e senza casella del consenso, con la frase e i link a privacy e cookie policy. S12, S13: asterisco dei campi obbligatori nel colore del testo; caricamento file come pulsante con anteprima delle immagini. D51: email di sistema e applicative con stili distinti, anteprima locale di tutte. AU10: ogni utente appartiene a una società, compresi staff e superuser.

- G06: `.claude/settings.local.json` nel `.gitignore` di ogni progetto (in fmcinfo restava fra i file non tracciati).

- P12, G07: in sviluppo un servizio aggiuntivo che il sito legge soltanto (es. Photon) si usa dal container del server con un tunnel SSH (script `tunnel.cmd` e `tunnel.sh` in `deploy/services/<servizio>/`, indirizzo nel `.env`), invece di installarlo sul PC; è l'unica eccezione a G07.

- D21: durata della sessione esplicita nelle regole: `SESSION_COOKIE_AGE` dal `.env` (default 8 ore), rinnovata a ogni richiesta (`SESSION_SAVE_EVERY_REQUEST`), cookie `HttpOnly`, `Secure` e `SameSite=Strict`; prende il posto della durata dei token JWT (bartolomeo).

## 0.11.0 (2026-12-11)

- X19: in `/fmc:verifica` i revisori per area partono dopo gli script, con impegno `medium`, e ne ricevono l'esito; in `/fmc:task` il revisore riceve l'ultimo esito di `fmc-check`. Le istruzioni di `fmc:reviewer` elencano cosa coprono già fmc-check, check-rules, i test delle regole e check-production, e lo concentrano su logica, permessi pensati male e casi limite.

- X18: nuovo script `check-production.mjs`, copiato nei progetti con le regole. Controlla senza AI nginx (`X-Forwarded-For` mai da `$proxy_add_x_forwarded_for`, `log_format` senza `$request`, `$request_uri`, `$args`, `$query_string`, `$http_referer`: P14), l'utente non root del backend (P02), il `.env` escluso dai `.dockerignore` (P07) e lancia `check --deploy --fail-level WARNING` con i settings di produzione e un `.env` finto preso da `.env.example`, senza leggere quello vero (D08). Gira in `fmc-check` (quando c'è `django/Dockerfile`), nella CI al posto del vecchio passo `check --deploy` e prima del rilascio. P14 ora dice anche come passare l'IP del visitatore.

- X17: check-rules segnala `bypassSecurityTrust*`, `[innerHTML]` e `localStorage`/`sessionStorage` senza un commento che nomini A20 (nuova regola A20, avviso) e le unità degli XLIFF tradotti senza traduzione o con `state` new/needs-translation (G03, errore). Le voci vuote o fuzzy dei `.po` le controlla già il test delle regole `test_translations.py`.

- X16: cinque test delle regole nuovi in `templates/tests/`: tabella dei permessi (B03), limite sulle azioni anonime (D22), viste del cliente limitate alla sua società (B03, D15), modelli tracciati nel log (L17), file con dati personali con nome casuale (D27); esenzioni nell'elenco `EXEMPT` con il motivo. D13: a capo uniformati a `\n` nei testi in ingresso (fmc-django 0.3.3). D27: file con dati personali con nome casuale (`RandomName`).

- X13: regole di sicurezza di ruff (gruppo `S`, come bandit) nel modello `templates/django/ruff.toml`, con le eccezioni per i test. X14: fmc-check controlla le dipendenze con pip-audit (`requirements.txt`) e `npm audit --omit=dev --audit-level=high`; senza rete o senza pip-audit il controllo si salta, non fallisce; le vulnerabilità accettate in `.claude/fmc.json` (`auditIgnore`) con il motivo in `PROGETTO.md`. X15: fmc-check fa girare insieme backend, frontend e controlli del progetto, con il resoconto nello stesso ordine; `--serial` per il giro in fila, `--no-audit` per saltare gli audit.

- B03, Q07: la tabella dei permessi passa da `PROGETTO.md` a `docs/permessi.md` (modello in `templates/docs/`), letto quando si tocca un endpoint: `PROGETTO.md`, caricato in ogni sessione, resta corto.

- AU06: solo un superuser concede o toglie `is_staff`. D07: le date dal database sono in UTC, `timezone.localtime()` prima di anno, mese, giorno e formattazione; check-rules lo segnala come avviso (`xxx_at.year`, `.strftime()`...).

- AU02: tentativi della doppia chiave limitati anche per utente, con riga nel log ed email al superamento; email di avviso all'utente a ogni cambio dei suoi metodi; avviso all'avvio per i metodi spenti (`fmc_auth.W002`). D37: porta SMTP limitata alle porte di posta ed errori di invio generici verso lo staff.

- Q26: chiusura della standardizzazione. Dopo il rilascio che la porta in produzione, `/fmc:rilascio` toglie tutto ciò che serviva solo al processo (piano, catena delle verifiche, deroghe a tempo scadute, commenti con numeri di fase, documenti di lavoro, rami `std/*` con conferma) e lascia una riga in `HANDOFF.md` e un riassunto in `docs/HISTORY.md`. G08: niente numeri di fase o nomi di rami nei commenti.

- C01, C03, C04, C07, C08, U01, U08-U10, F13: PrimeNG tolto (licenza commerciale dalla v22 e dai temi `@primeuix/themes` 3.x). Una sola libreria di componenti, DaisyUI, con Angular CDK dentro `@fmc/ui` per il comportamento e Chart.js sotto `fmc-chart`.
- C09 (nuova): solo dipendenze con licenza permissiva; le altre solo con una deroga in `PROGETTO.md`.
- S02, S05: i componenti DaisyUI si cambiano con `@utility <componente>` (Tailwind 4 mette i componenti dei plugin nel livello `utilities`) e tengono il loro nome, senza prefisso `fmc-`.
- U05: anche «Annulla» chiede conferma se ci sono modifiche non salvate; la logica si prova con test che non dipendono dal DOM.
- Correzione X11 (`release.yml`): il token della CI non può creare un tag su un commit che modifica `.github/workflows/` (HTTP 403). Alla prima esecuzione, dopo la 0.10.0, il workflow si era fermato alla v0.4.0. Ora non si ferma: crea le altre release e, per quelle che non può creare, scrive nel riepilogo dell'esecuzione i comandi `gh release create` da lanciare sul PC.
- Q08: nuovo «modo autonomo della fila», su richiesta esplicita. Claude porta avanti tutti i rami rimasti: domande tutte all'inizio, ogni ramo chiuso da solo con gli stessi passi di `/fmc:verifica`, domande nuove decise con la proposta più prudente e segnate da rivedere, fermate solo per errori gravi, migrazioni distruttive e azioni che i controlli fanno confermare. Mai il rilascio. Riepilogo unico alla fine.
- U05: una finestra con un form non si chiude con il clic fuori e, con `Esc` o la X, chiede conferma se ci sono modifiche non salvate; il clic fuori chiude solo conferme, dettagli e log. In fmcinfo un clic accidentale fuori dalla finestra di un preventivo faceva perdere le righe non salvate.

## 0.10.0 (2026-12-08)
- Nuovo blocco in H10: nei progetti standardizzati i file di codice in `django/` e `angular/src/` non si scrivono dalla shell (redirezioni, heredoc, `tee`, `sed -i`, script Python o Node che scrivono file): si usano Write ed Edit, gli unici che fanno partire il formattatore dopo la modifica (H01, H02) e lasciano gli a capo LF. In fmcinfo era successo tre volte, e da lì erano venuti anche i CRLF. File fuori da quelle cartelle e file temporanei restano liberi. Con test.
- Q07 e H04: la soglia di `PROGETTO.md` passa da 15 a 20 KB. In un gestionale la tabella dei permessi (B03) è lunga ed è giusto che stia lì: in fmcinfo, a 19 KB e senza niente da togliere, il plugin avvisava a ogni apertura.
- Correzione H10 (G06): bloccate le ricerche ricorsive che leggono il `.env` senza nominarlo: `grep -r`/`-R`/`--recursive`, `rg` con `--hidden`, `--no-ignore` o `-u`, e `find` che passa i file a `grep`, `cat` e simili, quando la cartella cercata contiene un `.env` vero. Passano se escludono il `.env` (`--exclude='.env*'`, `-g '!.env*'`, `! -name '.env*'`), se la cartella non ne contiene, e `rg` normale e `git grep`, che lo saltano da soli. In fmcinfo `grep -rn ... .` aveva stampato righe del `.env`, perché il nome compariva solo in un filtro `grep -v`. Con test sul comando vero.
- AU02: il segreto del codice da app sta in un modello con campo cifrato (D38) e i codici di riserva solo come hash; di django-otp si usa solo il calcolo del codice. La regola chiedeva i plugin `otp_totp` e `otp_static`, che salvano segreti e codici in chiaro, contro D38 (conflitto trovato dalla fase 15 di fmcinfo).
- K08: la 1.0 dei pacchetti arriva dopo la standardizzazione di bartolomeo, che li installa e porta dentro le sue parti migliori (con `developsPackages` anche lì); fino ad allora versioni 0.x. Decisione di Filippo del 04/12/2026.
- D08 e Q02: HSTS preload spento di default in tutti i progetti, con `security.W021` silenziato in `prod.py` senza bisogno di deroga; il modello di `.env.example` passa a `SECURE_HSTS_PRELOAD=False`. Chiunque può iscrivere alla lista dei browser un dominio che manda `preload`, e con `includeSubDomains` vale anche per i sottodomini dei clienti. Emerso dalla fase 20 di fmcinfo.
- Nuovo modello di test `templates/tests/test_permission_classes.py` (D14): controlla da soli `PublicReadOnly`, `IsClient` e `IsStaff`, senza database. In fmcinfo la prova Q12 della fase 17 ha mostrato che togliendo `PublicReadOnly` nessun test falliva, perché le viste pubbliche rispondono comunque 405; il primo metodo di scrittura aggiunto a una vista pubblica sarebbe rimasto aperto. Provato su un progetto minimo: verde, e con `PublicReadOnly` rotto fallisce. La CI controlla i modelli di test con `common`, `config` e `apps` come pacchetti del progetto, come nei progetti.
- L12: tutte le richieste rifiutate di utenti anonimi (401, 403, 404, 429) vanno solo sulla console; nel log solo i rifiuti di utenti autenticati. Prima erano esentati solo 404 e 429, e in fmcinfo ogni bot che provava un endpoint di gestione scriveva una riga (segnalato dalla revisione della fase 14). Sistemata anche la nota, che spezzava la tabella dei codici riservati.
- Tag e release del plugin (X11): `.github/workflows/release.yml` gira a ogni unione su `main`, rilancia i test su Linux e Windows e, se sono verdi, crea il tag `vX.Y.Z` e la release su GitHub con le note dal changelog. Al primo giro crea anche quelli delle versioni già pubblicate (dalla 0.1.0 alla 0.9.1, sul primo commit di `main` di ciascuna; 0.5.0 e 0.7.4 non sono mai uscite da sole). Una release già pubblicata non si sostituisce.
- CI del plugin: action fissate allo SHA alle versioni nuove (checkout v7.0.1, setup-node v7.2.0, setup-python v7.1.0), come chiede Q02; prima erano `@v4`/`@v5`, su Node 20.
- K05 e nuovo blocco H12: Claude modifica i repository `fmc-django` e `fmc-ui` solo dai progetti con `"developsPackages": true` in `.claude/fmc.json` (oggi fmcinfo) o aperto nel pacchetto stesso. Negli altri progetti il guard blocca Write ed Edit, i comandi git che li cambiano e le scritture da shell; leggerli resta permesso. I pacchetti si riconoscono dal nome in `pyproject.toml` e `package.json`, non dal nome della cartella. Con test.
- Correzione H09 (Q24, Q26): il blocco di `main` vale solo per il repository del progetto. Un push al `main` di un altro repository (`git -C ../fmc-django push`, `cd ../fmc-ui && git push`) chiede solo la conferma di sempre. In fmcinfo bloccava il primo push dei pacchetti perché leggeva il piano di standardizzazione del sito. Con test.
- Modelli dei pacchetti: licenza a diritti riservati (`LICENSE` anche nel `.tgz`), classificatore `Private :: Do Not Upload` contro la pubblicazione su PyPI, e `release.yml` che si ferma se la release esiste già (K04). Riportati dalla fase 14a di fmcinfo; corretto anche il commento che parlava ancora di `--hash`.
- K08: i repository `fmc-django` e `fmc-ui` si creano dai modelli `templates/packages/` del plugin, non da zero (in fmcinfo la fase 14a li stava riscrivendo, con le action ancora su Node 20).
- L01: con il pacchetto, segnale `audit_event` e receiver stanno in `fmc_django.system.log`; i codici propri del progetto (04-89) stanno in un file unico `common/log_codes.py`, prima e dopo il pacchetto (segnalato dalla fase 14 di fmcinfo).
- Il `CLAUDE.md` dei progetti non scrive più il numero di versione delle regole (invecchiava a ogni aggiornamento: fmcinfo diceva ancora 0.7.3) ma rimanda a `.claude/standards/VERSION`; `sync-standards --apply` sostituisce il numero vecchio nei progetti esistenti.
- Correzione H01/H05: la fine risposta e il formattatore dopo ogni file non toccano più le migrazioni (D29) e rispettano le esclusioni di `ruff.toml` (`--force-exclude`). Ruff ignora le esclusioni per i file scritti sulla riga di comando: in fmcinfo, dopo lo spostamento di `core` con `git mv`, le migrazioni committate 0001-0005 risultavano cambiate e venivano riformattate.
- P11: togliere `null` a una colonna si fa in due rilasci (prima il default con `null` ammesso, poi `NOT NULL`), come un campo nuovo obbligatorio o un campo tolto; una migrazione si annulla solo con l'immagine che la contiene, quindi un ritorno indietro che richiede `migrate` si lancia con l'immagine nuova prima del cambio. Emerso in fmcinfo con DJ001 sui campi di `Company`.
- Nuova G13: con l'utente si parla in italiano, anche dopo una compattazione della sessione (in fmcinfo, dopo una compattazione, la sessione rispondeva in inglese).
- Q07: le operazioni a mano per il prossimo rilascio (server, `.env`, dati) stanno in `docs/prossimo-rilascio.md`, non in `HANDOFF.md` né nello storico. In fmcinfo la pulizia le aveva spostate in `docs/HISTORY.md`, dove nessuno le avrebbe più lette; rimesse in `HANDOFF.md`, lo portavano sopra la soglia di 4 KB. Le legge `fmc:release-checker` (nel rapporto, sotto «Da fare sul server») e `/fmc:rilascio` le fa confermare una per una e, dopo il rilascio, porta quelle fatte nello storico.
- `/fmc:nuovo-sito` chiede all'utente dove salvare il progetto (nome della cartella o percorso), proponendo `website_<nome>` accanto alla cartella corrente; prima il percorso era fisso su una cartella Windows. Si ferma se la cartella esiste già con altri file.
- README e guida: installazione con Claude Code da riga di comando, PATH e comandi `claude plugin ...` al posto di `/plugin`, sempre con Windows e Linux separati (anche `gh`, il percorso di `settings.json` e i comandi dati da `/fmc:aggiorna-standard`). In `.claude/CLAUDE.md`: le istruzioni per l'utente valgono sempre per tutti e due i sistemi.

## 0.9.1 (2026-12-02)
- `/fmc:aggiorna-standard` aggiorna il plugin da solo quando ne esce una versione nuova (`claude plugin marketplace update` e `claude plugin update`), poi chiede di riaprire Claude Code. Prima diceva di lanciare `/plugin marketplace update`, che nell'app desktop apre solo le impostazioni e non aggiorna niente. Se manca Claude Code da riga di comando, dà il comando per installarlo.
- Guida: Claude Code da riga di comando fra le cose da preparare sul PC (l'app desktop non mette `claude` nel terminale; le due versioni condividono `~/.claude`), comandi `claude plugin ...` al posto di `/plugin`, e come aggiornare il plugin a mano. Se l'installazione non aggiunge `.local\bin` al PATH (successo sul PC di fmcinfo), il comando per aggiungerlo.

## 0.9.0 (2026-12-02)
- `/fmc:aggiorna-standard` sa da dove ripartire.
  - Con una versione nuova del plugin l'aggiornamento riparte dal primo passo; con un pacchetto condiviso nuovo fa solo il passo dei pacchetti.
  - Con la stessa versione e un aggiornamento a metà in `HANDOFF.md`, riprende dal passo interrotto (la riga di avanzamento si aggiorna dopo ogni passo).
  - Con le regole già aggiornate e la standardizzazione in corso, riprende dalla fase del piano in cui era rimasta, sul ramo in corso della fila (Q26). Prima diceva «già aggiornato» e si fermava.
  - A standardizzazione completata e senza versioni nuove non fa niente. Se una versione nuova porta differenze da correggere, riapre il piano (`Stato: in corso`) con `fmc/aggiorna-standard` come primo ramo della fila.
- **Standardizzazione a rami in fila (nuova Q26).** Finché `docs/standardizzazione.md` dice `Stato: in corso`, niente arriva su `main`.
  - Le fasi si fanno in rami per area, ognuno partito dal precedente (`std/1-aggiorna-standard`, `std/2-django`, `std/3-angular`...).
  - Ogni ramo si chiude con `fmc-check`, la verifica dei soli suoi commit, la pulizia dei documenti, la CI e il push.
  - Il rilascio si fa dall'ultimo ramo, senza rifare la revisione completa.
  - Le correzioni urgenti di sicurezza passano da un ramo `hotfix/`.
  - Il guard blocca `main` finché la standardizzazione è in corso (eccetto `hotfix/`); `/fmc:standardizza`, `/fmc:task`, `/fmc:verifica` e `/fmc:rilascio` seguono lo schema.
- Nuova I08: in sviluppo iubenda, reCAPTCHA e Analytics sono spenti ma non bloccano niente. Mappe e video si vedono subito, i form si inviano senza token, i tracker non fanno niente. Prima, senza iubenda, la mappa di fmcinfo restava sempre nascosta.
- Log e Impostazioni sempre in `system` (Q25): nel pacchetto `fmc_django.system.log` (con codici e `log_event`), `fmc_django.system.settings`, `fmc_django.system.health`; `common` resta il codice di base senza tabelle né pagine. Prima del pacchetto non cambia niente.
- **Pulizia dei documenti dopo il rilascio (Q07).** `HANDOFF.md`, `PROGETTO.md` e `docs/standardizzazione.md` si rileggono a ogni lavoro; in fmcinfo `docs/standardizzazione.md` era arrivato a 50 KB (circa 14.000 token a ogni verifica). Ora `/fmc:rilascio` finisce spostando lo storico in `docs/HISTORY.md`: in `docs/standardizzazione.md` resta solo quello che manca, i documenti di lavoro come `docs/problemi-regole.md` si tolgono quando i problemi sono corretti, cartelle vuote e file non usati si elencano all'utente. Il controllo di apertura della sessione (H04) avvisa quando i tre file superano 4, 15 e 20 KB.
- P14: nota su `$uri` nei log di nginx (mostra il file servito, non la pagina chiesta) e come loggare il percorso chiesto senza query quando i token sono tutti nel frammento (AU05). Emerso dalla fase prima del rilascio di fmcinfo.
- Pubblicazione: si pubblica a versioni medie; una correzione da sola solo se strettamente necessaria (`.claude/CLAUDE.md`).
- **Programmi al posto di lavoro ripetitivo di Claude** (meno token, più veloce, stesso risultato ogni volta). Ognuno ha i suoi test.
  - `scripts/fmc-check.mjs` (X04): tutti i controlli del progetto (ruff, formattazione, migrazioni, test Django, lint, Prettier, test Angular, build, check-rules), una riga per controllo e solo le righe essenziali degli errori. Prende il posto di `fmc:tester` quando bisogna solo far girare i controlli: lo usano `/fmc:task`, `/fmc:verifica`, `/fmc:aggiorna-standard`, `/fmc:importa-stile` e `/fmc:nuovo-sito`. Il tester resta per scrivere i test che mancano.
  - `scripts/release-facts.mjs` (X05): i fatti del rilascio (commit, migrazioni distruttive e irreversibili, chiavi di `.env.example`, dipendenze, file di build, servizi, CI). `fmc:release-checker` parte da lì e giudica solo i casi segnalati.
  - `scripts/diff-areas.mjs` (X06): i file cambiati divisi nelle sette aree di `/fmc:verifica`.
  - `scripts/sync-standards.mjs` (X07): confronto e copia delle regole per `/fmc:aggiorna-standard`, comprese le regole di `.claude/settings.json`.
- Scheda Strumenti del foglio: censiti tutti i comandi, gli agenti, i controlli automatici e gli script del plugin. Corrette le righe H01-H05 e S01, che avevano descrizioni scambiate; aggiunte H10 (controllo dei comandi), H11 (contatore degli agenti) e X04-X10.
- **`main` riceve solo lavoro verificato (nuova Q24).** Prima un'unione su `main` (o «unisci su main» detto a `/fmc:task`) non controllava niente, e `/fmc:rilascio` lanciava le verifiche solo dopo l'unione.
  - Il guard blocca push, `git merge` e `gh pr merge` verso `main` se in `HANDOFF.md` manca la riga `Ultima verifica:`, se dice `DA CORREGGERE` o se il contenuto è cambiato dopo la verifica (`HANDOFF.md` escluso). Vale solo nei progetti sotto le regole.
  - `/fmc:rilascio` parte dal ramo: lancia `/fmc:verifica rilascio` e `fmc:release-checker`, unisce su `main` solo dopo la tua approvazione e aspetta la CI verde prima del tag.
  - `/fmc:verifica` scrive la riga in una forma fissa, con il commit completo e solo su modifiche committate.
- Guida: GitHub CLI (`gh`) fra le cose da preparare sul PC, con installazione e accesso. Serve per la CI e per il rilascio; mancava sul PC di fmcinfo.
- `/fmc:aggiorna-standard`: un errore di check-rules da correggere nella fase subito dopo non blocca più l'aggiornamento. Si committa senza push, `HANDOFF.md` lo segna, e aggiornamento e correzione si pubblicano insieme (in fmcinfo l'aggiornamento alla 0.8.0 era rimasto senza commit per l'errore G02).

## 0.8.0 (2026-12-02)
Pacchetti condivisi, utente personalizzato, campi del form e pagina di esempio.
- **Pacchetti condivisi** (domande Q21-Q23 chiuse): `docs/PACCHETTI.md` dice come sono fatti `fmc-django` e `@fmc/ui`; scheda **Pacchetti UI** del foglio con le 48 parti di `@fmc/ui`.
  - K04: si installano dai file allegati alle release di GitHub, a versione fissata; `requirements.txt` senza `--hash`, perché una sola riga con l'hash obbliga pip a volerlo su tutte le dipendenze (provato).
  - Nuova K09: progetti su versioni diverse di Angular e Django. `@fmc/ui` si costruisce con la versione di Angular più vecchia in uso e vale fino a 2 versioni più avanti; la CI prova ogni versione.
  - L01: con il pacchetto l'app del log è `fmc_django.log`, etichetta `fmc_log`; i log già scritti si copiano una volta.
  - Modelli dei due repository in `templates/packages/`, con CI e rilascio: provati con Python 3.13 e con app Angular 21 e 22.
- Nuova AU08: ogni progetto ha `account.CustomUser` fin dalla prima migrazione, costruito su una base di `fmc-django` (login con email o alias). `/fmc:nuovo-sito` chiede il tipo di login e i campi in più.
- Nuova C08: dashboard e grafici con PrimeNG, attraverso `fmc-chart` e `fmc-stat-card` del pacchetto; ng2-charts non si usa più.
- Nuova S10: un componente e uno stile per ogni tipo di campo, con l'aspetto dai token `--brand-field-*` scelti all'installazione; niente form preconfezionati.
- Nuove S11 e A19, e strumento X03: `npm start` rigenera in `design/preview/` le pagine HTML statiche di esempio dei componenti, da aprire come file.

## 0.7.4 (2026-12-02)
- **`/fmc:verifica` separa i problemi pianificati.** Su fmcinfo la verifica ha dato 16 problemi gravi, quasi tutti regole nuove della 0.7.3 già messe in programma nel piano di standardizzazione. Nuova G11: una differenza con la sua fase in `docs/standardizzazione.md` è pianificata, vale come deroga temporanea e la verifica la mette in una sezione a parte, senza contarla nell'esito. Accanto a ogni problema la verifica scrive anche se c'era già sul riferimento o se è nuovo.
- **`/fmc:verifica` costa meno sui rami grandi.** Scrive in `HANDOFF.md` la riga `Ultima verifica:` e, la volta dopo, propone di far rivedere ai revisori solo i commit nuovi. Con più di 150 file avvisa prima di lanciare i revisori (su fmcinfo 7 revisori su 573 file avevano raggiunto il limite di utilizzo).
- **check-rules controlla gli script delle traduzioni (G02):** `makemessages` senza `--no-location` o `--no-obsolete` è un errore; uno script solo per Windows o solo per Linux è un avviso. Nei progetti che non lo rispettano ancora, `/fmc:aggiorna-standard` lo segnala prima della CI.
- **shell-guard**: il messaggio di un commit o di un tag può nominare il `.env` (`-m "..."` o testo passato con `-F -`). Prima il commit veniva bloccato anche se il file non c'entrava. Restano bloccati i comandi che toccano davvero il file, compresi gli script passati a python o node.
- Chiarimenti nati dalle domande di fmcinfo, senza cambiare le regole:
  - E05: il default nel codice è spento anche per reCAPTCHA, che in produzione si accende dal `.env`; le email che servono a usare il sito non hanno interruttore, notifiche e riepiloghi sì;
  - D29: una migrazione di dati già committata che importa codice resta com'è finché funziona;
  - AU07: prima del vincolo si cercano e si risolvono i doppioni di email in produzione;
  - P15: è ammessa una `Referrer-Policy` più restrittiva.
- `/fmc:aggiorna-standard` controlla prima di tutto l'ultima versione pubblicata su GitHub (nuovo `scripts/plugin-version.mjs`). Prima confrontava le regole del progetto con il plugin installato sul PC: se il plugin non era aggiornato, diceva «già aggiornato» anche con una versione nuova su `main`. Ora, se il plugin è vecchio, si ferma e chiede di aggiornarlo e riaprire Claude Code; se GitHub non risponde, chiede se proseguire.

## 0.7.3 (2026-12-01)
Correzioni dalla verifica di fmcinfo con `/fmc:verifica main`. Solo ciò che vale per tutti i progetti.
- **Lettura del `.env` bloccata anche per Read e Grep.** Un revisore aveva letto righe del `.env` con una ricerca Grep `**/*.env*`: i controlli coprivano solo la shell e le scritture. Nuovo `scripts/read-guard.mjs` (H08) e modello `templates/claude-settings.json` con le regole `permissions.deny` di Claude Code, aggiunte da `/fmc:standardizza`, `/fmc:nuovo-sito` e `/fmc:aggiorna-standard`.
- **Agenti di sola lettura**: i flag git si giudicano per sottocomando. `git diff -M` (trova le rinomine) era bloccato come `git branch -M`; ora passa. Bloccati invece `git branch <nome>`, `git tag <nome>`, `git remote add`, `git config chiave valore` e `--output=`, che prima passavano.
- `audit-log.md`, L10: password, hash, token, chiavi e campi cifrati esclusi sempre dal log, anche se il modello non li elenca, con un test.
- `auth.md`: nuove AU06 (chi non è superuser non tocca i superuser; nessuno disattiva sé stesso) e AU07 (email unica senza distinguere maiuscole); limite di tentativi su cambio password e reset per email.
- `django.md`: D22 (scope `THROTTLE_PASSWORD_CHANGE`, `THROTTLE_PASSWORD_RESET_IP`, `THROTTLE_PASSWORD_RESET_EMAIL`), D24 (renderer deciso da `prod.py`/`dev.py`, mai da `DEBUG`), D26 (oggetto delle email senza a capo), D29 (migrazioni di dati solo con `apps.get_model()`), nuove D39 (scritture su più tabelle in `transaction.atomic`, con test) e D40 (numeri progressivi senza doppioni).
- `config.md`, E05: le chiavi di una funzione sono obbligatorie solo se è accesa.
- `integrations.md`: I03 (alla prova del consenso solo nome, email e caselle) e I04 (tracker solo sul sito pubblico, mai in area riservata, gestionale e pagine dell'account).
- `production.md`: P06 (il rilascio parte solo se il commit del tag è su `main`) e nuova P15 (header di sicurezza nel file nginx del sito, CSP compresa).
- `quality.md`, Q02: CI con `permissions: contents: read`, action fissate allo SHA, `check --deploy` sui settings di produzione; build Angular che fallisce se manca una traduzione.
- `angular.md`, nuova A18: una richiesta nuova annulla la precedente. `ui.md`, U05: il focus entra nella finestra e resta dentro.

## 0.7.2 (2026-12-01)
- `workflow.md`, nuova Q14: i fermi dell'utente ("aspetta", "non inviare", "non unire su main") si scrivono subito nella sezione In attesa di `HANDOFF.md`. `/fmc:task`, `/fmc:commit` e `/fmc:rilascio` la leggono prima di ogni push, unione o rilascio. Motivo: in fmcinfo un "aspetta" dato in una conversazione non era noto alla successiva, e i commit sono stati inviati.
- `audit-log.md`, L10: si oscurano anche i dati derivati, cioè i campi che contengono un dato oscurato in altra forma (link della mappa con le coordinate, URL con l'indirizzo).
- Modello `HANDOFF.md`: sezione In attesa.
- `shared-code.md`, K08 (decisione del 01/12/2026): i pacchetti `fmc-django` e `@fmc/ui` nascono all'inizio della fase 14 di fmcinfo. Il codice comune delle fasi 14-16 (log, autenticazione, Impostazioni) si scrive direttamente nei pacchetti; in sviluppo si usano dalla cartella locale.
- `/fmc:verifica <ramo>` (es. `main`): controlla tutto ciò che è cambiato da quel ramo, da usare prima di un'unione su `main`.

## 0.7.1 (2026-12-01)
Correzioni trovate da `/fmc:aggiorna-standard` su fmcinfo.
- Nuovo `rules/VERSION`, uguale alla versione del plugin (lo verifica un test). Le skill lo **copiano** in `.claude/standards/` come le regole. Prima chiedevano di scriverlo a mano, ma il controllo dei comandi lo bloccava giustamente.
- `shell-guard`: la copia dal plugin si riconosce con il percorso scritto in qualunque forma (`C:/Users/...`, `C:\\Users\\...`, `/c/Users/...` di Git Bash, maiuscole o minuscole su Windows). Prima `/c/Users/...` veniva respinto.

## 0.7.0 (2026-12-01)
Correzioni dal rapporto della sessione che ha fatto le fasi 3-11 di fmcinfo: solo quello che vale per tutti i progetti.

**Controllo dei comandi** (`shell-guard`)
- Gli agenti di sola lettura possono usare `git -C <cartella>` e i comandi annidati che leggono (`git diff $(git merge-base main HEAD)`). Prima venivano bloccati, e il revisore rivedeva i file senza sapere cosa era cambiato.
- Bloccati `xargs git add`, `git add $(...)` e `git commit -a`/`--all`, che aggiravano il divieto di `git add -A`.
- `.claude/standards/` si controlla comando per comando:
  - ammessi la lettura e la copia dal plugin;
  - il percorso del plugin citato altrove nella riga non sblocca più una scrittura;
  - leggere la cartella insieme ad altro non viene più bloccato.
- Segreti riconosciuti anche senza virgolette (`SECRET_KEY=...` in file `.env`, shell, `ENV` dei Dockerfile). I valori evidentemente finti (`ci-not-a-real-secret`, `password_db`) non vengono segnalati. Nessun falso allarme su fmcinfo e bartolomeo.

**Hook e modelli**
- A ogni modifica Angular solo correzione automatica ed errori di sintassi; il lint completo dei file cambiati a fine risposta, come per Python. Prima venivano segnalati gli import non ancora usati a metà lavoro.
- `docker-entrypoint.sh`: log di accesso di gunicorn senza query string e senza referer, perché il token del reset finiva nei log (trovato da fmcinfo). Nuova regola P14, che vale anche per nginx.
- Nuovo modello `templates/django/ruff.toml` (D35): i test delle regole lo rispettano, e la CI del plugin li controlla con la stessa versione di ruff dei progetti.
- `fmc:auditor` consegna sempre il rapporto completo, mai solo un riassunto.
- `/fmc:aggiorna-standard` ricorda di riavviare Claude Code dopo l'aggiornamento.

**Regole chiarite**
- Q08/Q09: piano e domande aperte si approvano prima della fase 1 **anche in modo autonomo**. Le domande le chiude l'utente, e una domanda nuova a metà lavoro ferma il lavoro.
- Q10: un'asserzione resa falsa da una scelta approvata si aggiorna e si elenca. È vietato adattare il codice a un test vecchio o indebolire un test.
- Q12: per permessi e protezioni la prova del test si fa con `mock.patch`, senza modificare il file.
- Q03: i file si aggiungono uno per uno, mai con un elenco prodotto da un altro comando.
- D19: ogni lista dell'API ha un ordinamento totale che finisce con `pk`.
- I test non leggono il `.env`.
- Migrazioni irreversibili: il release-checker le segnala come bloccanti finché l'utente non conferma il backup.
- `/fmc:task`:
  - ogni fase con codice passa dal revisore, a cui si passa il comando esatto del diff;
  - non si modificano file mentre tester e revisore lavorano;
  - la sessione principale controlla con `git diff` quello che gli agenti dicono dei test.
- Il revisore controlla anche i dati personali nei log, l'ordinamento delle liste, i test che leggono il `.env` e i token nei log.

**Decisioni del 01/12/2026** (risposte Q18-Q20)
- `ui.md`, U12/U13: dati aziendali con doppia fonte. Il backend genera un JSON e il prerender li scrive nell'HTML statico (footer, note legali, JSON-LD); l'API li aggiorna a runtime. La P.IVA è sempre presente, anche se l'API non risponde.
- `audit-log.md`, L01: `log_event()` invia il segnale `audit_event`, e l'app dei log salva la riga nella stessa transazione. `common` non importa più il modello dei log (D02).
- `auth.md`, nuova AU05: token di reset, verifica e attivazione nel frammento dell'URL (`#uid=…&token=…`). Non arriva mai al server, quindi non finisce né nei log né nel referer.

Test degli hook: 43.

## 0.6.2 (2026-12-01)
- `general.md`, G02: `makemessages` sempre con `--no-location --no-obsolete`, così i `.po` cambiano solo quando cambia un testo e non quando si rigenerano da Windows o da Linux (in fmcinfo: 348 righe di rumore per file per un solo messaggio). Script per Windows e per Linux con le stesse opzioni; contesto dei testi ambigui con `pgettext`.
- `shell-guard` (H06): `update-site.sh` chiede conferma solo quando viene eseguito (`./update-site.sh`, `bash`, `sh`, `sudo`, oppure via `ssh`), non quando si cerca, si elenca o si legge (`find -name update-site.sh`, `cat`, `grep`). Era un falso allarme durante la fase 11 di fmcinfo.
- `workflow.md`, Q08: in modo autonomo ogni commit di fase aggiorna anche `HANDOFF.md` (fase fatta, prossima fase, decisioni prese), così una sessione interrotta riparte da lì. `/fmc:task` riconosce una ripresa (lavoro in corso in `HANDOFF.md` o modifiche non committate) e ricontrolla la fase lasciata a metà prima di proseguire.
- `/fmc:aggiorna-standard`: prima lancia check-rules su tutto il progetto. Poi chiede, regola per regola, se correggere ora o mettere in `skipRules` fino alla fase che sistema quella regola. Il passo nella CI si aggiunge solo quando il controllo è verde. Prima aggiungeva il passo nella CI e proponeva le eccezioni solo dopo, quindi in fmcinfo la CI sarebbe diventata rossa (476 colori e 1 CDN).
- `/fmc:standardizza`: stesso ordine per il controllo veloce.

## 0.6.1 (2026-12-01)
Correzioni trovate da `/fmc:aggiorna-standard` su fmcinfo.
- `test_translations.py`: non controlla più i `.po` della lingua sorgente (inglese, G02), dove `msgstr` vuoto è normale perché Django mostra la `msgid`. Su fmcinfo dava 304 falsi errori.
- `test_permissions.py`: accetta anche `get_permissions()`, cioè il permesso che dipende dall'azione (lettura ai clienti, scrittura allo staff), e ignora le viste di DRF come la radice di `DefaultRouter`. Prima dava 5 falsi errori.
- `/fmc:aggiorna-standard` e `/fmc:standardizza` lanciano i test delle regole prima di copiarli:
  - si copiano solo i verdi;
  - un test rosso per violazioni vere diventa un punto del piano, da aggiungere nel commit che le corregge;
  - un test rosso senza violazioni vere è un difetto del modello e si segnala.

## 0.6.0 (2026-12-01)
- **Controllo veloce delle regole** (`scripts/check-rules.mjs`, X02). Controlla senza intelligenza artificiale, in pochi secondi:
  - nomi italiani nel codice Python e TypeScript;
  - colori scritti a mano e classi custom senza `fmc-`;
  - `fields = "__all__"`, `os.environ` fuori dai settings;
  - import con `../`, `any`, pulsanti senza `type`;
  - script e librerie da CDN in `index.html`, token nel browser;
  - `print`/`console.log` dimenticati.

  Ogni problema ha file:riga e codice della regola. Parte a fine risposta sui file cambiati (blocca solo gli errori), nella CI con `--all` e prima del rilascio con `--since`. Eccezioni in `.claude/fmc.json` (`allowWords`, `ignore`, `skipRules`). Provato su tutto fmcinfo: 397 file in meno di un secondo, nessun falso positivo, solo le violazioni già note (colori e prefissi da sistemare nella fase grafica, Bootstrap Icons da CDN).
- **`/fmc:verifica` per aree** (C10): dopo check-rules e test lancia in parallelo un revisore per ogni area toccata (modelli, API, log/email/integrazioni, componenti, stili, testi, configurazione), con le sole regole dell'area. Con `rilascio` controlla tutto dall'ultimo rilascio.
- **Blocco del rilascio** (H07): `/fmc:rilascio` lancia `/fmc:verifica rilascio` insieme al release-checker e si ferma se trova errori o problemi gravi.
- `/fmc:standardizza`, `/fmc:nuovo-sito` e `/fmc:aggiorna-standard` copiano `check-rules.mjs` in `.claude/standards/` e aggiungono il passo alla CI. `quality.md`: nuova Q13.
- Test degli hook: 37 (check-rules e blocco a fine risposta).
- `django.md`, D22: il login ha due limiti insieme, per indirizzo IP (`THROTTLE_LOGIN_IP`, 5 al minuto) e per nome utente (`THROTTLE_LOGIN_USER`, 10 all'ora, contro gli attacchi da molti indirizzi); la risposta non rivela se l'account esiste. Idea presa da bartolomeo.
- `config.md`, E04: in `.env.example` ogni chiave ha sopra il suo commento (cosa fa, default, valori di sviluppo e produzione, valori ammessi); il modello `templates/django/.env.example` è riscritto così.
- Nuovo modello di test `templates/tests/test_env_example.py`. Fallisce in tre casi:
  - una chiave è senza commento;
  - una variabile letta in `config/settings/` manca dal file;
  - una chiave del file non la legge nessuno (né i settings né `docker-entrypoint.sh`).
- `auth.md`, doppia chiave (risposta Q17):
  - codice da app (TOTP) e passkey (WebAuthn), tutti e due predisposti e accendibili con `MFA_TOTP_ACT` e `MFA_PASSKEY_ACT`;
  - per superuser, staff e utenti il `.env` dice se è obbligatoria (`MFA_REQUIRED_*`) e quali metodi sono ammessi (`MFA_METHODS_*`: `totp`, `passkey` o tutti e due, a scelta dell'utente);
  - un utente può registrare tutti e due i metodi e più passkey;
  - recupero con codici di riserva, seconda passkey o sblocco dello staff.
- `django.md`, nuove D37 e D38 (risposta Q15):
  - **mail sistemistica** nel `.env`, che funziona sempre;
  - **posta dell'applicazione** impostabile dal gestionale, con mittente in copia e simulazione dell'invio;
  - app standard **Impostazioni** (`apps/system/settings/`, riga singola);
  - **segreti nel database cifrati** (`EncryptedTextField`, chiave `SETTINGS_ENCRYPTION_KEY` con rotazione), solo in scrittura nell'API, mai nel log.
- `config.md`, nuova E06: ogni sito, nuovo o standardizzato, ha tutte le funzioni standard predisposte, spente dal loro interruttore finché non servono.
- Variabili dei servizi chiamate per integrazione (`GEOCODER_*`), non per fornitore.
- Nuovo modello di test `templates/tests/test_secret_fields.py`: fallisce se un serializer espone in lettura un campo cifrato.
- Modello `.env.example`: mail sistemistica, `SETTINGS_ENCRYPTION_KEY`, blocco della doppia chiave.
- `django.md`, D08 (risposta Q16): i settings si scelgono con `DJANGO_SETTINGS_MODULE` (`manage.py` → dev, `wsgi`/`asgi` → prod), mai dal valore di `DEBUG`.
- `production.md`, nuova P13: il server dell'applicazione si sceglie nel `.env` con `APP_SERVER` (`gunicorn` per WSGI, `daphne` per ASGI/Channels). P02: l'immagine non ha `CMD` e il compose non ha `command:`; avvia tutto `docker-entrypoint.sh`, che fa migrate, `createcachetable`, `collectstatic` e `clearsessions` e poi avvia il server. Modello in `templates/django/docker-entrypoint.sh`.
- `config.md`:
  - E04: struttura fissa del `.env.example`, a blocchi per area, con un commento per ogni chiave; modello `templates/django/.env.example` ricavato da fmcinfo;
  - E05: tutto si regola dal `.env` con un riavvio, ogni funzione spegnibile ha un interruttore `<NOME>_ACT`;
  - E03: il codice usa solo `settings.<NOME>`.
- `/fmc:standardizza` confronta `.env.example` ed entrypoint con i modelli; `/fmc:nuovo-sito` parte dai modelli.
- `production.md`, nuova P12: i servizi aggiuntivi di un sito (es. Photon in bartolomeo) si dichiarano nella tabella Servizi di `PROGETTO.md` e si installano con gli script in `deploy/services/<servizio>/` (`compose.yml`, `install.sh`, `README.md`). Il codice usa il servizio solo da `common/integrations/` con l'indirizzo dal `.env`, e il sito funziona anche senza. Quando un secondo sito lo usa, diventa un'istanza condivisa sul server e gli script passano in fmc-standards.
- Modello di `PROGETTO.md`: tabella Servizi, con la colonna **Stato in produzione** (`da installare`, `installato <versione> il <data>`, `da togliere`).
- Un servizio aggiunto, cambiato o tolto durante il lavoro normale aggiorna nello stesso commit la tabella e gli script; lo fanno l'agente `backend` e `/fmc:task`, lo controlla il `reviewer`.
- `fmc:release-checker` confronta versione dichiarata e stato in produzione e dice cosa installare, aggiornare o togliere; un servizio usato ma non dichiarato blocca il rilascio. `/fmc:rilascio` registra lo stato dopo l'installazione.
- `/fmc:nuovo-sito` e `/fmc:standardizza` chiedono e registrano i servizi aggiuntivi.

## 0.5.0 (2026-12-01, non pubblicata da sola: inclusa nella 0.6.0)
Correzioni dalla verifica della sessione di fmcinfo.

**Controlli automatici**
- Nuovo `shell-guard.mjs` su Bash e PowerShell:
  - blocca lettura e scrittura del `.env`, modifiche a `.claude/standards/` e alle migrazioni committate fatte con comandi (`sed -i`, `>`, `mv`, `rm`...);
  - blocca i segreti nei comandi, `git add -A` / `git add .` e il push forzato;
  - chiede conferma per commit e push su `main` e per i comandi che buttano via lavoro;
  - limita gli agenti di sola lettura a comandi che leggono (riconosciuti da `agent_type`).
- Segreti: modelli in comune (`secrets.mjs`).
  - Le password finte sono ammesse in `testing.py`, `factories.py`, `conftest.py` e `fixtures/`.
  - Riconosciuti anche i nomi camelCase (`apiKey`, `dbPassword`) e le chiavi Google.
  - Non sono più segnalati i nomi pubblici (`siteKey`, `publicKey`).
- `post-edit`:
  - a ogni modifica fa solo `ruff format` e il controllo di sintassi (E9);
  - non cancella più un import scritto prima del suo uso;
  - agisce solo sui file in `django/` e `angular/src/`.
- `stop-tests`:
  - a fine risposta fa `ruff check --fix` sui file Python cambiati;
  - lancia tutta la suite Django per qualunque modifica in `django/`; la scelta per app saltava `core/`, `api/` e le app annidate;
  - lancia i test Angular anche per le modifiche alla configurazione;
  - aspetta finché ci sono agenti in esecuzione (nuovi hook `SubagentStart`/`SubagentStop`, `agents-tracker.mjs`).
- Su Windows i comandi ritentano una volta quando il file è occupato (os error 1224/32, EBUSY).
- Test degli hook passati da 15 a 28.

**Regole**
- `workflow.md`:
  - modo autonomo, solo su richiesta e con limiti (Q08);
  - domande chiuse prima del piano (Q09);
  - nelle rinomine i test cambiano import e preparazione, mai le asserzioni senza approvazione (Q10);
  - spostamenti grandi con `git mv` o script, con test prima e dopo (Q11);
  - definizione di "script", che hanno commenti in inglese (G12);
  - D28: le migrazioni successive rimaste non applicate si riportano.
- `general.md`:
  - G01: anche gli URL in inglese; quelli esistenti in italiano passano all'inglese con un redirect;
  - `PROGETTO.md` contiene solo ciò che il codice non dice.
- `quality.md`:
  - D34: il test che conta le query usa record variati;
  - test delle regole in `common/tests/`;
  - ogni test nuovo deve fallire se il codice si rompe (Q12).
- `django.md`:
  - D02: vietati anche gli equivalenti dinamici (`get_model`, `import_module`...); liste di scelta via FK per stringa o API; i test possono importare factory di altre app.
  - `IsCompanyMember` diventa `IsClient`, che filtra per proprietario.
  - La base pubblica usa `ReadOnlyModelViewSet`, quindi le scritture rispondono 405.
  - `GET` con `AllowAny` ammesso per health ed endpoint pubblici di sola lettura (D14).
  - Le email delle azioni anonime partono fuori dalla richiesta (D14).
  - Gli URL nuovi seguono B03 anche nei progetti esistenti.
  - `createcachetable` nell'entrypoint e nei test (D22).
  - D31: con un solo fornitore basta un modulo.
  - D29: una migrazione di dati nuova si completa a mano prima del commit.
  - `common` è un'app installata.
  - Colori delle email come costanti nel modello base.
- `integrations.md`:
  - I02: in `index.html` solo i font, le icone da `styles.css` (C06);
  - `RECAPTCHA_SITE_KEY` ammessa nel `.env`.
- `audit-log.md`:
  - 404 e 429 di anonimi solo su console;
  - L09: la copia alla cancellazione riguarda i dati, non i file;
  - sintesi con `Model #id` per i record con dati personali.
- `quality.md`: la CI controlla anche la formattazione (`ruff format --check`, `prettier --check`), con ruff e Prettier a versione fissata (Q02, D35).
- `production.md`: `limit_req` solo sugli URL delle azioni anonime.
- `ui.md`: la config del menu admin sta accanto al layout (U06).
- `angular.md`: il prerender produce i meta generici; il JSON-LD dell'azienda arriva dall'API a runtime.

**Rilascio in produzione** (risposte Q10-Q13)
- Nuovo agente `fmc:release-checker` (Sonnet, impegno medio): legge tutto ciò che è cambiato dall'ultimo tag `release-*` e riporta migrazioni distruttive o non compatibili, variabili nuove del `.env`, dipendenze cambiate, stato della CI e `check --deploy`.
- Nuovo comando `/fmc:rilascio`: rapporto da approvare, prova delle migrazioni sul server, tag `release-AAAA-MM-GG-HHMM`, build delle immagini, comando di aggiornamento da lanciare a mano, controllo di `/api/health/`, `HANDOFF.md`.
- `shell-guard` (H06): conferma obbligatoria per tag, push dei tag, `ssh`/`scp`/`rsync` remoto, `update-site.sh`, `docker push`/`login`.
- `production.md`:
  - tag `release-...` (P06);
  - prova delle migrazioni sul server (P08);
  - backup prima di `migrate`, `update-site.sh` per ora lanciato a mano (P09);
  - ritorno indietro con l'immagine precedente (P11).
- `django.md`: migrazioni compatibili con la versione precedente del codice (P11).

**Pacchetti condivisi** (risposta Q9)
- `shared-code.md`: `fmc-django` e `@fmc/ui` in repository pubblici (K04); si creano dopo la standardizzazione di fmcinfo (K08).

**Interfaccia** (risposta Q14)
- `styles.md`: PrimeNG ammesso in una pagina pubblica con grafici o tabelle, caricato solo da quella pagina; grafica di login e recupero password scelta per sito in `PROGETTO.md`, DaisyUI se non indicato (C07).

**Agenti e comandi**
- `tester`:
  - impegno medio;
  - lancia tutta la suite e `ruff format --check`;
  - riporta i numeri presi dall'output;
  - prova che ogni test nuovo fallisce col codice rotto.
- Agenti di lettura: ogni affermazione con prova (`percorso:riga` dalla radice o output).
- `architect`: le domande aperte si chiudono prima della fase 1.
- `/fmc:task`:
  - i lavori piccoli si fanno senza agenti;
  - controllo dell'ambiente all'inizio;
  - fino a 3 giri di correzione;
  - seconda revisione dopo correzioni grandi;
  - modo autonomo.
- `/fmc:standardizza`:
  - controllo dell'ambiente;
  - copia i test delle regole;
  - `PROGETTO.md` con soli fatti.
- Nuovi modelli di test delle regole in `templates/tests/`:
  - `test_dependencies.py` (D02);
  - `test_permissions.py` (D14);
  - `test_translations.py` (G02);
  - copiati da `/fmc:standardizza` e `/fmc:nuovo-sito`.

## 0.4.1 (2026-11-29)
- Corretto: i test a fine risposta saltavano quando il primo file modificato era una modifica non ancora aggiunta a git (caso più comune): l'output di `git status` veniva accorciato e il percorso del primo file perdeva una lettera. Riguardava Linux e Windows.
- `visual-check.mjs`: Chrome parte anche come root su Linux (container, CI).
- Test degli hook in `tests/hooks.test.mjs` e CI su Linux e Windows (`.github/workflows/test.yml`).
- Comandi: lo script delle icone si lancia con `python` su Windows e `python3` su Linux.
- Corretto: su Windows i test Angular a fine risposta fallivano sempre. `run()` metteva tra virgolette anche i comandi senza percorso come `npm.cmd`, e cmd.exe allora cercava npm in `angular/node_modules`. Ora le virgolette si mettono solo ai percorsi con spazi.

## 0.4.0 (2026-11-29)
- `styles.md`: icone solo con Bootstrap Icons installata con npm, anche nel gestionale; PrimeIcons non si usa (C06).
- `styles.md` e `ui.md`: nei progetti con sito pubblico e gestionale, DaisyUI nelle pagine pubbliche e PrimeNG nell'area riservata, con le stesse variabili `--brand-*`.
- `styles.md`: scritto in chiaro che Bootstrap non si usa più (C01) e si toglie nella fase grafica.

## 0.3.0 (2026-11-29)
- Nuova regola `audit-log.md` dalla scheda Log di audit (L01-L24): codici di 8 caratteri dominio-sottosistema-numero-severità, numeri riservati 01-03 e 90-99, severità I/W/E/S/F, una riga sola per salvataggio, niente log delle modifiche vuote, JSON con copia intera alla cancellazione, redazione dei dati personali, conservazione per severità, pagina dei log con `log-detail`.
- Il modello di `django/CLAUDE.md` rimanda alla regola del log.
- Agenti `backend` e `reviewer` e comando `/fmc:nuova-entita` applicano la regola del log e i test dei permessi.
- Hook: Python e ruff cercati anche nel virtualenv della cartella che contiene il progetto; impostazioni facoltative per progetto in `.claude/fmc.json` (`djangoTestEnv` per le variabili dei test Django, `angularTests` per spegnere i test Angular a fine risposta).
- `/fmc:standardizza` sostituisce i segnaposto dei modelli, aggiunge `.claude/visual-check/` al `.gitignore` e crea `.claude/fmc.json` quando i test ne hanno bisogno.
- Guida e README: installazione dall'app desktop, aggiornamento automatico del marketplace da attivare, impostazioni per progetto.
- `.claude/CLAUDE.md` del repository: fonte delle decisioni, regole di pubblicazione, struttura.
- Tolto il controllo programmato delle versioni (A01): l'agente `updater` si usa su richiesta.
- Nuova regola `ui.md` (U01-U10): scheletri del gestionale su PrimeNG, siti su DaisyUI; pagina di gestione da configurazione, tabella con scorrimento orizzontale su mobile e schede solo su richiesta, form dai metadati DRF, finestre uniche, menu laterale da `admin-menu.config.ts` con permesso per voce, navbar da configurazione, schede, pulsanti e stati gestiti dagli scheletri. Letta da `angular/CLAUDE.md` e dagli agenti `frontend` e `stylist`.
- `ui.md` estesa (U11-U16): griglia di schede da configurazione, footer da configurazione con riga legale, dati aziendali solo nel database (app `company`), pulsanti flottanti, selettore della lingua, pagine di errore.
- Nuova regola `integrations.md` (I01-I06): un solo `index.html` con gli ID in `environments` e script aggiunti da un initializer solo in produzione; privacy e cookie policy su iubenda con prova del consenso; Analytics attivato solo dopo il consenso; reCAPTCHA su ogni inserimento senza login; mappe e video bloccati fino al consenso.
- AU01: autenticazione con la stessa struttura ovunque e campo di accesso (username o email) scelto nei settings; verifica dell'email alla registrazione con email; pagine di accesso e email comuni.
- D26: modello base unico per tutte le email.
- D27 cambiata: di default il file sostituito o del record cancellato si cancella; conservazione solo per i campi che la dichiarano, con tabella di sistema e cancellazione dopo `FILE_RETENTION_DAYS`.
- U17: campo unico per il caricamento di immagini e file nel form generato.
- I07: ricerca indirizzi con Photon come integrazione comune.
- P10: `GET /api/health/` e controllo in `update-site.sh`.
- Script `scripts/generate-assets.py` (da fmcinfo): favicon, icone e immagine per i social dal logo in `design/logo/`, usato da `/fmc:nuovo-sito` e `/fmc:importa-stile`.
- Le domande aperte stanno solo nella scheda Domande del foglio.
- `/fmc:aggiorna-standard` aggiunge ai `CLAUDE.md` del progetto le regole nuove importate dai modelli.

## 0.2.0 (2026-11-29)
- Cartella `design/` nei progetti (`reference/`, `logo/`, `images/`, `brief.md`) per i materiali grafici (regola R06).
- Agente `fmc:stylist` e comando `/fmc:importa-stile`: portano la grafica dell'HTML di riferimento nel progetto e la confrontano con gli screenshot.
- Script `scripts/visual-check.mjs` (da project-skeleton): screenshot a 390, 768 e 1440 px con Chrome o Edge headless, blocco degli host esterni, controllo di scorrimento orizzontale, `h1` e `alt`.
- `/fmc:nuovo-sito` parte dai materiali in `design/`, con piano dei contenuti (sezioni fisse o da database) da approvare prima del codice; modelli `templates/brief.md` e `templates/content-plan.md`.

## 0.1.4 (2026-11-29)
- `/fmc:nuovo-sito`: parte da un progetto di riferimento già standardizzato (parti generiche copiate finché non esistono `fmc-django` e `@fmc/ui`, poi installate) e, se c'è, da un HTML di riferimento: ne ricava token e sezioni e confronta gli screenshot a desktop e mobile fino a tre giri.

## 0.1.3 (2026-11-29)
- D14: azioni anonime (login, reset password, contatti, registrazione) con `AllowAny` esplicito, solo POST, throttling obbligatorio e risposta con il solo esito; il reset non rivela se l'email esiste. `PublicReadOnly` resta sola lettura.
- D22: throttling obbligatorio su ogni vista `AllowAny` che accetta scritture.
- Modello di `PROGETTO.md`: elenco delle azioni anonime.

## 0.1.2 (2026-11-29)
- B03: gli URL di esempio valgono per i progetti nuovi; un progetto esistente tiene i suoi e li scrive in `PROGETTO.md`. L'`urls.py` dell'app può esporre una lista per pubblico, inclusa da `config/urls.py` sotto il suo prefisso, così non serve un router unico.

## 0.1.1 (2026-11-29)
- B03, D14, D15: un endpoint per tabella **e per pubblico** (pubblico, cliente, gestione), ognuno dalla sua base con filtro nel `get_queryset()`; nomi fissi dei permessi `PublicReadOnly`, `IsCompanyMember`, `IsStaff`; `IsStaffOrReadOnly` non si usa più.
- Tabella dei permessi in `PROGETTO.md` e test dei permessi obbligatori prima di spostare o cambiare un endpoint.
- `/fmc:nuova-entita` chiede quali pubblici usano la tabella.

## 0.1.0 (2026-11-29)
- Prima versione: regole in `rules/` dai fogli Regole, Struttura e Strumenti.
- Agenti: explorer, architect, backend, frontend, tester, reviewer, auditor, updater.
- Comandi: standardizza, task, verifica, commit, aggiorna-standard, nuovo-sito, nuova-entita.
- Controlli automatici: blocchi di sicurezza, ruff/eslint dopo ogni modifica, test a fine risposta, aggiornamento giornaliero delle skill di Angular.

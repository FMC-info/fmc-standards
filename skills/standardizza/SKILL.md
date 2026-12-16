---
name: standardizza
description: Mette un progetto FMC esistente sotto le regole fmc-standards - analisi in sola lettura, questionario unico, piano a macro-parti su rami std/N eseguite in modo autonomo con un'approvazione per macro-parte. Si usa una volta per progetto.
disable-model-invocation: true
---

# /fmc:standardizza

Porta il progetto corrente sotto le regole a **macro-parti** (C11, C12): analisi, un questionario unico, un piano a 4-5 macro-parti, ognuna eseguita in modo autonomo da un subagente `fmc:executor` e approvata una volta sola alla fine. La sessione principale fa da coordinatore. Va bene anche per un sito fatto da terzi. Se l'utente chiede il flusso **una fase alla volta** o il **modo autonomo della fila**, vedi il passo 7.

Mai, in nessun passo: push, unione o pull request verso `main`, rilascio, deploy, modifiche al `.env` (Q08, Q26).

## 1. Controlli iniziali
- Verifica di essere nella radice del progetto (`django/` e/o `angular/` presenti) e che `git status` sia pulito. Se ci sono modifiche non committate, fermati e chiedi se committarle prima.
- **Una standardizzazione già cominciata.** Se c'è `docs/standardizzazione.md` (su `main` o su un ramo `std/*`, `git branch -a --list '*std/*'`), non scriverne uno nuovo sopra:
  - `Stato: in corso`: dillo all'utente, con il ramo e l'ultima fase fatta da `HANDOFF.md`, e chiedi se **riprendere** (vai al passo 5 dalla macro-parte in corso, o al passo 4 se il piano non è ancora approvato) o **chiudere** quella vecchia: le fasi non fatte vanno in `docs/lavori-futuri.md` con il motivo, il file si archivia in `docs/HISTORY.md` (un riassunto di poche righe e il rimando a Git) e si riparte dal passo 2. La chiusura si fa sul ramo in fondo alla fila (sotto), con diff e commit approvati;
  - `Stato: completata` (rilascio non ancora fatto, o file dimenticato): archivialo in `docs/HISTORY.md` come sopra, dillo all'utente e riparti dal passo 2.
- **Rami `std/*` non ancora rilasciati.** Se la fila di una standardizzazione precedente non è ancora su `main` (`git branch -a --no-merged main --list '*std/*'`), il primo ramo nuovo parte dalla **punta della fila**, cioè dall'ultimo ramo `std/*` chiuso (`HANDOFF.md`, righe dei rami), non da `main`: altrimenti il lavoro nuovo non conterrebbe quello già fatto e si scontrerebbe con lui all'unione. Dillo nel piano. Lo stesso vale per un rilascio fermo alle immagini (`/fmc:rilascio immagini` fatto, server non aggiornato): `main` è già la punta e si parte da lì.
- **Cosa gira in produzione**: la riga `In produzione:` di `PROGETTO.md` (P05). Se manca, nel rapporto del passo 2 segnala che il primo rilascio la ricaverà dal server.
- **Regole aggiornate prima dell'analisi.** L'analisi si fa con le regole del plugin installato, non con quelle vecchie del progetto. Crea subito il ramo di lavoro (da `main` o dalla punta della fila, sopra), con il nome provvisorio `std/1-preparazione`, e lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/sync-standards.mjs" --apply` dalla radice del progetto: copia in `.claude/standards/` regole, `VERSION`, `check-rules.mjs` e `check-production.mjs`. **Nessun commit**: la copia entra nel primo commit della preparazione (passo 4), dopo l'approvazione, e il ramo prende il nome della prima macro-parte (`git branch -m`). Se l'utente non approva, la copia si annulla con `git restore .claude/standards/`.
- Controlla l'ambiente in un solo giro: virtualenv con `python` e `ruff`, `node` e `angular/node_modules`, `docker` e `gh` se presenti nel progetto. Riporta cosa manca prima di proseguire.

## 2. Analisi in sola lettura
Nessun file del progetto cambia in questo passo, salvo il rapporto.
- Lancia `fmc:explorer` per la mappa del progetto (app, pagine, servizi, dati, URL pubblici) e `fmc:auditor` sull'intero progetto; se il progetto è grande, un auditor per il backend e uno per il frontend, in parallelo. Prima, se `.claude/fmc.json` non ha `"packageRepositories"`, chiedi all'utente dove stanno sul PC i repository di `fmc-django` e `@fmc/ui` e scrivili lì (percorsi dalla radice del progetto): gli agenti confrontano il progetto con i pacchetti veri, non con lo scheletro del plugin (K05). Al coordinatore arriva solo l'ultimo messaggio di ogni agente: se il rapporto di un auditor è incompleto, riprendilo e chiedigli il rapporto intero.
- Lancia `node ${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs --all` e i test delle regole di `${CLAUDE_PLUGIN_ROOT}/templates/tests/` sul codice del progetto, senza copiarli, con lo script del plugin e il Python del virtualenv del progetto (quello che lancia `manage.py`):
  - Windows: `<virtualenv>\Scripts\python.exe "${CLAUDE_PLUGIN_ROOT}\scripts\run-rule-tests.py" <progetto>\django`
  - Linux: `<virtualenv>/bin/python "${CLAUDE_PLUGIN_ROOT}/scripts/run-rule-tests.py" <progetto>/django`

  Non servono `config/settings/test.py` né il `.env`: senza il file dei test usa settings temporanei con le chiavi finte del modello `settings_test.py`, fuori dal progetto. Una chiave che il progetto legge senza default e il modello non conosce si passa con `--set CHIAVE=valore-finto` (mai un valore vero). Una riga per file di test: `PASS`, `FAIL` con il motivo, `SKIP`; `--verbose` per i dettagli. Un `FAIL` che chiede una costante `NO_...` (`NO_CLIENT_AREA`, `NO_PUBLIC_PAGES`, `NO_STORED_SECRETS`, `NO_UPLOADS`, `NO_LONG_FORMS`) non è una violazione: va nel questionario, e se l'utente conferma che il progetto non ha quella parte la costante si mette a `True` nella copia, con il motivo in `PROGETTO.md`.
- Confronta anche `django/.env.example` e `django/docker-entrypoint.sh` con i modelli (E04, E05, P13) e cerca le funzioni standard che mancano (E06).
- Scrivi **un rapporto unico** in `docs/standardizzazione.md`, non ancora committato, con in cima `Stato: in corso` (Q26):
  - lacune per area, con la regola violata;
  - cosa va nei pacchetti condivisi (`fmc-django`, `@fmc/ui`) e cosa resta nel progetto (K03, K06);
  - **rischi**: sui dati (migrazioni, dati da convertire, vincoli nuovi su dati esistenti), sugli URL (pagine e API che cambiano indirizzo, redirect da fare, G01), sulla grafica (pagine da rifare, differenze visibili).

## 3. Questionario unico
- Nella sezione **Domande** di `docs/standardizzazione.md` raccogli **tutte** le domande aperte, numerate `DOM-1`, `DOM-2`… (mai `D1`, `D2`: si confondono con le regole D di `django.md`), ognuna con la tua proposta: scelte di grafica e di dati, deroghe da scrivere in `PROGETTO.md` (anche quelle nate dai vecchi `CLAUDE.md`), regole da mettere in `skipRules` fino alla fase che le corregge, servizi aggiuntivi (P12), tipo di login (AU08).
- Mostrale all'utente in una volta sola. Le domande le chiude l'utente, mai Claude né un agente (Q09).

## 4. Piano a macro-parti
- Raggruppa le fasi in **4-5 macro-parti**, una per ramo in fila `std/N-<area>` (Q26), per esempio `std/1-sicurezza-configurazione`, `std/2-backend`, `std/3-frontend-grafica`, `std/4-qualita-ci`, `std/5-produzione`. Ogni macro-parte elenca le sue fasi, le prove a mano previste e i rischi del passo 2 che la riguardano.
- La **prima fase della prima macro-parte** è sempre la preparazione (dettaglio qui sotto).
- Piano e risposte al questionario si approvano **insieme**. Dopo l'approvazione: scrivi le risposte e il piano in `docs/standardizzazione.md`, dai al ramo di lavoro del passo 1 il nome della prima macro-parte (`git branch -m std/1-preparazione <nome>`) e fai il primo commit (rapporto e piano, con la copia delle regole già fatta).

### Preparazione (prima fase della prima macro-parte)
Regole nel progetto:
- Le regole sono già in `.claude/standards/`, copiate al passo 1 con `sync-standards.mjs --apply` prima dell'analisi: entrano in questo commit. Se nel frattempo il plugin è cambiato, rilancialo. `.claude/standards/` si cambia solo copiando dal plugin: non scrivere i file a mano, il controllo dei comandi lo blocca.

File del progetto, partendo dai modelli in `${CLAUDE_PLUGIN_ROOT}/templates/`:
- **`CLAUDE.md`** (radice), **`django/CLAUDE.md`**, **`angular/CLAUDE.md`**: se esistono già, NON sovrascriverli. Leggili e separa il contenuto in tre gruppi:
  - regole generiche già coperte da `.claude/standards/` → si tolgono;
  - fatti del progetto (cliente, domini, servizi, scelte particolari) → vanno in `PROGETTO.md`;
  - regole di prodotto che nessuna modifica deve rompere (chi vede cosa, cosa non succede mai da solo, lock, casi limite del dominio) → righe della sezione «Invarianti di dominio» di `PROGETTO.md` (Q29), ognuna con il perché, i file dove vive e il suo test di guardia; un'invariante senza test diventa una fase del piano che lo scrive;
  - regole che contraddicono gli standard → righe della tabella Scelte e deroghe di `PROGETTO.md`, solo quelle approvate nel questionario.
  Poi riscrivi i `CLAUDE.md` dal modello, sostituendo `{{PROJECT_NAME}}` con il nome del progetto.
- **`docs/decisioni.md`**: dal modello `templates/docs/decisioni.md`. Se il progetto ha già un registro delle decisioni (`docs/decisions.md`, `DECISIONS.md`, un ADR), lo si porta qui con `git mv` e si tiene com'è, numeri e voci superate compresi, adattando solo l'intestazione; le decisioni scritte altrove (nei `CLAUDE.md`, in `REGOLE-PROGETTO.md`) diventano voci nuove. Le invarianti di `PROGETTO.md` citano il numero della voce.
- **`.mcp.json`**: dal modello `${CLAUDE_PLUGIN_ROOT}/templates/mcp.json` (Context7 e Playwright a versione fissata; su Windows ogni server con `"command": "cmd"` e `"args": ["/c", "npx", ...]`, su Linux con `npx`). Se esiste già, aggiungi i server che mancano senza togliere niente.
- **`docs/permessi.md`**: dal modello `templates/docs/permessi.md`, con la tabella dei permessi del progetto (se `PROGETTO.md` ne ha già una, si sposta qui e in `PROGETTO.md` resta il rimando).
- **`PROGETTO.md`**: dal modello, compilato con i fatti trovati, le invarianti di dominio e l'avvio in sviluppo (comandi, porte, utenze di prova senza password) (servizi aggiuntivi compresi: container in compose, script, variabili come `GEOCODER_URL`) (anche da un eventuale `REGOLE-PROGETTO.md` o `docs/`). Solo ciò che il codice non dice: niente elenchi di file, modelli o comandi.
- **Controllo veloce**: lancia `node .claude/standards/check-rules.mjs --all`. Gli errori sono già nel rapporto del passo 2; le regole che saranno sistemate da una fase successiva vanno in `skipRules` di `.claude/fmc.json` (solo quelle approvate nel questionario, motivo in `PROGETTO.md`), così hook e CI restano verdi. Il passo nella CI si aggiunge solo quando check-rules finisce senza errori.
- **Test delle regole**: rilancia `run-rule-tests.py` come al passo 2 (ora c'è `config/settings/test.py`). Quelli verdi si copiano in `django/common/tests/`, con le costanti `NO_...` approvate nel questionario già a `True` (crea `__init__.py` se manca, senza sovrascrivere file con lo stesso nome); quelli rossi non si copiano, perché bloccherebbero CI e hook: i problemi trovati sono già nel rapporto del passo 2 e il test si aggiunge nella fase che li corregge. Un test rosso senza una violazione vera è un difetto del modello: segnalalo all'utente.
- **`HANDOFF.md`**: se esiste ed è lungo, sposta lo storico in `docs/HISTORY.md` e lascia solo lo stato attuale.
- **`.env.example` e avvio dell'immagine**: confronta `django/.env.example` con `${CLAUDE_PLUGIN_ROOT}/templates/django/.env.example` (struttura E04, interruttori `_ACT` E05) e `django/docker-entrypoint.sh` con il modello (`APP_SERVER`, P13): le differenze sono nel rapporto e si correggono nelle fasi del piano. Nel rapporto entra anche ogni funzione standard che manca (E06: doppia chiave, Impostazioni, mail sistemistica, segreti cifrati), da aggiungere spenta.
- **`.claude/settings.json`**: unisci le regole `permissions.deny` di `${CLAUDE_PLUGIN_ROOT}/templates/claude-settings.json` a quelle che ci sono, senza togliere niente: impediscono a Read, Grep e Glob di leggere il `.env` vero (G06), oltre al controllo del plugin. Un `.claudeignore` del progetto si toglie: Claude Code non lo legge; le voci che servono passano in `permissions.deny` (X21).
- **`.gitattributes`**: aggiungi `* text=auto eol=lf` e `*.sh eol=lf` se mancano.
- **`.gitignore`**: aggiungi se mancano `.claude/visual-check/`, `.claude/ux-varianti/`, `.playwright-mcp/` e `docs/ux-review/` (lavori di prova e note di revisione, mai nel repository).
- **`django/config/settings/test.py`**: se manca, crealo dal modello `${CLAUDE_PLUGIN_ROOT}/templates/django/settings_test.py` (D55), aggiungendo solo ciò che i test del progetto chiedono in più: ogni chiave che `base.py` legge senza default va fra i valori finti, così i test girano senza `.env` (prova: `python <radice>/django/manage.py check --settings=config.settings.test` senza `.env`). La CI si allinea al modello `${CLAUDE_PLUGIN_ROOT}/templates/github/ci.yml` (job PostgreSQL con `DB_ENGINE` nel YAML, job `docker` sulle pull request e su `main`) e il workflow delle immagini a `${CLAUDE_PLUGIN_ROOT}/templates/github/release.yml` (tag dal tag `release-*`, etichetta `revision` nei due Dockerfile, niente `latest`, P05); i test che richiedono PostgreSQL saltano con il motivo (D56). Da lì i test si lanciano con `--settings=config.settings.test`, anche a fine risposta e in `fmc-check`; un `djangoTestEnv` in `.claude/fmc.json` si toglie. Con `"angularTests": false` in `.claude/fmc.json` i test Angular a fine risposta si spengono.

## 5. Ogni macro-parte in un esecutore (C12)
Da qui fai solo il **coordinatore**: non leggi il codice e non scrivi file del progetto, salvo `docs/standardizzazione.md` per le risposte dell'utente.
- Avvia un `fmc:executor` **nuovo** per la macro-parte, con il nome del ramo e della macro-parte (per la prima: «comincia dalla preparazione»). Parte da `HANDOFF.md` e `docs/standardizzazione.md`, non dalla conversazione, quindi non si trascina compattazioni. Esegue le fasi in modo autonomo (Q08): un commit per fase con i test verdi e `HANDOFF.md` aggiornato; avvia lui `fmc:backend`, `fmc:frontend`, `fmc:tester`, `fmc:reviewer`, con impegno `high` nelle fasi a rischio (T13).
- **Fermate**: l'esecutore si ferma per un test rosso dopo 3 tentativi, una migrazione distruttiva, una domanda nuova che cambia il risultato, una deroga o una regola in `skipRules` nuove; scrive il punto in `HANDOFF.md` e lo restituisce. Tu fai la domanda all'utente, scrivi la risposta in `docs/standardizzazione.md` e avvii un esecutore nuovo che riprende da lì.
- Mentre l'esecutore lavora, se le impostazioni dei permessi di Claude Code chiedono conferma per un suo comando, la richiesta arriva all'utente nella conversazione principale, con il nome dell'agente. L'esecutore non fa push: il ramo lo invia il coordinatore dopo l'approvazione (passo 6).

## 6. Fine di ogni macro-parte
1. L'esecutore chiude il ramo come dice Q26 (`fmc-check`, `/fmc:verifica <ramo precedente>`, pulizia, riga in `HANDOFF.md`), **si ferma prima del push** e restituisce il riepilogo con il ramo e l'ultimo commit.
2. **Controllo del coordinatore**, senza leggere il codice:
   - i commit dichiarati dall'esecutore esistono sul ramo (`git log --oneline <ramo precedente>..<ramo>`) e l'albero è pulito (`git status --short` vuoto);
   - `HANDOFF.md` è aggiornato: In corso dice che la macro-parte è chiusa e c'è la riga del ramo con commit e verifica.

   Se qualcosa non torna, **non** chiedi l'approvazione: lo scrivi nel riepilogo, con cosa manca, e proponi di avviare un esecutore che lo sistemi.
3. Se torna tutto, chiedi **un'approvazione sola**, con il riepilogo dell'esecutore: fatto / da fare / fallito, decisioni prese in autonomia da rivedere, fasi con impegno `high` e perché, **prove manuali** (pagine anche a 390 px, X03; flussi; email), e in chiaro: «con il tuo sì invio il ramo `<ramo>` (`git push -u origin <ramo>`)». Quel sì vale come conferma del push di quel ramo, anche con un fermo in `HANDOFF.md` che chiede un sì per ogni azione su GitHub (Q14); non vale per `main`, tag, release o pacchetti.
4. Con il sì: push del ramo, attesa della CI (`gh run list --branch <ramo> --limit 1` verde; se è rossa la correzione si fa sullo stesso ramo, con un esecutore nuovo, prima di andare avanti), poi crea il ramo della macro-parte successiva dal ramo appena chiuso e riparti dal passo 5 con un esecutore nuovo. Dopo l'ultima ti fermi: `Stato: completata` lo approva l'utente e il rilascio si fa con `/fmc:rilascio`.

## 7. Altri modi, solo su richiesta
- **Una fase alla volta**: dopo il passo 4, ogni fase si esegue con `/fmc:task fase N di docs/standardizzazione.md`, con diff e approvazione per fase.
- **Modo autonomo della fila** (Q08): un esecutore per ramo, uno dopo l'altro, senza approvazioni fra un ramo e l'altro; il controllo del passo 6 si fa comunque a ogni ramo, e se non torna ci si ferma. I push dei rami aspettano l'approvazione finale unica, che li conferma tutti; poi le CI dei rami, in ordine. Le fermate sono quelle di `workflow.md`.

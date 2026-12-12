---
name: standardizza
description: Mette un progetto FMC esistente sotto le regole fmc-standards - analisi in sola lettura, questionario unico, piano a macro-parti su rami std/N eseguite in modo autonomo con un'approvazione per macro-parte. Si usa una volta per progetto.
disable-model-invocation: true
---

# /fmc:standardizza

Porta il progetto corrente sotto le regole a **macro-parti** (C11): analisi, un questionario unico, un piano a 4-5 macro-parti, ognuna eseguita in modo autonomo e approvata una volta sola alla fine. Va bene anche per un sito fatto da terzi. Se l'utente chiede il flusso **una fase alla volta** o il **modo autonomo della fila**, vedi il passo 7.

Mai, in nessun passo: push, unione o pull request verso `main`, rilascio, deploy, modifiche al `.env` (Q08, Q26).

## 1. Controlli iniziali
- Verifica di essere nella radice del progetto (`django/` e/o `angular/` presenti) e che `git status` sia pulito. Se ci sono modifiche non committate, fermati e chiedi se committarle prima.
- Controlla l'ambiente in un solo giro: virtualenv con `python` e `ruff`, `node` e `angular/node_modules`, `docker` e `gh` se presenti nel progetto. Riporta cosa manca prima di proseguire.

## 2. Analisi in sola lettura
Nessun file del progetto cambia in questo passo, salvo il rapporto.
- Lancia `fmc:explorer` per la mappa del progetto (app, pagine, servizi, dati, URL pubblici) e `fmc:auditor` sull'intero progetto; se il progetto è grande, un auditor per il backend e uno per il frontend, in parallelo.
- Lancia `node ${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs --all` e i test delle regole di `${CLAUDE_PLUGIN_ROOT}/templates/tests/` sul codice del progetto, senza copiarli.
- Confronta anche `django/.env.example` e `django/docker-entrypoint.sh` con i modelli (E04, E05, P13) e cerca le funzioni standard che mancano (E06).
- Scrivi **un rapporto unico** in `docs/standardizzazione.md`, non ancora committato, con in cima `Stato: in corso` (Q26):
  - lacune per area, con la regola violata;
  - cosa va nei pacchetti condivisi (`fmc-django`, `@fmc/ui`) e cosa resta nel progetto (K03, K06);
  - **rischi**: sui dati (migrazioni, dati da convertire, vincoli nuovi su dati esistenti), sugli URL (pagine e API che cambiano indirizzo, redirect da fare, G01), sulla grafica (pagine da rifare, differenze visibili).

## 3. Questionario unico
- Nella sezione **Domande** di `docs/standardizzazione.md` raccogli **tutte** le domande aperte, ognuna con la tua proposta: scelte di grafica e di dati, deroghe da scrivere in `PROGETTO.md` (anche quelle nate dai vecchi `CLAUDE.md`), regole da mettere in `skipRules` fino alla fase che le corregge, servizi aggiuntivi (P12), tipo di login (AU08).
- Mostrale all'utente in una volta sola. Le domande le chiude l'utente, mai Claude né un agente (Q09).

## 4. Piano a macro-parti
- Raggruppa le fasi in **4-5 macro-parti**, una per ramo in fila `std/N-<area>` (Q26), per esempio `std/1-sicurezza-configurazione`, `std/2-backend`, `std/3-frontend-grafica`, `std/4-qualita-ci`, `std/5-produzione`. Ogni macro-parte elenca le sue fasi, le prove a mano previste e i rischi del passo 2 che la riguardano.
- La **prima fase della prima macro-parte** è sempre la preparazione (dettaglio qui sotto).
- Piano e risposte al questionario si approvano **insieme**. Dopo l'approvazione: scrivi le risposte e il piano in `docs/standardizzazione.md`, crea il ramo della prima macro-parte da `main` e fai il primo commit (rapporto e piano).

### Preparazione (prima fase della prima macro-parte)
Regole nel progetto:
- Copia `${CLAUDE_PLUGIN_ROOT}/rules/*.md`, `${CLAUDE_PLUGIN_ROOT}/rules/VERSION`, `${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs` e `${CLAUDE_PLUGIN_ROOT}/scripts/check-production.mjs` in `.claude/standards/` con Bash (`cp`). `.claude/standards/` si cambia solo copiando dal plugin: non scrivere i file a mano, il controllo dei comandi lo blocca.

File del progetto, partendo dai modelli in `${CLAUDE_PLUGIN_ROOT}/templates/`:
- **`CLAUDE.md`** (radice), **`django/CLAUDE.md`**, **`angular/CLAUDE.md`**: se esistono già, NON sovrascriverli. Leggili e separa il contenuto in tre gruppi:
  - regole generiche già coperte da `.claude/standards/` → si tolgono;
  - fatti del progetto (cliente, domini, servizi, scelte particolari) → vanno in `PROGETTO.md`;
  - regole che contraddicono gli standard → righe della tabella Scelte e deroghe di `PROGETTO.md`, solo quelle approvate nel questionario.
  Poi riscrivi i `CLAUDE.md` dal modello, sostituendo `{{PROJECT_NAME}}` con il nome del progetto.
- **`docs/permessi.md`**: dal modello `templates/docs/permessi.md`, con la tabella dei permessi del progetto (se `PROGETTO.md` ne ha già una, si sposta qui e in `PROGETTO.md` resta il rimando).
- **`PROGETTO.md`**: dal modello, compilato con i fatti trovati (servizi aggiuntivi compresi: container in compose, script, variabili come `GEOCODER_URL`) (anche da un eventuale `REGOLE-PROGETTO.md` o `docs/`). Solo ciò che il codice non dice: niente elenchi di file, modelli o comandi.
- **Controllo veloce**: lancia `node .claude/standards/check-rules.mjs --all`. Gli errori sono già nel rapporto del passo 2; le regole che saranno sistemate da una fase successiva vanno in `skipRules` di `.claude/fmc.json` (solo quelle approvate nel questionario, motivo in `PROGETTO.md`), così hook e CI restano verdi. Il passo nella CI si aggiunge solo quando check-rules finisce senza errori.
- **Test delle regole**: lancia `${CLAUDE_PLUGIN_ROOT}/templates/tests/*.py` sul codice del progetto. Quelli verdi si copiano in `django/common/tests/` (crea `__init__.py` se manca, senza sovrascrivere file con lo stesso nome); quelli rossi non si copiano, perché bloccherebbero CI e hook: i problemi trovati sono già nel rapporto del passo 2 e il test si aggiunge nella fase che li corregge. Un test rosso senza una violazione vera è un difetto del modello: segnalalo all'utente.
- **`HANDOFF.md`**: se esiste ed è lungo, sposta lo storico in `docs/HISTORY.md` e lascia solo lo stato attuale.
- **`.env.example` e avvio dell'immagine**: confronta `django/.env.example` con `${CLAUDE_PLUGIN_ROOT}/templates/django/.env.example` (struttura E04, interruttori `_ACT` E05) e `django/docker-entrypoint.sh` con il modello (`APP_SERVER`, P13): le differenze sono nel rapporto e si correggono nelle fasi del piano. Nel rapporto entra anche ogni funzione standard che manca (E06: doppia chiave, Impostazioni, mail sistemistica, segreti cifrati), da aggiungere spenta.
- **`.claude/settings.json`**: unisci le regole `permissions.deny` di `${CLAUDE_PLUGIN_ROOT}/templates/claude-settings.json` a quelle che ci sono, senza togliere niente: impediscono a Read, Grep e Glob di leggere il `.env` vero (G06), oltre al controllo del plugin. Un `.claudeignore` del progetto si toglie: Claude Code non lo legge; le voci che servono passano in `permissions.deny` (X21).
- **`.gitattributes`**: aggiungi `* text=auto eol=lf` e `*.sh eol=lf` se mancano.
- **`.gitignore`**: aggiungi `.claude/visual-check/` se manca.
- **`django/config/settings/test.py`**: se manca, crealo dal modello `${CLAUDE_PLUGIN_ROOT}/templates/django/settings_test.py` (D55), aggiungendo solo ciò che i test del progetto chiedono in più: ogni chiave che `base.py` legge senza default va fra i valori finti, così i test girano senza `.env` (prova: `python <radice>/django/manage.py check --settings=config.settings.test` senza `.env`). La CI si allinea al modello `${CLAUDE_PLUGIN_ROOT}/templates/github/ci.yml` (job PostgreSQL con `DB_ENGINE` nel YAML); i test che richiedono PostgreSQL saltano con il motivo (D56). Da lì i test si lanciano con `--settings=config.settings.test`, anche a fine risposta e in `fmc-check`; un `djangoTestEnv` in `.claude/fmc.json` si toglie. Con `"angularTests": false` in `.claude/fmc.json` i test Angular a fine risposta si spengono.

## 5. Ogni macro-parte in modo autonomo
Come il modo autonomo di `workflow.md` (Q08), senza chiedere approvazioni fase per fase:
- per ogni fase: codice, test, `fmc-check`; **un commit per fase** con i test verdi, che aggiorna anche `HANDOFF.md` (In corso: fase fatta, prossima, decisioni prese);
- una domanda nuova che **non** cambia il risultato si decide con la proposta più prudente e si scrive nel piano come «decisa in autonomia, da rivedere»;
- **ci si ferma e si chiede** solo per:
  - un test che resta rosso dopo 3 tentativi;
  - una migrazione distruttiva;
  - una domanda nuova che cambia il risultato (un dato mostrato, un comportamento, un nome visibile);
  - una deroga nuova in `PROGETTO.md` o una regola nuova in `skipRules`: non si decidono mai in autonomia.

## 6. Fine di ogni macro-parte
1. Chiudi il ramo come dice Q26: `fmc-check` verde, `/fmc:verifica <ramo precedente>` con esito `PULITO` o `SOLO AVVISI` (i gravi si correggono prima), pulizia dei documenti (Q07), push del ramo, CI verde, riga del ramo in `HANDOFF.md`.
2. Chiedi **un'approvazione sola**, con un riepilogo:
   - fatto / da fare / fallito;
   - decisioni prese in autonomia, da rivedere;
   - **prove manuali**: pagine da provare (anche a 390 px, X03), flussi, email, con dove trovarle.
3. Con il sì, crea il ramo della macro-parte successiva dal ramo appena chiuso e riparti dal passo 5. Dopo l'ultima ti fermi: `Stato: completata` lo approva l'utente e il rilascio si fa con `/fmc:rilascio`.

## 7. Altri modi, solo su richiesta
- **Una fase alla volta**: dopo il passo 4, ogni fase si esegue con `/fmc:task fase N di docs/standardizzazione.md`, con diff e approvazione per fase.
- **Modo autonomo della fila** (Q08): tutte le macro-parti senza fermarsi tra un ramo e l'altro, con le fermate scritte in `workflow.md`.

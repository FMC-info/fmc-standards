---
name: rilascio
description: Porta in produzione il lavoro di un progetto FMC, in due modi - "immagini" (verifica e rapporto dei rischi, chiusura della standardizzazione, unione su main, tag release-*, build e controllo del registro) e "server" (elenco delle operazioni, prova generale, prova delle migrazioni sulla copia, aggiornamento con update-site.sh, controllo finale, riga In produzione). Senza argomento fa i due di fila. Si ferma al primo passo che non torna.
disable-model-invocation: true
---

# /fmc:rilascio [immagini | server]

Regole: `.claude/standards/production.md` (P05-P12) e Q07, Q24, Q26 di `workflow.md`. Nessun passo verso il server, il registro o i tag parte senza un sì esplicito dell'utente (H06), e mai in modo autonomo (Q08). Al primo passo che non torna ti fermi e lo dici.

- **`immagini`**: dal ramo verificato alle immagini nel registro. Il server non cambia.
- **`server`**: dalle immagini nel registro alla produzione. Si può fare giorni dopo, anche su un server nuovo.
- **Senza argomento**: `immagini`, poi `server`. Prima di passare al secondo chiedi all'utente se aggiornare adesso il server o fermarsi alle immagini.

Ogni modo ha la sua chiusura dei documenti (passi I7 e S7).

## Punto di partenza (tutti e due i modi)
- Leggi la sezione **In attesa** di `HANDOFF.md`: se c'è un fermo che riguarda l'azione, fermati e ricordalo all'utente (Q14). Se l'utente ti dice di aspettare, scrivilo subito lì, con data e motivo.
- Nome del sito e dominio da `PROGETTO.md`.
- **Cosa gira in produzione**: la riga `- In produzione: <tag delle immagini> (<commit>), <data>` nei Fatti di `PROGETTO.md` (P05). È la base dei confronti: `release-facts.mjs` la usa da solo. Non usare l'ultimo tag `release-*` né `HANDOFF.md`: dopo un rilascio solo di immagini non coincidono con la produzione.
- **Se la riga manca** (primo rilascio con queste regole), ricavala dal server. Chiedi all'utente di lanciare questi comandi, che leggono soltanto, e di incollarti l'output:
  - immagine e commit in uso: `docker inspect --format '{{.Config.Image}} {{ index .Config.Labels "org.opencontainers.image.revision" }}' <sito>-backend`;
  - migrazioni applicate: `docker exec <sito>-backend python manage.py showmigrations --list` (le righe con `[X]`).

  Il commit viene dall'etichetta `revision` o, senza etichetta, dall'hash nel tag dell'immagine (P05). Se nemmeno il tag lo dice (`latest` di una build fatta sul PC), cerca il commit più recente le cui migrazioni coincidono con quelle applicate e mostralo come ipotesi da confermare. Con il sì dell'utente scrivi la riga in `PROGETTO.md`. Una migrazione applicata in produzione che il codice non ha più, o una del codice già applicata ma diversa, ferma il rilascio.
- **File del server** (solo per i server già esistenti, la prima volta): chiedi all'utente di incollare `update-site.sh` e il `compose.yml` del sito e confrontali con i modelli `${CLAUDE_PLUGIN_ROOT}/templates/server/`: tag con l'hash (P05), niente `latest`, niente `command:` né `entrypoint:` nel compose (P02), copie per il ritorno indietro, attesa durante `migrate`, controllo della salute che regge un 404 (P10, P11). Le differenze vanno in `docs/prossimo-rilascio.md`. Un server nuovo nasce dai modelli e non serve confronto.

## Correzione urgente dal ramo `hotfix/` (P18, Q26)
Se il ramo è `hotfix/<nome>` (sicurezza o perdita di dati), il rilascio cambia così; il resto dei passi vale com'è.
- **Solo immagini.** Mai file copiati a mano sul server (archivi da scompattare in `/var/www/…`, `docker cp`, file modificati nel container): non proporlo nemmeno come strada più veloce.
- **Quale immagine**: `git diff --stat origin/main...HEAD -- django angular`. Solo `angular/` → solo il frontend; solo `django/` → solo il backend; tutte e due → tutte e due.
- **Prima di tutto il rapporto della correzione**, che l'utente approva: tag in produzione **prima** della correzione (riga `In produzione:`; se manca, `docker inspect` come nel punto di partenza), immagine che cambia, commit della correzione, comando per tornare indietro (`update-site.sh <sito> --rollback`).
- **Verifica**: `/fmc:verifica main` sul ramo (I2), `fmc-check` con `--postgres` quando `PROGETTO.md` dice `PostgreSQL in produzione`. Se il progetto non ha la CI su `main` (standardizzazione in corso), test e build dell'immagine si fanno in locale e i comandi con il loro esito vanno nel rapporto e nella pull request.
- **Pull request** verso `main` aperta subito (I3), con la CI del ramo verde dove c'è; **si unisce solo dopo la prova in produzione**, quando l'utente lo conferma.
- **Immagini**, senza aspettare l'unione:
  - con il workflow del modello (`.github/workflows/release.yml` con il trigger `hotfix-*`): tag `hotfix-AAAA-MM-GG-HHMM` sul commit del ramo (stesso schema di I5, con il sì dell'utente), poi `wait-ci.mjs <tag> --commit <commit>`; il workflow pubblica solo le immagini delle cartelle cambiate. Se il workflow del progetto non ha ancora il trigger `hotfix-*`, proponi di aggiornarlo dal modello nello stesso ramo;
  - senza il workflow (script di build sul PC, es. `create_docker.cmd`): la build la lancia l'utente da una cartella con **lo stesso nome del progetto**, mai da un clone o un worktree con un altro nome (lo script ricava il nome dell'immagine dalla cartella). Prima della build `node .claude/standards/fetch-packages.mjs` deve finire con `ok`: l'immagine installa i pacchetti condivisi da `vendor/` (K04). Prima della pubblicazione controlla con lui che il nome sia `<progetto>-backend` o `<progetto>-frontend` di `PROGETTO.md` e che il tag sia `AAAA-MM-GG-HHMM-<hash>` del commit della correzione.
- **Server** (modo `server`, passo dell'aggiornamento): il comando è `update-site.sh <sito> <tag> --only frontend` (o `--only backend`) se cambia una sola immagine. Lo lancia l'utente. Dopo l'aggiornamento riuscito la riga `In produzione:` prende la forma con due tag che `update-site.sh` stampa (P05).
- **Dopo la conferma dell'utente** che in produzione funziona: unione della pull request, poi la correzione si porta nel ramo di standardizzazione in corso (Q26), se c'è.

## Modo `immagini`

### I1. Ramo e standardizzazione
- Si parte dal **ramo di lavoro** (o da `main`, se il lavoro è già lì): `git status` pulito, `git fetch`, ramo allineato con il suo remoto e con `main` già dentro. Se non è così, fermati.
- **Standardizzazione (Q26).** Se `docs/standardizzazione.md` dice `Stato: in corso` e il ramo non è `hotfix/...`: il rilascio si fa solo dall'ultimo ramo della fila, quando il piano non ha più niente da fare. Chiedi all'utente se la standardizzazione è finita; con il suo sì fai **la chiusura** (passo I7, parte Q26) qui, sull'ultimo ramo, **prima** delle verifiche: porta in `docs/lavori-futuri.md` le fasi non fatte, togli `docs/standardizzazione.md` e il resto, mostra il diff e committa con `/fmc:commit`.
- **Catena delle verifiche.** Se `HANDOFF.md` ha la verifica di ogni ramo e l'ultima riga `Ultima verifica:` è sul commit di `HEAD` (o sul commit prima della chiusura, con dopo solo i commit della chiusura), al passo I2 non rilanciare `/fmc:verifica rilascio` su tutto: verifica solo i commit della chiusura (`/fmc:verifica <commit verificato>`), poi lancia `fmc:release-checker`.

### I2. Verifiche prima di `main` (Q24, H07)
`main` non riceve niente che non sia stato verificato. In parallelo, sul ramo così com'è:
- `fmc:release-checker`: tutto ciò che andrà in produzione da ciò che gira adesso (riga `In produzione:`), con migrazioni, `.env`, servizi, dipendenze e CI;
- `/fmc:verifica rilascio`: check-rules (compreso P11 sulle migrazioni nuove), test, configurazione di produzione (check-production, dentro `fmc-check`) e un revisore per ogni area toccata. Scrive in `HANDOFF.md` la riga `Ultima verifica:` che il guard controlla prima dell'unione.

Mostra all'utente i due rapporti così come sono. **Con errori o problemi gravi non pianificati il rilascio si ferma qui**: proponi le correzioni con `/fmc:task` e rilancia `/fmc:rilascio` dopo. Gli avvisi li mostri e chiedi se procedere. `NON PRONTO`: fermati e proponi le correzioni.

Le operazioni sul server che il rapporto trova (variabili `.env` nuove, servizi, migrazioni irreversibili, file nginx, voci di `docs/prossimo-rilascio.md`) **non si fanno qui**: vanno in `docs/prossimo-rilascio.md`, nelle quattro sezioni di Q07, e le esegue il modo `server`. Attendi l'approvazione esplicita del rapporto.

### I3. Unione su `main`
Solo dopo l'approvazione, e se il lavoro non è già su `main`: **pull request** dal ramo verso `main` (Q24: mai push diretto né `git merge` locale), per esempio `gh pr create --base main --head <ramo>` o, dove la sessione non lo permette, `gh api repos/<org>/<repo>/pulls -f base=main -f head=<ramo> -f title=... -f body=...`. Aspetta la CI della pull request con `node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-ci.mjs" <ramo>`: deve essere verde, compreso il job `docker`, che costruisce le immagini per la prima volta in una standardizzazione a rami concatenati. Poi l'unione della pull request (`gh pr merge`); il guard la accetta solo se il contenuto è quello verificato al passo I2; se nel frattempo è cambiato qualcosa, rifai la verifica. Poi aspetta che la CI di `main` sia verde (`node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-ci.mjs" main`, dopo `git fetch`), compreso il job `docker` che costruisce le immagini senza pubblicarle: con la CI rossa niente tag.

### I4. Primo rilascio con il workflow delle immagini
Se `.github/workflows/release.yml` non ha mai girato (`gh run list --workflow release.yml --limit 1` vuoto), è il primo: dillo all'utente e, prima del tag, controlla con lui:
- il workflow è quello del modello `${CLAUDE_PLUGIN_ROOT}/templates/github/release.yml` (tag delle immagini dal tag `release-*`, etichetta `revision`, niente `latest`, controllo del permesso su tutti i pacchetti);
- i due Dockerfile hanno `ARG REVISION` e `LABEL org.opencontainers.image.revision=$REVISION` (check-production lo dice);
- **permesso di scrittura sul registro, per ogni pacchetto**: un pacchetto pubblicato prima dal PC accetta il token del workflow solo se concede Write al repository. Per `<sito>-backend` e per `<sito>-frontend`: su GitHub il pacchetto, Package settings, Manage Actions access, aggiungi il repository e porta il ruolo da Read a Write. L'utente ti conferma tutti e due;
- per leggere il registro dal PC `gh` vuole `read:packages`: `gh auth refresh -s read:packages` (uguale su Windows e su Linux).

### I5. Tag e note di rilascio (P06)
- Nome: `release-AAAA-MM-GG-HHMM` con data e ora attuali (es. `release-2026-12-01-1530`). Il tag delle immagini sarà `AAAA-MM-GG-HHMM-<hash>`, ricavato da questo (P05).
- Note: dal rapporto del passo I2, raggruppate per argomento, in italiano.
- Mostra nome e note e, dopo il sì, crea il tag annotato e invialo: `git tag -a <nome> -m "<note>"`, poi `git push origin <nome>`. L'hook chiede conferma: è voluto.

### I6. Immagini nel registro
- Segui la build con `node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-ci.mjs" <nome del tag> --commit <commit del tag>` fino all'esito. Se fallisce, riporta il passo e l'errore essenziale e fermati: il tag resta, la produzione non è toccata. Con un errore di permesso (passo «Check the write permission») ripeti il passo I4 per il pacchetto indicato e rilancia il workflow dallo stesso tag (`gh run rerun <id>`): il tag delle immagini resta lo stesso.
- Controlla che nel registro ci siano **tutte e due** le immagini con il tag atteso: `gh api /orgs/<org>/packages/container/<sito>-backend/versions --jq '.[0].metadata.container.tags'` e lo stesso per `<sito>-frontend` (serve `read:packages`).
- **Documentazione del codice in PDF e release su GitHub (G16)**:
  1. Genera il PDF: `node "${CLAUDE_PLUGIN_ROOT}/scripts/code-docs.mjs" --tag <nome del tag> --json` (capitoli di `docs/codice/`, indice, capitolo delle tabelle dai `db_comment`; Chrome o Edge del PC, uguale su Windows e Linux). Il PDF va nella cartella temporanea, mai nel progetto, e non si committa. Riporta i capitoli, le tabelle e i `db_comment` che mancano (D62).
  2. Se il PDF manca (nessun `docs/codice/`, Chrome/Edge non trovato, errore), dillo con il motivo e chiedi all'utente se procedere senza.
  3. Mostra titolo (`Rilascio <nome del tag>`), note (quelle del passo I5) e file allegato, e **solo dopo il sì dell'utente in quel momento** crea la release sul tag: `gh release create <nome del tag> <percorso del PDF> --title "Rilascio <nome del tag>" --notes-file <file delle note>` (senza PDF, se l'utente ha detto di procedere senza). `release.yml` non la crea: pubblica solo le immagini.

### I7. Chiusura del modo `immagini`
- `HANDOFF.md`: data, tag del rilascio, tag delle immagini, cosa contiene; se il server non è aggiornato, la nota «produzione ancora a `<riga In produzione:>`, aggiornamento del server in `docs/prossimo-rilascio.md`».
- `docs/prossimo-rilascio.md`: in cima il tag delle immagini da installare e l'elenco del passo I2.
- **Pulizia dei documenti (Q07)**: storico di `HANDOFF.md` in `docs/HISTORY.md`, documenti di lavoro i cui problemi sono corretti (es. `docs/problemi-regole.md`), note temporanee superate di `PROGETTO.md`; elenca all'utente cartelle vuote e file non più usati.
- **Chiusura della standardizzazione (Q26)**, se non è già stata fatta al passo I1: prima le fasi del piano non ancora fatte in `docs/lavori-futuri.md` (con il motivo e la regola), poi togli `docs/standardizzazione.md`, le righe dei rami e della catena delle verifiche da `HANDOFF.md` (resta `Ultima verifica:`), le deroghe a tempo scadute da `PROGETTO.md`, i commenti con numeri di fase o rami `std/` dal codice, i documenti di lavoro; scrivi in `HANDOFF.md` la riga `Standardizzazione completata: fmc-standards <versione>, rilascio <tag>, <data>` e in `docs/HISTORY.md` un riassunto di poche righe. Elenca i rami `std/*` già uniti e, con il sì dell'utente, cancellali in locale e su GitHub.
- Mostra le dimensioni prima e dopo e il diff, poi proponi il commit con `/fmc:commit`. Riporta: fatto / da fare / fallito.

## Modo `server`

### S1. Cosa si installa
- Tag delle immagini da installare: da `docs/prossimo-rilascio.md` o dall'utente. Le immagini devono essere nel registro (passo I6).
- Se dall'ultimo rapporto sono uscite altre immagini, o la riga `In produzione:` è cambiata, rifai il rapporto dei rischi con `fmc:release-checker` (da ciò che gira adesso) e aggiorna l'elenco.

### S2. Elenco unico delle operazioni (Q07)
Mostra all'utente `docs/prossimo-rilascio.md` **intero e in ordine**, nelle quattro sezioni:
1. **Senza fermare il sito**: letture sul server, query in sola lettura, servizi da installare prima (P12: `install.sh` del servizio, o per un servizio condiviso gli script di fmc-standards), variabili `.env` nuove (le chiavi vecchie restano fino al rilascio dopo: le legge l'immagine precedente);
2. **Prima dell'aggiornamento**: prova generale (S3), prova delle migrazioni sulla copia (S4), conferme che servono (backup fuori dal server per le migrazioni irreversibili);
3. **Durante l'aggiornamento**: il comando `update-site.sh` con i file nginx, se sono cambiati (S5);
4. **Dopo l'aggiornamento**: controlli, servizi da togliere, chiavi `.env` da togliere al rilascio dopo.

Poi le **operazioni pianificate** (P17, P20): se il rilascio cambia `deploy/schedule.yml`, mostra le differenze (backup e manutenzioni aggiunti, cambiati, tolti) e chiedi all'utente di confermare che lo schedulatore del server le ha prese; senza `deploy/schedule.yml`, la sezione «Operazioni pianificate» di `docs/prossimo-rilascio.md`: l'utente conferma che sul server ci sono tutte, con il comando e la frequenza scritti.

Chiedi una conferma per sezione, non per voce, e segna nel file le voci fatte.

### S3. Prova generale in locale (P08, X22)
Se sul PC c'è Docker, proponi la prova generale con dati finti, prima di toccare il server:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/rehearsal.mjs" --old <tag in produzione> --new <tag nuovo> --path /it/ --path /en/`

(uguale su Windows e su Linux; dalla radice del progetto; immagini private: prima `docker login ghcr.io` con un token `read:packages`). Con `--env CHIAVE=valore` le chiavi che le impostazioni richiedono senza default nel `.env.example`; con `--data <fixture>` dati finti. Riporta le righe `PASS`/`FAIL` e la riga finale. Un `FAIL` su «NOT NULL column without a database default» vuol dire che l'immagine precedente non potrebbe più inserire righe: il ritorno indietro non sarebbe sicuro (P11). Dillo e chiedi se correggere prima (`db_default` in un rilascio nuovo) o procedere sapendolo. Senza Docker dillo e passa oltre.

### S4. Prova delle migrazioni sulla copia del database (P08)
Se il rilascio contiene migrazioni: scrivi all'utente il comando, a sito acceso, e aspetta l'esito con il tempo impiegato:

`~/sites/update-site.sh <sito> <tag> --test-migrations`

Con la prova fallita il rilascio si ferma: produzione non toccata. Senza migrazioni, dillo e passa oltre.

### S5. Aggiornamento (P09)
Lo fa l'utente. Scrivigli il comando, con i file nginx solo se `NGINX.CONF` o i suoi snippet sono cambiati da ciò che gira (dal rapporto):

`~/sites/update-site.sh <sito> <tag> [--nginx <NGINX.CONF copiato sul server>] [--snippet <snippet>]...`

Lo script scarica le immagini, tiene le copie per il ritorno indietro (immagine, compose, nginx, file del frontend), copia i file nginx e li prova con `nginx -t`, ferma il backend, fa il backup, avvia l'immagine nuova (che esegue `migrate`), scambia i file del frontend e ricarica nginx insieme. Su un server che non usa ancora il modello, scrivi i passi equivalenti a mano nello stesso ordine. Attendi che l'utente ti incolli l'output.

### S6. Controllo finale (P10)
- L'output dice `health check: /api/health/ answers 200` e la riga `In produzione: ...`.
- La home del sito e la pagina di login dell'area riservata rispondono, nelle due lingue.
- Se qualcosa non va: riporta cosa non risponde e scrivi il comando del ritorno indietro (P11): `~/sites/update-site.sh <sito> --rollback`. Il backup del database si ripristina solo se tornare indietro non basta, e solo su richiesta dell'utente.

### S7. Chiusura del modo `server`
- **`PROGETTO.md`**: la riga `- In produzione: <tag> (<commit>), <data>` (dall'output dello script, o dopo un ritorno indietro con il tag precedente); lo **stato in produzione** della tabella Servizi (`installato <immagine:versione> il <data>`, righe dei servizi tolti cancellate).
- `HANDOFF.md`: data, tag installato, passi fatti a mano; via la nota «produzione ancora a...».
- `docs/prossimo-rilascio.md`: le voci fatte nello storico (`docs/HISTORY.md`); restano solo quelle «al rilascio dopo» e, finché il sito non ha `deploy/schedule.yml` (P20), la sezione Operazioni pianificate (P17).
- Mostra il diff e proponi il commit con `/fmc:commit`. Riporta: fatto / da fare / fallito.

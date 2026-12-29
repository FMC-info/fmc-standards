# Guida all'uso del plugin fmc

## 1. Preparazione (una volta sul PC)

1. **Claude Code da riga di comando**, versione **2.1.354 o successiva** (la chiedono i modelli Opus 5.6 e Sonnet 5.6 degli agenti e l'impegno passato all'avvio di un agente; `claude --version` la mostra, `claude update` la aggiorna, uguali su Windows e su Linux). L'app desktop ha il suo Claude Code incorporato, ma non mette il comando `claude` nel terminale: senza, i comandi `claude plugin ...` (aggiornare il plugin a mano, validarlo) danno «not recognized» o «command not found», e non li può lanciare nemmeno Claude dall'app. Non servono diritti di amministratore.
   - **Windows** (PowerShell):
     ```powershell
     irm https://claude.ai/install.ps1 | iex
     ```
     Se l'installazione finisce con «`C:\Users\<utente>\.local\bin` is not in your PATH», aggiungi la cartella al PATH del tuo utente, poi chiudi **tutti** i terminali (anche Windows Terminal) e riaprili:
     ```powershell
     [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path","User") + ";$env:USERPROFILE\.local\bin", "User")
     ```
   - **Linux** (bash):
     ```bash
     curl -fsSL https://claude.ai/install.sh | bash
     ```
     Se dice che `~/.local/bin` non è nel PATH, aggiungilo e apri un terminale nuovo:
     ```bash
     echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
     ```

   Controlla in un terminale nuovo con `claude --version` (deve stampare un numero di versione). La versione da terminale e l'app desktop usano la stessa cartella (`C:\Users\<utente>\.claude` su Windows, `~/.claude` su Linux): impostazioni, plugin e marketplace sono in comune, quindi ciò che installi o aggiorni da una parte vale anche per l'altra.
2. **Plugin.** Nel file `settings.json` della cartella `.claude` (`C:\Users\<utente>\.claude\settings.json` su Windows, `~/.claude/settings.json` su Linux) aggiungi (dentro le graffe esterne, con le virgole giuste):
   ```json
   "extraKnownMarketplaces": {
     "fmc-standards": { "source": { "source": "github", "repo": "FMC-info/fmc-standards" } }
   },
   "enabledPlugins": { "fmc@fmc-standards": true }
   ```
   Da terminale si può fare anche con `claude plugin marketplace add FMC-info/fmc-standards` e `claude plugin install fmc@fmc-standards`. Il file vale per il terminale e per la scheda Code dell'app desktop.
   **Repository privato** (lo diventerà; decisione del 29/12/2026): il plugin si scarica con le credenziali di git del PC, senza chiedere niente a schermo. Una volta sola, prima di aggiungere il marketplace (stessi comandi su Windows e su Linux): `gh auth login`, poi `gh auth setup-git`. Se sul PC c'è una chiave SSH valida per github.com Claude Code clona con quella; per usare sempre HTTPS imposta la variabile d'ambiente `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`. Le stesse credenziali servono a `claude plugin marketplace update`, a `claude plugin update` e all'aggiornamento automatico.
3. **Aggiornamento automatico.** In una sessione: `/plugin` → scheda **Marketplaces** → `fmc-standards` → **Enable auto-update**. Senza questo passo il plugin non si aggiorna da solo (per i marketplace non ufficiali è spento di default). Con l'aggiornamento attivo, la prima sessione dopo l'uscita di una versione la scarica e la sessione successiva la usa.
4. **Modello di base.** `"model": "opus"` in `settings.json`, oppure `/model opus` (nell'app desktop: Ctrl+Shift+I). L'impegno medium è già quello predefinito di Opus.
5. **Skill ufficiali di Angular**, nel terminale (poi si aggiornano da sole una volta al giorno):
   ```
   npx skills add https://github.com/angular/skills -g -a claude-code
   ```
6. **GitHub CLI (`gh`)**: serve a Claude per controllare la CI dopo un push e per seguire il rilascio (`/fmc:rilascio`, `fmc:release-checker`). Su Windows (PowerShell): `winget install --id GitHub.cli -e`; su Linux (Debian/Ubuntu): `sudo apt install gh`. Poi in un terminale nuovo `gh auth login` (GitHub.com, HTTPS, accesso dal browser), `gh auth refresh -s read:packages` (per controllare le immagini nel registro durante il rilascio) e `gh auth status` per controllare; questi tre comandi sono uguali su Windows e su Linux. L'accesso lo fai tu: Claude non vede né scrive il token.
7. Chiudi e riapri Claude Code (o l'app desktop).

Per controllare: scrivendo `/` compaiono i comandi `fmc:...`; `claude plugin list` (o, nell'app, Impostazioni → Plugin) mostra `fmc` attivo con la sua versione. I plugin funzionano nelle sessioni locali, non in quelle cloud.

**Aggiornare il plugin a mano** (quando `/fmc:aggiorna-standard` dice che è uscita una versione nuova, o se l'aggiornamento automatico non è ancora passato). Nel terminale (PowerShell su Windows, bash su Linux: i comandi sono gli stessi), fuori da Claude Code:
```
claude plugin marketplace update fmc-standards
claude plugin update fmc@fmc-standards
```
Il primo rilegge l'elenco da GitHub (`Successfully updated marketplace: fmc-standards`), il secondo installa la versione nuova. Poi chiudi e riapri Claude Code o l'app desktop. Nell'app, `/plugin marketplace update` apre solo le impostazioni e il pulsante «Aggiorna» resta grigio finché il marketplace non è stato riletto: usa i due comandi.

## 2. Mettere un progetto sotto le regole (una volta per progetto)

Apri Claude Code nella cartella del progetto (quella che contiene `django/` e `angular/`) e scrivi:

```
/fmc:standardizza
```

Il comando lavora a **macro-parti** e va bene anche per un sito fatto da altri:
1. **analizza** il progetto senza cambiarlo e scrive un rapporto unico in `docs/standardizzazione.md`: cosa non segue le regole, cosa va nei pacchetti condivisi, i rischi su dati, indirizzi delle pagine e grafica;
2. ti fa **tutte le domande in una volta**, ognuna con la sua proposta: rispondi una volta sola;
3. propone un **piano a 4-5 macro-parti**, ognuna su un suo ramo `std/N` (per esempio sicurezza e configurazione, backend, frontend e grafica, qualità e CI, produzione). Approvi piano e risposte insieme;
4. esegue **da solo** ogni macro-parte, ognuna in un agente nuovo (`fmc:executor`, su Opus) che parte dai file del progetto e non dalla conversazione: la conversazione principale resta corta e fa solo da regia. Un commit per fase e i test verdi; nelle fasi delicate (dati da convertire, accesso e permessi, indirizzi che cambiano, pacchetti condivisi) gli agenti che scrivono il codice lavorano con impegno alto. Si ferma e ti chiede solo se un test resta rosso dopo 3 tentativi, se serve una migrazione che cancella dati, se nasce una domanda che cambia il risultato o se servirebbe una deroga nuova o una regola da sospendere;
5. alla fine di ogni macro-parte verifica il ramo e lo pubblica su GitHub (mai su `main`); la regia controlla che commit, CI e `HANDOFF.md` tornino, poi ti chiede **un solo ok**, con cosa ha fatto, cosa resta, cosa non è riuscito e l'elenco delle prove da fare a mano (pagine anche dal telefono, a 390 px).

Non porta mai niente su `main` e non rilascia: alla fine il rilascio lo fai con `/fmc:rilascio`. Se preferisci approvare una fase alla volta, dillo: dopo il piano le fasi si eseguono con `/fmc:task fase N di docs/standardizzazione.md`.

## 3. Il lavoro di tutti i giorni

Scrivi `/fmc:task` seguito da cosa vuoi, in italiano:

```
/fmc:task aggiungi il campo "data di scadenza" ai contratti, visibile nella tabella di gestione
/fmc:task fase 1 di docs/standardizzazione.md
```

Claude:
1. cerca il codice coinvolto (agente explorer, su Haiku), se la richiesta non dice già dove; le cose che non trova le fa confermare all'auditor;
2. se il lavoro è grande, prepara un piano a fasi (architect, su Opus) e te lo fa approvare;
3. scrive il codice (backend e frontend, su Sonnet), anche in parallelo; le migrazioni con conversione di dati le scrive e le prova avanti e indietro su PostgreSQL il migrator (su Opus);
4. lancia test e lint (tester) e, se il lavoro è invasivo, una revisione indipendente (reviewer);
5. ti mostra il diff con una spiegazione del codice nuovo e aspetta il tuo ok;
6. fa il commit e il push (durante una standardizzazione solo il commit: il push del ramo arriva a fine macro-parte).

Tu intervieni solo per approvare il piano (se c'è) e il diff.

## 4. Gli altri comandi

| Comando | Quando |
|---|---|
| `/fmc:nuova-entita Contratto crm` | Aggiungere una tabella: modello, API, permesso, test e pagina di gestione |
| `/fmc:nuovo-endpoint crm POST /api/crm/manage/contracts/<id>/renew/` | Aggiungere un endpoint o un'azione a una vista che c'è già: permessi, test scritti insieme, servizio Angular |
| `/fmc:nuova-pagina rinnovi /rinnovi staff` | Aggiungere una pagina su misura: componente, rotta con titolo e guard, voce di menu, spec, controllo nel browser |
| `/fmc:task piano <lavoro>` | Scrivere solo il piano, in `docs/piani/`, per un'altra sessione o per dopo |
| `/fmc:ux-varianti <punto dell'interfaccia>` | Vedere 2-3 alternative affiancate, con il CSS vero del sito, prima di scegliere e implementare |
| `/fmc:ux-feedback` | Correggere i punti segnalati con la modalità revisione (note in `docs/ux-review/`) |
| `/fmc:commit` | Fare il commit di modifiche fatte a mano o fuori da `/fmc:task` |
| `/fmc:verifica [rilascio]` | Controllo delle regole: script veloce, test e un revisore per ogni area toccata; con `rilascio` tutto dall'ultimo rilascio |
| `/fmc:rilascio [immagini\|server]` | Portare in produzione il lavoro. `immagini`: rapporto dei rischi (agente release-checker) da ciò che gira in produzione, chiusura della standardizzazione, unione su main, tag `release-...`, immagini nel registro. `server`: elenco unico delle operazioni in quattro sezioni, prova generale in locale con Docker, prova delle migrazioni sulla copia del database, comando `update-site.sh`, controllo finale, riga `In produzione:` in `PROGETTO.md`. Senza argomento fa i due di fila. Se la riga `In produzione:` manca, ti chiede l'output di due comandi sul server |
| `/fmc:rilascio` da un ramo `hotfix/` | Correzione urgente (sicurezza o perdita di dati): rapporto con il tag in produzione prima della correzione, immagini costruite dal ramo, solo quella che cambia, con un tag `hotfix-...` o, senza il workflow delle immagini, con lo script di build lanciato da una cartella con lo stesso nome del progetto; sul server `update-site.sh <sito> <tag> --only frontend` (o `backend`), che lanci tu. La pull request verso `main` si unisce dopo la tua prova in produzione. Mai file copiati a mano sul server |
| `/fmc:aggiorna-standard` | Quando Claude ti avvisa che le regole del progetto sono più vecchie del plugin |
| `/fmc:avvia-server [lan\|stato\|stop]` | Avviare insieme e in background i server di sviluppo (Django e Angular), solo quelli spenti, con i log in `.claude/dev-servers/`; `lan` li rende raggiungibili da un telefono sulla stessa rete e stampa gli indirizzi del PC (l'indirizzo va in `DJANGO_ALLOWED_HOSTS` del `.env`, che cambi tu); `stato` dice quali rispondono, `stop` li ferma. Porte e passi del sito in `"devServers"` di `.claude/fmc.json`. Non lancia `migrate` e non tocca `.env` |
| `/fmc:stato` | Vedere dove sta il progetto: versione delle regole, rami `std/`, ultima verifica, CI, fermi |
| `/fmc:nuovo-sito clienteX` | Iniziare un progetto nuovo già a regola, dai materiali in `design/` |
| `/fmc:importa-stile` | Portare nel progetto la grafica dell'HTML che hai messo in `design/reference/` |

Puoi anche chiamare un agente da solo, scrivendo per esempio "usa fmc:reviewer sul diff". Quanto lavorano gli agenti lo dice `node <plugin>/scripts/agents-report.mjs` dalla radice del progetto (uguale su Windows e su Linux): per ogni agente quante volte è partito, fallimenti, riprese per una correzione, tempo medio e strumenti usati, dal registro `.claude/agents-log.jsonl` (fuori da Git). Per guardare le pagine nel browser c'è `fmc:ui-check`: apre le pagine toccate a 390 e 1280 px con l'utente giusto e riporta scorrimento orizzontale, errori in console e chiamate fallite. Usa Playwright di `.mcp.json` e i comandi della sezione «Avvio in sviluppo» di `PROGETTO.md`. `/fmc:task` lo lancia quando una fase cambia un comportamento o i permessi; per i cambi solo di stile bastano le schermate di `scripts/visual-check.mjs`, senza agente. Per un'anteprima del PDF della documentazione del codice (G16), dalla radice del progetto: `node <plugin>/scripts/code-docs.mjs` (uguale su Windows e su Linux; serve Chrome o Edge). Il PDF finisce nella cartella temporanea e il comando ne stampa il percorso; al rilascio lo genera e lo allega `/fmc:rilascio`.

**Invarianti di dominio e decisioni.** Le regole di prodotto di un progetto (chi vede cosa, cosa non succede mai da solo) stanno nella sezione «Invarianti di dominio» di `PROGETTO.md`, o in `docs/invarianti.md` quando sono tante (allora in `PROGETTO.md` resta solo il rimando), ognuna con il suo test di guardia; il perché sta in `docs/decisioni.md`, il registro delle decisioni (una voce superata si segna, non si cancella). L'agente `fmc:domain-reviewer` le rilegge sul diff: lo lanciano da soli `/fmc:task` e `/fmc:verifica` quando il diff tocca i file di un'invariante.

**Connettori MCP del progetto** (`.mcp.json`, creato da `/fmc:nuovo-sito` e `/fmc:standardizza`): Context7, per la documentazione aggiornata di Django, DRF e Angular, e Playwright, per aprire le pagine nel browser. Si avviano con `npx` (serve Node). Il file è diverso per sistema:
- Windows: `"command": "cmd"`, `"args": ["/c", "npx", "-y", "@upstash/context7-mcp@4.2.0"]`
- Linux: `"command": "npx"`, `"args": ["-y", "@upstash/context7-mcp@4.2.0"]`

La prima volta Claude Code chiede se attivare i server del progetto: rispondi sì.

## 5. Grafica da un HTML di riferimento

Metti l'HTML e i suoi file (css, js, immagini, font) nella cartella `design/reference/` del progetto; logo in `design/logo/`, foto vere in `design/images/`. Poi `/fmc:importa-stile`: l'agente stylist ricava colori, font e sezioni, li rifà in Angular con Tailwind e confronta gli screenshot del riferimento e del sito a 390, 768 e 1440 px, fino a tre giri. Ti mostra gli screenshot affiancati e il diff prima del commit.

Per un sito nuovo, nella cartella `design/` aggiungi anche `brief.md` (sezioni fisse e da database, dati aziendali): `/fmc:nuovo-sito` lo usa per il piano dei contenuti.

## 6. Cosa succede da solo

- **Prima di ogni modifica**: Claude non può scrivere nel `.env`, mettere password o token nel codice, modificare una migrazione già committata o cambiare `.claude/standards/`. Se ci prova viene bloccato e gli viene detto cosa fare. Unica eccezione sulle migrazioni (D29): quando un'app si rinomina o si sposta e una migrazione committata importa una funzione del progetto, Claude può sostituire quell'import con una copia identica della funzione; il controllo verifica che nient'altro cambi e ti chiede conferma mostrandoti il diff. Le password finte sono ammesse nei test, in `testing.py`, `factories.py` e `fixtures/`.
- **Prima di ogni comando** (Bash o PowerShell): gli stessi divieti valgono anche per i comandi (niente `cat .env`, `sed -i` su una migrazione committata...). Inoltre `git add -A` / `git add .` e il push forzato sono bloccati; un commit o un push su `main` e i comandi che buttano via lavoro (`reset --hard`, `clean -f`, `branch -D`...) ti chiedono conferma. Gli agenti di sola lettura (explorer, architect, reviewer, domain-reviewer, auditor, updater) possono lanciare solo comandi che leggono.
- **Prima di ogni lettura** (strumenti Read e Grep): Claude non può leggere il `.env` vero né cercarci dentro, nemmeno con una ricerca larga come `**/*.env*`. Le regole `permissions.deny` di `.claude/settings.json`, aggiunte da `/fmc:standardizza` e `/fmc:aggiorna-standard`, fanno lo stesso da parte di Claude Code.
- **Dopo ogni modifica**: ruff formatta il file Python e segnala solo gli errori di sintassi; eslint sistema i file Angular. Import inutilizzati e ordine degli import si controllano a fine risposta, così un import scritto prima del suo uso non viene cancellato.
- **Alla fine di ogni risposta**: se ha modificato file, `ruff check --fix` sui file Python cambiati, il controllo veloce delle regole (`check-rules`: nomi italiani, colori scritti a mano, `any`, import con `../`...), poi tutta la suite di test Django (per qualunque modifica in `django/`) e i test Angular (per qualunque modifica in `angular/`, configurazione compresa). Se falliscono, Claude continua finché non li sistema o ti spiega perché falliscono. Finché un agente sta ancora lavorando i test aspettano.
- **Verso la produzione**: creare o inviare un tag, `ssh`/`scp` verso il server, `update-site.sh` e `docker push` ti chiedono sempre conferma.
- **Dopo un aggiornamento del plugin** chiudi e riapri Claude Code: gli script nuovi valgono subito, ma comandi e agenti restano quelli caricati all'apertura della sessione.
- **All'apertura**: le skill di Angular si aggiornano una volta al giorno; se le regole del progetto sono vecchie, Claude te lo dice.

I controlli di stile e i test partono solo nei progetti già standardizzati.

**Impostazioni per progetto** (facoltative), in `.claude/fmc.json` del progetto:
```json
{ "angularTests": true }
```
I test di Django usano sempre `config/settings/test.py` (SQLite in memoria, email e cache isolate): non servono variabili. Il vecchio `djangoTestEnv` vale solo per i progetti che non hanno ancora quel file. `"angularTests": false` spegne i test Angular a fine risposta. `"developsPackages": true` permette a Claude di modificare i repository `fmc-django` e `fmc-ui` da questo progetto: va messo solo nei progetti che sviluppano i pacchetti (oggi fmcinfo). Senza, Claude li legge ma non li cambia (K05). `"packageRepositories"` dice dove stanno sul PC i repository dei pacchetti, con il percorso relativo alla radice del progetto, ed è indipendente da `developsPackages` (serve anche a chi li legge soltanto): `{ "packageRepositories": { "fmc-django": "../fmc-django", "@fmc/ui": "../fmc-ui" } }`. Gli agenti che confrontano il progetto con i pacchetti leggono lì e nella versione installata (virtualenv, `angular/node_modules/@fmc/ui`), mai nei modelli `templates/packages/` del plugin, che sono solo lo scheletro iniziale. `"auditIgnore"` elenca le vulnerabilità accettate di proposito, con la decisione in `PROGETTO.md`: un ID, oppure `{ "id": "PYSEC-...", "reason": "...", "until": "AAAA-MM-GG" }`. `fmc-check` fallisce quando la data è passata e avvisa quando un ID non compare più nel rapporto di pip-audit. Python e ruff si cercano nel virtualenv in `django/`, nella radice del progetto o nella cartella che la contiene.

## 6b. Programmi del plugin (senza intelligenza artificiale)
I comandi `/fmc:...` usano dei programmi per il lavoro meccanico: costano zero token e danno sempre lo stesso risultato. Si possono lanciare anche a mano dalla radice del progetto (in Claude Code, con `!` davanti):
- `node <plugin>/scripts/fmc-check.mjs`: tutti i controlli del progetto (backend, frontend, regole, audit delle dipendenze, configurazione di produzione) in contemporanea, una riga per controllo; `--serial` li fa in fila, `--no-audit` salta gli audit, `--postgres` ripete i test Django su un PostgreSQL usa e getta della versione di produzione (serve Docker). Non farlo passare da un filtro (`| tail`): l'esito è nella riga finale `fmc-check: N passed, N failed, N skipped`;
- `node .claude/standards/fetch-packages.mjs`: scarica in `django/vendor/` e `angular/vendor/` i pacchetti condivisi alla versione fissata dal progetto e ne controlla lo SHA-256 (K04); serve dopo un clone e dopo un cambio di versione, usa l'accesso a GitHub del PC (`gh auth login`) e il comando è uguale su Windows e su Linux;
- `node .claude/standards/check-production.mjs`: solo la configurazione di produzione (nginx, Dockerfile, `.dockerignore`, `check --deploy` con un `.env` finto); il comando è uguale su Windows e su Linux;
- `node <plugin>/scripts/diff-areas.mjs main`: cosa è cambiato rispetto a `main`, diviso per area;
- `node <plugin>/scripts/release-facts.mjs`: cosa andrebbe in produzione rispetto a ciò che gira adesso (riga `In produzione:` di `PROGETTO.md`);
- `node <plugin>/scripts/rehearsal.mjs --old <tag in produzione> --new <tag nuovo>`: prova generale del rilascio con Docker e dati finti (migrazioni, `NGINX.CONF` vero, stato del sito, manutenzione, immagine precedente sullo schema nuovo); `--plan` dice cosa userebbe senza avviare niente;
- `node <plugin>/scripts/sync-standards.mjs`: quali regole del progetto sono vecchie rispetto al plugin.
- `node <plugin>/scripts/status.mjs` (`/fmc:stato`), `dev-servers.mjs` (`/fmc:avvia-server`), `env-check.mjs`, `commit-prep.mjs`, `update-report.mjs`, `wait-ci.mjs <ramo>`, `branch-close-check.mjs`, `stop-check.mjs`, `migration-roundtrip.mjs <app> <migrazione>`, `agents-report.mjs`: li usano i comandi; ognuno dice in testa cosa fa e come si lancia.

`<plugin>` è la cartella del plugin installato; dentro una sessione Claude la conosce già.

## 6c. Lavoro senza nessuno davanti (manutenzione)
Su un progetto già standardizzato, `/fmc:aggiorna-standard` e una nuova `/fmc:standardizza` vanno avanti da sole (profilo manutenzione) e si fermano solo per i problemi gravi: test rosso dopo 3 tentativi, migrazione distruttiva, correzione D29, rilievo grave di sicurezza o di un'invariante, CI rossa dopo una correzione. Alla fine c'è un riepilogo unico.

Perché nessun comando resti in attesa di una conferma:
1. Il progetto ha già, in `.claude/settings.json`, le regole `allow` per i comandi del flusso (script del plugin, `manage.py test`, `makemigrations`, `migrate`, ruff, `npm run`, `git add` e `git commit`, `gh run list` e `view`); `/fmc:aggiorna-standard` aggiunge quelle che mancano. Un commit su `main`, i push, i tag e la correzione D29 chiedono comunque la tua conferma: arrivano alla fine della fila.
2. Sul PC che fa la manutenzione, nelle **tue** impostazioni (non in quelle del progetto, dove Claude Code non la legge), metti `denyInsteadOfPrompting`: un comando non previsto viene rifiutato invece di aspettare, e l'esecutore lo scrive in `HANDOFF.md`. Il file è `%USERPROFILE%\.claude\settings.json` su Windows e `~/.claude/settings.json` su Linux; dentro, insieme a ciò che c'è già:
   ```json
   { "permissions": { "denyInsteadOfPrompting": true } }
   ```
   Toglilo quando lavori con Claude davanti: con questa impostazione non ti chiede più niente, rifiuta.
3. Avvia Claude Code accettando da solo le modifiche ai file. Il comando è lo stesso su Windows (PowerShell) e su Linux:
   ```
   claude --permission-mode acceptEdits
   ```
   Mai `--dangerously-skip-permissions` (`bypassPermissions`): è solo per macchine isolate.

**Prova dei permessi** (una volta, prima di contarci): dalla cartella del plugin clonato lancia `node scripts/permission-probe.mjs`, uguale su Windows e su Linux. Fa quattro richieste brevi a Claude Code su un progetto finto in una cartella temporanea e dice quali comandi sono partiti senza conferma: la regola del modello, l'«allow» da un hook di plugin in modo normale e in modo auto, e un controllo che deve restare fermo. Manda la tabella alla chat delle regole.

## 7. Cambiare modello o impegno per un lavoro

- Per una sola sessione: `/model sonnet` o `/effort high`.
- Gli agenti usano sempre il loro modello, scritto nel loro file in `agents/`.

## 8. Cambiare una regola

Le regole non si cambiano dentro un progetto. O la cambi in `fmc-standards` (vale per tutti i progetti), o scrivi l'eccezione nella tabella Scelte e deroghe di `PROGETTO.md` (vale per quel progetto). Puoi chiederlo a Claude: "aggiungi a PROGETTO.md la deroga: USE_TZ = False perché...".

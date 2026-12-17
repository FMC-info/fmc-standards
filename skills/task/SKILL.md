---
name: task
description: Esegue un lavoro in un progetto FMC con il flusso standard - esplora, progetta se serve, scrive backend e frontend, testa, rivede, mostra il diff e fa il commit dopo l'approvazione.
argument-hint: "[piano] <descrizione del lavoro>"
disable-model-invocation: true
---

# /fmc:task

Lavoro richiesto: $ARGUMENTS

**Modo piano.** Se la richiesta comincia con `piano`, o l'utente chiede un piano da passare a un'altra sessione o da fare dopo, esegui solo i passi 0-2 e scrivi il piano in un file, senza scrivere codice (sezione «Modo piano» in fondo).

Segui questi passi. Tieni la conversazione principale corta: il lavoro di lettura e scrittura lo fanno gli agenti, tu coordini e riporti.

**Lavoro piccolo** (1-3 file di una sola app, niente migrazioni, permessi o autenticazione): fallo direttamente nella conversazione principale, senza agenti; restano obbligatori test, diff e approvazione (passi 4, 6, 7).

0a. **Fermi.** Prima di ogni push, unione su `main` o rilascio leggi la sezione **In attesa** di `HANDOFF.md`: se c'è un fermo che riguarda l'azione, fermati e ricordalo all'utente (Q14). Se l'utente ti dice di aspettare, scrivilo subito lì, con data e motivo. Prima di unire o inviare su `main`, anche se l'utente lo chiede, lancia `/fmc:verifica main` sul lavoro committato: si unisce solo con esito `PULITO` o `SOLO AVVISI` (Q24; il guard lo controlla). Se `docs/standardizzazione.md` dice `Stato: in corso`, non proporre mai `main`: quando le fasi del ramo sono finite, chiudi il ramo come dice Q26 di `workflow.md` (fmc-check, `/fmc:verifica <ramo precedente>`, pulizia dei documenti Q07, CI, push, riga in `HANDOFF.md`) e proponi il ramo successivo del piano, che parte da questo.
0b. **Ripresa.** Se `HANDOFF.md` dice che un lavoro è in corso o `git status` mostra modifiche non committate, è una ripresa: leggi In corso di `HANDOFF.md` e l'ultimo commit, ricontrolla la fase lasciata a metà (diff e test) prima di proseguire, e dillo all'utente.
0c. **Ambiente.** Prima di tutto lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/env-check.mjs"` dalla radice del progetto: `git status` (pulito, o modifiche note all'utente), ramo corrente, virtualenv del progetto con `python` e `ruff`, `node` e `angular/node_modules`, `docker` e `gh` (questi due contano solo se il lavoro li richiede). Se manca qualcosa, dillo subito e chiedi come procedere invece di scoprirlo a metà.

1. **Capire.** Lancia `fmc:explorer` per sapere dove si trova il codice coinvolto (più esploratori in parallelo se le domande sono indipendenti). Se il suo rapporto ha una sezione «Da verificare (assenze)» e una di quelle assenze cambia il lavoro, falla confermare a `fmc:auditor` prima del piano: l'explorer dice dove stanno le cose, le assenze le conferma l'auditor (T19). **Saltalo** quando la posizione è già nota: la richiesta nomina i file, oppure è la fase di un piano (`docs/piani/`) con `percorso:riga`; in quel caso apri tu i file indicati e controlla che le righe corrispondano. Se la richiesta è ambigua in un modo che cambia il risultato, chiedi all'utente: tutte le domande insieme, **prima** del piano (Q09).
2. **Progettare (solo se il lavoro è grande).** Se tocca più di 3-4 file, più app, migrazioni con dati, autenticazione o entrambi i lati, lancia `fmc:architect` e mostra all'utente **il piano completo e le domande aperte** dell'architetto. Le domande le chiude l'utente, non tu. Attendi l'approvazione del piano, **anche in modo autonomo** (Q08, Q09).
3. **Scrivere.** Per ogni fase lancia `fmc:backend` e/o `fmc:frontend` con le istruzioni della fase. Se la fase ha una migrazione con conversione di dati, la migrazione la scrive e la prova **`fmc:migrator`** (avanti e indietro su PostgreSQL, P11), dopo i modelli di `fmc:backend` (Q52). Se i due lati sono indipendenti, lanciali in parallelo. **Impegno per fase (T13)**: avvia backend, frontend e tester con `effort: high` quando la fase tocca almeno uno di questi casi: migrazioni con conversione di dati; autenticazione, permessi o sessioni; URL pubblici o API che cambiano; codice dei pacchetti condivisi (`fmc-django`, `@fmc/ui`). Negli altri casi non passare `effort`: vale quello del file dell'agente. Il modello non si cambia mai. Nel riepilogo della fase di' quali agenti hanno usato `high` e perché.
4. **Testare.** Se la fase ha aggiunto codice senza test, `fmc:tester` scrive quelli che mancano (con la prova che falliscono, Q12). Poi lancia tu `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs"` dalla radice del progetto: una riga per controllo e solo gli errori essenziali, senza agente. Se qualcosa fallisce, rimanda la correzione all'agente che ha scritto il codice e ritesta, finché è verde; **al massimo 3 giri**, poi fermati e riporta all'utente l'errore, cosa hai provato e cosa proponi.
   - **Giri di correzione**: riprendi **lo stesso agente** con `SendMessage` e il suo ID (lo ricevi quando l'agente finisce): ha ancora tutto il contesto della fase, quindi gli passi solo le righe `FAIL` di `fmc-check` con il dettaglio dell'errore e, se serve, `git diff -- <file>` della parte da correggere. Se non si può riprendere (ID perso, sessione riavviata), lancia un agente nuovo con solo l'errore, il diff della fase e i file coinvolti, non tutta la fase. Vale anche per le correzioni chieste dal revisore al passo 5.
   - **Pagine**: se la fase cambia un **comportamento** o i **permessi** nel frontend (cosa succede a un clic, cosa vede un ruolo, un form, una rotta), lancia **`fmc:ui-check`** sulle pagine toccate (390 e 1280 px, con l'utente del ruolo giusto). Se cambia **solo lo stile** (classi, token, spaziature, testi), basta `node "${CLAUDE_PLUGIN_ROOT}/scripts/visual-check.mjs" --site <indirizzo della pagina> --out .claude/visual-check --widths 390,1280` con i server avviati: schermate da guardare e controllo dello scorrimento orizzontale, senza agente.
5. **Rivedere.** Ogni fase che cambia codice passa da `fmc:reviewer`, con `effort: high` solo nei casi T13 del passo 3 e senza `effort` negli altri (vale `medium` dal file dell'agente); se tocca un file elencato accanto a un'invariante di dominio (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è), in parallelo anche da `fmc:domain-reviewer`, con lo stesso comando del diff; basta il tester solo per la formattazione automatica (Prettier, `ruff format`) e per i documenti. Passa al revisore il comando esatto per vedere le modifiche (`git diff <commit di partenza>..HEAD -- <file>` o `git diff -- <file>` per quelle non committate), l'elenco dei file e l'ultimo esito di `fmc-check` del punto 4 (le righe `PASS`/`FAIL`/`SKIP`): il revisore non ricontrolla ciò che gli script coprono. Fai correggere i problemi segnalati all'agente che ha scritto il codice; se le correzioni sono più di qualche riga, **rilancia il reviewer** sul diff corretto: una correzione può introdurre un problema nuovo.
   - Mentre tester e revisore lavorano **non modificare file**: leggerebbero una versione a metà. Aspetta il loro esito.
   - **Non fidarti dei rapporti sui test**: quando un agente dice di non aver cambiato asserzioni o di non aver tolto test, controlla tu con `git diff` sui file di test (righe con `assert`, `expect`, `def test_`, `it(`) prima di approvare la fase.
   - Le correzioni più lunghe di qualche riga le scrive l'agente del suo lato, non la sessione principale.
6. **Approvare.** Mostra all'utente il diff completo della fase (`git diff`) e una spiegazione breve del codice nuovo. Se la fase aggiunge, cambia o toglie un servizio in un container proprio, dillo esplicitamente: andrà installato sul server al prossimo rilascio (P12). Attendi l'approvazione.
7. **Committare.** Dopo l'approvazione segui `/fmc:commit` per il commit della fase. Poi passa alla fase successiva.

Se l'utente ha chiesto il **modo autonomo** (`workflow.md`, Q08): lavora su un ramo, fai il commit di ogni fase con test verdi senza fermarti per l'approvazione, aggiornando nello stesso commit la sezione In corso di `HANDOFF.md` (fase fatta, prossima fase, decisioni prese), e chiedi una sola approvazione finale prima di portare il ramo su `main`. Mai migrazioni distruttive, deploy, push su `main` o modifiche al `.env` in modo autonomo.

Alla fine aggiorna `HANDOFF.md` se lo stato del progetto è cambiato e riporta: fatto / da fare / fallito.

## Modo piano
Il piano lo legge **a freddo** chi lo implementa: un'altra sessione, anche con un modello più piccolo, che non ha visto questa conversazione e non sa cosa hai già controllato. Se il piano è vago, improvvisa.

1. **Verifica prima di scrivere.** Ogni file, funzione o regola che citi l'hai aperta (con `fmc:explorer` o Read), con `percorso:riga` dalla radice del progetto: niente nomi a memoria. Se il lavoro tocca un'invariante di dominio (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è), scrivila nel piano con il suo test di guardia: chi implementa potrebbe non leggerla. Le decisioni di prodotto aperte le chiedi all'utente **prima** di scrivere (Q09), oppure vanno nel piano come domande bloccanti con le opzioni.
2. **Il file**: `docs/piani/<AAAA-MM-GG>-<slug>.md`, con questa struttura fissa:

```markdown
# <Titolo>

Stato: da implementare · Ramo: `<ramo>` · Scritto il <data>

## Contesto
Perché si fa e cosa c'è oggi, con `percorso:riga` verificati. Cosa succede all'utente adesso e cosa deve succedere dopo.

## Decisioni
Le scelte già prese (e da chi), con le alternative scartate in una riga. Le regole coinvolte, citate per codice e riassunte; le invarianti di dominio con il test di guardia.

## Fasi
### 1. <titolo>
- File: `percorso` — cosa cambia
- Fatto quando: <condizione verificabile: un test che passa, un comando, un comportamento>

## Da non toccare
File, comportamenti o test che sembrano collegati ma restano com'è, e perché.

## Verifica
- Test da lanciare (moduli precisi) e controlli (`fmc-check`)
- Prova manuale: utente, pagina, passi, risultato atteso
- Revisori prima del commit (`fmc:reviewer`, `fmc:domain-reviewer` se tocca un'invariante, `fmc:ui-check` se tocca il frontend)
```

   Le fasi sono **in ordine di esecuzione** e ciascuna verificabile da sola, così chi implementa si può fermare dopo ognuna con tutto verde; migrazioni nella fase del modello, test **nella stessa fase** del codice che verificano; niente codice completo, solo firme, nomi e punti di aggancio (un frammento solo dove la forma esatta conta). Date dei test nel 2099 o calcolate da oggi (Q27).
3. **Chiusura**: di' all'utente dove sta il piano, le fasi in una riga ciascuna e le domande rimaste aperte. Per implementarlo: una sessione nuova con `/fmc:task implementa docs/piani/<file>.md, una fase alla volta`. Chi chiude il lavoro riporta le decisioni in `docs/decisioni.md` e cancella il piano, che non resta nel repository a invecchiare.

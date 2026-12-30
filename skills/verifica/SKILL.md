---
name: verifica
description: Controlla il ramo corrente di un progetto FMC contro le regole - controllo veloce check-rules, test, poi un revisore per ogni area toccata dal diff (modifiche non committate, tutto dall'ultimo rilascio con "rilascio", o tutto da una base come main) - e riporta un elenco unico dal più grave, che comincia con l'intervallo di commit controllato. L'argomento è la base del confronto, non il ramo da verificare. Non corregge nulla.
argument-hint: "[rilascio | <base: ramo, tag o commit da cui confrontare il ramo corrente>]"
disable-model-invocation: true
---

# /fmc:verifica

Cosa si controlla: **sempre il ramo corrente** (`HEAD`). L'argomento ($ARGUMENTS) è la **base** del confronto, mai il ramo da verificare: per verificare `std/7-commenti` ci si mette su `std/7-commenti` (`git switch std/7-commenti`) e si dà la sua base, `/fmc:verifica main` o il ramo `std/` prima. Con `/fmc:verifica std/7-commenti` stando su `std/7-commenti` si confronta il ramo con sé stesso (0 commit), stando su un altro ramo si controlla la parte sbagliata.
- vuoto: le modifiche non ancora committate;
- `rilascio`: tutto ciò che è cambiato dall'ultimo tag `release-*` (`git describe --tags --abbrev=0 --match "release-*"`; se non c'è, tutto il progetto);
- una base, cioè un ramo, un tag o un commit (es. `main`): tutto ciò che il ramo corrente ha cambiato da lì, cioè `git diff $(git merge-base <base> HEAD)..HEAD` più le modifiche non committate. È il controllo da fare prima di unire un ramo su `main`.

## 0. Ambito e costo
- Lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/diff-areas.mjs" <base>` (vuoto, `main`, `rilascio`; `--from <commit>` per i soli commit dopo l'ultima verifica): la prima riga è l'**intervallo controllato** (`Range checked: <base>..<HEAD>, branch <ramo corrente> since <base>, N commit(s)`), poi i file divisi per area, con le regole di ognuna e i file senza area. Non elencare né smistare i file a mano.
- **Prima di tutto il resto, mostra all'utente l'intervallo**: ramo controllato, base, commit di partenza e di arrivo, numero di commit. Se lo script dà l'avviso `Warning: ... is the base, not the branch to check` (0 commit), fermati: l'argomento era quasi certamente il ramo da verificare e non la sua base; di' come rilanciare e non lanciare nessun controllo. Ogni area è un agente: su un ramo grande la verifica completa costa molto e può arrivare al limite di utilizzo.
- Se `HANDOFF.md` ha una riga `Ultima verifica:` con lo stesso riferimento e un commit che è ancora antenato di `HEAD`, proponi di far rivedere ai revisori solo i commit dopo quello (`<commit>..HEAD`): il resto è già stato rivisto. check-rules e `fmc-check` girano comunque su tutto. Con più di 150 file e nessuna verifica precedente, dillo all'utente prima di lanciare i revisori.

## 1. Controlli veloci (senza agenti, in parallelo fra loro)
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs"` (con `--since <tag>` per il rilascio): nomi italiani, colori scritti a mano, classi senza `fmc-`, `__all__`, `os.environ`, `../`, `any`, pulsanti senza `type`, script esterni, `deploy/schedule.yml` (P20: forma, chiavi, nomi e loro lunghezza, cron, timeout, comandi di management esistenti, argomenti ammessi, finestra dei backup). Le eccezioni del progetto stanno in `.claude/fmc.json` (`checkRules`).
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs" --no-rules` dalla radice del progetto, con `--postgres` se `PROGETTO.md` dice `PostgreSQL in produzione` e i commit da verificare toccano codice del backend che non è un test, migrazioni o requisiti (Q26, X23): ruff, formattazione, migrazioni mancanti, test Django, lint, Prettier, test Angular, build, audit delle dipendenze e configurazione di produzione (check-production), con una riga per controllo e solo le righe essenziali degli errori. Non serve un agente.

## 2. Revisori per area (dopo gli script, in parallelo, solo le aree toccate)
I revisori partono **quando i controlli del punto 1 sono finiti**, non insieme. Usa l'elenco di `diff-areas` (la tabella qui sotto è la stessa che usa lo script). Per ogni area con almeno un file lancia un `fmc:reviewer` con impegno (effort) `medium`, passandogli:
- **solo** i suoi file, le sue regole e il comando del diff;
- l'esito degli script: le righe `PASS`/`FAIL`/`SKIP` di `fmc-check` e gli errori di check-rules che riguardano i suoi file. Così non ricontrolla ciò che gli script coprono (l'elenco è nelle istruzioni del revisore) e giudica solo logica, permessi pensati male e casi limite. Un controllo saltato (`SKIP`) diglielo in chiaro: quella parte torna a lui.

Un'area senza modifiche non si lancia.

Insieme ai revisori per area, se il progetto ha invarianti di dominio scritte (`docs/invarianti.md`, o la sezione «Invarianti di dominio» di `PROGETTO.md` se quel file non c'è) e il diff tocca almeno un file elencato accanto a una di esse (o cambia ciò che una di esse protegge: dati in una risposta, un'azione su un record), lancia anche **`fmc:domain-reviewer`** con il comando del diff e l'elenco dei file (Q29). I suoi rilievi certi su un'invariante contano come **gravi**.

| Area | File | Regole da passare |
|---|---|---|
| Modelli e migrazioni | `models.py`, `choices.py`, `managers.py`, `migrations/`, `signals.py` | `django.md` (Modelli, App e dipendenze, Migrazioni), D28-D29 di `workflow.md` |
| API | `api/`, `serializers.py`, `views.py`, `permissions.py`, `urls.py`, `viewsets.py` | `django.md` (API), `auth.md`, tabella dei permessi di `docs/permessi.md` |
| Log, email, file e integrazioni | `common/logging/`, `emails.py`, `templates/**/email/`, `common/integrations/`, `apps/system/` | `audit-log.md`, `integrations.md`, `django.md` (Email e file) |
| Componenti Angular | `angular/src/app/**/*.ts`, `*.html` | `angular.md`, `ui.md`, `shared-code.md` |
| Stili e grafica | `*.css`, `*.scss`, `styles.css` | `styles.md`, `ui.md` |
| Testi e traduzioni | `locale/`, `*.xlf`, testi con `_()` o `i18n` | `general.md` (Lingua) |
| Configurazione e produzione | `config/settings/`, `.env.example`, `Dockerfile`, `docker-entrypoint.sh`, `deploy/`, `.github/`, `NGINX.CONF`, `environments/`, `package.json`, `requirements*.txt` | `config.md`, `production.md`, `quality.md` |

Un file che sta in due aree va a tutte e due. Ogni revisore riporta solo problemi reali, ognuno con `percorso:riga`, regola e correzione proposta, e dice se è **grave** (sicurezza, dati, permessi, migrazioni, regola esplicita violata) o un **avviso**.

**Controlli non eseguiti.** Un revisore lavora in sola lettura: se un suo comando viene bloccato da un hook, o gli manca uno strumento, non lo rifai al suo posto per aggirare il blocco (G17) e non lo lasci cadere. Lo rifai solo in un modo ammesso (lo strumento di ricerca o di lettura al posto della shell, un test del progetto, il browser); se non c'è, il controllo va nel rapporto come **non eseguito**, con il comando esatto e il messaggio del blocco. Un blocco che ferma un comando di sola lettura è un difetto del plugin: va anche in `docs/problemi-regole.md` del progetto.

## 3. Rapporto
Un elenco unico, senza doppioni:
1. errori di test, lint o build;
2. errori di check-rules;
3. problemi gravi dei revisori;
4. avvisi.

Per ognuno: file e riga, cosa non va, regola, correzione proposta.

In fondo, una sezione **Non eseguiti**: i controlli saltati dagli script (`SKIP`) e quelli che un revisore non ha potuto fare, ognuno con il motivo. Con almeno un controllo non eseguito l'esito non è mai `PULITO`: al più `SOLO AVVISI`, e la riga lo dice («N controlli non eseguiti»).

Prima di contare i problemi gravi, per ognuno guarda:
- se è **pianificato**: la regola ha una fase in `docs/standardizzazione.md` che non è ancora fatta, una voce in `docs/lavori-futuri.md` (lavori rinviati dopo la chiusura della standardizzazione), o una riga in Scelte e deroghe di `PROGETTO.md` (G11). Va in una sezione a parte, "Pianificati", con la fase, e non conta per l'esito. Se è un problema di sicurezza pianificato troppo avanti (dopo un rilascio), dillo;
- se c'era già sul riferimento (es. `main`) o lo introduce il diff: scrivilo accanto ("già su main" / "nuovo").

In cima, **prima di tutto**, l'intervallo controllato in una riga: `Intervallo: <commit base>..<commit HEAD>, ramo <ramo corrente> dalla base <base>, N commit` (dalla prima riga di `diff-areas`). Subito sotto l'esito in una riga: `PULITO`, `SOLO AVVISI` o `DA CORREGGERE`, con i numeri, contando solo i problemi non pianificati. Poi scrivi la riga in `HANDOFF.md` (In corso) con `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-stamp.mjs" <riferimento> <PULITO | SOLO-AVVISI | DA-CORREGGERE>`: lo script mette commit completo di `HEAD` e data, nella forma `- Ultima verifica: <riferimento> <commit> <AAAA-MM-GG> <esito>`, e rifiuta se ci sono modifiche non committate oltre a `HANDOFF.md`. Non scrivere la riga a mano. È l'unico file che la verifica modifica. Il guard la legge: `main` accetta un push, un'unione o una pull request solo se il contenuto è identico a quel commit (salvo `HANDOFF.md`) e l'esito non è `DA CORREGGERE` (Q24). Per questo la verifica si fa con le modifiche già committate: se ci sono file non committati, dillo e chiedi di committare prima. Non correggere nulla: chiedi all'utente se procedere con le correzioni (`/fmc:task`). Se `docs/standardizzazione.md` dice `Stato: in corso`, con esito buono il passo dopo non è `main` ma la chiusura del ramo e il ramo successivo (Q26).

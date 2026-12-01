---
name: verifica
description: Controlla un progetto FMC contro le regole - controllo veloce check-rules, test, poi un revisore per ogni area toccata dal diff (modifiche non committate, tutto dall'ultimo rilascio con "rilascio", o tutto da un ramo come main) - e riporta un elenco unico dal più grave. Non corregge nulla.
argument-hint: "[rilascio | <ramo, tag o commit>]"
disable-model-invocation: true
---

# /fmc:verifica

Cosa si controlla: $ARGUMENTS
- vuoto: le modifiche non ancora committate;
- `rilascio`: tutto ciò che è cambiato dall'ultimo tag `release-*` (`git describe --tags --abbrev=0 --match "release-*"`; se non c'è, tutto il progetto);
- un ramo, un tag o un commit (es. `main`): tutto ciò che è cambiato da lì, cioè `git diff $(git merge-base <ref> HEAD)..HEAD` più le modifiche non committate. È il controllo da fare prima di unire un ramo su `main`.

## 1. Controlli veloci (senza agenti, in parallelo)
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-rules.mjs"` (con `--since <tag>` per il rilascio): nomi italiani, colori scritti a mano, classi senza `fmc-`, `__all__`, `os.environ`, `../`, `any`, pulsanti senza `type`, script esterni. Le eccezioni del progetto stanno in `.claude/fmc.json` (`checkRules`).
- `fmc:tester` sulle stesse modifiche: ruff, formattazione, lint, test, build.

## 2. Revisori per area (in parallelo, solo le aree toccate)
Elenca i file del diff e assegnali alle aree. Per ogni area con almeno un file lancia un `fmc:reviewer`, passandogli **solo** i suoi file e le sue regole; un'area senza modifiche non si lancia.

| Area | File | Regole da passare |
|---|---|---|
| Modelli e migrazioni | `models.py`, `choices.py`, `managers.py`, `migrations/`, `signals.py` | `django.md` (Modelli, App e dipendenze, Migrazioni), D28-D29 di `workflow.md` |
| API | `api/`, `serializers.py`, `views.py`, `permissions.py`, `urls.py`, `viewsets.py` | `django.md` (API), `auth.md`, tabella dei permessi di `PROGETTO.md` |
| Log, email, file e integrazioni | `common/logging/`, `emails.py`, `templates/**/email/`, `common/integrations/`, `apps/system/` | `audit-log.md`, `integrations.md`, `django.md` (Email e file) |
| Componenti Angular | `angular/src/app/**/*.ts`, `*.html` | `angular.md`, `ui.md`, `shared-code.md` |
| Stili e grafica | `*.css`, `*.scss`, `styles.css` | `styles.md`, `ui.md` |
| Testi e traduzioni | `locale/`, `*.xlf`, testi con `_()` o `i18n` | `general.md` (Lingua) |
| Configurazione e produzione | `config/settings/`, `.env.example`, `Dockerfile`, `docker-entrypoint.sh`, `deploy/`, `.github/`, `NGINX.CONF`, `environments/`, `package.json`, `requirements*.txt` | `config.md`, `production.md`, `quality.md` |

Un file che sta in due aree va a tutte e due. Ogni revisore riporta solo problemi reali, ognuno con `percorso:riga`, regola e correzione proposta, e dice se è **grave** (sicurezza, dati, permessi, migrazioni, regola esplicita violata) o un **avviso**.

## 3. Rapporto
Un elenco unico, senza doppioni:
1. errori di test, lint o build;
2. errori di check-rules;
3. problemi gravi dei revisori;
4. avvisi.

Per ognuno: file e riga, cosa non va, regola, correzione proposta. In cima l'esito in una riga: `PULITO`, `SOLO AVVISI` o `DA CORREGGERE`, con i numeri. Non correggere nulla: chiedi all'utente se procedere con le correzioni (`/fmc:task`).

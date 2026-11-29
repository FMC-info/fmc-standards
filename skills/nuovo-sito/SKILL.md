---
name: nuovo-sito
description: Crea un nuovo progetto FMC Django + Angular già conforme alle regole fmc-standards.
argument-hint: "<nome-progetto>"
disable-model-invocation: true
---

# /fmc:nuovo-sito

Nuovo progetto: $ARGUMENTS

1. **Domande** (una volta sola, tutte insieme): nome del cliente, dominio, tipo (sito pubblico, gestionale o entrambi), lingue (multilingua di default), servizi esterni previsti.
2. **Piano.** Lancia `fmc:architect` per proporre la struttura iniziale seguendo le tabelle "Dove va ogni cosa" di `${CLAUDE_PLUGIN_ROOT}/rules/django.md` e `angular.md`. Mostra il piano e attendi l'approvazione.
3. **Backend** (`django/`): progetto con `config/settings/{base,dev,prod}.py` letti da `.env` con python-decouple, `.env.example` commentato, `common/`, `apps/account/` con il modello Utente del progetto, `apps/system/`, `requirements.txt` e `requirements-dev.txt` con versioni esatte, ruff configurato.
4. **Frontend** (`angular/`): `ng new` standalone, zoneless e strict con le skill ufficiali di Angular, Tailwind v4 e (per i gestionali) PrimeNG, alias `@core` e `@shared`, `engines` + `.npmrc`, Vitest, i18n con sorgente italiano, proxy verso il backend.
5. **Radice**: `CLAUDE.md`, `django/CLAUDE.md`, `angular/CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md` da `${CLAUDE_PLUGIN_ROOT}/templates/`; regole copiate in `.claude/standards/` con `VERSION`; `.gitattributes`, `.gitignore`, `.github/workflows/ci.yml` (job backend e frontend), Dockerfile dei due lati secondo `production.md`.
6. **Pacchetti condivisi**: quando esistono, installa `fmc-django` e `@fmc/ui` a versione fissata invece di copiarne il codice.
7. Lancia `fmc:tester`: il progetto vuoto deve passare lint, test e build.
8. Mostra il riepilogo e attendi l'approvazione prima del primo commit.

Usa sempre le ultime versioni stabili, verificandole prima di scriverle.

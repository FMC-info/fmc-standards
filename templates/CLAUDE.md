# {{PROJECT_NAME}}

Progetto FMC: backend Django + DRF in `django/`, frontend Angular in `angular/`.
Le regole comuni stanno in `.claude/standards/` (copia di fmc-standards, versione in `.claude/standards/VERSION`): non si modificano a mano, si aggiornano con `/fmc:aggiorna-standard`.

@.claude/standards/general.md
@.claude/standards/workflow.md

## Quando leggere le altre regole
- Backend: `django/CLAUDE.md` carica `django.md`, `config.md`, `auth.md`.
- Frontend: `angular/CLAUDE.md` carica `angular.md`, `styles.md`, `shared-code.md`.
- Docker, immagini, rilascio: `.claude/standards/production.md`.
- Test, lint, CI, accessibilità, SEO: `.claude/standards/quality.md`.

## Progetto
- Fatti e deroghe: @PROGETTO.md
- Stato del lavoro: `HANDOFF.md`

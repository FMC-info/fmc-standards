# Backend

@../.claude/standards/django.md
@../.claude/standards/config.md
@../.claude/standards/auth.md

Log di audit (signal, codici, gestore delle eccezioni): leggi `../.claude/standards/audit-log.md` prima di scriverne.

reCAPTCHA e servizi esterni: `../.claude/standards/integrations.md`.

Comandi, con percorsi assoluti e senza `cd` (G15): `ruff check <radice>/django` e `python <radice>/django/manage.py test <radice>/django --settings=config.settings.test` (D55).
Eccezioni del progetto: solo nella tabella Scelte e deroghe di `../PROGETTO.md`.

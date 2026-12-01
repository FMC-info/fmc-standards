# {{PROJECT_NAME}}: fatti e deroghe

Solo ciò che il codice non dice: scelte, motivi, eccezioni. Niente elenchi di file, modelli o comandi (si leggono dal codice e invecchiano).

## Fatti
- Cliente e scopo:
- Dominio e ambienti:
- Lingue: it, en (frontend multilingua)
- Tipo: sito pubblico / gestionale / entrambi
- Domini e sottosistemi del log:

## Permessi delle tabelle
Chi legge e chi scrive ogni tabella esposta dalle API (regola B03 di `django.md`). Si aggiorna prima di aggiungere o cambiare un endpoint.

| Tabella | Pubblico (lettura) | Cliente | Gestione | Filtro |
|---|---|---|---|---|

Azioni anonime (`AllowAny`, solo POST, con throttling):

| Azione | URL | Scope di throttling |
|---|---|---|

## Scelte e deroghe
Ogni eccezione alle regole di `.claude/standards/`, con il motivo. Senza una riga qui, vale la regola.

| Regola | Scelta del progetto | Motivo | Data |
|---|---|---|---|

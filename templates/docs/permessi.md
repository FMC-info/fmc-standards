# Permessi delle tabelle

Chi legge e chi scrive ogni tabella esposta dalle API (regola B03 di `django.md`). Si legge e si aggiorna prima di aggiungere o cambiare un endpoint. Non si carica in ogni sessione: per questo sta fuori da `PROGETTO.md`.

| Tabella | Pubblico (lettura) | Cliente | Gestione | Filtro |
|---|---|---|---|---|

Azioni anonime (`AllowAny`, solo POST, con throttling):

| Azione | URL | Scope di throttling |
|---|---|---|

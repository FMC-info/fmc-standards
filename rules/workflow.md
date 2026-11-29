# Modo di lavorare

- **A fasi.** Ogni lavoro non banale si divide in fasi. Per ogni fase: diff completo, approvazione, poi si applica. (Q04)
- **Commit e push.** Li fa Claude alla fine di ogni grande modifica, dopo l'approvazione dell'utente o su sua richiesta. Mai segreti nei commit. (Q03)
- **Migrazioni.** Claude esegue `makemigrations` e `migrate` sul database di sviluppo, rilegge il file generato e si ferma prima delle operazioni distruttive (rimozione di campi, tabelle, dati). (D28)
- **Esito.** A fine lavoro riporta sempre: fatto / da fare / fallito. (Q06)
- **Codice nuovo.** Ogni volta che scrivi codice nuovo spiegalo in breve.
- **Script.** Messaggi e commenti degli script in inglese.

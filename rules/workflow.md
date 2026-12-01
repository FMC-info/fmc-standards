# Modo di lavorare

- **A fasi.** Ogni lavoro non banale si divide in fasi. Per ogni fase: diff completo, approvazione, poi si applica. (Q04)
- **Modo autonomo**, solo se l'utente lo chiede esplicitamente ("procedi da solo", "fai tutte le fasi"): Claude lavora su un branch, fa un commit per fase con test verdi e chiede **una sola approvazione finale** prima di portare il lavoro su `main`. Anche in modo autonomo non fa mai: migrazioni distruttive, deploy, push su `main`, modifiche al `.env`. Si ferma e riporta appena un test resta rosso dopo 3 tentativi o una scelta non è coperta dalle regole. **Ogni commit di fase aggiorna anche `HANDOFF.md`** (In corso): fase fatta, prossima fase, decisioni prese strada facendo. Così, se la sessione si interrompe (limite di utilizzo, memoria piena, PC spento), una sessione nuova sa da dove ripartire. (Q08)
- **Domande prima del piano.** Le domande aperte si chiudono prima di iniziare un piano a fasi, non a metà. (Q09)
- **Commit e push.** Li fa Claude alla fine di ogni grande modifica, dopo l'approvazione dell'utente o su sua richiesta. Mai segreti nei commit. (Q03)
- **Migrazioni.** Claude esegue `makemigrations` e `migrate` sul database di sviluppo, rilegge il file generato e si ferma prima delle operazioni distruttive (rimozione di campi, tabelle, dati). Quando si ferma, le migrazioni successive di quell'app restano non applicate: lo dice nell'esito, con l'elenco. (D28)
- **Esito.** A fine lavoro riporta sempre: fatto / da fare / fallito. (Q06)
- **Codice nuovo.** Ogni volta che scrivi codice nuovo spiegalo in breve.
- **Script.** Messaggi e commenti degli script in inglese. Sono script: `.sh`, `.cmd`, `.ps1`, i file YAML della CI, `Dockerfile`, `entrypoint` e i comandi di manutenzione lanciati da terminale. Il resto del codice segue G01 (commenti in italiano). (G12)
- **Rinomine e spostamenti.** Chi rinomina o sposta codice aggiorna anche i test che lo usano. Nei test si possono cambiare import, percorsi e preparazione dei dati; **mai le asserzioni** senza approvazione: se un'asserzione deve cambiare, si dice perché. (Q10)
- **Spostamenti grandi** (molti file, intere cartelle): con `git mv` o uno script, mostrando prima l'elenco e dopo il diff; test lanciati prima e dopo, con lo stesso esito. (Q11)

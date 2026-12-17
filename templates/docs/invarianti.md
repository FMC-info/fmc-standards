# Invarianti di dominio

Le regole di prodotto che nessuna modifica, backend o frontend, deve rompere (regola Q29 di `quality.md`): chi vede cosa, cosa non succede mai da solo, i lock che servono. Solo regole del dominio di questo progetto: quelle comuni stanno in `.claude/standards/`.

Stanno qui invece che nella sezione «Invarianti di dominio» di `PROGETTO.md` perché sono tante (Q29, Q07): in `PROGETTO.md` resta solo il rimando a questo file, mai una seconda copia della tabella. `fmc:domain-reviewer`, `fmc:tester` e i comandi del plugin leggono questo file quando c'è.

Ognuna ha il suo **test di guardia**, che fallisce se l'invariante si rompe; `fmc:domain-reviewer` le rilegge sui diff che toccano i file elencati. Chi cambia un'invariante di proposito aggiorna nello stesso commit la riga, il test e la voce di `docs/decisioni.md`.

| ID | Invariante | Perché (voce di `docs/decisioni.md`) | Dove vive (file e funzioni) | Test di guardia |
|---|---|---|---|---|

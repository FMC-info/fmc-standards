# Codice condiviso

## Scheletri riusabili (frontend)
- Tabella, form, pagina CRUD, dettaglio e finestre di dialogo sono scheletri in `shared/ui/<scheletro>/`. La pagina della feature lo importa e lo popola con una configurazione `<dominio>.config.ts`: 10 tabelle = 10 config, un solo disegno. (K01)
- Un'eccezione grafica o di comportamento si scrive nei file della feature (`.ts`, `.html`, `.css`): opzioni della config, modelli personalizzati per celle e azioni (`ng-template`), CSS locale. Lo scheletro non si modifica per un caso singolo. (K02)

## Pacchetti condivisi
- Uguali in tutti i progetti, installati e non copiati: log di audit, meccanismo di autenticazione, common (basi, permessi, viewset, paginazione), scheletri UI. Il modello Utente resta in ogni progetto. (K03)
- Backend: pacchetto Python `fmc-django`, repository **pubblico** FMC-info, installato con pip da Git a versione fissata. Frontend: libreria Angular `@fmc/ui`, repository **pubblico**, installata con npm da Git a versione fissata. Versioni numerate con changelog. Pubblici perché non servano credenziali alle build e al PC: dentro solo codice generico, mai dati dei clienti o segreti. (K04)
- **Nascono con il lavoro che li riempie, non dopo.** In fmcinfo: fasi 12 (grafica) e 13 (app tecniche) nel progetto; all'inizio della fase 14 si creano i repository `fmc-django` e `@fmc/ui`, e il codice comune delle fasi 14-16 (log di audit, autenticazione con doppia chiave, Impostazioni e segreti cifrati) si scrive **direttamente nei pacchetti**, che fmcinfo installa. In sviluppo il progetto li usa dalla cartella locale (`pip install -e ../fmc-django`, `npm link` o percorso `file:`); in CI e in produzione da Git a versione fissata. Poi si confrontano con bartolomeo, si pubblica la 1.0 e bartolomeo li installa al posto delle sue copie. Fino ad allora le parti generiche si copiano dal progetto di riferimento (`/fmc:nuovo-sito`). (K08)
- Un pacchetto non si modifica mai dentro un progetto: si modifica il suo repo, si rilascia una nuova versione, i progetti la adottano con `/fmc:aggiorna-standard`. (K05)
- Ciò che serve a un solo progetto è configurazione o estensione locale (es. domini e sottosistemi del log nei settings del progetto), mai una modifica del pacchetto. (K06)
- Quando esce una versione nuova, `/fmc:aggiorna-standard` aggiorna un progetto alla volta, lancia i test e mostra il diff prima del commit. (K07)

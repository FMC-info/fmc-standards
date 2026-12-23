# {{PROJECT_NAME}}: fatti e deroghe

Solo ciò che il codice non dice: scelte, motivi, eccezioni. Niente elenchi di file, modelli o comandi (si leggono dal codice e invecchiano).

## Fatti
- Cliente e scopo:
- Dominio e ambienti:
- Lingue: it, en (frontend multilingua)
- Tipo: sito pubblico / gestionale / entrambi
- PostgreSQL in produzione: 19
- Sito sul server: `{{SITE_NAME}}` (cartella `~/sites/{{SITE_NAME}}/`; i lavori di `deploy/schedule.yml` si chiamano `task-{{SITE_NAME}}-<name>`, P20)
- Immagini: `ghcr.io/fmc-info/{{PROJECT_NAME}}-backend` e `ghcr.io/fmc-info/{{PROJECT_NAME}}-frontend` (P01: il nome è fissato qui e in `PROJECT` del workflow, mai ricavato dalla cartella)
- In produzione: nessuna immagine (la riga la scrive `/fmc:rilascio server`: `<tag delle immagini> (<commit>), <data>`, P05)
- Domini e sottosistemi del log:

## Accessi
Le cinque risposte di AU12 (`auth.md`), chieste all'utente prima di scrivere codice di autenticazione.
- Campo di accesso: email (default) / nome utente
- Email: obbligatoria per tutti / può mancare (solo con l'accesso per nome utente; allora pannello dello staff con password provvisoria obbligatorio, AU13); personale / aziendale. Il reset dipende dal singolo utente: link via email per chi ce l'ha, password provvisoria dallo staff per chi non ce l'ha
- Utenti: registrazione autonoma / creati solo dallo staff (AU13)
- Permessi: ruoli o gruppi (quali) / chi è collegato può fare tutto
- Doppia chiave: accesa / spenta / facoltativa, per gruppo (AU03)

## Invarianti di dominio
Le regole di prodotto che nessuna modifica, backend o frontend, deve rompere (regola Q29 di `quality.md`): chi vede cosa, cosa non succede mai da solo, i lock che servono. Solo regole del dominio di questo progetto: quelle comuni stanno in `.claude/standards/`. Ognuna ha il suo **test di guardia**, che fallisce se l'invariante si rompe; `fmc:domain-reviewer` le rilegge sui diff che toccano i file elencati. Quando sono tante e questo file supererebbe i 20 KB (Q07), la tabella va in `docs/invarianti.md` (modello del plugin) e qui resta solo la riga «In `docs/invarianti.md`»: mai in tutti e due i posti. Chi cambia un'invariante di proposito aggiorna nello stesso commit la riga, il test e la voce di `docs/decisioni.md`.

| ID | Invariante | Perché (voce di `docs/decisioni.md`) | Dove vive (file e funzioni) | Test di guardia |
|---|---|---|---|---|

## Avvio in sviluppo
Come si avvia il progetto sul PC, per chi lo prova e per gli agenti che lo aprono nel browser. Comandi per Windows e per Linux; se sono uguali, dirlo.
- I server si avviano con `/fmc:avvia-server` (uguale su Windows e su Linux). Porte, comandi da lanciare prima del backend e servizi da controllare (per esempio un tunnel) stanno in `"devServers"` di `.claude/fmc.json`; qui solo cosa serve sapere in più (mai i valori dei segreti)
- Prova da telefono in rete locale: `/fmc:avvia-server lan` (server su `0.0.0.0`, indirizzi del PC in rete); qui l'indirizzo da mettere in `DJANGO_ALLOWED_HOSTS` e `CSRF_TRUSTED_ORIGINS` del `.env` e le porte da aprire nel firewall, se servono
- Utenze di prova: email per ogni ruolo e il comando che le crea; la password **non** si scrive qui, sta fuori da Git (es. `extra/credenziali_demo.md`)
- Comandi periodici in sviluppo: chi li lancia e come

## Permessi delle tabelle
In `docs/permessi.md` (regola B03 di `django.md`): si legge e si aggiorna prima di aggiungere o cambiare un endpoint.

## Servizi
Servizi aggiuntivi in container propri (regola P12 di `production.md`), oltre a backend, frontend, nginx e PostgreSQL condivisi. Script in `deploy/services/<servizio>/`. Se la tabella è vuota il sito non ne ha.

Stato in produzione: `da installare`, `installato <immagine:versione> il <data>` (lo scrive `/fmc:rilascio`), `da togliere`. Chi aggiunge, cambia o toglie un servizio aggiorna la riga nello stesso commit.

| Servizio | Immagine e versione | A cosa serve | Istanza | Dati e volumi | Memoria e disco | Variabili `.env` | Stato in produzione |
|---|---|---|---|---|---|---|---|

## Scelte e deroghe
Ogni eccezione alle regole di `.claude/standards/`, con il motivo. Senza una riga qui, vale la regola.

| Regola | Scelta del progetto | Motivo | Data |
|---|---|---|---|

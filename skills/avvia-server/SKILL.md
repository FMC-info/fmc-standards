---
name: avvia-server
description: Avvia insieme e in background i server di sviluppo di un progetto FMC (Django e Angular), solo quelli spenti; con lan raggiungibili dalla rete locale; con stato o stop li controlla o li ferma.
disable-model-invocation: true
---

# /fmc:avvia-server [lan | stato | stop]

Prima leggi la sezione «Avvio in sviluppo» di `PROGETTO.md`: se dice porte, comandi da lanciare prima del backend o servizi (un tunnel) che mancano in `"devServers"` di `.claude/fmc.json`, o diversi, dillo all'utente e proponi la riga per `.claude/fmc.json` (lo script legge solo quella). Non cambiare il file senza il suo sì.

Poi lancia dalla radice del progetto lo script, che fa tutto da solo:

- senza argomenti: `node "${CLAUDE_PLUGIN_ROOT}/scripts/dev-servers.mjs"`
- `lan`: `node "${CLAUDE_PLUGIN_ROOT}/scripts/dev-servers.mjs" --lan`, per provare da un telefono o un altro PC sulla stessa rete
- `stato`: `node "${CLAUDE_PLUGIN_ROOT}/scripts/dev-servers.mjs" --status`
- `stop`: `node "${CLAUDE_PLUGIN_ROOT}/scripts/dev-servers.mjs" --stop`

Il comando è lo stesso su Windows e su Linux. Lo script:
- trova il Python del virtualenv del progetto e avvia solo i server che non rispondono: `manage.py runserver 127.0.0.1:8000` con `config.settings.dev` e `npm start` in `angular/` (A19, mai `ng serve` direttamente);
- li lascia in background, con i log in `.claude/dev-servers/` (fuori da Git), aspetta che rispondano e stampa indirizzi e porte;
- con `lan` li avvia su `0.0.0.0` (`runserver 0.0.0.0:<porta>`, `npm start -- --host 0.0.0.0`) e stampa anche gli indirizzi del PC in rete. Django risponde a quell'indirizzo solo se è in `DJANGO_ALLOWED_HOSTS` (e `CSRF_TRUSTED_ORIGINS`) di `django/.env`: lo cambia l'utente, mai Claude. Se il telefono non si collega, le porte vanno aperte nel firewall del PC. Un server già acceso solo su `127.0.0.1` va prima fermato (`/fmc:avvia-server stop`);
- usa i passi del sito scritti in `"devServers"` di `.claude/fmc.json` (porte, comandi prima del backend, servizi da controllare come un tunnel), indicati nella sezione «Avvio in sviluppo» di `PROGETTO.md`;
- non lancia mai `migrate`, non legge e non scrive `.env`: se `django/.env` manca lo dice e si ferma. Allora di' all'utente di crearlo da `django/.env.example`.

Riporta all'utente le righe dello script. Se un server non parte (`FAIL`), leggi solo le ultime righe del suo log in `.claude/dev-servers/` e riporta l'errore essenziale. Un servizio in `requires` che non risponde (per esempio il tunnel SSH verso Photon) non si apre da qui: lo script stampa il comando, e lo lancia l'utente.

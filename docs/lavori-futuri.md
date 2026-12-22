# Lavori futuri

Lavori decisi ma non ancora legati a una versione.

## Pacchetti

Lavori per `fmc-django` e `@fmc/ui`. Quando un lavoro entra in una versione, la voce esce da qui e va nell'elenco di K10 in `rules/shared-code.md`, con il numero della versione.

- **Requisiti della password nella configurazione pubblica** (D23, U26). `fmc-django` espone i requisiti della password (lunghezza minima da `.env`, maiuscole, minuscole, numeri, caratteri speciali) nella configurazione pubblica del sito; `@fmc/ui` li legge da lì per l'indicazione mostrata mentre si scrive, invece di ripeterli nel frontend. L'indicazione resta solo un aiuto e non blocca mai l'invio: l'autorità è il backend. Versione: da decidere.
- **Guard delle modifiche non salvate caricato solo quando serve** (U29, B-26 di bartolomeo). In @fmc/ui 0.7.1 il guard porta `@fmc/ui/dialog` nel pacchetto iniziale dell'app (circa 3 kB) anche dove non si apre mai una finestra: la finestra di conferma va caricata solo quando serve (import dinamico), senza cambiare l'uso del guard nei progetti. Versione: la prossima di @fmc/ui.

## Plugin fmc

Lavori per questo repository. Quando un lavoro entra in una versione, la voce esce da qui e va nel `CHANGELOG.md` di quella versione.

- **Test instabili su Windows** (C22, X48). Nella CI su Windows falliscono a volte e passano al nuovo giro:
  - i test di `/fmc:avvia-server` (`dev-servers.mjs`, C22), segnalati dall'utente; quale test e con quale errore non è verificato: nelle ultime 100 esecuzioni della CI non c'è un fallimento di C22;
  - il test del PDF di `code-docs.mjs` (X48), con «Browser start timed out»: Chrome non scrive l'indirizzo del DevTools entro i 20 secondi di `launch()` in `scripts/chrome.mjs` (esecuzione 51099012843 del 22/12/2026, passata al secondo giro).

  Per i test che avviano Chrome: tempo di avvio più lungo nella CI (il limite di `launch()` diventa un parametro, con un valore più alto quando c'è `CI`) e un solo nuovo tentativo dichiarato nel test stesso, solo per l'errore di avvio del browser e scritto nell'output; mai un nuovo tentativo nella CI (`rerun` o `retry` nel workflow), che nasconderebbe anche i fallimenti veri. Per C22 la correzione si decide dopo aver visto quale test fallisce e perché. Versione: da decidere.

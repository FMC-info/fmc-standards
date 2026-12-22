# Lavori futuri

Lavori decisi ma non ancora legati a una versione.

## Pacchetti

Lavori per `fmc-django` e `@fmc/ui`. Quando un lavoro entra in una versione, la voce esce da qui e va nell'elenco di K10 in `rules/shared-code.md`, con il numero della versione.

- **Requisiti della password nella configurazione pubblica** (D23, U26). `fmc-django` espone i requisiti della password (lunghezza minima da `.env`, maiuscole, minuscole, numeri, caratteri speciali) nella configurazione pubblica del sito; `@fmc/ui` li legge da lì per l'indicazione mostrata mentre si scrive, invece di ripeterli nel frontend. L'indicazione resta solo un aiuto e non blocca mai l'invio: l'autorità è il backend. Versione: da decidere.
- **Guard delle modifiche non salvate caricato solo quando serve** (U29, B-26 di bartolomeo). In @fmc/ui 0.7.1 il guard porta `@fmc/ui/dialog` nel pacchetto iniziale dell'app (circa 3 kB) anche dove non si apre mai una finestra: la finestra di conferma va caricata solo quando serve (import dinamico), senza cambiare l'uso del guard nei progetti. Versione: la prossima di @fmc/ui.

## Plugin fmc

Lavori per questo repository. Quando un lavoro entra in una versione, la voce esce da qui e va nel `CHANGELOG.md` di quella versione.

- **Test che falliscono a volte e passano al nuovo giro** (C22, X48):
  - il test del PDF di `code-docs.mjs` (X48), nella CI su Windows, con «Browser start timed out»: Chrome non scrive l'indirizzo del DevTools entro i 20 secondi di `launch()` in `scripts/chrome.mjs` (esecuzione 51099012843 del 22/12/2026, passata al secondo giro). Correzione, per i test che avviano Chrome: tempo di avvio più lungo nella CI (il limite di `launch()` diventa un parametro, con un valore più alto quando c'è `CI`) e un solo nuovo tentativo dichiarato nel test stesso, solo per l'errore di avvio del browser e scritto nell'output; mai un nuovo tentativo nella CI (`rerun` o `retry` nel workflow), che nasconderebbe anche i fallimenti veri;
  - il test di `dev-servers.mjs` (`/fmc:avvia-server`, C22), instabile in locale sul PC: il 19/12/2026, prima della pubblicazione della 0.23.0, su 143 test è fallito solo lui al primo giro, poi è passato tre volte su tre rilanciato da solo. Nella CI non è mai fallito. Causa da trovare: i primi sospetti sono le porte occupate e i tempi di avvio dei server finti.

  Versione: da decidere.
- **comments-only-check.mjs e i template Django** (X53, B-29 di bartolomeo). Un template Django (`.html`) cambiato conta sempre come differenza, anche quando cambiano solo i commenti `{# #}`. Per questi file lo script deve confrontare il template senza i commenti `{# #}` e i blocchi `{% comment %}...{% endcomment %}`, prima e dopo; qualunque altra differenza resta una differenza. Versione: da decidere.

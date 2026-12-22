# Lavori futuri

Lavori decisi ma non ancora legati a una versione.

## Pacchetti

Lavori per `fmc-django` e `@fmc/ui`. Quando un lavoro entra in una versione, la voce esce da qui e va nell'elenco di K10 in `rules/shared-code.md`, con il numero della versione.

- **Requisiti della password nella configurazione pubblica** (D23, U26). `fmc-django` espone i requisiti della password (lunghezza minima da `.env`, maiuscole, minuscole, numeri, caratteri speciali) nella configurazione pubblica del sito; `@fmc/ui` li legge da lì per l'indicazione mostrata mentre si scrive, invece di ripeterli nel frontend. L'indicazione resta solo un aiuto e non blocca mai l'invio: l'autorità è il backend. Versione: da decidere.
- **Guard delle modifiche non salvate caricato solo quando serve** (U29, B-26 di bartolomeo). In @fmc/ui 0.7.1 il guard porta `@fmc/ui/dialog` nel pacchetto iniziale dell'app (circa 3 kB) anche dove non si apre mai una finestra: la finestra di conferma va caricata solo quando serve (import dinamico), senza cambiare l'uso del guard nei progetti. Versione: la prossima di @fmc/ui.
- **Autenticazione su django-allauth** (AU01-AU03, AU05, AU13, D22; deciso il 22/12/2026). `fmc_django.auth` oggi è codice proprio (circa 3.000 righe: login, reset, limiti, codice da app, passkey, codici di riserva). Passa a django-allauth (MIT; provato in installazione: 65.23.3 con Django 6.1.4) con `allauth.account`, `allauth.mfa` e `allauth.headless` (client `browser`: sessione e CSRF, come D21). Restano del pacchetto solo le parti che allauth non ha: gestione degli utenti da parte dello staff con password provvisoria e cambio obbligato (AU13, U26), doppia chiave obbligatoria per gruppo (AU03), righe del log dai segnali di allauth (L12, L13), cifratura dei segreti con l'adapter della doppia chiave e `SETTINGS_ENCRYPTION_KEY` (D38). `@fmc/ui` parla con l'API headless. Prima una prova di due giorni nel pacchetto, con questi criteri: accesso per nome utente senza email, token dei link nel frammento (AU05), doppia chiave obbligatoria per gruppo, limiti di D22, righe del log. Se uno non si ottiene senza toccare il codice di allauth, ci si ferma e si decide. Da verificare prima: la licenza di `fido2` (dipendenza per le passkey), che nel pacchetto ha anche file con licenza MPL 2.0, contro C09. Cambiano le regole: i codici di riserva sono generati da un seme cifrato, non salvati come hash (AU02). Versione: fmc-django 0.8.0 e @fmc/ui 0.8.0, prima del rilascio dei siti.

## Plugin fmc

Lavori per questo repository. Quando un lavoro entra in una versione, la voce esce da qui e va nel `CHANGELOG.md` di quella versione.

- **Test che falliscono a volte e passano al nuovo giro** (C22, X48):
  - il test del PDF di `code-docs.mjs` (X48), nella CI su Windows, con «Browser start timed out»: Chrome non scrive l'indirizzo del DevTools entro i 20 secondi di `launch()` in `scripts/chrome.mjs` (esecuzione 51099012843 del 22/12/2026, passata al secondo giro). Correzione, per i test che avviano Chrome: tempo di avvio più lungo nella CI (il limite di `launch()` diventa un parametro, con un valore più alto quando c'è `CI`) e un solo nuovo tentativo dichiarato nel test stesso, solo per l'errore di avvio del browser e scritto nell'output; mai un nuovo tentativo nella CI (`rerun` o `retry` nel workflow), che nasconderebbe anche i fallimenti veri;
  - il test di `dev-servers.mjs` (`/fmc:avvia-server`, C22), instabile in locale sul PC: il 19/12/2026, prima della pubblicazione della 0.23.0, su 143 test è fallito solo lui al primo giro, poi è passato tre volte su tre rilanciato da solo. Nella CI non è mai fallito. Causa da trovare: i primi sospetti sono le porte occupate e i tempi di avvio dei server finti.

  Versione: da decidere.
- **comments-only-check.mjs e i template Django** (X53, B-29 di bartolomeo). Un template Django (`.html`) cambiato conta sempre come differenza, anche quando cambiano solo i commenti `{# #}`. Per questi file lo script deve confrontare il template senza i commenti `{# #}` e i blocchi `{% comment %}...{% endcomment %}`, prima e dopo; qualunque altra differenza resta una differenza. Versione: da decidere.
- **Regole del codice separate dalle istruzioni per Claude** (approvato il 22/12/2026). `workflow.md` si divide: in `rules/` restano le regole valide per chiunque scriva il codice; modi di lavoro, fermate, rami `std/` e documenti di stato vanno in una cartella a parte. I tre modi autonomi diventano uno, con un solo elenco di fermate. Insieme alla riscrittura della forma (Q74). Versione: da decidere.

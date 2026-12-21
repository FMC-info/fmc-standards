# Lavori futuri dei pacchetti

Lavori decisi per `fmc-django` e `@fmc/ui` ma non ancora legati a una versione. Quando un lavoro entra in una versione, la voce esce da qui e va nell'elenco di K10 in `rules/shared-code.md`, con il numero della versione.

- **Requisiti della password nella configurazione pubblica** (D23, U26). `fmc-django` espone i requisiti della password (lunghezza minima da `.env`, maiuscole, minuscole, numeri, caratteri speciali) nella configurazione pubblica del sito; `@fmc/ui` li legge da lì per l'indicazione mostrata mentre si scrive, invece di ripeterli nel frontend. L'indicazione resta solo un aiuto e non blocca mai l'invio: l'autorità è il backend. Versione: da decidere.
- **Guard delle modifiche non salvate caricato solo quando serve** (U29, B-26 di bartolomeo). In @fmc/ui 0.7.1 il guard porta `@fmc/ui/dialog` nel pacchetto iniziale dell'app (circa 3 kB) anche dove non si apre mai una finestra: la finestra di conferma va caricata solo quando serve (import dinamico), senza cambiare l'uso del guard nei progetti. Versione: la prossima di @fmc/ui.

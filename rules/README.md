# Regole fmc-standards

Regole comuni a tutti i progetti Django + Angular di FMC-info. Fonte delle decisioni: foglio "Regole" e "Struttura" (Google Drive, FMCinfo/Web_project). Ogni regola qui è decisa; il codice di riferimento (es. `D22`, `B03`) rimanda alla riga del foglio.

## Come si usano

- In ogni progetto stanno copiate in `.claude/standards/` e si aggiornano solo con `/fmc:aggiorna-standard`. Non si modificano a mano dentro il progetto.
- Tutto è attivo di default. Un'eccezione si scrive nella tabella **Scelte e deroghe** di `PROGETTO.md`, con il motivo.
- Se una regola e il codice esistente non coincidono, vale la regola: si segnala e si propone la correzione, non si copia il codice vecchio.

## File

| File | Quando leggerlo |
|---|---|
| `general.md` | Sempre: lingua, segreti, commenti, documenti del progetto |
| `workflow.md` | Sempre: come si lavora, fasi, commit, esito |
| `django.md` | Lavoro nel backend: dove va ogni cosa e come si scrive |
| `angular.md` | Lavoro nel frontend: dove va ogni cosa e come si scrive |
| `styles.md` | CSS, Tailwind, DaisyUI, Angular CDK, licenze delle dipendenze, siti vetrina statici |
| `integrations.md` | iubenda (privacy, cookie, consenso), Google Analytics e altri tracker, reCAPTCHA, contenuti incorporati |
| `ui.md` | Componenti comuni: pagina di gestione, tabella, form, finestre, menu, navbar, schede, pulsanti, stati |
| `config.md` | Variabili `.env` e impostazioni |
| `auth.md` | Login, sessione, doppia chiave, admin |
| `shared-code.md` | Scheletri UI e pacchetti condivisi (`fmc-django`, `@fmc/ui`) |
| `production.md` | Docker, immagini, rilascio, header di sicurezza, protezione del server |
| `quality.md` | Test, lint, CI, accessibilità, SEO |
| `audit-log.md` | Log di audit: codici, cosa si logga, formato, conservazione, pagina dei log |


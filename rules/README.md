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

## Istruzioni per Claude, a parte

`workflow.md` non è una regola del codice: dice a Claude Code e ai suoi agenti come portare avanti un lavoro (fasi, modo autonomo, fermate, rami della standardizzazione, documenti di stato, commit). Nel plugin sta in `process/`, separata da `rules/`; nei progetti arriva in `.claude/standards/` accanto alle regole e si carica sempre.

## Natura delle regole (Q46)

Ogni regola dice, prima del suo codice, da dove viene:
- `[Conv: <chiave>]`: **convenzione ufficiale**. La regola segue la documentazione indicata dalla chiave (tabella qui sotto): Django, DRF, Angular, Tailwind, OWASP, WCAG, Docker, GitHub. In caso di dubbio vale la documentazione, aggiornata.
- `[fmc: <motivo>]`: **scelta fmc**, con il motivo in poche parole. Una scelta fmc che contraddice la documentazione ufficiale si ridiscute nella scheda Domande del foglio prima della 1.0.

Le righe delle tabelle «Dove va ogni cosa» (codici B, F, R e i gruppi di `django.md` e `angular.md`) sono scelte fmc di struttura: un posto fisso per ogni cosa.

La chiave sta nella regola al posto del link, perché le regole si leggono in ogni sessione: il link completo è qui e nella colonna «Natura» del foglio.

| Chiave | Documentazione |
|---|---|
| `dj-apps` | [Django: Applications (AppConfig.label)](https://docs.djangoproject.com/en/6.0/ref/applications/) |
| `dj-managers` | [Django: Managers](https://docs.djangoproject.com/en/6.0/topics/db/managers/) |
| `dj-signals` | [Django: Signals](https://docs.djangoproject.com/en/6.0/topics/signals/) |
| `dj-aggregation` | [Django: Aggregation](https://docs.djangoproject.com/en/6.0/topics/db/aggregation/) |
| `dj-timezones` | [Django: Time zones](https://docs.djangoproject.com/en/6.0/topics/i18n/timezones/) |
| `dj-transactions` | [Django: Database transactions](https://docs.djangoproject.com/en/6.0/topics/db/transactions/) |
| `dj-querysets` | [Django: QuerySet API (select_for_update)](https://docs.djangoproject.com/en/6.0/ref/models/querysets/) |
| `dj-constraints` | [Django: Constraints](https://docs.djangoproject.com/en/6.0/ref/models/constraints/) |
| `dj-deploy` | [Django: Deployment checklist](https://docs.djangoproject.com/en/6.0/howto/deployment/checklist/) |
| `dj-settings` | [Django: Settings](https://docs.djangoproject.com/en/6.0/topics/settings/) |
| `dj-migrations` | [Django: Migrations](https://docs.djangoproject.com/en/6.0/topics/migrations/) |
| `dj-pagination` | [Django: Pagination](https://docs.djangoproject.com/en/6.0/topics/pagination/) |
| `dj-i18n` | [Django: Translation](https://docs.djangoproject.com/en/6.0/topics/i18n/translation/) |
| `dj-auth` | [Django: Customizing authentication](https://docs.djangoproject.com/en/6.0/topics/auth/customizing/) |
| `dj-passwords` | [Django: Password management](https://docs.djangoproject.com/en/6.0/topics/auth/passwords/) |
| `dj-testing` | [Django: Testing](https://docs.djangoproject.com/en/6.0/topics/testing/overview/) |
| `dj-sessions` | [Django: Sessions](https://docs.djangoproject.com/en/6.0/topics/http/sessions/) |
| `dj-csrf` | [Django: CSRF](https://docs.djangoproject.com/en/6.0/howto/csrf/) |
| `dj-security` | [Django: Security](https://docs.djangoproject.com/en/6.0/topics/security/) |
| `dj-models` | [Django: Models (abstract base classes)](https://docs.djangoproject.com/en/6.0/topics/db/models/) |
| `pg-indexes` | [PostgreSQL: Indexes](https://www.postgresql.org/docs/current/indexes.html) e [Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html) |
| `drf-serializers` | [DRF: Serializers](https://www.django-rest-framework.org/api-guide/serializers/) |
| `drf-permissions` | [DRF: Permissions](https://www.django-rest-framework.org/api-guide/permissions/) |
| `drf-throttling` | [DRF: Throttling](https://www.django-rest-framework.org/api-guide/throttling/) |
| `drf-renderers` | [DRF: Renderers](https://www.django-rest-framework.org/api-guide/renderers/) |
| `drf-metadata` | [DRF: Metadata](https://www.django-rest-framework.org/api-guide/metadata/) |
| `drf-exceptions` | [DRF: Exceptions](https://www.django-rest-framework.org/api-guide/exceptions/) |
| `ng-style` | [Angular: Style guide](https://angular.dev/style-guide) |
| `ng-signals` | [Angular: Signals](https://angular.dev/guide/signals) |
| `ng-zoneless` | [Angular: Zoneless](https://angular.dev/guide/zoneless) |
| `ng-security` | [Angular: Security](https://angular.dev/best-practices/security) |
| `ng-http` | [Angular: HTTP client](https://angular.dev/guide/http) |
| `ng-routing` | [Angular: Routing](https://angular.dev/guide/routing) |
| `ng-i18n` | [Angular: Internationalization](https://angular.dev/guide/i18n) |
| `ng-ssr` | [Angular: Server-side and hybrid rendering](https://angular.dev/guide/ssr) |
| `ng-testing` | [Angular: Testing](https://angular.dev/guide/testing) |
| `tw-theme` | [Tailwind CSS v4: Theme variables](https://tailwindcss.com/docs/theme) |
| `owasp-auth` | [OWASP: Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) |
| `owasp-upload` | [OWASP: File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) |
| `owasp-logging` | [OWASP: Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) |
| `owasp-headers` | [OWASP: Secure Headers Project](https://owasp.org/www-project-secure-headers/) |
| `wcag` | [W3C: WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| `docker-bp` | [Docker: Building best practices](https://docs.docker.com/build/building/best-practices/) |
| `gha-secure` | [GitHub Actions: Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) |
| `twelve-factor` | [The Twelve-Factor App: Config](https://12factor.net/config) |
| `seo-google` | [Google Search Central: SEO starter guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) |
| `git-attributes` | [Git: gitattributes](https://git-scm.com/docs/gitattributes) |
| `oci-labels` | [OCI image spec: annotations](https://github.com/opencontainers/image-spec/blob/main/annotations.md) |

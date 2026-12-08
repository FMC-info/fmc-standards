# Qualità

## Controlli
- Backend: `ruff check .` con le regole `E4, E7, E9, F, B, UP, DJ, C4, I`, `ruff format --check .`, poi `python manage.py test`. Configurazione comune in `django/ruff.toml` (modello in `templates/django/ruff.toml` del plugin: righe da 120, Python 3.14, migrazioni escluse); i test delle regole copiati dal plugin la rispettano già. Versione di ruff fissata in `requirements-dev.txt`, così PC e CI formattano allo stesso modo. (D35)
- Frontend: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`. `format:check` è lo script `prettier --check src`, con Prettier a versione fissata nelle `devDependencies` (la configurazione che crea `ng new`).
- CI attiva su ogni push e PR in tutti i progetti (`.github/workflows/ci.yml`, job `backend` e `frontend`), con gli stessi comandi, controllo della formattazione compreso: una formattazione persa non passa. (Q02)
- La CI dichiara `permissions: contents: read` (più permessi solo nel job che li usa) e fissa le action a una versione precisa (lo SHA del commit, con la versione in un commento): un'action cambiata da altri non entra senza che lo si veda. Un passo carica i settings di produzione con valori finti e lancia `DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check --deploy --fail-level WARNING`, così un errore in `prod.py` si vede prima del rilascio (D08). L'unico controllo silenziato è `security.W021` (HSTS preload, vedi D08). (Q02)
- La build Angular fallisce se manca una traduzione: `"i18nMissingTranslation": "error"` nelle opzioni di build in `angular.json`. (Q02, G03)
- **Controllo veloce delle regole**: `node .claude/standards/check-rules.mjs` (copiato dal plugin con le regole). Controlla senza intelligenza artificiale le regole verificabili a macchina: nomi italiani nel codice (G01), colori scritti a mano (S04), classi senza `fmc-` (S02, avviso), `fields = "__all__"` (D13), `os.environ` fuori dai settings (E03), import con `../` (A05), `any` (A11), pulsanti senza `type` (A09), script e librerie da CDN in `index.html` (I02, C06), token nel browser (A15), `print`/`console.log` dimenticati (avviso). Parte a fine risposta sui file cambiati, nella CI con `--all` e prima di ogni rilascio. Eccezioni del progetto in `.claude/fmc.json` (`checkRules`: `allowWords`, `ignore`, `skipRules`), ognuna motivata in `PROGETTO.md`. (Q13)
- **Revisione per aree**: `/fmc:verifica` lancia in parallelo un revisore per ogni area toccata dal diff, con le sole regole di quell'area; con `rilascio` controlla tutto ciò che è cambiato dall'ultimo rilascio, e `/fmc:rilascio` non procede se trova errori o problemi gravi. (Q13, H07)

## Test
- I test non leggono il `.env`: valori fissati nel test runner del progetto o con `override_settings`, così passano uguali sul PC, in CI e su qualunque macchina.
- Backend: in `apps/<dominio>/tests/`; utente e login da `common/testing.py`, record di prova da `factories.py`; almeno un test che conta le query sulle liste, con **record variati** (autori diversi, relazioni piene e vuote, più pagine) così una query N+1 non resta nascosta. I test possono importare le factory di altre app (D02). (D34)
- Test delle regole in `common/tests/` (modelli in `templates/tests/` del plugin, copiati da `/fmc:standardizza` e `/fmc:nuovo-sito`): le app non si importano fra loro (D02), ogni vista ha `permission_classes` esplicito (D14), nessuna traduzione vuota nei `.po` (G02), nessun campo cifrato leggibile dall'API (D38), ogni chiave di `.env.example` commentata e allineata ai settings (E02, E04).
- Ogni test nuovo deve **fallire** se il codice che controlla si rompe: si prova una volta togliendo o alterando la riga controllata. Per permessi, filtri dei dati e altre protezioni la prova si fa **senza modificare il file**: si sostituisce la funzione solo durante il test (`unittest.mock.patch` su `get_queryset`, `has_permission`...), così una protezione non resta mai tolta, neanche per un momento, e il controllo dei permessi di Claude non la blocca. (Q12)
- Frontend: Vitest; HTTP con `HttpTestingController`, servizi simulati con `vi.fn()`. (Q01)

## Accessibilità
- ESLint `templateAccessibility`, label su ogni campo, `aria` dove serve, aree cliccabili di almeno 44 px, link "Salta al contenuto", rispetto di `prefers-reduced-motion`. (X01)

## SEO (solo siti pubblici)
- Un solo `h1` per pagina, meta, canonical, hreflang, `robots.txt`, `sitemap.xml`. (X02)

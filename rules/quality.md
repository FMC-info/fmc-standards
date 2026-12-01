# Qualità

## Controlli
- Backend: `ruff check .` con le regole `E4, E7, E9, F, B, UP, DJ, C4, I`, `ruff format --check .`, poi `python manage.py test`. Versione di ruff fissata in `requirements-dev.txt`, così PC e CI formattano allo stesso modo. (D35)
- Frontend: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`. `format:check` è lo script `prettier --check src`, con Prettier a versione fissata nelle `devDependencies` (la configurazione che crea `ng new`).
- CI attiva su ogni push e PR in tutti i progetti (`.github/workflows/ci.yml`, job `backend` e `frontend`), con gli stessi comandi, controllo della formattazione compreso: una formattazione persa non passa. (Q02)

## Test
- Backend: in `apps/<dominio>/tests/`; utente e login da `common/testing.py`, record di prova da `factories.py`; almeno un test che conta le query sulle liste, con **record variati** (autori diversi, relazioni piene e vuote, più pagine) così una query N+1 non resta nascosta. I test possono importare le factory di altre app (D02). (D34)
- Test delle regole in `common/tests/` (modelli in `templates/tests/` del plugin, copiati da `/fmc:standardizza` e `/fmc:nuovo-sito`): le app non si importano fra loro (D02), ogni vista ha `permission_classes` esplicito (D14), nessuna traduzione vuota nei `.po` (G02).
- Ogni test nuovo deve **fallire** se il codice che controlla si rompe: si prova una volta togliendo o alterando la riga controllata. (Q12)
- Frontend: Vitest; HTTP con `HttpTestingController`, servizi simulati con `vi.fn()`. (Q01)

## Accessibilità
- ESLint `templateAccessibility`, label su ogni campo, `aria` dove serve, aree cliccabili di almeno 44 px, link "Salta al contenuto", rispetto di `prefers-reduced-motion`. (X01)

## SEO (solo siti pubblici)
- Un solo `h1` per pagina, meta, canonical, hreflang, `robots.txt`, `sitemap.xml`. (X02)

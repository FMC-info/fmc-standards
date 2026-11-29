# Qualità

## Controlli
- Backend: `ruff check .` con le regole `E4, E7, E9, F, B, UP, DJ, C4, I`, poi `python manage.py test`. (D35)
- Frontend: `npm run lint && npm test -- --watch=false && npm run build`.
- CI attiva su ogni push e PR in tutti i progetti (`.github/workflows/ci.yml`, job `backend` e `frontend`). (Q02)

## Test
- Backend: in `apps/<dominio>/tests/`; utente e login da `common/testing.py`, record di prova da `factories.py`; almeno un test che conta le query sulle liste. (D34)
- Frontend: Vitest; HTTP con `HttpTestingController`, servizi simulati con `vi.fn()`. (Q01)

## Accessibilità
- ESLint `templateAccessibility`, label su ogni campo, `aria` dove serve, aree cliccabili di almeno 44 px, link "Salta al contenuto", rispetto di `prefers-reduced-motion`. (X01)

## SEO (solo siti pubblici)
- Un solo `h1` per pagina, meta, canonical, hreflang, `robots.txt`, `sitemap.xml`. (X02)

# Piano dei contenuti: <nome sito>

Da approvare **prima** di scrivere codice. HTML di riferimento: `design/reference/<pagina>.html`. Data: `<AAAA-MM-GG>`.

## 1. Sito

| Voce | Valore |
|---|---|
| Cartella | `website_<nome>` |
| Dominio | |
| Lingue | `it` (sorgente del frontend), `en` |
| Token principali | `--brand-primary`, `--brand-dark`, ... (valori ricavati dall'HTML) |
| Font | titoli `...`, testo `...` |
| Integrazioni | |

## 2. Sezioni, in ordine di pagina

| # | Sezione | Tipo | Dove va | Note |
|---|---|---|---|---|
| 1 | barra di navigazione | FISSA | `shared/layout/navbar/` | |
| 2 | hero | FISSA | `features/public/home/hero/` | unico `h1` |
| 3 | ... | DATABASE | `features/public/home/<sezione>/` | tabella `<Model>` |
| n | piè di pagina | FISSA | `shared/layout/footer/` | |

## 3. Sezioni fisse: testi

| id i18n | Italiano | Inglese |
|---|---|---|
| `@@hero.title` | | |

## 4. Tabelle da database

### `<Model>` in `apps/<dominio>/`

| Pubblico | Endpoint | Permesso | Filtro |
|---|---|---|---|
| Sito pubblico | `/api/<dominio>/<tabella>/` | `PublicReadOnly` | solo attivi |
| Gestione | `/api/<dominio>/manage/<tabella>/` | `IsStaff` | |

| Campo | Tipo | Opzioni | Tradotto | Note |
|---|---|---|---|---|
| `title` | `CharField` | `max_length=120` | sì | |
| `order` | `PositiveIntegerField` | `default=0` | no | |
| `is_active` | `BooleanField` | `default=True` | no | |

- Pagina di gestione: `features/admin/<dominio>/<dominio>.config.ts`, voce di menu `<gruppo>`.
- Contenuto iniziale: N record presi dall'HTML, caricati con una migrazione di dati.

## 5. Immagini e font

| File del riferimento | Destinazione | Uso | Alt |
|---|---|---|---|
| `img/hero.jpg` | `angular/public/img/hero.webp` | sfondo hero | decorativa |

## 6. Pagine extra, testi legali, integrazioni
-

## 7. Domande aperte
-

## 8. Approvazione
- [ ] Approvato il `<data>` (modifiche richieste: ...)

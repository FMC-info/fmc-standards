# Modelli dei pacchetti condivisi

> **Questi non sono i pacchetti.** Sono lo scheletro da cui sono nati i repository `FMC-info/fmc-django` e `FMC-info/fmc-ui` (dicembre 2026), e da allora non si aggiornano. Cosa c'è davvero nei pacchetti si legge nei loro repository (percorsi in `"packageRepositories"` di `.claude/fmc.json` del progetto) o nella versione installata nel progetto (virtualenv, `angular/node_modules/@fmc/ui`). Mai dedurre da qui che una funzione «non esiste in nessun pacchetto».

Modelli dei repository `FMC-info/fmc-django` e `FMC-info/fmc-ui` (regole K03-K09, progetto in `docs/PACCHETTI.md`). Provati il 2026-12-02:
- `fmc-django`: wheel costruito, installato da un indirizzo di file senza `--hash`, test e ruff verdi con Python 3.13;
- `fmc-ui`: libreria costruita con Angular 21, test verdi, `.tgz` installato e app costruita sia con Angular 21.2 sia con Angular 22.3.

Licenza: tutti i diritti riservati (`LICENSE`), mai su PyPI (classificatore `Private :: Do Not Upload`); una release pubblicata non si sostituisce (`release.yml` si ferma se esiste già).

## Creare i repository (inizio della fase 14 di fmcinfo)

1. Su GitHub, organizzazione FMC-info: repository `fmc-django` e `fmc-ui`, vuoti. Li crea l'utente. Si trattano come privati (K04): i progetti ne scaricano le release con un token, con `fetch-packages.mjs`.
2. Copia del modello nella cartella del repository, poi:
   - `fmc-django`: `pip install -e . "ruff==0.14.5"` e `python runtests.py`;
   - `fmc-ui`: `npm install` (npm 11), `npm test`, `npm run build`; si committa anche `package-lock.json`.
3. Primo commit e push su `main`: la CI deve essere verde.
4. Data nel `CHANGELOG.md`, tag `v0.1.0` e push del tag: `release.yml` pubblica i file nella release.
5. Prova in fmcinfo: la riga della release in `requirements.txt` e in `package.json`, installazione, test.

## Quando cambiano le versioni (K09)

- `fmc-django`: `requires-python` e l'intervallo di Django in `pyproject.toml`, la matrice di `ci.yml`, la tabella nel README.
- `fmc-ui`: la versione di Angular del workspace (`ng update`), `peerDependencies` in `projects/fmc-ui/package.json`, la matrice `angular` di `ci.yml`, la tabella nel README.
- Le action della CI sono fissate allo SHA (Q02): si aggiornano tutte insieme, con la versione nel commento.

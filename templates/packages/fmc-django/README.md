# fmc-django

Codice comune dei progetti Django di FMC-info (regole K03-K09 di fmc-standards). Dentro solo codice generico, mai dati dei clienti, segreti o indirizzi; il repository si tratta come privato (K04).

## Installazione in un progetto

Dal file della release, a versione fissata (K04). In `django/requirements.txt` del progetto:

```
./vendor/fmc_django-0.1.0-py3-none-any.whl
```

Poi, dalla radice del progetto (stesso comando su Windows e su Linux):

```
node .claude/standards/fetch-packages.mjs
```

Lo script scarica il file dalla release con un token (l'accesso di `gh` o di git sul PC, il segreto `FMC_PACKAGES_TOKEN` nella CI), lo controlla con `SHA256SUMS` e lo mette in `django/vendor/`, che non si committa. `pip install -r requirements.txt` si lancia da `django/`. Senza `--hash`: una sola riga con l'hash obbliga pip a volerlo su tutte le dipendenze. Una release pubblicata non si sostituisce mai: una correzione è una versione nuova.

In sviluppo, dalla cartella accanto al progetto (K08): `pip install -e ../fmc-django`. Prima del commit il progetto torna alla riga del file in `vendor/`.

## Compatibilità (K09)

| fmc-django | Python | Django | Django REST framework |
|---|---|---|---|
| 0.x | 3.13 - 3.14 | 6.0 | 3.17 |

## Sviluppo

```
pip install -e . "ruff==0.14.5"
python runtests.py
ruff check . && ruff format --check .
```

## Rilascio

1. Versione in `pyproject.toml` e sezione `## X.Y.Z (data)` in `CHANGELOG.md`, sul ramo `main`.
2. Tag `vX.Y.Z` su `main` e push del tag: `release.yml` prova, costruisce e pubblica wheel, sorgente e `SHA256SUMS` nella release.
3. Nei progetti la versione si cambia con `/fmc:aggiorna-standard` (K07).

Versioni `MAJOR.MINOR.PATCH`: MAJOR quando un progetto deve cambiare il suo codice (compreso alzare la versione minima di Django o Python), MINOR per funzioni nuove, PATCH per correzioni.

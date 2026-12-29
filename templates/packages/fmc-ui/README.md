# fmc-ui

Libreria Angular `@fmc/ui` con le parti comuni dei progetti FMC-info (regole K03-K09 di fmc-standards; elenco delle parti nella scheda **Pacchetti UI** del foglio). Dentro solo codice generico, mai dati dei clienti, segreti o indirizzi.

## Installazione in un progetto

Dal file della release, a versione fissata (K04). In `angular/package.json` del progetto:

```
"@fmc/ui": "file:vendor/fmc-ui-0.1.0.tgz"
```

Poi, dalla radice del progetto (stesso comando su Windows e su Linux):

```
node .claude/standards/fetch-packages.mjs
```

Lo script scarica il file dalla release con un token (l'accesso di `gh` o di git sul PC, il segreto `FMC_PACKAGES_TOKEN` nella CI), lo controlla con `SHA256SUMS` e lo mette in `angular/vendor/`, che non si committa; poi `npm install` aggiorna `package-lock.json`. Il repository si tratta come privato (K04). Una release pubblicata non si sostituisce mai: una correzione è una versione nuova.

In sviluppo, dalla cartella accanto al progetto (K08): `npm run watch` qui e `"@fmc/ui": "file:../fmc-ui/dist/fmc/ui"` nel progetto. Prima del commit il progetto torna all'indirizzo della release.

Si importa dai punti di ingresso separati, mai dal principale: `import { formatDuration } from '@fmc/ui/format';`.

## Compatibilità (K09)

La libreria si costruisce con la versione principale di Angular più vecchia ancora usata da un progetto e vale fino a 2 versioni più avanti. La CI prova un'app per ogni versione della tabella.

| @fmc/ui | Costruita con | Progetti Angular                 |
| ------- | ------------- | -------------------------------- |
| 0.x     | Angular 21    | 21, 22 (dichiarato fino alla 23) |

Quando nessun progetto usa più la versione più vecchia: si alza Angular qui (`ng update`), si aggiornano `peerDependencies`, la matrice di `ci.yml` e questa tabella, e si esce con una versione MAJOR.

## Struttura

- `projects/fmc-ui/src/`: punto di ingresso principale, quasi vuoto.
- `projects/fmc-ui/<parte>/`: un punto di ingresso per parte (`format`, poi `core`, `crud`, `table`, `form`, `dialog`...), ognuno con `ng-package.json` e `src/public-api.ts`.
- Grafica solo con i token `--brand-*` e le classi `fmc-`; testi con `$localize` e id `@@fmc.<parte>.<chiave>`.

## Sviluppo

```
npm ci
npm test
npm run build
npm run format:check
```

## Rilascio

1. Versione in `projects/fmc-ui/package.json` e sezione `## X.Y.Z (data)` in `CHANGELOG.md`, sul ramo `main`.
2. Tag `vX.Y.Z` su `main` e push del tag: `release.yml` prova, costruisce, crea `fmc-ui-X.Y.Z.tgz` e lo pubblica nella release con `SHA256SUMS`.
3. Nei progetti la versione si cambia con `/fmc:aggiorna-standard` (K07).

Quando si crea il repository da questo modello: `npm install`, poi si committa anche `package-lock.json` (la CI usa `npm ci`).

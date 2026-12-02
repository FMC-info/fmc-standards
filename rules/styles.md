# Stili

## Framework grafico
- Base comune Tailwind CSS v4: configurazione nel CSS (`@theme`), niente `tailwind.config.js`, CSS puro (niente SCSS). (C01, F13)
- Siti vetrina: DaisyUI. Gestionali Angular: PrimeNG integrato con Tailwind (`tailwindcss-primeui`). (C01)
- **Progetti con sito pubblico e gestionale nella stessa app**: DaisyUI nelle pagine pubbliche, PrimeNG nell'area riservata (caricata solo quando ci si entra), stesse variabili `--brand-*` per tutte e due. Mai DaisyUI nel gestionale. (C01, C03, U01)
  - Una pagina pubblica che mostra grafici o tabelle complesse può usare i componenti PrimeNG, caricati solo da quella pagina (rotta lazy): mai nel pacchetto iniziale del sito. (C07)
  - **Dashboard e grafici con PrimeNG**: schede, tabelle e grafici delle dashboard sono componenti PrimeNG. I progetti non usano librerie di grafici dirette (ng2-charts, Chart.js importato a mano): usano `fmc-chart` e `fmc-stat-card` di `@fmc/ui/dashboard`, che oggi stanno su `p-chart` di PrimeNG. Così la libreria sotto si può cambiare dentro il pacchetto (per esempio con angular-chrts, quando sarà matura) senza toccare i progetti. (C08)
  - Login e recupero password: grafica pubblica (DaisyUI) o dell'area riservata (PrimeNG), si sceglie per ogni sito e si scrive in `PROGETTO.md`. Senza indicazione, DaisyUI. (C07)
- Versione di PrimeNG fissata in `package.json`; si aggiorna solo per scelta, in una fase dedicata. (C04)
- Prima le utility del framework; CSS personalizzato solo se serve. (S01)
- **Bootstrap non si usa più**, né con npm né da CDN. Nei progetti che lo hanno ancora si toglie nella fase grafica, insieme alle classi che dipendono da lui. (C01)

## Installazione
- Angular: `ng add tailwindcss`, oppure `npm install tailwindcss @tailwindcss/postcss postcss` + `.postcssrc.json` + `@import "tailwindcss";` in `src/styles.css`. (V04)
- Siti vetrina statici (HTML senza Angular): `npm install tailwindcss @tailwindcss/cli daisyui`; il CSS si compila con la CLI in un file minificato accanto al sito (`npx @tailwindcss/cli -i src/input.css -o dist/output.css --minify`). Nessuna CDN. (C05)

## Token e identità
- Token con prefisso `--brand-*` nel blocco `@theme` di `src/styles.css`; gli stessi valori nel tema di PrimeNG. Sito e gestionale usano la stessa palette e tipografia. (S03, S04, C03)
- Mai colori o font scritti direttamente: sempre `var(--brand-*)` o le utility generate dal tema.
- Override dei token nel `.css` di un componente solo se servono a quella parte. (S04, F15)

## Classi
- Classi custom con prefisso `fmc-` (classi nuove o che estendono il framework). (S02, F16)
- Una sola definizione globale per ogni controllo, a specificità zero con `:where()`. Siti: classi `fmc-` in `@layer components` del foglio globale. Gestionali: tema di PrimeNG. (S05, F14)
- Campi di form con bordo e sfondo sempre visibili, segnaposto di colore diverso dal testo. (S06)
- **Un componente e uno stile per ogni tipo di campo**, in `@fmc/ui/form`: testo breve, testo lungo, email, telefono, password, numero, importo, data, intervallo di date, select, select multipla, casella, gruppo di caselle, scelta singola, interruttore, file, immagine. Tutti con etichetta, segno di obbligatorio, aiuto ed errore, e con gli stati normale, focus, errore, disabilitato, sola lettura. L'aspetto viene dai token del sito (`--brand-field-text`, `--brand-field-border`, `--brand-field-bg`, `--brand-field-radius`, `--brand-field-focus`...), scelti all'installazione. Ogni form si compone con questi campi, compreso quello dei metadati (U04); non esistono form preconfezionati come «il form contatti». (S10)
- **Pagina di esempio dei componenti**: `npm start` (lo script `prestart`) rigenera in `design/preview/` pagine HTML statiche con ogni tipo di campo in ogni stato, pulsanti, tabelle, finestre e grafici, con i token del sito. Si aprono dal PC come file, senza URL del sito; la cartella non si committa. Si ottengono dal prerender della pagina-catalogo di `@fmc/ui`, con percorsi relativi, così mostrano i componenti veri anche quelli PrimeNG. (S11)
- Il `.css` di un componente contiene solo stili locali, niente import globali. (S07)

## Font e asset
- Font con `<link>` in `index.html`, asset in `public/`. (S08)

## Icone
- Una sola libreria in siti e gestionali: **Bootstrap Icons**, installata con npm (`bootstrap-icons`) e importata in `src/styles.css`; mai da CDN. Non dipende dal CSS di Bootstrap. (C06)
- Nel gestionale le icone PrimeNG si passano come classi Bootstrap Icons (`icon: 'bi bi-plus'`) o con i template dei componenti; PrimeIcons non si installa.
- Un'icona da sola ha `aria-label` (o `aria-hidden="true"` se è decorativa accanto a un testo).

## Grafica da un HTML di riferimento
- L'HTML di riferimento e i suoi file stanno in `design/reference/`; logo e foto vere in `design/logo/` e `design/images/`. (R06)
- Si porta nel progetto con `/fmc:importa-stile` (agente `fmc:stylist`): token `--brand-*` ricavati dall'HTML, markup rifatto con Tailwind e classi `fmc-`, mai HTML o CSS incollati, JavaScript del riferimento mai eseguito.
- Il risultato si confronta con gli screenshot a 390, 768 e 1440 px (`scripts/visual-check.mjs` del plugin), che blocca ogni richiesta verso host esterni. Gli screenshot temporanei stanno in `.claude/visual-check/`, esclusa da Git.

# Stili

## Framework grafico
- Base comune Tailwind CSS v4: configurazione nel CSS (`@theme`), niente `tailwind.config.js`, CSS puro (niente SCSS). [Conv: tw-theme] (C01, F13)
- **Una sola libreria di componenti: DaisyUI**, in siti vetrina, siti pubblici e gestionali. Dove serve un comportamento che DaisyUI non dà (menu e pannelli sovrapposti, select con ricerca, riordino delle righe, gestione del focus) si usa Angular CDK (`@angular/cdk`) con le classi DaisyUI, dentro `@fmc/ui`: i progetti usano i componenti del pacchetto, non il CDK direttamente. [fmc: una sola libreria di componenti] (C01, U01)
- **PrimeNG non si usa più**: dalla versione 22 e con i temi `@primeuix/themes` 3.x la licenza è commerciale (PrimeUI License, chiave obbligatoria). Nei progetti che lo hanno si toglie nella fase grafica, come Bootstrap, insieme a `@primeuix/*` e `tailwindcss-primeui`. [fmc: licenza commerciale evitata] (C01)
- Sito pubblico e gestionale nella stessa app: stessa libreria e stesse variabili `--brand-*`; l'area riservata si carica solo quando ci si entra. Login e recupero password con la grafica del sito. [fmc: un solo aspetto fra sito e gestionale] (C01, C03, C07)
  - Una pagina pubblica con grafici o tabelle complesse carica i componenti di `@fmc/ui` solo da quella pagina (rotta lazy): mai nel pacchetto iniziale del sito. [fmc: pagine pubbliche leggere] (C07)
  - **Dashboard e grafici**: i progetti non usano librerie di grafici dirette (ng2-charts, Chart.js importato a mano): usano `fmc-chart` e `fmc-stat-card` di `@fmc/ui/dashboard`. `fmc-chart` sta su Chart.js; la libreria sotto si cambia dentro il pacchetto senza toccare i progetti. [fmc: grafici in un posto solo] (C08)
- Versioni di DaisyUI e Chart.js fissate in `package.json`; si aggiornano solo per scelta, in una fase dedicata. Angular CDK segue la versione di Angular (`ng update`). [fmc: aggiornamenti voluti] (C04)
- **Solo dipendenze con licenza permissiva** (MIT, MIT-CMU, BSD, Apache-2.0, ISC, 0BSD, BlueOak-1.0.0, Unlicense; per i font OFL-1.1, es. Inter: si usano e si incorporano nel sito, non si vendono da soli) nel frontend e nel backend. Una dipendenza con licenza commerciale, «SEE LICENSE IN» o chiave di licenza non entra senza una riga in `PROGETTO.md` (Scelte e deroghe). Prima di aggiungere o aggiornare una dipendenza se ne legge la licenza nella versione che si installa, comprese quelle che si porta dietro. I pacchetti di FMC-info (`fmc-django`, `@fmc/ui`, K04) sono codice proprietario di FMC-info (`LicenseRef-Proprietary`, `SEE LICENSE IN LICENSE`) e sono **esclusi** da questo elenco: nessuna riga in `PROGETTO.md`; le loro dipendenze invece seguono C09. [fmc: licenze permissive] (C09)
- Prima le utility del framework; CSS personalizzato solo se serve. [fmc: meno CSS da mantenere] (S01)
- **Bootstrap non si usa più**, né con npm né da CDN. Nei progetti che lo hanno ancora si toglie nella fase grafica, insieme alle classi che dipendono da lui. [fmc: una sola libreria di componenti] (C01)

## Installazione
- Angular: `ng add tailwindcss`, oppure `npm install tailwindcss @tailwindcss/postcss postcss` + `.postcssrc.json` + `@import "tailwindcss";` in `src/styles.css`. [Conv: tw-theme] (V04)
- Siti vetrina statici (HTML senza Angular): `npm install tailwindcss @tailwindcss/cli daisyui`; il CSS si compila con la CLI in un file minificato accanto al sito (`npx @tailwindcss/cli -i src/input.css -o dist/output.css --minify`). Nessuna CDN. [Conv: tw-theme] (C05)

## Token e identità
- Token con prefisso `--brand-*` nel blocco `@theme` di `src/styles.css`; il tema DaisyUI li legge da lì. Sito e gestionale usano la stessa palette e tipografia. [Conv: tw-theme] (S03, S04, C03)
- Mai colori o font scritti direttamente: sempre `var(--brand-*)` o le utility generate dal tema.
- Override dei token nel `.css` di un componente solo se servono a quella parte. [fmc: override locali] (S04, F15)

## Classi
- Classi custom con prefisso `fmc-` (classi nuove o che estendono il framework). Un componente DaisyUI cambiato con `@utility <componente>` tiene il suo nome, senza prefisso. [fmc: classi proprie riconoscibili] (S02, F16)
- Una sola definizione globale per ogni controllo, a specificità zero con `:where()`. Classi `fmc-` nuove in `@layer components` del foglio globale, in siti e gestionali. Per cambiare un componente DaisyUI (`btn`, `card`, `alert`…) si usa `@utility <componente> { … }` nel foglio globale: Tailwind 4 mette i componenti dei plugin nel livello `utilities`, e da `components` non si correggono. [fmc: specificità prevedibile] (S05, F14)
- **Un componente DaisyUI diverso in un punto solo** (un `alert` più compatto in una pagina, un `badge-*` di un altro colore): una classe `fmc-<nome>` nel foglio globale, che cambia solo ciò che serve e si aggiunge alla classe DaisyUI dove serve: `class="alert fmc-alert-compact"`. Mai override delle classi DaisyUI nel `.css` del componente (S07) né `!important`: così ogni variante ha un nome e sta in un posto solo. Sostituisce la deroga a S02 che fmcinfo aveva esteso per questo caso (12/12/2026). [fmc: eccezioni locali] (S05)
  - Una classe in `@layer components` vince solo sulle proprietà che DaisyUI non imposta: le regole dei componenti di DaisyUI 5 stanno in un layer successivo e vincono su `gap`, `padding` e le altre che già dichiarano (provato in fmcinfo con il `card-body`). Per una proprietà già impostata da DaisyUI, in quest'ordine: [fmc: specificità prevedibile] (S05)
    1. la **variabile** che DaisyUI legge per quella proprietà, se c'è (`--card-p` per il padding della card, `--size` e simili), impostata nella classe `fmc-<nome>`;
    2. una **variante di DaisyUI** che dà già il risultato (`card-sm`, `btn-sm`, `badge-soft`...);
    3. la classe `fmc-<nome>` scritta con `@utility` nel foglio globale, così sta nel layer delle utility come quella di DaisyUI; si controlla nella pagina di esempio (S11) e nelle schermate che vinca davvero, e se non vince si chiede all'utente come procedere, senza `!important` né override nel componente.
- Campi di form con bordo e sfondo sempre visibili, segnaposto di colore diverso dal testo. [Conv: wcag] (S06)
- **Un componente e uno stile per ogni tipo di campo**, in `@fmc/ui/form`: testo breve, testo lungo, email, telefono, password, numero, importo, URL (D54), data, mese (UI64), intervallo di date, select, select multipla, casella, gruppo di caselle, scelta singola, interruttore, file, immagine. Tutti con etichetta, segno di obbligatorio (asterisco nel colore del testo, S12; nessuna scritta «facoltativo» sotto i campi non obbligatori, S14), aiuto ed errore, e con gli stati normale, focus, errore, disabilitato, sola lettura. L'aspetto viene dai token del sito (`--brand-field-text`, `--brand-field-border`, `--brand-field-bg`, `--brand-field-radius`, `--brand-field-focus`...), scelti all'installazione. Ogni form si compone con questi campi, compreso quello dei metadati (U04); non esistono form preconfezionati come «il form contatti». Il campo file e immagine è un pulsante con l'anteprima delle immagini (S13, U17). [Nei pacchetti da: scelta singola, interruttore, intervallo di date: @fmc/ui, versione con bartolomeo, K10] [fmc: un componente per tipo di campo] (S10)
- **Testo d'aiuto dei campi**: fino a 40 caratteri si mostra sotto il campo; oltre, solo il pallino «?» accanto all'etichetta, con il testo in un tooltip. Lo decide `@fmc/ui` contando i caratteri del testo nella lingua della pagina, non lo sceglie la pagina. Il pallino è un pulsante raggiungibile da tastiera, con `aria-label`, collegato al campo con `aria-describedby`, e il tooltip si apre anche al tocco sul telefono. [fmc: aiuto leggibile senza ingombro] (S16)
- **Pagina di esempio dei componenti**: `npm start` (lo script `prestart`) rigenera in `design/preview/` pagine HTML statiche con ogni tipo di campo in ogni stato, pulsanti, tabelle, finestre e grafici, con i token del sito. Si aprono dal PC come file, senza URL del sito; la cartella non si committa. Si ottengono dal prerender della pagina-catalogo di `@fmc/ui`, con percorsi relativi, così mostrano i componenti veri. [fmc: pagina di esempio sempre aggiornata] (S11)
- Il `.css` di un componente contiene solo stili locali, niente import globali. [fmc: stili locali isolati] (S07)

## Font e asset
- Font con `<link>` in `index.html`, asset in `public/`. [fmc: font caricati per primi] (S08)

## Icone
- Una sola libreria in siti e gestionali: **Bootstrap Icons**, installata con npm (`bootstrap-icons`) e importata in `src/styles.css`; mai da CDN. Non dipende dal CSS di Bootstrap. [fmc: una sola libreria di icone] (C06)
- Un'icona da sola ha `aria-label` (o `aria-hidden="true"` se è decorativa accanto a un testo).

## Grafica da un HTML di riferimento
- L'HTML di riferimento e i suoi file stanno in `design/reference/`; logo e foto vere in `design/logo/` e `design/images/`. [fmc: riferimenti grafici nel progetto] (R06)
- Si porta nel progetto con `/fmc:importa-stile` (agente `fmc:stylist`): token `--brand-*` ricavati dall'HTML, markup rifatto con Tailwind e classi `fmc-`, mai HTML o CSS incollati, JavaScript del riferimento mai eseguito.
- Il risultato si confronta con gli screenshot a 390, 768 e 1440 px (`scripts/visual-check.mjs` del plugin), che blocca ogni richiesta verso host esterni. Gli screenshot temporanei stanno in `.claude/visual-check/`, esclusa da Git.

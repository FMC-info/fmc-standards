# Frontend Angular

## Impostazione
- Standalone, zoneless, `strict`, builder `@angular/build`. [Conv: ng-zoneless] (A01)
- Nei frontend senza prefisso di lingua, `outputPath.media` in `angular.json` è `'assets'`, mai `'media'`: è l'indirizzo dei file caricati di Django (`MEDIA_URL`), e nginx cercherebbe lì i font delle icone. [fmc: asset nella cartella attesa da nginx] (A21)
- **Lingua delle pipe**: `app.config.ts` registra il locale del sito (`registerLocaleData(localeIt)`) e fornisce `LOCALE_ID`; senza, `number`, `currency` e `date` scrivono all'inglese (`€1,750.00`) in tutta l'app. [Conv: ng-i18n] (A22)
- **CSP e build**: niente script in linea né attributi `on…=` in `index.html`, che la Content-Security-Policy blocca (P15); per questo la configurazione `production` di `angular.json` ha `"inlineCritical": false` (il CSS critico in linea si carica con un `onload`). `check-production` lo controlla. [Conv: ng-security] (A23)
- Versioni di Node e npm fissate con `engines` in `package.json` ed `engine-strict=true` in `.npmrc`; installazione con `npm ci`. [fmc: build ripetibili] (A02)
- **HTML e indirizzi fidati, memoria del browser**: `bypassSecurityTrust*`, `[innerHTML]` e `localStorage`/`sessionStorage` solo con un commento accanto che nomina A20 e dice perché è sicuro (indirizzi solo da un elenco fisso, HTML mai scritto da un utente, nel browser solo preferenze dell'interfaccia, mai dati personali o token). check-rules segnala quelli senza commento. [Conv: ng-security] (A20)
- **In sviluppo si avvia con `npm start`**, non con `ng serve` direttamente: `npm start` lancia prima `prestart`, che rigenera la pagina di esempio dei componenti (S11), poi `ng serve`. [fmc: pagina di esempio sempre aggiornata] (A19)

## Nomi e cartelle (guida ufficiale Angular)
- File senza suffisso di tipo, parole separate da trattini: `user-profile.ts`, non `user-profile.component.ts`. [Conv: ng-style] (V01)
- Cartelle per funzionalità o tema, mai per tipo: niente `components/`, `services/`, `guards/`, `constants/`, né file generici come `utils.ts`. [Conv: ng-style] (V02)

## Dove va ogni cosa

| Cosa stai scrivendo | Dove va |
|---|---|
| Route | `src/app/app.routes.ts`, tutte lazy |
| Guard, interceptor, initializer | `core/<tema>/` (`core/auth/auth-guard.ts`, `core/http/error-interceptor.ts`) |
| Servizio di infrastruttura | `core/<tema>/` (`core/http/api.ts`, `core/auth/auth.ts`) |
| Servizio di un dominio | Nella feature; sale in `core/<tema>/` solo se lo usano più feature |
| Modello TypeScript | Nella feature se serve a lei sola; in `core/<tema>/` se condiviso |
| Costante | Nel file del tema a cui appartiene (feature o `core/<tema>/`) |
| Scheletro guidato da configurazione | `shared/ui/<componente>/` (`data-table/`, `meta-form/`, `crud-page/`) |
| Componente di presentazione riusabile | `shared/<tema>/<componente>/` (`shared/layout/navbar/`) |
| Funzione pura | Nel tema a cui appartiene, in un file che dice cosa fa (`shared/dates/date-format.ts`) |
| Pagina di gestione semplice | `features/admin/<dominio>/<dominio>.config.ts`, montata con `crud(CONFIG)` |
| Pagina o sezione su misura | `features/<area>/<dominio>/` con `.ts`, `.html`, `.css`; scrivi perché i generici non bastano |
| Layout | `features/layouts/` |
| Valori diversi fra sviluppo e produzione | `src/environments/`, solo valori pubblici |
| Traduzioni | `src/locale/` (`ng extract-i18n`) |
| Immagini, font locali, favicon | `public/` |

(F01-F12, F17-F19, A04, A13)

## Scrittura del codice
- `inject()` al posto del costruttore; `protected` per ciò che usa solo il template; `readonly` su input, output e query. [Conv: ng-style] (V03)
- Binding `class` e `style` al posto di `ngClass` e `ngStyle`. [Conv: ng-style] (V03)
- Gestori chiamati per l'azione (`saveUser`, non `handleClick`); hook del ciclo di vita brevi. [Conv: ng-style] (V03)
- Componenti con file separati (`.ts`, `.html`, `.css`), `input()` e `output()`, selettore con prefisso `app-`. [fmc: componenti uniformi] (A08)
- **Rilevamento delle modifiche `OnPush`**, che da Angular 22 è il default: un componente non scrive la strategia, e non scrive mai `ChangeDetectionStrategy.Eager` (né `Default`, deprecato). La migrazione di `ng update` a Angular 22 ha scritto `Eager` sui componenti esistenti per non cambiarne il comportamento: si toglie un'area alla volta, con i test. ESLint lo controlla (`@angular-eslint/prefer-on-push-component-change-detection`). [Conv: ng-zoneless] (A24)
- Pulsanti sempre con `type` esplicito. [Conv: wcag] (A09)
- Import sempre con gli alias (`@core`, `@shared`...), mai `../`. [fmc: import stabili nei refactoring] (A05)
- Una feature non importa un'altra feature; la config sta accanto al componente. [fmc: feature indipendenti] (A07)
- Signal per lo stato, RxJS solo per l'asincrono. [Conv: ng-signals] (A12)
- `any` vietato; eccezione nei componenti generici, dichiarata in ESLint e con una riga in cima al file. [fmc: tipi controllati] (A11)
- Riusa gli scheletri: un'entità semplice è solo una config (vedi `shared-code.md` e `ui.md`). [fmc: una sola copia degli scheletri] (A10)

## HTTP e autenticazione
- URL delle API relativi; in sviluppo il proxy li manda al backend. Niente `apiUrl` né `withCredentials`. La build di produzione non contiene `localhost`: la CI lo controlla nei file di `dist/`. [fmc: stesso dominio, niente CORS] (A14)
- Nessun token nel frontend: sessione + protezione XSRF nativa di Angular. [Conv: ng-http] (A15)
- **Richieste che si sovrappongono**: quando una richiesta nuova sostituisce la precedente (filtri, ricerca, cambio pagina o record, salvataggio seguito da ricarica), la precedente si annulla (`switchMap`, oppure un contatore che scarta le risposte vecchie): una risposta lenta non deve sovrascrivere quella più recente. [fmc: niente risposte vecchie sopra le nuove] (A18)
- Errori HTTP gestiti da un interceptor globale; un callback di errore vuoto ha un commento che spiega il perché. [Conv: ng-http] (A16)
- Guard funzionali nella cartella del tema (`core/auth/`), usate in `canActivate`. [Conv: ng-routing] (A17)
- Nel frontend nessuna password né chiave privata: il suo codice è pubblico. [fmc: il codice del frontend è pubblico] (F17)

## Prerender e SSR
- Con prerender o SSR attivo: niente API del browser (`window`, `document`, `localStorage`) fuori dagli handler degli eventi o da `afterNextRender`. [Conv: ng-ssr] (A03)
- Il prerender produce i meta generici di ogni pagina nelle due lingue (titolo, descrizione, canonical, hreflang). I dati strutturati dell'azienda (JSON-LD) seguono la doppia fonte di U13: scritti alla build dal file generato dal backend, aggiornati a runtime dall'API pubblica; si aggiungono a runtime: non si scrivono nel frontend. [Conv: seo-google] (X02)

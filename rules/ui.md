# Interfaccia

Componenti comuni dell'interfaccia (righe U01-U10 della scheda Struttura). Dove stanno i file è in `angular.md`; colori, font e classi in `styles.md`.

## Base
- **Gestionale**: gli scheletri si costruiscono sui componenti PrimeNG (`p-table`, `p-dialog`, `p-drawer`, `p-menu`, `p-toast`), con il tema `--brand-*`. Nei progetti che hanno ancora tabelle e finestre scritte a mano, si riscrivono nella fase grafica. (U01)
- **Siti pubblici**: componenti DaisyUI. (U01)
- Nei progetti con tutte e due le parti, ognuna usa la sua libreria con le stesse variabili `--brand-*` (vedi `styles.md`).
- Gli scheletri gestiscono grafica e comportamento; la feature passa solo una configurazione. Le eccezioni stanno nei file della feature (opzioni della config, `ng-template` per celle e azioni, CSS locale), mai nello scheletro. (K01, K02)

## Pagina di gestione: `shared/ui/crud-page/`
- Per gestire una tabella non si scrive un componente: si scrive un file `features/admin/<dominio>/<dominio>.config.ts` di poche righe e lo si monta con `crud(CONFIG)` in `app.routes.ts`. Dieci tabelle da gestire = dieci file di configurazione, un solo componente. (U02)
- Comprende: lista con filtri, ordinamento e paginazione, pulsante nuovo, form in finestra, conferma di cancellazione.
- `CrudConfig`: `path` (endpoint relativo), `columns`, `filters`, `labels`, `singular`, `canCreate`, `canEdit`, `canDelete`, `dependencies`, più le opzioni della tabella.

## Tabella: `shared/ui/data-table/`
- Guidata da `CrudColumn[]`. Tipi di colonna fissi: testo, numero, data, badge, stato, immagine, icona, link, azioni. Un tipo nuovo si aggiunge allo scheletro solo se serve a più tabelle; altrimenti `ng-template` nella feature. (U03)
- **Su mobile**: scorrimento orizzontale di default. Righe come schede impilate solo se la config della tabella lo chiede (`mobile: 'cards'`), decidendo tabella per tabella. (U03)

## Form: `shared/ui/meta-form/`
- Campi generati dai metadati `OPTIONS` di DRF: tipo, obbligatorietà, choices, etichette tradotte. Il form segue il modello Django e non si riscrive nel frontend. (U04)
- Select a cascata con `dependencies`; gli errori del server si mostrano sul campo che li ha causati.

## Caricamento di immagini e file
- Un solo tipo di campo nel form generato (`meta-form`): anteprima per le immagini, nome e dimensione per gli altri file, limiti di peso e formati letti dai metadati del backend (mai scritti a mano nel frontend), errori mostrati sul campo. (U17)

## Finestre
- Una sola finestra per tipo, in `shared/ui/`: conferma di cancellazione (con il numero di record collegati restituito dal `400` di `ProtectedError`), conferma `409`, dettaglio del record, dettaglio del log (`log-detail`). (U05)
- All'apertura il focus va dentro la finestra (sul primo campo o sul pulsante principale) e `Tab` non esce finché resta aperta (`<dialog>` con `showModal()` lo fa da solo). `Esc` chiude e il focus torna al pulsante che l'ha aperta; si chiude anche con un clic fuori. (U05)

## Menu laterale del gestionale
- Una sola configurazione, accanto al componente del layout admin (es. `features/layouts/admin/admin-menu.config.ts`), con gruppi e voci (etichetta, icona, percorso, permesso richiesto). Il layout admin la legge; una voce senza permesso non si vede. (U06)
- Su mobile il menu diventa un pannello apribile (`p-drawer`), con `aria-expanded` sul pulsante.

## Barra di navigazione del sito
- `shared/layout/navbar/`, voci da `site-menu.config.ts`; logo e dati aziendali dall'API pubblica (U13). Contiene il selettore della lingua. (U07, U15)
- Menu mobile con `aria-expanded` e `aria-controls`; `Esc` lo chiude.

## Piè di pagina del sito
- `shared/layout/footer/`, colonne da `site-footer.config.ts` (link interni, contatti, orari); dati aziendali e social dall'API pubblica. (U12)
- Riga legale sempre presente: ragione sociale, P.IVA, link a privacy e cookie policy di iubenda, pulsante Preferenze cookie (`integrations.md`, I03).

## Dati aziendali
- Una sola fonte: l'app `company` del backend, nel database e modificabile dall'area riservata (ragione sociale, P.IVA, indirizzo, contatti, orari, social). Un'API pubblica li espone; navbar, footer, contatti, pulsante WhatsApp e dati strutturati SEO li leggono da lì. Nel frontend nessun dato aziendale scritto a mano. (U13)
- **Doppia fonte, mai un footer vuoto.** Ragione sociale e P.IVA devono stare su ogni pagina (obbligo di legge), anche nell'HTML statico e anche se l'API non risponde. Il backend genera un file JSON con i dati pubblici (comando di gestione, lanciato dalla build del frontend o dalla CI); la build lo legge e il prerender li scrive nell'HTML di footer, note legali e JSON-LD. A runtime l'API li aggiorna; se non risponde resta quanto scritto alla build. Il file generato non si committa. (U12, U13)

## Schede
- Siti: `card` di DaisyUI, con la classe `fmc-card` per le estensioni. Gestionale: `p-card`. Nessuna scheda disegnata a mano nelle feature. (U08)
- **Griglia di schede**: `shared/ui/card-grid/`, uno scheletro unico per servizi, team, partner, galleria. Ogni sezione è una config in `features/public/<pagina>/<sezione>/<sezione>.config.ts`: sorgente dei dati (endpoint pubblico o elenco fisso), campi per titolo, testo, immagine, icona e link, colonne per larghezza dello schermo, contenuto se è vuota. Una sezione a schede nuova è solo una config. (U11)

## Pulsanti
- Siti: `btn` di DaisyUI; gestionale: `p-button`. Sempre `type` esplicito. (U09, A09)
- Varianti fisse: principale, secondario, pericolo, testo. Icona sempre con testo, oppure con `aria-label` se è solo un'icona.

## Stati e messaggi
- Gestiti dagli scheletri, non dalle feature: caricamento (segnaposto grigio o spinner), vuoto (testo e invito all'azione), errore (messaggio dall'interceptor globale), esito delle operazioni con un toast (`p-toast` nel gestionale). (U10)

## Pulsanti flottanti
- WhatsApp e "torna su" in `shared/ui/`, con config (numero WhatsApp dai dati aziendali, testo precompilato, posizione). Nascosti nell'area riservata. (U14)

## Lingua
- Selettore della lingua nella navbar del sito e nell'area riservata: cambia il prefisso `/it/` o `/en/` restando sulla stessa pagina. (U15)

## Pagine di errore
- Pagina 404 del frontend (rotta `**`), pagina di errore generico, pagina di manutenzione servita da nginx durante gli aggiornamenti. Mai una pagina bianca o l'errore grezzo del server. (U16)

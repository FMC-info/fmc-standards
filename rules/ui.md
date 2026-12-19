# Interfaccia

Componenti comuni dell'interfaccia (righe U01-U10 della scheda Struttura). Dove stanno i file è in `angular.md`; colori, font e classi in `styles.md`.

## Base
- **Gestionale e siti pubblici**: componenti DaisyUI (`table`, `modal` su `<dialog>`, `drawer`, `menu`, `toast`, `alert`, `badge`, `loading`), con il tema `--brand-*`. Il comportamento che DaisyUI non dà viene da Angular CDK, dentro gli scheletri di `@fmc/ui`. Tabelle e finestre scritte a mano o su PrimeNG si riscrivono nella fase grafica. [fmc: una sola libreria di componenti] (U01)
- Gli scheletri gestiscono grafica e comportamento; la feature passa solo una configurazione. Le eccezioni stanno nei file della feature (opzioni della config, `ng-template` per celle e azioni, CSS locale), mai nello scheletro. [fmc: una sola copia degli scheletri] (K01, K02)

## Pagina di gestione: `shared/ui/crud-page/`
- Per gestire una tabella non si scrive un componente: si scrive un file `features/admin/<dominio>/<dominio>.config.ts` di poche righe e lo si monta con `crud(CONFIG)` in `app.routes.ts`. Dieci tabelle da gestire = dieci file di configurazione, un solo componente. [fmc: una sola copia degli scheletri] (U02)
- Comprende: lista con filtri, ordinamento e paginazione, pulsante nuovo, form in finestra, conferma di cancellazione.
- **Campi di ricerca nelle liste senza etichetta visibile**: nella barra dei filtri il campo di ricerca libera mostra solo il segnaposto (es. «Cerca per nome o codice»), senza etichetta sopra; il nome accessibile c'è sempre, nascosto: `aria-label` con lo stesso testo del segnaposto, o un'etichetta `sr-only` collegata. Il segnaposto da solo non basta al lettore di schermo. Vale solo per la ricerca delle liste: i campi dei form hanno sempre l'etichetta visibile (S10). [Nei pacchetti da: @fmc/ui 0.7.0, K10] [Conv: wcag] (U27)
- **Il pulsante che svuota i filtri si chiama «Reset»** (anche nei siti in italiano, uguale in tutte le lingue): riporta tutti i filtri ai valori di partenza della pagina (`defaultFilters`, non vuoti se la pagina ne ha), ricarica la lista dalla prima pagina e resta disabilitato quando i filtri sono già quelli di partenza. [Nei pacchetti da: @fmc/ui 0.7.0, K10] [fmc: stesso nome in tutti i siti] (U28)
- `CrudConfig`: `path` (endpoint relativo), `columns`, `filters`, `labels`, `singular`, `canCreate`, `canEdit`, `canDelete`, `dependencies`, più le opzioni della tabella.
- **Incorporata**: `embedded` (senza intestazione né filtri propri, filtri ricevuti dalla pagina con `externalFilters`), per le pagine con più elenchi affiancati e un filtro comune, ognuno con la sua paginazione; `fixedParams` e `defaultFilters` nella config. [fmc: tabelle riusabili dentro le pagine] (UI66)

## Tabella: `shared/ui/data-table/`
- Guidata da `CrudColumn[]`. Tipi di colonna fissi: testo, numero, data, badge, stato, immagine, icona, link, azioni. Un tipo nuovo si aggiunge allo scheletro solo se serve a più tabelle; altrimenti `ng-template` nella feature. [fmc: colonne uniformi] (U03)
- **Su mobile**: scorrimento orizzontale di default. Righe come schede impilate solo se la config della tabella lo chiede (`mobile: 'cards'`), decidendo tabella per tabella. [fmc: tabelle usabili da telefono] (U03)
- Larghezza minima per tipo di colonna e una sola barra di scorrimento orizzontale, incollata in fondo allo schermo. La riga espandibile si apre anche cliccandola (non sulle celle di azioni e selezione). Colonne per il download (file scaricato dall'API con il nome dato dal backend, D50), più documenti, testo con gli a capo, mese. Un'azione per riga disabilitata dice il motivo. [fmc: tabelle usabili da telefono] (UI65)
  - Il `title` sul pulsante disabilitato non basta: DaisyUI toglie `pointer-events` ai `.btn` disabilitati, quindi col mouse il suggerimento non compare, e sul telefono non c'è mai. [Conv: wcag] (UI65)
  - Dove il motivo conta per decidere (es. «preventivo già inviato»), è un **testo visibile accanto** all'azione o sotto la riga, collegato al pulsante con `aria-describedby`. [Conv: wcag] (UI65)
  - Dove lo spazio non c'è (icone in una colonna di azioni), il pulsante disabilitato sta dentro un **contenitore che riceve il puntatore** (`<span class="tooltip cursor-not-allowed" [attr.data-tip]="reason" tabindex="0">`, il `tooltip` di DaisyUI): il suggerimento compare col mouse e con la tastiera, e il cursore «non consentito» sta sul contenitore. [Conv: wcag] (UI65)
  - Il `data-tip` non basta al lettore di schermo: DaisyUI lo disegna con il CSS e lo span non ha un nome. Il motivo sta **anche** in un testo `sr-only` con un `id`, e il pulsante, che resta `disabled`, lo indica con `aria-describedby`: `<span class="sr-only" [id]="'reason-' + row.id">{{ reason }}</span>`. Vale anche per il testo visibile accanto: un `id` e `aria-describedby`. [Conv: wcag] (UI65)
  - Mai rimettere `pointer-events` al pulsante disabilitato, né nel CSS (una regola o un `@utility` su `:disabled`, `[disabled]`, `.btn-disabled`) né con `pointer-events-auto` nel template: `check-rules` lo segnala come avviso. [Conv: wcag] (UI65)
  - Contenitore, testo `sr-only` e collegamento li fa lo scheletro della tabella di @fmc/ui, non ogni pagina [Nei pacchetti da: @fmc/ui 0.6.0, K10]; un progetto con @fmc/ui più vecchia lo fa da sé, nel suo componente della tabella, con una voce in `docs/lavori-futuri.md` (G11), finché non aggiorna il pacchetto. [fmc: una sola copia degli scheletri] (UI65)
- **Ordine di visualizzazione**: mai un campo nel form. Si cambia l'ordine delle righe della tabella, trascinandole o con i pulsanti su e giù, usabili da tastiera (Angular CDK, nello scheletro di `@fmc/ui`). [fmc: ordine gestito dalla tabella] (U21)

## Form: `shared/ui/meta-form/`
- Campi generati dai metadati `OPTIONS` di DRF: tipo, obbligatorietà, choices, etichette tradotte. Il form segue il modello Django e non si riscrive nel frontend. [Conv: drf-metadata] (U04)
- Select a cascata con `dependencies`; gli errori del server si mostrano sul campo che li ha causati.
- **Form lunghi divisi in gruppi per tipo** (dati generali, contatti, indirizzo, orari, social...): un elenco unico nel serializer, `Meta.form_groups`: una tupla di gruppi `(chiave, etichetta, campi)` nell'ordine di visualizzazione, con l'etichetta tradotta (`gettext_lazy`), es. `(("main", _("Dati generali"), ("name", "vat")), ("place", _("Indirizzo"), ("street", "city")))`. Il backend la espone nei metadati `OPTIONS` accanto a `actions`, solo se il serializer la dichiara e solo con `actions`: `"form_groups": [{"key": "main", "label": "Dati generali", "fields": ["name", "vat"]}, ...]`. Il form mostra i gruppi come sezioni, nell'ordine dato, senza elenchi di campi scritti nel frontend. Il test delle regole (`test_field_groups.py`) controlla che ogni campo scrivibile stia in un gruppo solo, dice quanti serializer ha controllato e fallisce se non ne trova nessuno (un progetto senza form lunghi lo dichiara con `NO_LONG_FORMS = True`, motivo in `PROGETTO.md`). [fmc: form lunghi leggibili] (U23)
- **Ogni campo indirizzo (via) usa il campo con i suggerimenti del geocoder** (`addressSearch`, I07, UI62) quando il progetto ha il geocoder acceso (`GEOCODER_ACT`); spento, il campo resta un testo normale. Vale per ogni form con una via, non solo per quelli dove è nato: scelto un indirizzo, il componente riempie i campi con lo stesso nome (CAP, comune, provincia). [Nei pacchetti da: @fmc/ui 0.6.0, K10] [fmc: indirizzi uguali in tutti i form] (U30)
- **Campi data**: sempre il campo data del pacchetto con il selettore del giorno (calendario), mai un testo libero; la data si **mostra nel formato del sito** (gg/mm/aaaa in italiano, quello della lingua della pagina negli altri), si scrive a mano nello stesso formato, e il valore **ISO** (`AAAA-MM-GG`) esiste solo verso l'API. «Oggi» e i default vengono dalla funzione di `core/utils/dates.ts`, mai da `toISOString()` (D07). Vale anche per i filtri delle liste e per gli intervalli di date. [Nei pacchetti da: @fmc/ui 0.7.0, K10] [Conv: wcag] (U31)
- Sezioni con titolo e nota, spazio in una sezione per contenuto della pagina (es. righe annidate), campo attivo solo se un altro è valorizzato (`enableWhen`), FK con ricerca scrivibile al posto della tendina (`autocomplete`), campo indirizzo con suggerimenti (`addressSearch`, I07). [Nei pacchetti da: `enableWhen`, `autocomplete`, `addressSearch`: @fmc/ui 0.6.0, K10] [fmc: form lunghi leggibili] (UI62, UI63)

## Caricamento di immagini e file
- Un solo tipo di campo nel form generato (`meta-form`): un pulsante che apre la scelta del file (non la casella nativa del browser), anteprima per le immagini, nome e dimensione per gli altri file, limiti di peso e formati letti dai metadati del backend (mai scritti a mano nel frontend), errori mostrati sul campo. [fmc: caricamento file uniforme] (U17)
- **Immagini con un formato** (foto di persone, loghi...): al caricamento si ritagliano con la proporzione dichiarata dal backend nei metadati `OPTIONS` del campo. [fmc: immagini con proporzioni giuste] (U22)

## Finestre
- Una sola finestra per tipo, in `shared/ui/`: conferma di cancellazione (con il numero di record collegati restituito dal `400` di `ProtectedError`), conferma `409`, dettaglio del record, dettaglio del log (`log-detail`). [fmc: una finestra per tipo] (U05)
- All'apertura il focus va dentro la finestra (sul primo campo o sul pulsante principale) e `Tab` non esce finché resta aperta (`<dialog>` con `showModal()` lo fa da solo). `Esc` chiude e il focus torna al pulsante che l'ha aperta. Il clic fuori chiude solo le finestre senza dati da perdere (conferme, dettagli, log). Una finestra con un form **non** si chiude con il clic fuori; con `Esc`, con la X o con «Annulla», se ci sono modifiche non salvate, chiede prima conferma («Chiudere senza salvare?»); senza modifiche chiude subito. Si fa una volta nella finestra di `@fmc/ui`, con la logica provata da test che non dipendono dal DOM, così vale per tutte le pagine di gestione. [Conv: wcag] (U05)
- Una finestra aperta da un'altra resta sopra; alla chiusura il focus torna alla prima. [Conv: wcag] (UI68)
- **Mai finestre native del browser**: niente `window.confirm`, `alert`, `prompt`, né l'avviso di `beforeunload` usato come conferma (per esempio di «Annulla» o di un'uscita dalla pagina). Sempre la finestra di conferma dell'app (U05), con i testi nella lingua del sito: quelle del browser hanno la lingua del browser, l'aspetto del sistema e non si provano nei test. Per le modifiche non salvate si usa il **guard pronto di `@fmc/ui`** (`CanDeactivate`), non uno scritto dal progetto: al cambio di pagina dentro l'app chiede con la finestra di conferma dell'app; alla chiusura della scheda o al ricaricamento gestisce lui `beforeunload`, l'unico caso in cui il browser mostra il suo avviso e non permette altro. Un progetto con un `@fmc/ui` più vecchio scrive il guard da sé con le stesse regole e una voce in `docs/lavori-futuri.md`. Nel codice del progetto è ammesso solo un `beforeunload` che non chiede conferma (es. salva una bozza), oppure quello del guard del pacchetto. `check-rules` dà errore per `confirm(`, `alert(`, `prompt(` nel codice Angular e avviso per un `beforeunload` che chiede conferma (`preventDefault` o `returnValue`); un caso che lo script non sa seguire si spegne con `check-rules: ignore U29` sulla riga, con il motivo. [Nei pacchetti da: guard `@fmc/ui` 0.7.0, K10] [fmc: conferme nella lingua del sito] (U29)

## Pagine con sezioni
- Una pagina divisa in sezioni usa le schede attaccate al contenuto (`tabs-lift` di DaisyUI) o un menu orizzontale, dal componente di `@fmc/ui`; mai schede scollegate in alto, lontane dal contenuto che cambiano. La scheda selezionata ha il colore dai token del brand (`--brand-*`), non il grigio di DaisyUI (S15). Sul telefono le schede scorrono di lato, mai un select: un select che cambia pagina appena si sceglie un valore crea problemi di accessibilità e toglie i link veri (apertura in un'altra scheda). [fmc: sezioni riconoscibili] (U20)

## Area riservata
- **Uguale in tutti i progetti.** Logo sopra la barra laterale, centrato rispetto a lei, con il link alla homepage del sito; nella barra in alto il selettore della lingua c'è solo nei progetti multilingua (G03). Barra laterale sempre presente, con in fondo l'utente collegato (foto e nome di accesso: email o username, secondo la base scelta in AU08) e un menu a tre puntini con i link Profilo, Impostazioni (solo per lo staff, U19), Esci. Impostazioni sta solo nel menu utente, non fra le voci della barra laterale. [fmc: menu uguale ovunque] (U18)
- **Sezione Sistema solo per lo staff**, anche in sola lettura: log, impostazioni e le altre pagine di sistema non si vedono nel menu di chi non è staff e le loro API rispondono `403` anche alle `GET` (D14). [fmc: dati di sistema solo allo staff] (U19)

## Menu laterale del gestionale
- Una sola configurazione, accanto al componente del layout admin (es. `features/layouts/admin/admin-menu.config.ts`), con gruppi e voci (etichetta, icona, percorso, permesso richiesto). Il layout admin la legge; una voce senza permesso non si vede. [fmc: menu in un posto solo] (U06)
- Il clic su un gruppo apre la tendina e va alla sua pagina principale; una voce si accende solo per l'URL esatto (`/activities` non accende `/activities/documents`). [fmc: menu prevedibile] (UI67)
- Su mobile il menu diventa un pannello apribile (`drawer` di DaisyUI, dal pannello di `@fmc/ui`), con `aria-expanded` sul pulsante.

## Utenti e password
- **Pannello degli utenti per lo staff** (AU13), solo per lo staff e nella sezione Sistema (U19): elenco con filtri (attivi, disattivati, senza email), dettaglio e form dai metadati del modello Utente (AU08); azioni crea, disattiva e riattiva, elimina (solo se l'API non risponde `409`: altrimenti il messaggio propone la disattivazione), reimposta la password. Le azioni che il servizio non permette (un superuser per chi non lo è, sé stessi) si vedono disabilitate con il motivo (UI65). La **password provvisoria** compare una volta sola in una finestra (U05) con il pulsante per copiarla e la frase che non sarà più visibile; chiusa la finestra non si recupera, si genera una nuova. A un utente che ha l'email la reimpostazione con la provvisoria chiede una conferma che dice che è l'ultima risorsa (AU13). [Nei pacchetti da: @fmc/ui 0.7.0, K10] [fmc: gestione degli utenti uguale ovunque] (U25)
- **Cambio obbligato della password**: quando l'API dice che l'utente deve cambiare la password (provvisoria data dallo staff, AU13), dopo il login il frontend porta a una sola pagina, fuori dal layout dell'area riservata: password attuale (la provvisoria), nuova e conferma, con i requisiti della password mostrati mentre si scrive (UI51). Nessun'altra rotta si apre finché il cambio non è fatto (guard, oltre al blocco dell'API); unica altra azione, Esci. Fatto il cambio, si entra nell'area riservata. «Password dimenticata» per un nome utente mostra sempre lo stesso testo che rimanda all'amministratore, senza dire se l'utente esiste. [Nei pacchetti da: @fmc/ui 0.7.0, K10] [Conv: owasp-auth] (U26)

## Barra di navigazione del sito
- `shared/layout/navbar/`, voci da `site-menu.config.ts`; logo e dati aziendali dall'API pubblica (U13). Contiene il selettore della lingua. [fmc: dati aziendali da una fonte] (U07, U15)
- Menu mobile con `aria-expanded` e `aria-controls`; `Esc` lo chiude.

## Piè di pagina del sito
- `shared/layout/footer/`, colonne da `site-footer.config.ts` (link interni, contatti, orari); dati aziendali e social dall'API pubblica. [fmc: dati aziendali da una fonte] (U12)
- Riga legale sempre presente: ragione sociale, P.IVA, link a privacy e cookie policy di iubenda, pulsante Preferenze cookie (`integrations.md`, I03).

## Orari di apertura
- **Dati strutturati, mai testo scritto dall'utente.** Si inseriscono come nelle schede di Google Business: per ogni giorno aperto o chiuso, uno o più intervalli con campi ora, «Aperto 24 ore», intervalli che passano la mezzanotte (es. 19:00-02:00), copia degli orari su altri giorni. Il backend rifiuta gli intervalli che si sovrappongono, anche con quelli del giorno prima che passano la mezzanotte. Il testo per le pagine e `openingHoursSpecification` del JSON-LD li genera il software. Componente in `@fmc/ui/form`, validazione in `fmc-django`. [fmc: orari e dati verificabili] (U24)

## Dati aziendali
- Una sola fonte: l'app `company` del backend, nel database e modificabile dall'area riservata (ragione sociale, P.IVA, indirizzo, contatti, orari, social). Un'API pubblica li espone; navbar, footer, contatti, pulsante WhatsApp e dati strutturati SEO li leggono da lì. Nel frontend nessun dato aziendale scritto a mano. [fmc: dati aziendali da una fonte] (U13)
- **Doppia fonte, mai un footer vuoto.** Ragione sociale e P.IVA devono stare su ogni pagina (obbligo di legge), anche nell'HTML statico e anche se l'API non risponde. Il backend genera un file JSON con i dati pubblici (comando di gestione, lanciato dalla build del frontend o dalla CI); la build lo legge e il prerender li scrive nell'HTML di footer, note legali e JSON-LD. A runtime l'API li aggiorna; se non risponde resta quanto scritto alla build. Il file generato non si committa. [fmc: obbligo di legge sui dati aziendali] (U12, U13)

## Schede
- Siti e gestionale: `card` di DaisyUI, con la classe `fmc-card` per le estensioni. Nessuna scheda disegnata a mano nelle feature. [fmc: una sola scheda] (U08)
- **Griglia di schede**: `shared/ui/card-grid/`, uno scheletro unico per servizi, team, partner, galleria. Ogni sezione è una config in `features/public/<pagina>/<sezione>/<sezione>.config.ts`: sorgente dei dati (endpoint pubblico o elenco fisso), campi per titolo, testo, immagine, icona e link, colonne per larghezza dello schermo, contenuto se è vuota. Una sezione a schede nuova è solo una config. [fmc: una sola copia degli scheletri] (U11)

## Pulsanti
- Siti e gestionale: `btn` di DaisyUI. Sempre `type` esplicito. [Conv: wcag] (U09, A09)
- Varianti fisse: principale, secondario, pericolo, testo. Icona sempre con testo, oppure con `aria-label` se è solo un'icona.

## Stati e messaggi
- Gestiti dagli scheletri, non dalle feature: caricamento (segnaposto grigio o spinner), vuoto (testo e invito all'azione), errore (messaggio dall'interceptor globale), esito delle operazioni con un toast (il toast di `@fmc/ui`, su `toast` e `alert` di DaisyUI). [fmc: stati gestiti dagli scheletri] (U10)

## Pulsanti flottanti
- WhatsApp e "torna su" in `shared/ui/`, con config (numero WhatsApp dai dati aziendali, testo precompilato, posizione). Nascosti nell'area riservata. [fmc: pulsanti fissi uguali ovunque] (U14)

## Lingua
- Solo nei progetti multilingua: selettore della lingua nella navbar del sito e nella barra in alto dell'area riservata (U18): cambia il prefisso `/it/` o `/en/` restando sulla stessa pagina. [fmc: lingua sempre raggiungibile] (U15)

## Pagine di errore
- Pagina 404 del frontend (rotta `**`), pagina di errore generico, pagina di manutenzione servita da nginx durante gli aggiornamenti. Mai una pagina bianca o l'errore grezzo del server. [fmc: pagine di errore uguali ovunque] (U16)

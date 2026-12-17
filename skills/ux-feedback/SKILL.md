---
name: ux-feedback
description: Legge le note della modalità revisione dell'interfaccia (docs/ux-review/*.json, scritte dall'utente sulla pagina vera in sviluppo), ritrova per ciascuna il componente e il punto nel codice, corregge i punti chiari e manda a /fmc:ux-varianti quelli dove la soluzione non è ovvia.
argument-hint: "[file in docs/ux-review/; di default il più recente]"
disable-model-invocation: true
---

# /fmc:ux-feedback

File: $ARGUMENTS (se vuoto, il più recente in `docs/ux-review/` che non finisce con `.done.json`).

Trasformi le note di revisione dell'utente in correzioni dell'interfaccia. Le note le scrive l'utente sulla pagina vera, con il pannello della modalità revisione che esiste solo in sviluppo; arrivano in `docs/ux-review/` (fuori da Git) attraverso uno strumento di sviluppo dell'API sotto `/api/dev/` (D60). Il pannello e la vista sono codice dei pacchetti [Nei pacchetti da: @fmc/ui e fmc-django, versione con bartolomeo, K10]; un progetto che li ha già propri li tiene finché il pacchetto non li porta. Se `docs/ux-review/` non esiste o è vuota, dillo e fermati.

## 1. Leggere ogni nota
Un file è un lotto di note; ogni nota ha:
- `route`, `role`, `viewport_width`: dove, con quale utente e a che larghezza guardava (390 px è il telefono);
- `components`: i selettori `app-*` che contengono l'elemento, dal più esterno al più interno. L'ultimo è il componente da aprire: Grep su `selector: '<app-…>'` in `angular/src/app/` dà il `.ts`, accanto ci sono `.html` e `.css`;
- `selector` ed `element_text`: l'elemento preciso nel template;
- `note`: cosa non va, con le parole dell'utente;
- `token_edits`: i token (`--brand-*`) che l'utente provava scrivendo la nota. Sono **proposte**, non ordini.

Per ogni nota apri template e stile del componente e trova l'elemento. Se non è chiaro cosa vede l'utente, guardalo con `fmc:ui-check` sulla stessa rotta, con lo stesso ruolo e la stessa larghezza.

## 2. Smistare
Mostra all'utente una tabella, una riga per nota:

| # | Dove (pagina · componente · larghezza) | Problema, in breve | Proposta | Tipo |
|---|---|---|---|---|

Tipo:
- **chiara**: la correzione è una sola e ovvia (un testo ambiguo, un'icona mancante, un pulsante che va a capo a 390 px, un contrasto basso);
- **da scegliere**: più soluzioni ragionevoli (riorganizzare un flusso, cambiare gerarchia o disposizione, rinominare una sezione): va a `/fmc:ux-varianti`;
- **di prodotto**: la nota chiede qualcosa che tocca un'invariante di dominio (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è) o una voce di `docs/decisioni.md`: non è un ritocco grafico, va decisa dall'utente.

Un token cambiato nel foglio globale cambia **tutto** il sito: proponilo solo se l'utente lo voleva globale; altrimenti la correzione resta nel componente, con un token che esiste (S04).

Chiedi conferma della tabella prima di toccare il codice.

## 3. Correggere
- Le note **chiare** confermate: correggi con `fmc:frontend`, con le regole di `ui.md`, `styles.md` e `angular.md` (token, classi `fmc-`, testi nella lingua del sito).
- Le note **da scegliere**: `/fmc:ux-varianti`, una per punto (o per gruppo di note sullo stesso punto).
- Poi `fmc:ui-check` sulle pagine toccate, alle larghezze delle note, e prosegui dal passo 5 di `/fmc:task` (revisione, diff, approvazione, commit), citando il file delle note nel messaggio.

## 4. Chiusura
- Riepilogo: note corrette (con i file), note mandate a variante, note di prodotto rimaste aperte.
- Rinomina il file elaborato in `<nome>.done.json`, così il prossimo `/fmc:ux-feedback` non lo riprende.

---
name: ux-varianti
description: Prepara una pagina con 2-3 varianti affiancate e cliccabili di un punto dell'interfaccia, costruite con il CSS vero del sito, su cui l'utente commenta e sceglie; poi implementa la variante scelta. Per i punti con più soluzioni ragionevoli, o le note che /fmc:ux-feedback smista come «da scegliere».
argument-hint: "<punto dell'interfaccia: pagina, componente, cosa non funziona>"
disable-model-invocation: true
---

# /fmc:ux-varianti

Punto da rivedere: $ARGUMENTS

Fai vedere all'utente alternative concrete **prima** di scrivere codice Angular. La pagina delle varianti è un prototipo da buttare: serve a decidere e non entra nel repository.

## 1. Capire il punto
- Apri il componente coinvolto (`.ts`, `.html`, `.css`) e guarda com'è oggi: `fmc:ui-check` sulla rotta, con il ruolo e la larghezza giusti.
- Scrivi in una frase **cosa deve capire o fare l'utente** in quel punto: le varianti si giudicano su questo, non sul gusto.
- Controlla i vincoli prima di inventare: le invarianti di dominio (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è; per esempio dati che un ruolo non deve vedere) e le regole di `ui.md` e `styles.md`.

## 2. Il CSS vero del sito
La cartella di lavoro è `.claude/ux-varianti/<slug>/` nella radice del progetto, fuori da Git (aggiungi `.claude/ux-varianti/` a `.gitignore` se manca).
1. Compila il frontend: `npm --prefix <radice>/angular run build` (comando uguale su Windows e Linux).
2. Copia nella cartella di lavoro il foglio di stile della build (`angular/dist/<progetto>/browser/styles-*.css`, o `browser/<lingua>/` nei progetti multilingua) come `app.css`, e i file dei caratteri e delle icone che quel foglio carica (Bootstrap Icons, C06), con gli stessi percorsi relativi.
3. Gli stili **del componente** (il suo `.css`) non sono in `app.css`: copia nella pagina solo le regole che servono.

## 3. La pagina
Un file `index.html` nella stessa cartella, che usa solo `app.css` e le classi e i token del sito (`--brand-*`, DaisyUI, classi `fmc-`):
- **A = com'è oggi**, ricostruita fedelmente; **B** e **C** le alternative. Al massimo tre: di più non si confrontano.
- Ogni variante ha un titolo che dice l'idea in tre parole e due righe sotto: cosa cambia e cosa costa (testo più lungo, un clic in più, un componente nuovo).
- Interattiva quanto basta per giudicarla: pulsanti che aprono, schede che cambiano, stati vuoti e di caricamento se contano.
- Dati realistici nella lingua del sito, mai dati che quel ruolo non vedrebbe.
- Un interruttore **Telefono (390 px) / Desktop** che restringe il riquadro delle varianti.
- Se una variante chiede un token nuovo, scrivilo nella pagina come proposta e dillo nel testo della variante.

Se la sessione ha uno strumento per pubblicare una pagina (Artifact), pubblicala con `app.css` e i caratteri come file di supporto e dai il link all'utente; altrimenti dagli il percorso di `index.html` da aprire nel browser. Chiedi di commentare sulla pagina o in chat («B, ma con il testo di C»).

## 4. Dopo la scelta
- Una scelta combinata: aggiorna la pagina con la variante combinata (stesso file, stesso link) prima di implementare.
- Implementa la variante scelta nel componente vero, con `fmc:frontend` e le regole di `angular.md`, `ui.md` e `styles.md`; una pagina nuova con `/fmc:nuova-pagina`. Un token nuovo va nel foglio globale (S04), mai un colore scritto nel componente.
- `fmc:ui-check` sulla pagina toccata, alle larghezze della richiesta.
- Prosegui dal passo 5 di `/fmc:task` (revisione, diff, approvazione, commit). Se la scelta cambia una decisione di prodotto, aggiungi la voce in `docs/decisioni.md`.
- Riepilogo: variante scelta, file toccati, token aggiunti. La cartella `.claude/ux-varianti/<slug>/` si può cancellare.

---
name: importa-stile
description: Porta nel progetto la grafica dell'HTML di riferimento che sta in design/reference/ (token, font, layout, sezioni), con confronto degli screenshot, diff e approvazione prima del commit.
argument-hint: "[pagina o sezione, se non tutta]"
disable-model-invocation: true
---

# /fmc:importa-stile

Ambito: $ARGUMENTS (se vuoto: tutto l'HTML di riferimento)

1. **Materiali.** Controlla che esista `design/reference/` con almeno un file `.html`. Se manca, spiega all'utente la cartella da preparare e fermati:
   ```
   design/
     reference/   index.html (e altre pagine) con css/, js/, img/, fonts/ come li usa l'HTML
     logo/        logo, facoltativo
     images/      foto vere che sostituiscono quelle del riferimento, facoltativo
   ```
   Controlla anche che i file che l'HTML richiama esistano, e segnala quelli mancanti.
2. **Ramo.** Se sei su `main`, crea `fmc/importa-stile`.
3. **Grafica.** Lancia l'agente `fmc:stylist` con l'ambito richiesto e il percorso dello script di confronto: `${CLAUDE_PLUGIN_ROOT}/scripts/visual-check.mjs`.
4. **Test.** Lancia `fmc:tester` (lint, test e build del frontend).
5. **Revisione.** Lancia `fmc:reviewer` sul diff.
6. **Approvazione.** Mostra all'utente gli screenshot finali affiancati, le differenze rimaste e il diff, con una spiegazione breve del codice nuovo. Attendi l'approvazione.
7. **Commit.** Segui `/fmc:commit`. La cartella `design/` si committa insieme al lavoro, così il riferimento resta nel progetto; `.claude/visual-check/` no.

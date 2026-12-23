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
                  email/  HTML di riferimento delle email, una per famiglia (R07), facoltativo
     logo/        logo_dark.png e logo_transparent.png, facoltativi (per favicon e icone)
     images/      foto vere che sostituiscono quelle del riferimento, facoltativo
   ```
   Controlla anche che i file che l'HTML richiama esistano, e segnala quelli mancanti. Se `design/reference/email/` manca, dillo all'utente: le grafiche delle email fanno parte del design (R07) e senza riferimento le email prendono solo i token del sito.
2. **Ramo.** Se sei su `main`, crea `fmc/importa-stile`.
3. **Grafica.** Lancia l'agente `fmc:stylist` con l'ambito richiesto e il percorso dello script di confronto: `${CLAUDE_PLUGIN_ROOT}/scripts/visual-check.mjs`.
4. **Icone.** Se in `design/logo/` ci sono `logo_dark.png` e `logo_transparent.png`, rigenera favicon, icone e immagine per i social con il Python del virtualenv del progetto (`python` su Windows, `python3` su Linux) `"${CLAUDE_PLUGIN_ROOT}/scripts/generate-assets.py" --project . --bg "<colore scuro del tema>"`.
5. **Test.** Lancia `node "${CLAUDE_PLUGIN_ROOT}/scripts/fmc-check.mjs" --only frontend` (lint, Prettier, test e build del frontend).
6. **Revisione.** Lancia `fmc:reviewer` sul diff.
7. **Approvazione.** Mostra all'utente gli screenshot finali affiancati, le differenze rimaste e il diff, con una spiegazione breve del codice nuovo. Attendi l'approvazione.
8. **Commit.** Segui `/fmc:commit`. La cartella `design/` si committa insieme al lavoro, così il riferimento resta nel progetto; `.claude/visual-check/` no.

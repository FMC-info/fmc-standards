---
name: stato
description: Dice a colpo d'occhio dove sta un progetto FMC - versione delle regole, fila dei rami std/, ultima verifica, CI, fermi.
disable-model-invocation: true
---

# /fmc:stato

Lancia dalla radice del progetto `node "${CLAUDE_PLUGIN_ROOT}/scripts/status.mjs"` (uguale su Windows e su Linux) e mostra all'utente il risultato così com'è:
- versione delle regole del progetto rispetto al plugin installato;
- standardizzazione: stato del piano, rami `std/` in ordine con l'ultimo commit, quali sono chiusi secondo `HANDOFF.md`, il ramo corrente;
- ultima verifica;
- CI dell'ultimo ramo `std/` (o del ramo corrente), se c'è `gh`;
- fermi della sezione «In attesa» di `HANDOFF.md`.

Non aggiungere analisi né leggere altri file. Se le regole sono più vecchie del plugin, l'unico suggerimento è `/fmc:aggiorna-standard`.

---
name: nuova-entita
description: Ricetta per aggiungere una tabella a un progetto FMC - modello, choices, API, permesso, test e pagina di gestione con crud(CONFIG), tutto nei posti giusti.
argument-hint: "<NomeEntita> [app]"
disable-model-invocation: true
---

# /fmc:nuova-entita

Entità da creare: $ARGUMENTS

1. **Domande** (tutte insieme, solo quelle che mancano): app di dominio, campi con tipo e obbligatorietà, FK verso altre app, scelte fisse, se la tabella è di gestione (`IsStaff`) o pubblica in lettura (`IsStaffOrReadOnly`), se serve la pagina di gestione nel frontend, se i contenuti vanno tradotti.
2. **Backend** con `fmc:backend`:
   - modello in `apps/<app>/models.py` sulla base comune di `common/models.py`, `verbose_name` in `_()`, FK per stringa con `related_name`, QuerySet personalizzato se servono letture riusabili;
   - scelte in `apps/<app>/choices.py` come `TextChoices`;
   - `translation.py` se i contenuti vanno tradotti;
   - serializer con `fields` espliciti in `apps/<app>/api/serializers.py`, ViewSet dalla base di `common/viewsets.py` con permesso esplicito, registrazione nel router di `apps/<app>/urls.py`;
   - migrazione generata e riletta;
   - test in `apps/<app>/tests/` (modello e API, permessi compresi) con `factories.py`.
3. **Frontend** con `fmc:frontend`, se serve la pagina: `features/admin/<dominio>/<dominio>.config.ts` montata con `crud(CONFIG)`; nessun componente nuovo salvo eccezioni, che vanno nei file della feature.
4. Prosegui dal passo 4 di `/fmc:task` (test, revisione, diff, approvazione, commit).

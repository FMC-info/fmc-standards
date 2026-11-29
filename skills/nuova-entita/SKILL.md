---
name: nuova-entita
description: Ricetta per aggiungere una tabella a un progetto FMC - modello, choices, API, permesso, test e pagina di gestione con crud(CONFIG), tutto nei posti giusti.
argument-hint: "<NomeEntita> [app]"
disable-model-invocation: true
---

# /fmc:nuova-entita

Entità da creare: $ARGUMENTS

1. **Domande** (tutte insieme, solo quelle che mancano): app di dominio, campi con tipo e obbligatorietà, FK verso altre app, scelte fisse, quali pubblici la usano (sito pubblico `PublicReadOnly`, cliente `IsCompanyMember`, gestione `IsStaff`) e con quale filtro, se serve la pagina di gestione nel frontend, se i contenuti vanno tradotti.
2. **Backend** con `fmc:backend`:
   - modello in `apps/<app>/models.py` sulla base comune di `common/models.py`, `verbose_name` in `_()`, FK per stringa con `related_name`, QuerySet personalizzato se servono letture riusabili;
   - scelte in `apps/<app>/choices.py` come `TextChoices`;
   - `translation.py` se i contenuti vanno tradotti;
   - riga nuova nella tabella dei permessi di `PROGETTO.md`;
   - serializer con `fields` espliciti in `apps/<app>/api/serializers.py`; un ViewSet per ogni pubblico, ognuno dalla sua base di `common/viewsets.py` con il suo permesso; registrazione nel router di `apps/<app>/urls.py` con il prefisso del pubblico (`manage/`, `client/`);
   - signal in `apps/<app>/signals.py` con gli aiuti di `common/logging/`: creazione, modifica e cancellazione con i numeri 01-03 del dominio dell'app, campi personali in `gdpr_sensitive_fields` (regola `audit-log.md`);
   - migrazione generata e riletta;
   - test in `apps/<app>/tests/` (modello e API; per ogni endpoint i test dei permessi: anonimo, cliente sul proprio record e su uno altrui, staff) con `factories.py`.
3. **Frontend** con `fmc:frontend`, se serve la pagina: `features/admin/<dominio>/<dominio>.config.ts` montata con `crud(CONFIG)`; nessun componente nuovo salvo eccezioni, che vanno nei file della feature.
4. Prosegui dal passo 4 di `/fmc:task` (test, revisione, diff, approvazione, commit).

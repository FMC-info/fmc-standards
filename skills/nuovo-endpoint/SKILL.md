---
name: nuovo-endpoint
description: Ricetta per aggiungere un endpoint o un'azione a una vista esistente di un progetto FMC - chi lo chiama e cosa vede, permessi, serializer, vista, URL, test scritti insieme e servizio Angular. Per una tabella nuova c'è /fmc:nuova-entita.
argument-hint: "<app> <metodo e percorso, o descrizione dell'endpoint>"
disable-model-invocation: true
---

# /fmc:nuovo-endpoint

Endpoint richiesto: $ARGUMENTS

Questa ricetta dà **l'ordine** e i punti dove si sbaglia; le regole stanno in `.claude/standards/` e si citano per codice. Per una tabella nuova (modello, API, pagina di gestione) usa `/fmc:nuova-entita`.

## 0. Prima di scrivere
1. **Chi lo chiama e cosa vede.** Quale pubblico (anonimo, cliente, staff: D14, B03), con quale filtro sui dati (la propria società, B03), e se la risposta porta dati di altre persone. Rileggi le **invarianti di dominio** (Q29: `docs/invarianti.md`, o la sezione di `PROGETTO.md` se quel file non c'è) che riguardano quei dati: se una dice che quel pubblico non li vede, l'endpoint non li espone. Nel dubbio, **chiedi all'utente prima di scrivere codice** (Q09).
2. **Esiste già?** Con `fmc:explorer`: una vista vicina da estendere con un'azione (`@action`), un metodo del `QuerySet`, un aiuto in `common/` o nei pacchetti (K10). Un'azione anonima (login, contatti, registrazione) segue la sua regola (D14, D22).
3. Se tocca dati con date o turni, transazioni o numeri progressivi: D07, D39, D40.

## 1. Backend (con `fmc:backend`)
1. **Tabella dei permessi**: la riga di `docs/permessi.md` si legge e si aggiorna prima della vista (B03).
2. **Serializer** in `apps/<app>/api/serializers.py`: `fields` espliciti, niente segreti in uscita, validazione in `validate()` (D13, D38).
3. **Vista** in `apps/<app>/api/views.py`: dalla base di `common/viewsets.py` del pubblico giusto, `permission_classes` esplicito (D14), queryset filtrato sull'utente o sulla società: un id nell'URL non dà accesso da solo. Azione su un record: `@action(detail=True)` sulla vista esistente.
4. **URL** nel router di `apps/<app>/urls.py` con il prefisso del pubblico (`manage/`, `client/`).
5. **Scritture**: log di audit con i codici del dominio (L17, L27), mai `bulk_create`/`update()` in blocco su un modello tracciato (L30); transazione per le scritture su più righe (D39).
6. Stringhe per l'utente in `_()` (G02).

## 2. Test, nello stesso commit (Q28)
In `apps/<app>/tests/test_api.py` (o nel file del tema): caso riuscito; anonimo `401`/`403`; altro ruolo o altra società `403`/`404`; dati invalidi `400`; se espone dati di persone, un test che chi non ha il diritto non li riceve. Date nel 2099 o calcolate da oggi (Q27). Se l'endpoint tocca un'invariante, aggiungi o aggiorna il suo **test di guardia** e la sua riga (`docs/invarianti.md` o `PROGETTO.md`).

## 3. Frontend (con `fmc:frontend`), se lo chiama una pagina
- Modello TypeScript e servizio nella feature (in `core/<tema>/` solo se condivisi; tabella di `angular.md`), URL relativi (A14), metodi che restituiscono `Observable`.
- Nel componente `toSignal()` o `takeUntilDestroyed()`, stato in signal (A12), richieste che si sovrappongono annullate (A18).

## 4. Chiusura
Prosegui dal passo 4 di `/fmc:task` (test, revisione, diff, approvazione, commit). Se l'endpoint tocca i file di un'invariante, la revisione passa anche da `fmc:domain-reviewer`. Riassumi: metodo, percorso, pubblico e permessi, file toccati, test e loro esito.

# Guida all'uso del plugin fmc

## 1. Preparazione (una volta sul PC)

1. Apri Claude Code (terminale o app desktop) in una cartella qualsiasi.
2. Installa il plugin:
   ```
   /plugin marketplace add FMC-info/fmc-standards
   /plugin install fmc@fmc-standards
   ```
3. Imposta il modello di base: `/model opus`. L'impegno medium è già quello predefinito di Opus.
4. Installa le skill ufficiali di Angular (poi si aggiornano da sole ogni giorno):
   ```
   npx skills add https://github.com/angular/skills -g -a claude-code
   ```
5. Riavvia Claude Code.

Per controllare: `/plugin` mostra `fmc` attivo; `/agents` mostra gli agenti `fmc:...`.

## 2. Mettere un progetto sotto le regole (una volta per progetto)

Apri Claude Code nella cartella del progetto (quella che contiene `django/` e `angular/`) e scrivi:

```
/fmc:standardizza
```

Claude lavora su un ramo nuovo e:
1. copia le regole in `.claude/standards/`;
2. riscrive `CLAUDE.md` e crea `PROGETTO.md` e `HANDOFF.md`, spostando i fatti del progetto e proponendo le deroghe. Ti mostra il diff e aspetta il tuo ok;
3. confronta tutto il progetto con le regole e salva l'elenco delle differenze in `docs/standardizzazione.md`, con l'ordine delle fasi di correzione.

Non corregge niente da solo: le correzioni le fai fase per fase con `/fmc:task`.

## 3. Il lavoro di tutti i giorni

Scrivi `/fmc:task` seguito da cosa vuoi, in italiano:

```
/fmc:task aggiungi il campo "data di scadenza" ai contratti, visibile nella tabella di gestione
/fmc:task fase 1 di docs/standardizzazione.md
```

Claude:
1. cerca il codice coinvolto (agente explorer, su Haiku);
2. se il lavoro è grande, prepara un piano a fasi (architect, su Opus) e te lo fa approvare;
3. scrive il codice (backend e frontend, su Sonnet), anche in parallelo;
4. lancia test e lint (tester) e, se il lavoro è invasivo, una revisione indipendente (reviewer);
5. ti mostra il diff con una spiegazione del codice nuovo e aspetta il tuo ok;
6. fa il commit e il push.

Tu intervieni solo per approvare il piano (se c'è) e il diff.

## 4. Gli altri comandi

| Comando | Quando |
|---|---|
| `/fmc:nuova-entita Contratto crm` | Aggiungere una tabella: modello, API, permesso, test e pagina di gestione |
| `/fmc:verifica` | Sapere se le modifiche non committate sono a posto (test + regole) |
| `/fmc:commit` | Fare il commit di modifiche fatte a mano o fuori da `/fmc:task` |
| `/fmc:aggiorna-standard` | Quando Claude ti avvisa che le regole del progetto sono più vecchie del plugin |
| `/fmc:nuovo-sito clienteX` | Iniziare un progetto nuovo già a regola, dai materiali in `design/` |
| `/fmc:importa-stile` | Portare nel progetto la grafica dell'HTML che hai messo in `design/reference/` |

Puoi anche chiamare un agente da solo, scrivendo per esempio "usa fmc:reviewer sul diff".

## 5. Grafica da un HTML di riferimento

Metti l'HTML e i suoi file (css, js, immagini, font) nella cartella `design/reference/` del progetto; logo in `design/logo/`, foto vere in `design/images/`. Poi `/fmc:importa-stile`: l'agente stylist ricava colori, font e sezioni, li rifà in Angular con Tailwind e confronta gli screenshot del riferimento e del sito a 390, 768 e 1440 px, fino a tre giri. Ti mostra gli screenshot affiancati e il diff prima del commit.

Per un sito nuovo, nella cartella `design/` aggiungi anche `brief.md` (sezioni fisse e da database, dati aziendali): `/fmc:nuovo-sito` lo usa per il piano dei contenuti.

## 6. Cosa succede da solo

- **Prima di ogni modifica**: Claude non può scrivere nel `.env`, mettere password o token nel codice, modificare una migrazione già committata o cambiare `.claude/standards/`. Se ci prova viene bloccato e gli viene detto cosa fare.
- **Dopo ogni modifica**: ruff (Python) o eslint (Angular) sistemano lo stile del file; se resta un errore Claude lo vede e lo corregge.
- **Alla fine di ogni risposta**: se ha modificato file, partono i test delle app toccate. Se falliscono, Claude continua finché non li sistema o ti spiega perché falliscono.
- **All'apertura**: le skill di Angular si aggiornano una volta al giorno; se le regole del progetto sono vecchie, Claude te lo dice.

I controlli di stile e i test partono solo nei progetti già standardizzati.

## 7. Cambiare modello o impegno per un lavoro

- Per una sola sessione: `/model sonnet` o `/effort high`.
- Gli agenti usano sempre il loro modello, scritto nel loro file in `agents/`.

## 8. Cambiare una regola

Le regole non si cambiano dentro un progetto. O la cambi in `fmc-standards` (vale per tutti i progetti), o scrivi l'eccezione nella tabella Scelte e deroghe di `PROGETTO.md` (vale per quel progetto). Puoi chiederlo a Claude: "aggiungi a PROGETTO.md la deroga: USE_TZ = False perché...".

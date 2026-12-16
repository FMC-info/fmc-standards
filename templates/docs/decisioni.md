# Registro delle decisioni: {{PROJECT_NAME}}

Le scelte che danno forma al progetto, con il **perché**. Il *come* sta nelle regole (`.claude/standards/`), in `PROGETTO.md` e nel codice; qui c'è ciò che serve per non rimettere in discussione una decisione per sbaglio, o per rimetterla in discussione sapendo cosa si tocca.

Ogni voce ha tre parti: **Decisione**, **Perché**, **Comporta**, con la data e chi l'ha presa quando conta. Una decisione nuova si aggiunge in fondo alla sezione giusta, con il numero successivo. Una decisione che cambia **non si cancella**: si segna *superata* (con la data e il numero della voce che la sostituisce) e la nuova si scrive accanto. Le invarianti di dominio di `PROGETTO.md` citano la voce da cui vengono.

---

## Il prodotto

### 1. <Titolo della decisione, in una riga>
**Decisione** (AAAA-MM-GG). <Cosa si è deciso.>
**Perché.** <Il motivo, compresi i problemi che la decisione evita.>
**Comporta.** <Cosa ne segue nel codice e nell'uso: regole, file, test di guardia.>

<!-- Una voce superata resta, con la riga in corsivo:
*Superata il AAAA-MM-GG dalla decisione N*: <in una riga, cosa cambia>.
-->

---

## Strumenti di sviluppo

---

## Decisioni aperte
Domande di prodotto ancora da decidere, con le opzioni. Si chiudono con una voce sopra e si tolgono da qui.

## Decise, da implementare
Scelte prese ma non ancora nel codice. Quando lo sono, la voce si toglie da qui.

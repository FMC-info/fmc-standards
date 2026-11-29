---
name: verifica
description: Controlla le modifiche non ancora committate di un progetto FMC - lint, test, build e rispetto delle regole - e riporta cosa non va.
disable-model-invocation: true
---

# /fmc:verifica

1. Lancia `fmc:tester` sulle modifiche non committate.
2. In parallelo lancia `fmc:reviewer` sullo stesso diff.
3. Riporta in un unico elenco, dal più grave: errori di test, lint o build, poi violazioni delle regole. Per ognuno: file, riga, cosa non va, correzione proposta.
4. Non correggere nulla: chiedi all'utente se procedere con le correzioni.

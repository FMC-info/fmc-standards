# fmc-standards

Regole comuni e plugin Claude Code `fmc` per i progetti Django + Angular di FMC-info. Il plugin porta in ogni progetto le stesse regole, gli agenti che le applicano, i comandi del lavoro quotidiano e i controlli automatici (formattazione, blocchi di sicurezza, test).

## Installazione (una volta sul PC)

Passi completi, anche per l'app desktop, in [`docs/GUIDA.md`](docs/GUIDA.md). In breve:

**Windows** (PowerShell)
```powershell
# Claude Code da riga di comando (l'app desktop non mette il comando claude nel terminale)
irm https://claude.ai/install.ps1 | iex
# se l'installazione dice che C:\Users\<utente>\.local\bin non è nel PATH:
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path","User") + ";$env:USERPROFILE\.local\bin", "User")

# in un terminale nuovo
claude plugin marketplace add FMC-info/fmc-standards
claude plugin install fmc@fmc-standards
```

**Linux** (bash)
```bash
# Claude Code da riga di comando
curl -fsSL https://claude.ai/install.sh | bash
# se l'installazione dice che ~/.local/bin non è nel PATH:
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc

# in un terminale nuovo
claude plugin marketplace add FMC-info/fmc-standards
claude plugin install fmc@fmc-standards
```

Il repository diventerà privato: prima di aggiungere il marketplace, una volta sola, `gh auth login` e `gh auth setup-git` (uguali su Windows e su Linux), così git ha le credenziali per scaricarlo.

poi `/plugin` → Marketplaces → `fmc-standards` → **Enable auto-update** (in una sessione `claude` da terminale). La versione da terminale e l'app desktop condividono la cartella `.claude` (`C:\Users\<utente>\.claude` su Windows, `~/.claude` su Linux), quindi il plugin installato vale per tutte e due. Serve Node.js sul PC (c'è già per Angular).

## Contenuto

| Cartella | Cosa contiene |
|---|---|
| `rules/` | Le regole decise, una per area (vedi `rules/README.md`) |
| `agents/` | Gli agenti, ciascuno con modello e livello di impegno |
| `skills/` | I comandi `/fmc:...` |
| `hooks/`, `scripts/` | I controlli automatici |
| `templates/` | I modelli di `CLAUDE.md`, `PROGETTO.md`, `HANDOFF.md`, del brief e del piano dei contenuti |

## Come si cambia una regola

Vedi `.claude/CLAUDE.md` di questo repository: le modifiche si accumulano e si pubblicano insieme, con un solo numero di versione.

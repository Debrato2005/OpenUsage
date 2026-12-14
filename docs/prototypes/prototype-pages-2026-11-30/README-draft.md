# OpenUsage

OpenUsage shows what you have used and what you have left across your AI coding tools.

![Overview](docs/screenshots/overview.png)

It is free and open source. It runs on your computer, with no account and no telemetry.

## Use the app

Install it and open it. The app reads your local logs by itself, so there is no command to run.

```bash
npm install -g openusage   # planned: not published yet
openusage app
```

## Or run it one time

You can use the command line without the app. One command reads the logs, shows the exact upload, asks you, and prints the link to your page.

```bash
npx openusage sync             # planned
npx openusage sync --dry-run   # planned: shows the upload and sends nothing
```

| Command | Result |
|---|---|
| `openusage status` | What is left, and the use of today |
| `openusage report` | Totals of the last 30 days. It saves nothing |
| `openusage statusline` | One line for tmux and shell prompts |

## How it reads your logs

OpenUsage uses [ccusage](https://ccusage.com) (MIT) to read the logs of your tools. The package has one pinned ccusage binary. OpenUsage checks its hash before each run, and runs it offline with its telemetry off. ccusage runs with your user rights and is not sandboxed.

Token values are estimates at public API prices. They are not money that you paid.

## What leaves your computer

Nothing, until you join. After you join, an upload has the date, tool, model, token counts, estimated value and a random device ID. It never has prompts, code, paths, project names, session content or email addresses.

## License

[Apache License 2.0](LICENSE)

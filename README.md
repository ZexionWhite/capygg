# CapyGG

This is a Discord bot built with the [Sapphire framework][sapphire] and TypeScript.

## Getting started

### Requirements

- Node.js 22.18+ (or 24.11+) for local development
- Docker Compose
- A Discord bot token and a Riot API key

### Run locally with PostgreSQL and Redis

1. Copy the example environment file:

    ```powershell
    Copy-Item .env.example .env
    ```

2. Set `RIOT_API_KEY`, `DISCORD_TOKEN`, and strong `POSTGRES_PASSWORD` and
   `REDIS_PASSWORD` values in `.env`. The bot runs on the host and connects through
   `DATABASE_URL` and `REDIS_URL` at the mapped localhost ports. Do not commit `.env`.

3. Start only PostgreSQL and Redis in Docker:

    ```sh
    npm run infra
    ```

4. Run the bot and TUI locally:

    ```sh
    npm run tui
    ```

   The TUI respects the terminal's current size and switches to a denser,
   full-width layout when space is limited. Navigate sections with `1`–`0`,
   `Tab`, or `Ctrl+P`; use the arrow keys to move through lists. Kitty's own
   terminal rows and columns determine the layout, not the laptop's pixel resolution.
   The same `npm run tui` command works in PowerShell on Windows and Kitty on Linux;
   Kitty uses a text avatar instead of the Sixel image protocol.

   To run the worker, use `npm run start:worker` in a separate terminal. Useful
   database-container operations are `npm run infra:status`, `npm run infra:logs`,
   `npm run infra:stop` and `npm run infra:down`. Stopping or bringing the stack
   down without `-v` preserves its PostgreSQL and Redis volumes.

The bot handles Discord interactions and consumes per-account player-automation
jobs from a dedicated BullMQ queue, so role updates use the existing Discord
connection. The separate worker runs durable schedules for Riot synchronization
and dispatches those account jobs; it does not connect to Discord. Each queue has
global concurrency 1, while a Redis-backed limiter allows at most two Riot HTTP
requests across the bot and worker processes. Jobs wait in Redis while the bot is
offline and are processed after its Discord client is ready.

### Import an existing SQLite database

The importer reads the source database in read-only mode. Start PostgreSQL as
above, then run it locally with the source file path:

```sh
npm run migrate:sqlite:postgres -- "C:\backups\capygg.db"
```

The import validates SQLite integrity and foreign keys, checks the PostgreSQL
schema, streams rows in dependency order, and records checkpoints so an interrupted
import can be resumed against the same source file. Stop the bot and worker during
the import. Keep an independent backup of both databases. Do not run
`docker compose down -v` unless you intend to delete the persistent PostgreSQL and
Redis volumes.

### Apply later schema migrations

After editing `prisma/schema.prisma`, emit the Prisma 8 contract and create a migration
from the committed `db` reference in `migrations/app/refs/db.json`:

```sh
npm exec -- prisma contract emit
npm exec -- prisma migration plan --name <migration-name>
```

Review the generated migration, then apply it locally before starting the updated bot:

```sh
npm run db:migrate
```

The initial baseline is already recorded in the `db` reference. Keep that reference
and each reviewed migration under version control so future plans use the correct
origin.

### Deploy to the Linux laptop

The GitHub Actions workflow runs build and tests for pull requests and pushes to
`main`. Only a successful push to `main` deploys, using the self-hosted Linux
runner with the `self-hosted`, `linux`, and `x64` labels. Pull request code never
runs on the laptop. The deploy installs the new release, previews and applies
committed Prisma migrations, then restarts the bot and data worker with
systemd user services.

Run the runner as the same Linux user that owns the app deployment. If
`~/capygg/.env` does not exist, the first deployment safely stops and copies
`.env.example` there as a template. Configure it, then rerun the failed
deployment. Enable the user service manager to run without an interactive
login:

```sh
mkdir -p ~/capygg
cp ~/capygg/.env.example ~/capygg/.env
nano ~/capygg/.env
sudo loginctl enable-linger "$USER"
```

Set `DISCORD_TOKEN`, `RIOT_API_KEY`, `DATABASE_URL`, and `REDIS_URL` in
`~/capygg/.env`. Use the laptop's native PostgreSQL and Redis addresses and
ports; the example file's `15432` and `16379` ports are for the Docker
development setup. Keep this file outside the repository. The runner's login
shell must expose Node.js 22.18+ (or 24.11+); the deploy checks this before
changing the running services.

The workflow creates and enables `capygg-bot.service` and
`capygg-worker.service` under `~/.config/systemd/user`, and deploys releases
under `~/capygg`. It preserves `.env`, keeps the latest three releases, and
does not start or stop PostgreSQL, Redis, or the GitHub runner. Inspect
services and logs with:

```sh
systemctl --user status capygg-bot capygg-worker
journalctl --user -u capygg-bot -u capygg-worker -f
```

The application requires Node.js 22.18+ or 24.11+. Install dependencies with
`npm ci`; `npm run tui` builds and launches the local bot/TUI.

## League behavior profiles

For linked Riot accounts, the match backfill stores per-game behavior evidence and
rolling profiles over 10, 20, and 50 matches. The AI can use these profiles for
behavior-style, champion, and role questions, and as additional context in match
coaching. Profiles are based on stored Riot match/timeline data, include sample
coverage, and are not generated for unlinked participants in the lobby.

After deploying the `player_behavior_profiles` migration, the existing match
backfill queues historical matches automatically. New match details are queued
as they are stored; processing uses the existing background worker and Riot data,
without additional API requests for behavior calculations.

## License

Dedicated to the public domain via the [Unlicense], courtesy of the Sapphire Community and its contributors.

[sapphire]: https://github.com/sapphiredev/framework
[unlicense]: https://github.com/sapphiredev/examples/blob/main/LICENSE.md

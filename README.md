# CapyGG

This is a Discord bot built with the [Sapphire framework][sapphire] and TypeScript.

## Getting started

### Requirements

- Node.js 22.12 or newer
- A Discord bot token and a Riot API key

### Run locally

1. Install the exact dependency versions from the lockfile:

    ```sh
    npm ci
    ```

2. Create your local environment file and add valid credentials:

    ```powershell
    Copy-Item .env.example .env
    ```

    Set `RIOT_API_KEY` and `DISCORD_TOKEN` in `.env`. Do not commit this file.

3. Apply the database migrations and start the bot:

    ```sh
    npx prisma migrate deploy
    npm run start:bot
    ```

The local SQLite database is created from the migrations; `dev.db` is intentionally
not tracked. `npm run start:bot` generates the Prisma client and builds the project
before starting it.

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

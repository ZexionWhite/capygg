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

## License

Dedicated to the public domain via the [Unlicense], courtesy of the Sapphire Community and its contributors.

[sapphire]: https://github.com/sapphiredev/framework
[unlicense]: https://github.com/sapphiredev/examples/blob/main/LICENSE.md

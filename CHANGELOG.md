# Changelog

## [1.14.2](https://github.com/ZexionWhite/capygg/compare/v1.14.1...v1.14.2) (2027-01-02)

### Bug Fixes

* add conflict resolution for PlayerGuildPreference upsert operations ([29a860f](https://github.com/ZexionWhite/capygg/commit/29a860f5398a4c52e6d2e292179c337e2bb10ff4))

## [1.14.1](https://github.com/ZexionWhite/capygg/compare/v1.14.0...v1.14.1) (2027-01-02)

### Bug Fixes

* add cleanup step for incomplete releases in deployment workflow ([30ee5e1](https://github.com/ZexionWhite/capygg/commit/30ee5e108a1b86ea916cdcd5883d6b4938b57e58))

## [1.14.0](https://github.com/ZexionWhite/capygg/compare/v1.13.0...v1.14.0) (2027-01-01)

### Features

* add Prisma database integration and worker setup ([ad16642](https://github.com/ZexionWhite/capygg/commit/ad16642eee4ac192a27531f20ca3847298bf0850))

## [1.13.0](https://github.com/ZexionWhite/capygg/compare/v1.12.0...v1.13.0) (2026-12-31)

### Features

* add match coaching analysis module with detailed player performance insights ([5ad32ec](https://github.com/ZexionWhite/capygg/commit/5ad32ec57f0cded5041d0381c8fb5c131d461ab3))

## [1.12.0](https://github.com/ZexionWhite/capygg/compare/v1.11.1...v1.12.0) (2026-12-30)

### Features

* add ForceResyncMatches command to resync match history for accounts ([0688424](https://github.com/ZexionWhite/capygg/commit/0688424c4cf99bca72247b02ea33769a1f370b4c))

## [1.11.1](https://github.com/ZexionWhite/capygg/compare/v1.11.0...v1.11.1) (2026-12-30)

## [1.11.0](https://github.com/ZexionWhite/capygg/compare/v1.10.0...v1.11.0) (2026-12-30)

### Features

* implement AI engagement evaluation and moderation commands ([eb084a6](https://github.com/ZexionWhite/capygg/commit/eb084a6c59c89cd1ced758fa1947ad86eca303cc))

## [1.10.0](https://github.com/ZexionWhite/capygg/compare/v1.9.1...v1.10.0) (2026-12-25)

### Features

* enhance auto-reply functionality to handle long responses and send in multiple messages ([35adc3e](https://github.com/ZexionWhite/capygg/commit/35adc3ed5a6c373aeb3c17c2d03715121281f231))

## [1.9.1](https://github.com/ZexionWhite/capygg/compare/v1.9.0...v1.9.1) (2026-12-18)

### Bug Fixes

* add guidelines for natural responses and prohibit internal commentary ([6db41e8](https://github.com/ZexionWhite/capygg/commit/6db41e8443bf08adaf59cccfd24d37a96fecc970))
* enhance persona guidelines for natural conversation style ([0b59132](https://github.com/ZexionWhite/capygg/commit/0b59132a29069399d02ae5c7cbaba78f80881014))
* increase maxTokens and replyMaxChars for improved response handling ([d9feabc](https://github.com/ZexionWhite/capygg/commit/d9feabc85c591bab21a1bd20d406f70a1db40698))

## [1.9.0](https://github.com/ZexionWhite/capygg/compare/v1.8.0...v1.9.0) (2026-12-17)

### Features

* Implement AI response sanitization and web search functionality ([487a94e](https://github.com/ZexionWhite/capygg/commit/487a94e862fba4cb80f0d5b40e50b3a4c5f5109b))

## [1.8.0](https://github.com/ZexionWhite/capygg/compare/v1.7.0...v1.8.0) (2026-12-16)

### Features

* add commands for manual season management and player rank updates ([526f608](https://github.com/ZexionWhite/capygg/commit/526f60803edcf69987f5b9014b182512ab4647b3))

## [1.7.0](https://github.com/ZexionWhite/capygg/compare/v1.6.0...v1.7.0) (2026-12-14)

### Features

* implement notifications channel setup and player event detection ([edd5de8](https://github.com/ZexionWhite/capygg/commit/edd5de87e1361b4104d78027e7084d6801bedc56))

## [1.6.0](https://github.com/ZexionWhite/capygg/compare/v1.5.0...v1.6.0) (2026-12-13)

### Features

* add auto-reply timeout feature for insulting messages ([d25a4c7](https://github.com/ZexionWhite/capygg/commit/d25a4c7890893fbdbb8ef46868348bb573548bd7))

## 1.5.0 (2026-12-11)

### Features

* add /leaderboard and self-heal stored PUUIDs after an API key change ([f3b3ec7](https://github.com/ZexionWhite/capygg/commit/f3b3ec7c36641b3e97fae93a521d9c017c1d321a)), closes [gameName#tagLine](https://github.com/ZexionWhite/gameName/issues/tagLine)
* add champion manifest and sync script for champion art ([d33198d](https://github.com/ZexionWhite/capygg/commit/d33198d984dfe71aef0ba127e95017120ec6b6de))
* add spell IDs to RiotActiveGameParticipant interface ([b0d559b](https://github.com/ZexionWhite/capygg/commit/b0d559bbad0870787f7458fc8c087599c754bebd))
* **automation:** update ELO tier handling and logging for player automation ([9b55583](https://github.com/ZexionWhite/capygg/commit/9b555832c30021c27ceca92380005888ab16d454))
* **autoreply:** respuestas automáticas del bot con /autoreply ([51a1112](https://github.com/ZexionWhite/capygg/commit/51a1112c6ebfe0b18a7e324d14765604bf19182b))
* **autoreply:** rewrite response pools with CapyGG personality ([867656b](https://github.com/ZexionWhite/capygg/commit/867656b90e60d6c0e34ff455bd6abc136fa1e950))
* **bot:** expand CapyGG functionality and improve overall architecture ([e1aca9e](https://github.com/ZexionWhite/capygg/commit/e1aca9ea86f8852a142ca43e923a4fe5a7d4825b))
* **bot:** implement CapyGG Discord bot core functionality ([a8ff10e](https://github.com/ZexionWhite/capygg/commit/a8ff10efc5e3330bbdc2d715e4b2891a427e571b))
* **capygg:** complete verification, Riot integration and player profiles ([92361b2](https://github.com/ZexionWhite/capygg/commit/92361b2cefbc39a351d381f53d56034955018069))
* **challenges:** agregar challenges semanales con puntos y ranking mensual ([082dc3f](https://github.com/ZexionWhite/capygg/commit/082dc3f66c2d854b2b477130fbd38e232b7f29d1))
* complete features 1-5 (verification, roles, Riot integration and match history) ([d2238a0](https://github.com/ZexionWhite/capygg/commit/d2238a0cbdf5fcf1a93e6bee8672fe343f0adc7c))
* **core:** improve role reconciliation and add centralized logging and scheduler ([46d6176](https://github.com/ZexionWhite/capygg/commit/46d6176949e41a5f7a040ec784661088a86708e0))
* **duo:** implement duo matchmaking rules and restrictions based on ranked tiers ([c88ea0b](https://github.com/ZexionWhite/capygg/commit/c88ea0b402ea26451aa06d2ac84f6267c12799fb))
* enhance Riot API client with account routing and error handling ([0138944](https://github.com/ZexionWhite/capygg/commit/013894497d4c0c954c218e1c7bd3b6d4dca6397e))
* **force-otp:** add champion autocomplete and catalog ([fe49b47](https://github.com/ZexionWhite/capygg/commit/fe49b47a228f9d8ae8a11e03997e790ef680dab7))
* implement custom emojis and health check command with telemetry ([45f4f50](https://github.com/ZexionWhite/capygg/commit/45f4f508d3f1b38100d6bcfef7b3a2b2fed95d8a))
* introduce operational TUI and modernize bot runtime ([3acc3d5](https://github.com/ZexionWhite/capygg/commit/3acc3d5a5f3da8668f4507e91d2ea692a8074936))
* **lfg:** implement duo matching and messaging system ([47647c3](https://github.com/ZexionWhite/capygg/commit/47647c3cb948775875056b590e97550968071b04))
* **logging:** implement structured logging events and centralized log store ([2854e72](https://github.com/ZexionWhite/capygg/commit/2854e7253d484fd232c44974f05a2d1a5d81f6ad))
* **nowlive:** agregar /nowlive para ver quien esta en partida ([a2552ee](https://github.com/ZexionWhite/capygg/commit/a2552ee38598efe8c405cce4488b2192f4fee73f))
* **profile:** redesign profile UI and introduce badge system ([a25c303](https://github.com/ZexionWhite/capygg/commit/a25c3032e2db5d0b4f5440bcbf0e1156862d765a))
* **ranking:** leaderboard como imagen y nuevo comando champion-ranking ([06f19c6](https://github.com/ZexionWhite/capygg/commit/06f19c61fd9a961c102be2d60fdb069dd2615b7a))
* **riot:** add prioritized API request queue and rate limiter ([089cdf7](https://github.com/ZexionWhite/capygg/commit/089cdf7219fe1e374dbd3905e1704601265679ef))
* **riot:** implement match history backfill system ([9512649](https://github.com/ZexionWhite/capygg/commit/9512649126d687bba0dc4d79345b63d583f41f2c))
* **tui:** expand League-themed message pools ([4689045](https://github.com/ZexionWhite/capygg/commit/46890458f6c96aeda79d70e341cd4b30e681c1a2))
* **ui:** renovar embeds con Components V2 neutros y agregar /help ([2acc996](https://github.com/ZexionWhite/capygg/commit/2acc99654c7fc8c0b37374a37f5bbe37cfe1aa6c))
* update version to 1.4.2 in package.json ([4621538](https://github.com/ZexionWhite/capygg/commit/462153817ea5ca1822510ac383bb326c54e496de))

### Bug Fixes

* correct name of constants of roles ([ec0a13f](https://github.com/ZexionWhite/capygg/commit/ec0a13fd536f5206093eed88cc1afcbac5239b6a))
* **profile:** mostrar bien las partidas de Arena ([39cb6f9](https://github.com/ZexionWhite/capygg/commit/39cb6f991a7050f3d415c35523eb32cf847f3bcc))
* **roles:** reconcile role setup and fix role key handling ([59eddbc](https://github.com/ZexionWhite/capygg/commit/59eddbc678c79ff9a1fe03ae7cc6f20636db2f90))
* **roles:** separate Main and OTP from distinctions ([d63e820](https://github.com/ZexionWhite/capygg/commit/d63e820de2a1b93da14eeeb60fc377083ae84cbf))
* **tui:** corregir fuga de memoria del avatar y dividir App.tsx en módulos ([053f3f8](https://github.com/ZexionWhite/capygg/commit/053f3f863a00e4025e025a0d94019987c47d7fda))
* **tui:** make capybara bubble responsive to message length ([9c9af3a](https://github.com/ZexionWhite/capygg/commit/9c9af3a274f74b12319e31328beca1ce6bb87fc6))
* **tui:** restore activity lifecycle and bubble text wrapping ([a170fd1](https://github.com/ZexionWhite/capygg/commit/a170fd1b55ed0d2f1aacc1aa2e9ad5ad138fdadc))

# IndieTracks

An open source music streaming platform for local artists and DJ producers. Listeners, producers and admins share one app.

This repository is the **foundation**: accounts, email verification and password reset, roles, the database, streaming, the admin area, the library (favorites and playlists), genres, search, albums, artist profiles, top charts, trending, play counts and the security setup work today. [docs/ROADMAP.md](docs/ROADMAP.md) lists what to build next.

## Accounts

| Account | How you get it | What it can do |
| --- | --- | --- |
| Visitor | No account needed | Play published tracks, public albums and public playlists |
| Listener | Register | Everything a visitor can, plus save favorites, make playlists and apply to be a producer |
| Producer | Register or apply as a producer, then an admin approves | Everything a listener can, plus the studio; uploading and publishing need a verified email address |
| Admin | `npm run admin:promote` on the command line | Approve producers, suspend accounts, feature and remove tracks |

There is no web route, shared code or default password that creates an admin.

## Tech stack

| Part | Choice | Why |
| --- | --- | --- |
| App | Next.js 16, React 19, TypeScript | Pages, API and admin in one codebase |
| Styling | Tailwind CSS 4, shadcn-style components, Lucide icons | Keeps the original IndieTracks look; no emoji icons |
| Database | PostgreSQL with Prisma 7 | The same engine locally and on Supabase |
| Sign-in | Better Auth | Users stay in your own database, and it works offline |
| Email | Resend, or links printed in the terminal | No email account needed for local development |
| Audio files | Local folder or Supabase Storage | Switch with one setting |
| Tests | Vitest, ESLint, Gitleaks in GitHub Actions | |

## Run it locally

You need [Node.js](https://nodejs.org) 22.12 or newer and [PostgreSQL](https://www.postgresql.org/download/).

```sh
git clone https://github.com/AspireSpartan/IndieTracks-Final.git
cd IndieTracks-Final
npm install
npm run setup
```

`npm run setup` creates `.env`. Open it and put your PostgreSQL user and password in `DATABASE_URL`. Then:

```sh
npm run db:migrate   # creates the database, tables and genre list
npm run db:seed      # adds demo tracks (synthesized audio, no copyrighted music)
npm run dev          # http://localhost:3000
```

If you already have a database, run `npm run db:deploy` after pulling changes that add a migration.

To make yourself an admin, register on the site and then run:

```sh
npm run admin:promote -- you@example.com
```

While `RESEND_API_KEY` and `EMAIL_FROM` are empty, email links print in the terminal that runs `npm run dev`: copy the link from there to verify an address or reset a password. Uploading and publishing need a verified address, also for accounts made before this update: sign in, open Studio and choose "Send a new link".

For the cloud, follow [docs/SUPABASE.md](docs/SUPABASE.md).

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Develop, build, run the build |
| `npm run lint` / `typecheck` / `test` | Check the code |
| `npm run check:secrets` | Scan every tracked file for secrets |
| `npm run db:migrate` | Create and apply a migration after editing the schema |
| `npm run db:deploy` | Apply existing migrations to the database in `.env` |
| `npm run db:studio` | Browse the database |
| `npm run db:deploy:cloud` | Apply migrations to the database in `.env.cloud` |

## Project layout

```
prisma/              database schema, migrations, demo seed
scripts/             setup, secret scanner, admin promotion
src/actions/         server actions (every one checks permissions)
src/app/(auth)/      login and register
src/app/(account)/   pages an email leads to: forgot and reset password, verify email
src/app/(listener)/  what fans see, with the player
src/app/studio/      producer area
src/app/admin/       admin area
src/lib/             auth, permissions, database, storage
```

## Secrets

Commits and pushes are scanned, and files such as `.env`, keys and certificates are blocked. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Use it, change it and run it as your own project. Keep the license file with copies of the code. A visible credit such as "Based on IndieTracks by AspireSpartan" is welcome but optional.

The music and artwork you upload stay under their own licenses. Only publish what you have the rights to.

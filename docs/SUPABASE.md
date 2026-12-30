# Running on Supabase

Supabase provides the cloud PostgreSQL database and the audio storage. Sign-in stays with Better Auth, so you don't need Supabase Auth.

## 1. Create the project

Create a project at [supabase.com](https://supabase.com) and save the database password in a password manager.

In the project's Data API settings, you can turn the Data API off. This app doesn't use it.

## 2. Fill in .env.cloud

Copy `.env.cloud.example` to `.env.cloud`. Git ignores the copy.

| Setting | Where to find it |
| --- | --- |
| `DATABASE_URL` | **Connect** button, transaction pooler (port 6543) |
| `DIRECT_URL` | **Connect** button, session pooler (port 5432) |
| `SUPABASE_URL` | Project API settings |
| `SUPABASE_SECRET_KEY` | API keys, a secret key (starts with `sb_secret_`) |
| `RESEND_API_KEY` | Resend, API Keys: a key that can only send (step 5) |
| `EMAIL_FROM` | Your verified domain at Resend, for example `IndieTracks <no-reply@your-domain.example>` (step 5) |

Keep the text after the `?` from the example file. If your password has special characters such as `@` or `#`, URL-encode them.

`sslmode=require` encrypts the connection but does not verify the server's certificate. For full verification, download the certificate from the database settings and use `sslmode=verify-full&sslrootcert=<path>`. Git ignores certificate files.

## 3. Create the tables

```sh
npm run db:deploy:cloud
```

This also adds the genre list. Run it again whenever an update adds a migration, before you deploy that version. Without the `RateLimit` table, every sign-in fails.

## 4. Create the storage bucket

In **Storage**, create a bucket named `tracks` and keep it **private**. The app creates a link that lasts one hour each time a track is played.

The bucket also holds track covers. In the bucket settings, set the file size limit to 50 MB and the allowed types to `audio/mpeg, audio/wav, audio/flac, image/jpeg, image/png, image/webp`. Your Supabase plan's own upload limit must allow 50 MB as well; check it on the plan page, because the app does not set it.

## 5. Set up email

Email carries the links that verify an address and reset a password. Without it, nobody can verify an address, upload or reset a password.

1. In Resend, add your domain, add the DNS records it shows, and wait until Resend marks the domain verified.
2. Create an API key that can only send.
3. Set `RESEND_API_KEY` and `EMAIL_FROM` in `.env.cloud` and in the host's environment settings. Set both or neither.

## 6. Deploy

On Vercel or another Node.js host, import the repository, then enter the values from `.env.cloud` in the host's environment settings. Set `BETTER_AUTH_URL` to your real address. Leave `DIRECT_URL` out, because only migrations need it.

The sign-in limits use the visitor's address from the `x-forwarded-for` header. Your host must set this header itself, with only that address in it. If it passes on what the visitor sent, the limits can be dodged. If it lists several addresses, visitors share one count.

## 7. Make yourself an admin

Register on the live site, then run:

```sh
npm run admin:promote:cloud -- you@example.com
```

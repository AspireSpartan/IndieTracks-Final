# Security

## Reporting a problem

Please don't open a public issue. Use **Security > Report a vulnerability** on the GitHub repository.

## How secrets are kept out

1. **`.gitignore`** skips environment files, keys, certificates, credentials, dumps and logs.
2. **Git hooks** scan each commit, and every commit in each push. `npm install` turns them on.
3. **GitHub push protection** rejects pushes that contain known secret formats.
4. **GitHub Actions** scans the full history with Gitleaks and repeats the project's own scan.

Git hooks run on your computer, so `git commit --no-verify` skips them, and they are off until you run `npm install`. Layers 3 and 4 don't depend on your computer. GitHub push protection recognizes secret formats, not file names, so CI is the backstop for an oddly formatted key.

If a secret does get out, **replace it first**, then clean up the history. Treat anything pushed to a public repository as already copied.

If you fork this project, turn on push protection in your own copy: **Settings > Advanced Security**.

## Rules for new code

- Check access in every page and server action with `requireViewer`, `requireProducer` or `requireAdmin` from `src/lib/session.ts`.
- Never prefix a secret with `NEXT_PUBLIC_`. That sends it to every visitor.
- Turn on row level security for every new table in its migration. A test fails if you forget.
- Record admin changes in `AuditLog`.
- Check `canUpload` from `src/lib/permissions.ts`, not only `canPublish`, in anything that uploads a file, saves a public profile or publishes a track or album. An unverified email is refused there.
- Never log an email's link, its token or the address it went to, not even in an error message.

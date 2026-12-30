# Roadmap

The database tables for steps 1 to 3 already exist.

1. **Track uploads** (built): in the studio, audio and cover, saved as a draft, then published. Check file type and size on the server. Genres on uploads are built (step 3). Hosts such as Vercel limit request size, so upload straight to Supabase Storage with a signed upload URL. The original upload form and artist form are the design reference.
2. **Library** (built): favorites, playlists and My library, with playlists shared by link. Bought tracks join My library in step 8.
3. **Discovery** (built): genres, search, albums, top charts and trending.
4. **Play counts** (built): a play counts once a listener has heard about 30 seconds of a public track, at most once per day per listener and track (the day runs midnight to midnight in Asia/Manila). Signed-out listeners count by a browser cookie. The Top 10 sorts by `playCount`, which real plays now fill in.
5. **Email** (built): address verification and password reset through Better Auth, sent by Resend. Real sending waits for a domain; until then the links print in the terminal that runs `npm run dev`.
6. **Shared rate limits** (built): the limits on sign-in, sign-up and the email links are counted in the database, so every server shares them and a restart keeps them.
7. **Artist profiles** (built): every approved producer has a public page with a picture, bio, location, roles and social links, edited in the studio; an admin can clear a profile.
8. **Buying tracks**: the original player showed a price and cart. Decide on payments and licensing first.

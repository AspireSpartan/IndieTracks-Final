# Roadmap

The database tables for steps 1 to 3 already exist, except albums.

1. **Track uploads** (built): in the studio, audio and cover, saved as a draft, then published. Check file type and size on the server. Genres on uploads are built (step 3). Hosts such as Vercel limit request size, so upload straight to Supabase Storage with a signed upload URL. The original upload form and artist form are the design reference.
2. **Library** (built): favorites, playlists and My library, with playlists shared by link. Bought tracks join My library in step 8.
3. **Discovery** (genres and search built): top charts, albums and trending. The header items are waiting for these pages. Albums need a new table.
4. **Play counts**: count a play once per listener after about 30 seconds. The Top 10 sorts by `playCount`, which only the demo seed fills in today.
5. **Email**: address verification and password reset. Better Auth supports both once you add an email provider.
6. **Shared rate limits**: sign-in limits are kept in memory. Move them to the database before running more than one server.
7. **Artist profiles**: location, roles and social links, as in the original admin form.
8. **Buying tracks**: the original player showed a price and cart. Decide on payments and licensing first.

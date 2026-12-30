-- The fixed genre list. A database seeded earlier already has some of these names under other ids,
-- so a name that is there is skipped: its id and track links stay.
INSERT INTO "Genre" ("id", "name") VALUES
    ('genre-bass-house', 'Bass House'),
    ('genre-future-house', 'Future House'),
    ('genre-house', 'House'),
    ('genre-tech-house', 'Tech House'),
    ('genre-progressive-house', 'Progressive House'),
    ('genre-techno', 'Techno'),
    ('genre-trance', 'Trance'),
    ('genre-drum-and-bass', 'Drum & Bass'),
    ('genre-dubstep', 'Dubstep'),
    ('genre-r-and-b', 'R&B'),
    ('genre-hip-hop', 'Hip Hop'),
    ('genre-electro', 'Electro'),
    ('genre-budots', 'Budots'),
    ('genre-pop', 'Pop'),
    ('genre-rock', 'Rock'),
    ('genre-indie', 'Indie'),
    ('genre-acoustic', 'Acoustic'),
    ('genre-opm', 'OPM'),
    ('genre-other', 'Other')
ON CONFLICT ("name") DO NOTHING;

-- How many recordings each person turned into text today (a daily limit; the sound itself is never kept).
CREATE TABLE IF NOT EXISTS voice_uses (user_id INTEGER PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL);

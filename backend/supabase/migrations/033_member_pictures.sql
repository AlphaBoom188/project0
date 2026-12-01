-- 033: LINE profile pictures for the avatar stack on group bill cards
-- (services/memberPictures.js). Only HTTPS LINE CDN URLs are written. The
-- backend works without this column (it falls back to a 24 h in-memory cache).
ALTER TABLE line_group_members ADD COLUMN IF NOT EXISTS picture_url TEXT;

NOTIFY pgrst, 'reload schema';

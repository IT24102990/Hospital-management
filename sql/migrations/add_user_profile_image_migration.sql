-- Add profile image field to users
ALTER TABLE users
ADD COLUMN IF NOT EXISTS profile_image_url TEXT;

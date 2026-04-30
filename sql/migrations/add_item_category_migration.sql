-- Add category field to items
ALTER TABLE items
ADD COLUMN IF NOT EXISTS category TEXT;

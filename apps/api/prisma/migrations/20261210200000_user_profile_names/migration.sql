-- Existing users keep NULL profile fields. New rows may omit them.
-- The API requires first name, last name, and nickname on create.
ALTER TABLE "users" ADD COLUMN "first_name" TEXT,
ADD COLUMN "last_name" TEXT,
ADD COLUMN "nickname" TEXT;

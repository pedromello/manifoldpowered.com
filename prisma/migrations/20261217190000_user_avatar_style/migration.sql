CREATE TYPE "AvatarStyle" AS ENUM ('default', 'arcade', 'characters');

ALTER TABLE "users"
  ADD COLUMN "avatar_style" "AvatarStyle" NOT NULL DEFAULT 'default';

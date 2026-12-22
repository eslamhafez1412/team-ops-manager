-- Session epoch: bumping tokenVersion invalidates every token issued before it.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

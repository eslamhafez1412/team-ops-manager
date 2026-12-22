-- Privacy for the owner's private agent: hidden from everyone but the owner.
ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "isPrivate" boolean NOT NULL DEFAULT false;
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "isPrivate" boolean NOT NULL DEFAULT false;

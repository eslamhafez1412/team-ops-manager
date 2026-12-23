-- A signed-out access token, kept until it would have expired anyway.
CREATE TABLE "RevokedToken" (
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevokedToken_pkey" PRIMARY KEY ("jti")
);

-- The primary key is the index the per-request check reads.
CREATE INDEX "RevokedToken_expiresAt_idx" ON "RevokedToken"("expiresAt");

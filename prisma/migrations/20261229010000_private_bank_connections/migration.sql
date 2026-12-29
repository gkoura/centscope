BEGIN;
CREATE TABLE "bank_connection" (
    "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "mode" TEXT NOT NULL CHECK ("mode" IN ('sandbox', 'revolut')),
    "revision" UUID NOT NULL,
    "encryptedData" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "pendingHash" TEXT,
    "pendingUntil" TIMESTAMPTZ(3),
    PRIMARY KEY ("userId", "mode"),
    CHECK (("pendingHash" IS NULL) = ("pendingUntil" IS NULL)),
    CHECK ("encryptedData" IS NULL OR "expiresAt" IS NOT NULL)
);

CREATE TABLE "bank_wallet_link" (
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "accountWalletId" TEXT NOT NULL REFERENCES "account_wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "accountKey" TEXT NOT NULL,
    PRIMARY KEY ("userId", "mode", "accountWalletId"),
    FOREIGN KEY ("userId", "mode") REFERENCES "bank_connection"("userId", "mode") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "bank_wallet_link_accountWalletId_idx" ON "bank_wallet_link"("accountWalletId");
COMMIT;

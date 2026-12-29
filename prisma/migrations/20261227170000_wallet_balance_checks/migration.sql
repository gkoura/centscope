CREATE TABLE "wallet_balance_check" (
    "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "accountWalletId" TEXT NOT NULL REFERENCES "account_wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,
    PRIMARY KEY ("userId", "accountWalletId")
);

CREATE INDEX "wallet_balance_check_accountWalletId_idx" ON "wallet_balance_check"("accountWalletId");

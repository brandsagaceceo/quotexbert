DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "universal_credit_wallets"
        WHERE "balanceCredits" <> 0
    ) OR EXISTS (
        SELECT 1
        FROM "universal_credit_transactions"
    ) THEN
        RAISE EXCEPTION
            'Universal-credit allocation split requires empty, zero-balance wallets';
    END IF;
END $$;

ALTER TABLE "universal_credit_wallets"
    DROP CONSTRAINT "universal_credit_wallets_balanceCredits_check",
    DROP COLUMN "balanceCredits",
    ADD COLUMN "leadBalanceCredits" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "aiBalanceCredits" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "universal_credit_wallets_leadBalanceCredits_check"
        CHECK ("leadBalanceCredits" >= 0),
    ADD CONSTRAINT "universal_credit_wallets_aiBalanceCredits_check"
        CHECK ("aiBalanceCredits" >= 0);

ALTER TABLE "universal_credit_transactions"
    ALTER COLUMN "purpose" SET NOT NULL;

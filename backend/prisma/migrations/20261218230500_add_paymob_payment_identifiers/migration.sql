ALTER TYPE "PaymentMethod" ADD VALUE 'PAYMOB_CARD';

ALTER TABLE "Payment"
    ADD COLUMN "paymobOrderId" TEXT,
    ADD COLUMN "paymobTransactionId" TEXT,
    ADD COLUMN "paymobIntegrationId" INTEGER;

CREATE UNIQUE INDEX "Payment_paymobOrderId_key" ON "Payment"("paymobOrderId");
CREATE UNIQUE INDEX "Payment_paymobTransactionId_key" ON "Payment"("paymobTransactionId");

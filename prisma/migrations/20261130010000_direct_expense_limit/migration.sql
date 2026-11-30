-- Seuil des dépenses saisies sans demande de fonds, par entité et par devise
CREATE TABLE "DirectExpenseLimit" (
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "maxAmount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "DirectExpenseLimit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DirectExpenseLimit_entityId_currency_key" ON "DirectExpenseLimit"("entityId", "currency");
CREATE INDEX "DirectExpenseLimit_organizationId_idx" ON "DirectExpenseLimit"("organizationId");

-- Isolation par organisation (RLS), comme les autres tables métier
ALTER TABLE "DirectExpenseLimit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DirectExpenseLimit" USING ("organizationId" = current_setting('app.org_id', true)) WITH CHECK ("organizationId" = current_setting('app.org_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "DirectExpenseLimit" TO sec_app;

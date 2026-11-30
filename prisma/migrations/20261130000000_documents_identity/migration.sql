-- Bon de demande de fonds : bénéficiaire et téléphone, identité des documents par entité
ALTER TABLE "FundRequest" ADD COLUMN "beneficiary" TEXT;
ALTER TABLE "FundRequest" ADD COLUMN "contactPhone" TEXT;

CREATE TABLE "EntityIdentity" (
    "organizationId" TEXT NOT NULL DEFAULT current_setting('app.org_id'::text, true),
    "entityId" TEXT NOT NULL,
    "legalName" TEXT,
    "address" TEXT,
    "logo" BYTEA,
    "logoMime" TEXT,

    CONSTRAINT "EntityIdentity_pkey" PRIMARY KEY ("entityId")
);

CREATE INDEX "EntityIdentity_organizationId_idx" ON "EntityIdentity"("organizationId");

-- Isolation par organisation (RLS), comme les autres tables métier
ALTER TABLE "EntityIdentity" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "EntityIdentity" USING ("organizationId" = current_setting('app.org_id', true)) WITH CHECK ("organizationId" = current_setting('app.org_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "EntityIdentity" TO sec_app;

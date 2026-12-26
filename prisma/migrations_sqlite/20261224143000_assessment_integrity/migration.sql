-- Integrity prep: unique Israeli IDs and orphan cleanup before new FKs.
UPDATE "User" SET "idNumber" = "idNumber" || '-' || "id" WHERE "id" IN (
  SELECT u."id" FROM "User" u
  INNER JOIN (
    SELECT "idNumber" FROM "User" GROUP BY "idNumber" HAVING COUNT(*) > 1
  ) d ON u."idNumber" = d."idNumber"
  WHERE u."id" NOT IN (SELECT MIN("id") FROM "User" GROUP BY "idNumber")
);
UPDATE "Lead" SET "agentId" = NULL WHERE "agentId" IS NOT NULL AND "agentId" NOT IN (SELECT "id" FROM "User");
UPDATE "Lead" SET "agencyId" = NULL WHERE "agencyId" IS NOT NULL AND "agencyId" NOT IN (SELECT "id" FROM "Agency");
UPDATE "ActivityLog" SET "userId" = NULL WHERE "userId" IS NOT NULL AND "userId" NOT IN (SELECT "id" FROM "User");
UPDATE "RealEstateLead" SET "convertedLeadId" = NULL WHERE "convertedLeadId" IS NOT NULL AND "convertedLeadId" NOT IN (SELECT "id" FROM "Lead");
UPDATE "BankConnection" SET "status" = 'disconnected' WHERE "status" = 'connected';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN "sha256" TEXT;

-- CreateTable
CREATE TABLE "Institution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "nameHe" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "aliases" TEXT NOT NULL DEFAULT '[]',
    "mislakaCode" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CompanyConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "institutionId" TEXT,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "lastSyncAt" DATETIME,
    "lastError" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CompanyConnection_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CompanyConnection_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AssessmentFact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "factType" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "sourceRef" TEXT,
    "sha256" TEXT,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssessmentFact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Assessment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'customer_360',
    "status" TEXT NOT NULL DEFAULT 'ready',
    "score" INTEGER NOT NULL DEFAULT 0,
    "level" TEXT NOT NULL DEFAULT 'low',
    "summary" TEXT NOT NULL DEFAULT '{}',
    "integritySha256" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Assessment_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Assessment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AssessmentFinding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "assessmentId" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "evidence" TEXT NOT NULL DEFAULT '{}',
    "recommendation" TEXT,
    CONSTRAINT "AssessmentFinding_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PremiumInvoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "policyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "amount" REAL NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'due',
    "dueDate" DATETIME NOT NULL,
    "paidAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PremiumInvoice_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "Policy" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PremiumInvoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PremiumInvoice" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Payment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PortfolioSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "totalValue" REAL NOT NULL,
    "source" TEXT NOT NULL,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PortfolioSnapshot_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ActivityLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "icon" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActivityLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ActivityLog" ("createdAt", "icon", "id", "message", "metadata", "type", "userId") SELECT "createdAt", "icon", "id", "message", "metadata", "type", "userId" FROM "ActivityLog";
DROP TABLE "ActivityLog";
ALTER TABLE "new_ActivityLog" RENAME TO "ActivityLog";
CREATE INDEX "ActivityLog_userId_idx" ON "ActivityLog"("userId");
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");
CREATE TABLE "new_BankConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "balance" REAL,
    "lastSync" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_BankConnection" ("accountType", "balance", "bankName", "createdAt", "id", "lastSync", "status", "userId") SELECT "accountType", "balance", "bankName", "createdAt", "id", "lastSync", "status", "userId" FROM "BankConnection";
DROP TABLE "BankConnection";
ALTER TABLE "new_BankConnection" RENAME TO "BankConnection";
CREATE TABLE "new_Lead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "idNumber" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "altPhone" TEXT,
    "address" TEXT,
    "city" TEXT,
    "birthDate" DATETIME,
    "gender" TEXT,
    "source" TEXT,
    "customerType" TEXT NOT NULL DEFAULT 'general',
    "status" TEXT NOT NULL DEFAULT 'new',
    "lastCallOutcome" TEXT,
    "nextFollowUpAt" DATETIME,
    "agentId" TEXT,
    "agencyId" TEXT,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Lead_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Lead_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Lead" ("address", "agencyId", "agentId", "altPhone", "birthDate", "city", "createdAt", "customerType", "email", "firstName", "gender", "id", "idNumber", "isActive", "lastCallOutcome", "lastName", "metadata", "nextFollowUpAt", "notes", "phone", "source", "status", "updatedAt") SELECT "address", "agencyId", "agentId", "altPhone", "birthDate", "city", "createdAt", "customerType", "email", "firstName", "gender", "id", "idNumber", "isActive", "lastCallOutcome", "lastName", "metadata", "nextFollowUpAt", "notes", "phone", "source", "status", "updatedAt" FROM "Lead";
DROP TABLE "Lead";
ALTER TABLE "new_Lead" RENAME TO "Lead";
CREATE UNIQUE INDEX "Lead_idNumber_key" ON "Lead"("idNumber");
CREATE INDEX "Lead_agencyId_idx" ON "Lead"("agencyId");
CREATE INDEX "Lead_agentId_idx" ON "Lead"("agentId");
CREATE INDEX "Lead_status_idx" ON "Lead"("status");
CREATE INDEX "Lead_customerType_idx" ON "Lead"("customerType");
CREATE INDEX "Lead_nextFollowUpAt_idx" ON "Lead"("nextFollowUpAt");
CREATE TABLE "new_Policy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "policyNumber" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "premium" REAL NOT NULL,
    "premiumFrequency" TEXT NOT NULL,
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME NOT NULL,
    "coverageAmount" REAL NOT NULL,
    "clientId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "institutionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUpdated" DATETIME NOT NULL,
    CONSTRAINT "Policy_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Policy_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Policy_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Policy" ("agentId", "clientId", "coverageAmount", "createdAt", "details", "endDate", "id", "lastUpdated", "policyNumber", "premium", "premiumFrequency", "provider", "startDate", "status", "type") SELECT "agentId", "clientId", "coverageAmount", "createdAt", "details", "endDate", "id", "lastUpdated", "policyNumber", "premium", "premiumFrequency", "provider", "startDate", "status", "type" FROM "Policy";
DROP TABLE "Policy";
ALTER TABLE "new_Policy" RENAME TO "Policy";
CREATE UNIQUE INDEX "Policy_policyNumber_key" ON "Policy"("policyNumber");
CREATE INDEX "Policy_clientId_idx" ON "Policy"("clientId");
CREATE INDEX "Policy_agentId_idx" ON "Policy"("agentId");
CREATE INDEX "Policy_type_idx" ON "Policy"("type");
CREATE INDEX "Policy_institutionId_idx" ON "Policy"("institutionId");
CREATE TABLE "new_RealEstateLead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "preferredTime" TEXT NOT NULL,
    "notes" TEXT,
    "campaignType" TEXT NOT NULL DEFAULT 'real-estate',
    "source" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "referrer" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "assignedAgentId" TEXT,
    "convertedLeadId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RealEstateLead_convertedLeadId_fkey" FOREIGN KEY ("convertedLeadId") REFERENCES "Lead" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_RealEstateLead" ("assignedAgentId", "campaignType", "convertedLeadId", "createdAt", "email", "fullName", "id", "ipAddress", "notes", "phone", "preferredTime", "referrer", "source", "status", "updatedAt", "userAgent", "utmCampaign", "utmContent", "utmMedium", "utmSource", "utmTerm") SELECT "assignedAgentId", "campaignType", "convertedLeadId", "createdAt", "email", "fullName", "id", "ipAddress", "notes", "phone", "preferredTime", "referrer", "source", "status", "updatedAt", "userAgent", "utmCampaign", "utmContent", "utmMedium", "utmSource", "utmTerm" FROM "RealEstateLead";
DROP TABLE "RealEstateLead";
ALTER TABLE "new_RealEstateLead" RENAME TO "RealEstateLead";
CREATE INDEX "RealEstateLead_status_idx" ON "RealEstateLead"("status");
CREATE INDEX "RealEstateLead_createdAt_idx" ON "RealEstateLead"("createdAt");
CREATE INDEX "RealEstateLead_phone_idx" ON "RealEstateLead"("phone");
CREATE INDEX "RealEstateLead_email_idx" ON "RealEstateLead"("email");
CREATE INDEX "RealEstateLead_campaignType_idx" ON "RealEstateLead"("campaignType");
CREATE INDEX "RealEstateLead_convertedLeadId_idx" ON "RealEstateLead"("convertedLeadId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Institution_code_key" ON "Institution"("code");

-- CreateIndex
CREATE INDEX "Institution_kind_idx" ON "Institution"("kind");

-- CreateIndex
CREATE INDEX "CompanyConnection_clientId_idx" ON "CompanyConnection"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyConnection_clientId_source_institutionId_key" ON "CompanyConnection"("clientId", "source", "institutionId");

-- CreateIndex
CREATE INDEX "AssessmentFact_clientId_idx" ON "AssessmentFact"("clientId");

-- CreateIndex
CREATE INDEX "AssessmentFact_source_idx" ON "AssessmentFact"("source");

-- CreateIndex
CREATE INDEX "AssessmentFact_factType_idx" ON "AssessmentFact"("factType");

-- CreateIndex
CREATE INDEX "Assessment_clientId_idx" ON "Assessment"("clientId");

-- CreateIndex
CREATE INDEX "Assessment_createdAt_idx" ON "Assessment"("createdAt");

-- CreateIndex
CREATE INDEX "AssessmentFinding_assessmentId_idx" ON "AssessmentFinding"("assessmentId");

-- CreateIndex
CREATE INDEX "PremiumInvoice_clientId_idx" ON "PremiumInvoice"("clientId");

-- CreateIndex
CREATE INDEX "PremiumInvoice_status_idx" ON "PremiumInvoice"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PremiumInvoice_policyId_periodStart_key" ON "PremiumInvoice"("policyId", "periodStart");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "PortfolioSnapshot_clientId_capturedAt_idx" ON "PortfolioSnapshot"("clientId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_idNumber_key" ON "User"("idNumber");


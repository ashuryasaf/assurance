import "dotenv/config";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { INSTITUTION_CATALOG } from "../src/lib/institutions/catalog";
import { isValidIsraeliId, normaliseIsraeliId } from "../src/lib/identity/israeli-id";
import { bootstrapRoleAccounts } from "../src/lib/auth/bootstrap-users";
import { hashPassword, passwordPolicyError } from "../src/lib/auth/password";

const DEMO_EMAILS = [
  "admin@assurance.co.il",
  "agent@assurance.co.il",
  "sub@assurance.co.il",
  "demo@assurance.co.il",
  "agency@assurance.co.il",
];

const DEMO_IDS = {
  users: ["1", "2", "3", "4", "5"],
  agencies: ["ag1", "ag2", "ag3"],
  policies: ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"],
  documents: ["d1", "d2", "d3", "d4", "d5"],
  reports: ["r1", "r2", "r3", "r4", "r5"],
  regulatory: ["reg1", "reg2", "reg3"],
  affiliates: ["af1", "af2", "af3"],
  banks: ["bc1", "bc2", "bc3"],
  portfolio: "inv1",
  investments: ["i1", "i2", "i3", "i4", "i5"],
  recordings: ["rec1", "rec2"],
  products: ["mp1", "mp2", "mp3", "mp4", "mp5"],
  activity: ["act1", "act2", "act3", "act4", "act5", "act6", "act7"],
  leads: ["111222333", "987654321", "555555555"],
};

function resolveSqliteUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url && url.startsWith("file:")) {
    const rest = url.slice("file:".length);
    if (rest.startsWith("/") || rest.startsWith("./") || rest.startsWith("../")) {
      const abs = path.resolve(process.cwd(), rest.replace(/^\.\//, ""));
      return `file:${abs}`;
    }
    return url;
  }
  return `file:${path.resolve(process.cwd(), "data/app.db")}`;
}

const adapter = new PrismaBetterSqlite3({ url: resolveSqliteUrl() });
const prisma = new PrismaClient({ adapter });

async function purgeDemoData() {
  // Only leftover mock rows from the original seed (ids 1-5). Recreated
  // operational accounts use the same emails with cuid ids and must survive.
  const demoUsers = await prisma.user.findMany({
    where: {
      id: { in: DEMO_IDS.users },
      email: { in: DEMO_EMAILS },
    },
    select: { id: true },
  });
  const demoUserIds = demoUsers.map((u) => u.id);
  if (demoUserIds.length === 0 && (await prisma.marketplaceProduct.count({ where: { id: { in: DEMO_IDS.products } } })) === 0) {
    return;
  }

  console.log(`[seed] Purging ${demoUserIds.length} demo users and related mock records ...`);
  const survivor = await prisma.user.findFirst({
    where: { id: { notIn: demoUserIds }, role: { in: ["super_admin", "admin", "agency_owner", "agent"] } },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    if (survivor) {
      await tx.payment.updateMany({
        where: { recordedById: { in: demoUserIds }, invoice: { clientId: { notIn: demoUserIds } } },
        data: { recordedById: survivor.id },
      });
      await tx.policy.updateMany({
        where: { agentId: { in: demoUserIds }, clientId: { notIn: demoUserIds } },
        data: { agentId: survivor.id },
      });
      await tx.document.updateMany({
        where: { uploadedById: { in: demoUserIds }, clientId: { notIn: demoUserIds } },
        data: { uploadedById: survivor.id },
      });
      await tx.report.updateMany({
        where: { generatedById: { in: demoUserIds } },
        data: { generatedById: survivor.id },
      });
    }

    await tx.payment.deleteMany({ where: { invoice: { clientId: { in: demoUserIds } } } });
    await tx.premiumInvoice.deleteMany({ where: { clientId: { in: demoUserIds } } });
    await tx.assessmentFinding.deleteMany({
      where: { assessment: { clientId: { in: demoUserIds } } },
    });
    await tx.assessment.deleteMany({ where: { clientId: { in: demoUserIds } } });
    const leftoverAssessments = await tx.assessment.findMany({
      where: { createdById: { in: demoUserIds } },
      select: { id: true, clientId: true },
    });
    for (const assessment of leftoverAssessments) {
      const keeper = survivor?.id ?? (demoUserIds.includes(assessment.clientId) ? null : assessment.clientId);
      if (keeper) {
        await tx.assessment.update({ where: { id: assessment.id }, data: { createdById: keeper } });
      } else {
        await tx.assessment.delete({ where: { id: assessment.id } });
      }
    }
    await tx.assessmentFact.deleteMany({ where: { clientId: { in: demoUserIds } } });
    await tx.companyConnection.deleteMany({ where: { clientId: { in: demoUserIds } } });
    await tx.portfolioSnapshot.deleteMany({ where: { clientId: { in: demoUserIds } } });
    await tx.document.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.documents } }, { clientId: { in: demoUserIds } }] },
    });
    await tx.policy.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.policies } }, { clientId: { in: demoUserIds } }] },
    });
    await tx.report.deleteMany({ where: { id: { in: DEMO_IDS.reports } } });
    await tx.regulatoryReport.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.regulatory } }, { clientId: { in: demoUserIds } }] },
    });
    await tx.affiliate.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.affiliates } }, { agentId: { in: demoUserIds } }] },
    });
    await tx.bankConnection.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.banks } }, { userId: { in: demoUserIds } }] },
    });
    await tx.investment.deleteMany({ where: { id: { in: DEMO_IDS.investments } } });
    await tx.investmentPortfolio.deleteMany({
      where: { OR: [{ id: DEMO_IDS.portfolio }, { clientId: { in: demoUserIds } }] },
    });
    await tx.recording.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.recordings } }, { createdById: { in: demoUserIds } }] },
    });
    await tx.aIMessage.deleteMany({ where: { conversation: { userId: { in: demoUserIds } } } });
    await tx.aIConversation.deleteMany({ where: { userId: { in: demoUserIds } } });
    await tx.activityLog.deleteMany({
      where: { OR: [{ id: { in: DEMO_IDS.activity } }, { userId: { in: demoUserIds } }] },
    });
    await tx.inviteToken.deleteMany({ where: { issuedById: { in: demoUserIds } } });
    await tx.leadAppointment.deleteMany({ where: { createdById: { in: demoUserIds } } });
    const demoLeads = await tx.lead.findMany({
      where: { idNumber: { in: DEMO_IDS.leads } },
      select: { id: true },
    });
    await tx.leadImportRow.updateMany({
      where: { leadId: { in: demoLeads.map((lead) => lead.id) } },
      data: { leadId: null },
    });
    await tx.lead.deleteMany({ where: { idNumber: { in: DEMO_IDS.leads } } });
    await tx.marketplaceProduct.deleteMany({ where: { id: { in: DEMO_IDS.products } } });
    await tx.user.updateMany({
      where: { parentAgentId: { in: demoUserIds } },
      data: { parentAgentId: null },
    });
    await tx.user.updateMany({
      where: { agencyId: { in: DEMO_IDS.agencies } },
      data: { agencyId: null },
    });
    if (survivor) {
      await tx.agency.updateMany({
        where: { ownerId: { in: demoUserIds }, id: { notIn: DEMO_IDS.agencies } },
        data: { ownerId: survivor.id },
      });
    }
    await tx.agency.deleteMany({ where: { id: { in: DEMO_IDS.agencies } } });

    const deletable: string[] = [];
    for (const id of demoUserIds) {
      const [policies, documents, payments, reports, agencies, assessments] = await Promise.all([
        tx.policy.count({ where: { agentId: id } }),
        tx.document.count({ where: { uploadedById: id } }),
        tx.payment.count({ where: { recordedById: id } }),
        tx.report.count({ where: { generatedById: id } }),
        tx.agency.count({ where: { ownerId: id } }),
        tx.assessment.count({ where: { createdById: id } }),
      ]);
      if (policies + documents + payments + reports + agencies + assessments === 0) deletable.push(id);
    }
    if (deletable.length) {
      await tx.user.deleteMany({ where: { id: { in: deletable } } });
    }
  });
}

async function normaliseStoredIsraeliIds() {
  const users = await prisma.user.findMany({ select: { id: true, idNumber: true } });
  const seen = new Set<string>();
  for (const user of users) {
    const normalised = normaliseIsraeliId(user.idNumber);
    if (!normalised || !isValidIsraeliId(normalised) || normalised === user.idNumber) continue;
    if (seen.has(normalised)) continue;
    const taken = users.find((other) => other.id !== user.id && (other.idNumber === normalised || normaliseIsraeliId(other.idNumber) === normalised));
    if (taken) continue;
    await prisma.user.update({ where: { id: user.id }, data: { idNumber: normalised } });
    seen.add(normalised);
  }
}

async function upsertCatalog() {
  for (const inst of INSTITUTION_CATALOG) {
    await prisma.institution.upsert({
      where: { code: inst.code },
      create: {
        code: inst.code,
        nameHe: inst.nameHe,
        nameEn: inst.nameEn,
        kind: inst.kind,
        aliases: JSON.stringify(inst.aliases),
        mislakaCode: inst.mislakaCode ?? null,
        isActive: true,
      },
      update: {
        nameHe: inst.nameHe,
        nameEn: inst.nameEn,
        kind: inst.kind,
        aliases: JSON.stringify(inst.aliases),
        mislakaCode: inst.mislakaCode ?? null,
        isActive: true,
      },
    });
  }
}

async function bootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) return;
  const policyError = passwordPolicyError(password);
  if (policyError) {
    console.warn(`[seed] BOOTSTRAP_ADMIN_PASSWORD rejected: ${policyError}`);
    return;
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return;
  const passwordHash = await hashPassword(password);
  await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName: process.env.BOOTSTRAP_ADMIN_FIRST_NAME || "Admin",
      lastName: process.env.BOOTSTRAP_ADMIN_LAST_NAME || "Assurance",
      phone: process.env.BOOTSTRAP_ADMIN_PHONE || "",
      idNumber: process.env.BOOTSTRAP_ADMIN_ID || `bootstrap-${Date.now()}`,
      role: "super_admin",
      permissions: JSON.stringify(["all"]),
      isActive: true,
      mustChangePassword: true,
    },
  });
  console.log(`[seed] Bootstrapped admin ${email}`);
}

async function main() {
  await purgeDemoData();
  await normaliseStoredIsraeliIds();
  await upsertCatalog();
  await bootstrapRoleAccounts(prisma);
  await bootstrapAdmin();
  const users = await prisma.user.count();
  if (users === 0) {
    console.log("[seed] Catalog ready. Create the first admin with `npm run admin:create-admin`.");
  } else {
    console.log(`[seed] Catalog ready. Users on file: ${users}.`);
  }
}

main()
  .catch((err) => {
    console.warn("[seed] skipping seed (non-fatal):", err?.message ?? err);
    process.exitCode = 0;
  })
  .finally(async () => {
    try {
      await prisma.$disconnect();
    } catch {
      // ignore
    }
  });

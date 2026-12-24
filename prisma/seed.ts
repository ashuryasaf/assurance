import "dotenv/config";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { INSTITUTION_CATALOG } from "../src/lib/institutions/catalog";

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
  const demoUsers = await prisma.user.findMany({
    where: {
      OR: [{ email: { in: DEMO_EMAILS } }, { id: { in: DEMO_IDS.users } }],
    },
    select: { id: true },
  });
  const demoUserIds = demoUsers.map((u) => u.id);
  if (demoUserIds.length === 0 && (await prisma.marketplaceProduct.count({ where: { id: { in: DEMO_IDS.products } } })) === 0) {
    return;
  }

  console.log(`[seed] Purging ${demoUserIds.length} demo users and related mock records ...`);

  await prisma.payment.deleteMany({ where: { recordedById: { in: demoUserIds } } });
  await prisma.premiumInvoice.deleteMany({ where: { clientId: { in: demoUserIds } } });
  await prisma.assessmentFinding.deleteMany({
    where: { assessment: { OR: [{ clientId: { in: demoUserIds } }, { createdById: { in: demoUserIds } }] } },
  });
  await prisma.assessment.deleteMany({
    where: { OR: [{ clientId: { in: demoUserIds } }, { createdById: { in: demoUserIds } }] },
  });
  await prisma.assessmentFact.deleteMany({ where: { clientId: { in: demoUserIds } } });
  await prisma.companyConnection.deleteMany({ where: { clientId: { in: demoUserIds } } });
  await prisma.portfolioSnapshot.deleteMany({ where: { clientId: { in: demoUserIds } } });
  await prisma.document.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.documents } }, { clientId: { in: demoUserIds } }] },
  });
  await prisma.policy.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.policies } }, { clientId: { in: demoUserIds } }] },
  });
  await prisma.report.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.reports } }, { generatedById: { in: demoUserIds } }] },
  });
  await prisma.regulatoryReport.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.regulatory } }, { clientId: { in: demoUserIds } }] },
  });
  await prisma.affiliate.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.affiliates } }, { agentId: { in: demoUserIds } }] },
  });
  await prisma.bankConnection.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.banks } }, { userId: { in: demoUserIds } }] },
  });
  await prisma.investment.deleteMany({ where: { id: { in: DEMO_IDS.investments } } });
  await prisma.investmentPortfolio.deleteMany({
    where: { OR: [{ id: DEMO_IDS.portfolio }, { clientId: { in: demoUserIds } }] },
  });
  await prisma.recording.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.recordings } }, { createdById: { in: demoUserIds } }] },
  });
  await prisma.aIMessage.deleteMany({ where: { conversation: { userId: { in: demoUserIds } } } });
  await prisma.aIConversation.deleteMany({ where: { userId: { in: demoUserIds } } });
  await prisma.activityLog.deleteMany({
    where: { OR: [{ id: { in: DEMO_IDS.activity } }, { userId: { in: demoUserIds } }] },
  });
  await prisma.inviteToken.deleteMany({ where: { issuedById: { in: demoUserIds } } });
  await prisma.leadAppointment.deleteMany({ where: { createdById: { in: demoUserIds } } });
  await prisma.lead.deleteMany({ where: { idNumber: { in: DEMO_IDS.leads } } });
  await prisma.marketplaceProduct.deleteMany({ where: { id: { in: DEMO_IDS.products } } });
  await prisma.user.updateMany({
    where: { parentAgentId: { in: demoUserIds } },
    data: { parentAgentId: null },
  });
  await prisma.user.updateMany({
    where: { agencyId: { in: DEMO_IDS.agencies } },
    data: { agencyId: null },
  });
  await prisma.agency.deleteMany({ where: { id: { in: DEMO_IDS.agencies } } });
  await prisma.user.deleteMany({ where: { id: { in: demoUserIds } } });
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
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return;
  const passwordHash = await bcrypt.hash(password, 10);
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
    },
  });
  console.log(`[seed] Bootstrapped admin ${email}`);
}

async function main() {
  await purgeDemoData();
  await upsertCatalog();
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

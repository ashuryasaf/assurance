import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "../../generated/prisma/client";
import { generateStrongPassword, hashPassword, passwordPolicyError } from "./password";
import { isValidIsraeliId } from "../identity/israeli-id";

type BootstrapPrisma = Pick<PrismaClient, "user" | "agency">;

export type BootstrapAccount = {
  email: string;
  role: "super_admin" | "admin" | "agency_owner" | "agent" | "sub_agent" | "client";
  firstName: string;
  lastName: string;
  phone: string;
  idNumber: string;
  envPassword: string;
  licenseNumber?: string;
};

export const BOOTSTRAP_ACCOUNTS: BootstrapAccount[] = [
  {
    email: "admin@assurance.co.il",
    role: "super_admin",
    firstName: "אבי",
    lastName: "כהן",
    phone: "052-1234567",
    idNumber: "123456782",
    envPassword: "BOOTSTRAP_ADMIN_PASSWORD",
    licenseNumber: "INS-001",
  },
  {
    email: "ops@assurance.co.il",
    role: "admin",
    firstName: "נועה",
    lastName: "ברק",
    phone: "052-2223344",
    idNumber: "234567899",
    envPassword: "BOOTSTRAP_OPS_PASSWORD",
  },
  {
    email: "agency@assurance.co.il",
    role: "agency_owner",
    firstName: "רחל",
    lastName: "גולד",
    phone: "058-7778888",
    idNumber: "777888991",
    envPassword: "BOOTSTRAP_AGENCY_PASSWORD",
    licenseNumber: "INS-002",
  },
  {
    email: "agent@assurance.co.il",
    role: "agent",
    firstName: "שרה",
    lastName: "לוי",
    phone: "050-9876543",
    idNumber: "987654324",
    envPassword: "BOOTSTRAP_AGENT_PASSWORD",
    licenseNumber: "INS-045",
  },
  {
    email: "sub@assurance.co.il",
    role: "sub_agent",
    firstName: "דוד",
    lastName: "מזרחי",
    phone: "053-5555555",
    idNumber: "555555556",
    envPassword: "BOOTSTRAP_SUB_PASSWORD",
  },
  {
    email: "demo@assurance.co.il",
    role: "client",
    firstName: "ישראל",
    lastName: "ישראלי",
    phone: "054-1112222",
    idNumber: "111222337",
    envPassword: "BOOTSTRAP_CLIENT_PASSWORD",
  },
];

const ROLE_PERMISSIONS: Record<BootstrapAccount["role"], string[]> = {
  super_admin: ["all"],
  admin: ["all"],
  agency_owner: ["manage_agency", "manage_agents", "manage_clients", "view_reports"],
  agent: ["manage_clients", "view_reports", "manage_policies"],
  sub_agent: ["view_clients", "view_policies"],
  client: ["view_own"],
};

const AGENCY_ID = "assurance-hq";

function credentialsPath(): string {
  const root = process.env.DATA_DIR || path.resolve(process.cwd(), "data");
  return path.join(root, "bootstrap-credentials.json");
}

function resolvePassword(account: BootstrapAccount): { password: string; generated: boolean } {
  const fromEnv = process.env[account.envPassword];
  if (fromEnv) {
    const error = passwordPolicyError(fromEnv);
    if (!error) return { password: fromEnv, generated: false };
    console.warn(`[seed] ${account.envPassword} rejected (${error}); generating a unique password instead`);
  }
  return { password: generateStrongPassword(), generated: true };
}

export async function bootstrapRoleAccounts(prisma: BootstrapPrisma): Promise<{ created: string[]; credentialsFile: string | null }> {
  for (const account of BOOTSTRAP_ACCOUNTS) {
    if (!isValidIsraeliId(account.idNumber)) {
      throw new Error(`Bootstrap Israeli ID is invalid for ${account.email}`);
    }
  }

  const created: Array<{ email: string; role: string; password: string; generated: boolean }> = [];

  const ownerAccount = BOOTSTRAP_ACCOUNTS.find((account) => account.role === "agency_owner")!;
  let owner = await prisma.user.findUnique({ where: { email: ownerAccount.email } });

  for (const account of BOOTSTRAP_ACCOUNTS) {
    const existing = await prisma.user.findUnique({ where: { email: account.email } });
    if (existing) {
      if (account.role === "agency_owner") owner = existing;
      continue;
    }
    const idTaken = await prisma.user.findUnique({ where: { idNumber: account.idNumber } });
    if (idTaken) {
      console.warn(`[seed] Skipping ${account.email}: Israeli ID ${account.idNumber} is already registered`);
      continue;
    }
    const { password, generated } = resolvePassword(account);
    const user = await prisma.user.create({
      data: {
        email: account.email,
        passwordHash: await hashPassword(password),
        firstName: account.firstName,
        lastName: account.lastName,
        phone: account.phone,
        idNumber: account.idNumber,
        role: account.role,
        permissions: JSON.stringify(ROLE_PERMISSIONS[account.role]),
        licenseNumber: account.licenseNumber ?? null,
        isActive: true,
        mustChangePassword: true,
      },
    });
    if (account.role === "agency_owner") owner = user;
    created.push({ email: account.email, role: account.role, password, generated });
    console.log(`[seed] Created ${account.role} ${account.email}`);
  }

  if (owner) {
    const agency = await prisma.agency.findUnique({ where: { id: AGENCY_ID } });
    if (!agency) {
      await prisma.agency.create({
        data: {
          id: AGENCY_ID,
          name: "אשורנס - סוכנות ראשית",
          licenseNumber: "AGN-HQ-001",
          ownerId: owner.id,
          address: "רח' הרצל 50, תל אביב",
          phone: "03-1234567",
          email: "service@assurance.co.il",
          isActive: true,
          regulatoryStatus: "active",
        },
      });
    }
    const staffEmails = BOOTSTRAP_ACCOUNTS.filter((account) => account.role !== "client" && account.role !== "super_admin" && account.role !== "admin").map((account) => account.email);
    await prisma.user.updateMany({
      where: { email: { in: staffEmails }, agencyId: null },
      data: { agencyId: AGENCY_ID },
    });
    const agent = await prisma.user.findUnique({ where: { email: "agent@assurance.co.il" } });
    if (agent) {
      await prisma.user.updateMany({
        where: { email: "sub@assurance.co.il", parentAgentId: null },
        data: { parentAgentId: agent.id, agencyId: AGENCY_ID },
      });
    }
    const client = await prisma.user.findUnique({ where: { email: "demo@assurance.co.il" } });
    if (client && agent) {
      await prisma.user.update({
        where: { id: client.id },
        data: { agencyId: AGENCY_ID, parentAgentId: agent.id },
      });
    }
  }

  let credentialsFile: string | null = null;
  const generated = created.filter((row) => row.generated);
  if (generated.length > 0) {
    const target = credentialsPath();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const existing = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target, "utf8")) as { accounts?: unknown } : {};
    const previous = Array.isArray(existing.accounts) ? existing.accounts : [];
    fs.writeFileSync(
      target,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          note: "Unique bootstrap passwords. Sign in, then change each password. Do not commit this file.",
          accounts: [...previous, ...generated.map(({ email, role, password }) => ({ email, role, password }))],
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    fs.chmodSync(target, 0o600);
    credentialsFile = target;
    console.log(`[seed] Wrote unique bootstrap credentials to ${target}`);
  }

  return { created: created.map((row) => row.email), credentialsFile };
}

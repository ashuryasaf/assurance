/**
 * Copy a SQLite Assurance database into PostgreSQL without changing IDs,
 * password hashes, or integrity hashes.
 *
 * Usage:
 *   SQLITE_PATH=./data/app.db DATABASE_URL=postgresql://... tsx scripts/sqlite-to-postgres.ts
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { Client } from "pg";

const SQLITE_PATH = process.env.SQLITE_PATH || path.resolve(process.cwd(), "data/app.db");
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL || !/^postgres(ql)?:\/\//i.test(DATABASE_URL)) {
  throw new Error("DATABASE_URL must be a PostgreSQL URL");
}
if (!fs.existsSync(SQLITE_PATH)) {
  throw new Error(`SQLite file not found: ${SQLITE_PATH}`);
}

const TABLE_ORDER = [
  "Institution",
  "User",
  "Agency",
  "InviteToken",
  "Policy",
  "Document",
  "Report",
  "RegulatoryReport",
  "Affiliate",
  "BankConnection",
  "InvestmentPortfolio",
  "Investment",
  "Recording",
  "AIConversation",
  "AIMessage",
  "MarketplaceProduct",
  "ActivityLog",
  "Lead",
  "LeadPolicy",
  "LeadCommunication",
  "LeadAppointment",
  "CustomerImport",
  "LeadImportRow",
  "RealEstateLead",
  "CompanyConnection",
  "AssessmentFact",
  "Assessment",
  "AssessmentFinding",
  "PremiumInvoice",
  "Payment",
  "PortfolioSnapshot",
] as const;

const BOOLEAN_COLUMNS = new Set([
  "isActive",
  "mustChangePassword",
]);

const DEFERRED_COLUMNS: Record<string, string[]> = {
  User: ["agencyId", "parentAgentId"],
  Agency: ["parentAgencyId"],
};

async function main() {
  const sqlite = new Database(SQLITE_PATH, { readonly: true, fileMustExist: true });
  sqlite.pragma("foreign_keys = ON");
  const integrity = sqlite.pragma("integrity_check") as Array<{ integrity_check: string }>;
  if (!integrity.every((row) => row.integrity_check === "ok")) {
    throw new Error(`SQLite integrity_check failed: ${JSON.stringify(integrity)}`);
  }

  const pg = new Client({ connectionString: DATABASE_URL });
  await pg.connect();

  try {
    await pg.query("BEGIN");
    await pg.query("SET CONSTRAINTS ALL DEFERRED");

    const existing = await pg.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM "User"');
    if (Number(existing.rows[0]?.count || 0) > 0 && process.env.FORCE_MIGRATE !== "1") {
      throw new Error("PostgreSQL already has users. Set FORCE_MIGRATE=1 to replace migrated tables.");
    }
    if (process.env.FORCE_MIGRATE === "1") {
      for (const table of [...TABLE_ORDER].reverse()) {
        await pg.query(`TRUNCATE TABLE "${table}" CASCADE`);
      }
    }

    const deferredUpdates: Array<{ table: string; id: string; values: Record<string, unknown> }> = [];

    for (const table of TABLE_ORDER) {
      const exists = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
      if (!exists) {
        console.log(`[migrate] skip missing SQLite table ${table}`);
        continue;
      }
      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all() as Array<Record<string, unknown>>;
      const pgCols = await pg.query<{ column_name: string; data_type: string }>(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`,
        [table],
      );
      const colTypes = new Map(pgCols.rows.map((c) => [c.column_name, c.data_type]));
      if (colTypes.size === 0) throw new Error(`PostgreSQL table ${table} is missing. Run prisma migrate deploy first.`);

      let inserted = 0;
      for (const row of rows) {
        const deferred = DEFERRED_COLUMNS[table] ?? [];
        const values: Record<string, unknown> = {};
        const later: Record<string, unknown> = {};
        for (const [key, raw] of Object.entries(row)) {
          if (!colTypes.has(key)) continue;
          const converted = convertValue(raw, colTypes.get(key)!, key);
          if (deferred.includes(key) && converted != null) {
            later[key] = converted;
            values[key] = null;
          } else {
            values[key] = converted;
          }
        }
        for (const col of colTypes.keys()) {
          if (!(col in values)) {
            values[col] = defaultForMissing(table, col, row);
          }
        }
        const columns = Object.keys(values);
        const params = columns.map((_, i) => `$${i + 1}`);
        await pg.query(
          `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(",")}) VALUES (${params.join(",")})`,
          columns.map((c) => values[c]),
        );
        inserted++;
        if (Object.keys(later).length > 0) {
          deferredUpdates.push({ table, id: String(row.id), values: later });
        }
      }
      console.log(`[migrate] ${table}: ${inserted}`);
    }

    for (const update of deferredUpdates) {
      const columns = Object.keys(update.values);
      const sets = columns.map((c, i) => `"${c}"=$${i + 1}`);
      await pg.query(
        `UPDATE "${update.table}" SET ${sets.join(",")} WHERE id=$${columns.length + 1}`,
        [...columns.map((c) => update.values[c]), update.id],
      );
    }

    for (const table of TABLE_ORDER) {
      const sqliteCount = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
        ? (sqlite.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }).c
        : 0;
      const pgCount = Number((await pg.query(`SELECT COUNT(*)::text AS c FROM "${table}"`)).rows[0].c);
      if (sqliteCount !== pgCount) {
        throw new Error(`Count mismatch for ${table}: sqlite=${sqliteCount} postgres=${pgCount}`);
      }
    }

    const hashChecks = [
      ['SELECT id, "passwordHash" FROM "User" ORDER BY id', "User.passwordHash"],
      ['SELECT id, sha256 FROM "Document" WHERE sha256 IS NOT NULL ORDER BY id', "Document.sha256"],
      ['SELECT id, "integritySha256" FROM "Assessment" ORDER BY id', "Assessment.integritySha256"],
    ] as const;
    for (const [sql, label] of hashChecks) {
      const sqliteRows = sqlite.prepare(sql.replace(/"/g, "")).all() as Array<Record<string, unknown>>;
      const pgRows = (await pg.query(sql)).rows as Array<Record<string, unknown>>;
      if (JSON.stringify(sqliteRows) !== JSON.stringify(pgRows.map(normalizePgRow))) {
        // Compare field-by-field to avoid key-order issues.
        if (sqliteRows.length !== pgRows.length) throw new Error(`${label} row count mismatch`);
        for (let i = 0; i < sqliteRows.length; i++) {
          const a = sqliteRows[i];
          const b = pgRows[i];
          for (const key of Object.keys(a)) {
            if (String(a[key] ?? "") !== String(b[key] ?? "")) {
              throw new Error(`${label} mismatch for ${a.id}`);
            }
          }
        }
      }
    }

    await pg.query("COMMIT");
    console.log("[migrate] SQLite → PostgreSQL copy completed with matching counts and hashes.");
  } catch (err) {
    await pg.query("ROLLBACK");
    throw err;
  } finally {
    sqlite.close();
    await pg.end();
  }
}

function convertValue(raw: unknown, dataType: string, column: string): unknown {
  if (raw === null || raw === undefined) return null;
  if (dataType === "boolean" || BOOLEAN_COLUMNS.has(column)) {
    return raw === true || raw === 1 || raw === "1";
  }
  if (dataType.startsWith("timestamp") || dataType === "date") {
    if (raw instanceof Date) return raw.toISOString();
    if (typeof raw === "number") return new Date(raw).toISOString();
    const text = String(raw);
    const parsed = new Date(text.includes("T") || text.includes(" ") ? text : `${text}Z`);
    if (Number.isNaN(parsed.getTime())) return text;
    return parsed.toISOString();
  }
  if (dataType === "integer" || dataType === "bigint") return Number(raw);
  if (dataType === "double precision" || dataType === "real" || dataType === "numeric") return Number(raw);
  return raw;
}

function defaultForMissing(table: string, column: string, row: Record<string, unknown>): unknown {
  if (table === "Recording" && column === "mimeType") {
    return row.type === "video" ? "video/webm" : "audio/webm";
  }
  if (table === "CustomerImport" && column === "status") return "completed";
  if (table === "CustomerImport" && column === "processedCount") return 0;
  return null;
}

function normalizePgRow(row: Record<string, unknown>): Record<string, unknown> {
  return row;
}

main().catch((err) => {
  console.error("[migrate]", err);
  process.exit(1);
});

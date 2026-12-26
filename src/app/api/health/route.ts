import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSessionSecretSource } from "@/lib/session";
import { uploadsHealth } from "@/lib/storage";

// Liveness / readiness endpoint.
//
// Status semantics (Railway's healthcheck reads HTTP status):
//   200 ok        — process is up AND the database is reachable.
//   503 degraded  — the database is unreachable.
export async function GET() {
  let dbOk = false;
  let userCount: number | null = null;
  let leadCount: number | null = null;
  let documentCount: number | null = null;
  let dbError: string | undefined;
  try {
    userCount = await prisma.user.count();
    leadCount = await prisma.lead.count();
    documentCount = await prisma.document.count();
    dbOk = true;
  } catch (err) {
    dbError = (err as Error).message;
  }

  const uploads = await uploadsHealth();
  const sessionSource = getSessionSecretSource();
  const sessionEnvSet = !!process.env.SESSION_SECRET;
  const databaseUrl = process.env.DATABASE_URL || "";
  const databaseUrlSet = !!databaseUrl;
  const databaseProvider = /^postgres(ql)?:\/\//i.test(databaseUrl) ? "postgresql" : databaseUrl ? "unsupported" : "unset";

  const warnings: string[] = [];
  if (!sessionEnvSet) {
    warnings.push(
      "SESSION_SECRET is not set. A persisted secret in the data volume is being used. Set SESSION_SECRET in the environment for production.",
    );
  }
  if (sessionSource === "ephemeral") {
    warnings.push(
      "Session secret is process-ephemeral; sessions will be invalidated on every restart. Mount a persistent volume on /app/data or set SESSION_SECRET.",
    );
  }
  if (dbOk && userCount === 0) {
    warnings.push(
      "Database is reachable but has no users. Re-run the seed or create the first admin via `npm run admin:create-admin -- <email> <password>`.",
    );
  }
  if (!dbOk) {
    warnings.push(
      `Database is unreachable: ${dbError ?? "unknown error"}. Check DATABASE_URL and the Railway Postgres service.`,
    );
  }
  if (databaseProvider !== "postgresql") {
    warnings.push("DATABASE_URL is not a PostgreSQL connection string.");
  }
  if (!uploads.writable) {
    warnings.push(`Upload storage is not writable: ${uploads.error ?? "unknown error"}. Mount /app/data.`);
  }

  const ready = dbOk && uploads.writable && databaseProvider === "postgresql";
  const body = {
    status: ready ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    service: "assurance",
    version: process.env.npm_package_version || "0.1.0",
    environment: process.env.NODE_ENV || "development",
    uptime: process.uptime(),
    setup: {
      databaseConnected: dbOk,
      databaseError: dbError,
      databaseUrlSet,
      databaseProvider,
      userCount,
      leadCount,
      documentCount,
      uploadsWritable: uploads.writable,
      uploadFileCount: uploads.fileCount,
      uploadBytes: uploads.bytes,
      sessionSecretSource: sessionSource,
      sessionSecretEnvSet: sessionEnvSet,
    },
    warnings,
  };

  return NextResponse.json(body, { status: ready ? 200 : 503 });
}

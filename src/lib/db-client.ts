import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

export function resolveDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is not set. Point it at the Railway Postgres connection string.");
  }
  if (url.startsWith("file:")) {
    throw new Error("DATABASE_URL must be a PostgreSQL URL. SQLite file URLs are no longer supported.");
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://");
  }
  return url;
}

export function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: resolveDatabaseUrl(),
    max: Number(process.env.PG_POOL_MAX || 10),
  });
  return new PrismaClient({ adapter });
}

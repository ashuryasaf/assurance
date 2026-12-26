import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/dal";
import { handleError, ok, err } from "@/lib/api";
import { parseCustomerFile, type ParsedRow } from "@/lib/crm/parse";
import { canModifyLead } from "@/lib/scope";
import { CUSTOMER_TYPES, customerTypeFromSource } from "@/lib/crm/workflow";
import { canAccessCustomerType } from "@/lib/crm/access";
import { safeJSON } from "@/lib/json";
import { assertCompleteUpload, assertTabularUpload } from "@/lib/uploads/inspect";

export const maxDuration = 300;

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_ROWS = 5000;

export async function GET() {
  try {
    const me = await requireRole("agent");
    let filter: Record<string, unknown> = {};
    if (me.role !== "super_admin" && me.role !== "admin") {
      if (me.role === "agency_owner" && me.agencyId) {
        const agencyUsers = await prisma.user.findMany({
          where: { agencyId: me.agencyId },
          select: { id: true },
        });
        filter = { uploadedById: { in: agencyUsers.map((u) => u.id) } };
      } else {
        filter = { uploadedById: me.id };
      }
    }

    const imports = await prisma.customerImport.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const reconciled = await Promise.all(imports.map((job) => reconcileImport(job)));
    return ok({
      imports: reconciled.map((i) => ({
        id: i.id,
        fileName: i.fileName,
        status: i.status,
        rowCount: i.rowCount,
        processedCount: i.processedCount,
        createdCount: i.createdCount,
        updatedCount: i.updatedCount,
        errorCount: i.errorCount,
        uploadedById: i.uploadedById,
        createdAt: i.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  let jobId: string | null = null;
  let createdCount = 0;
  let updatedCount = 0;
  let errorCount = 0;
  let processedCount = 0;
  try {
    const me = await requireRole("agent");
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_SIZE + 64 * 1024) {
      return err(413, "File too large (max 10 MB)");
    }
    const form = await req.formData();
    const file = form.get("file");
    const requestedCustomerTypeValue = form.get("customerType");
    const requestedCustomerType = typeof requestedCustomerTypeValue === "string" && requestedCustomerTypeValue.length > 0
      ? requestedCustomerTypeValue
      : undefined;
    if (requestedCustomerType && !(CUSTOMER_TYPES as readonly string[]).includes(requestedCustomerType)) {
      return err(400, "Invalid CRM data allocation");
    }
    if (requestedCustomerType && !canAccessCustomerType(me, requestedCustomerType)) {
      return err(403, "Agent is not allowed to import this CRM data type");
    }
    if (!(file instanceof File)) return err(400, "Missing 'file' field");
    if (file.size === 0) return err(400, "File is empty");
    if (file.size > MAX_SIZE) return err(413, "File too large (max 10 MB)");

    const buffer = Buffer.from(await file.arrayBuffer());
    try {
      assertCompleteUpload(file.size, buffer);
      assertTabularUpload(file.name || "upload.csv", buffer);
    } catch (inspectErr) {
      return err(400, (inspectErr as Error).message);
    }

    let parsed: ParsedRow[];
    try {
      parsed = await parseCustomerFile(buffer, file.name || "upload");
    } catch (parseErr) {
      return err(400, `Could not parse file: ${(parseErr as Error).message}`);
    }
    if (parsed.length === 0) return err(400, "No rows found in the uploaded file");
    if (parsed.length > MAX_ROWS) {
      return err(413, `Too many rows (got ${parsed.length}, max ${MAX_ROWS}). Split the file into smaller batches.`);
    }

    const job = await prisma.customerImport.create({
      data: {
        fileName: file.name || "upload",
        uploadedById: me.id,
        status: "running",
        rowCount: parsed.length,
      },
    });
    jobId = job.id;

    for (const row of parsed) {
      if (row.error || !row.lead) {
        errorCount++;
        processedCount++;
        await prisma.leadImportRow.create({
          data: {
            importId: job.id,
            rowIndex: row.rowIndex,
            status: "error",
            raw: JSON.stringify(row.raw),
            error: row.error ?? "Unknown error",
            idNumber: row.lead?.idNumber ?? null,
          },
        });
        continue;
      }

      const leadRow = row.lead;
      const idNumber = leadRow.idNumber;
      const source = leadRow.source ?? job.fileName;
      const inferredCustomerType = requestedCustomerType ?? leadRow.customerType ?? customerTypeFromSource(source);
      const importedStatus = leadRow.status === "scheduled" ? undefined : leadRow.status;
      const baseData = {
        firstName: leadRow.firstName,
        lastName: leadRow.lastName,
        email: leadRow.email,
        phone: leadRow.phone,
        altPhone: leadRow.altPhone,
        address: leadRow.address,
        city: leadRow.city,
        birthDate: leadRow.birthDate ? new Date(leadRow.birthDate) : null,
        gender: leadRow.gender,
        source,
        status: importedStatus,
        nextFollowUpAt: importedStatus === "lost" ? null : undefined,
        notes: leadRow.notes,
      };

      let result: { rowStatus: "created" | "updated" | "error" };
      try {
        result = await prisma.$transaction(async (tx) => {
          const existing = await tx.lead.findUnique({ where: { idNumber } });

          if (!canAccessCustomerType(me, inferredCustomerType)) {
            await tx.leadImportRow.create({
              data: {
                importId: job.id,
                rowIndex: row.rowIndex,
                status: "error",
                raw: JSON.stringify(row.raw),
                error: "Agent is not allowed to import this CRM data type",
                idNumber,
              },
            });
            return { rowStatus: "error" as const };
          }

          if (existing && !canModifyLead(me, existing)) {
            await tx.leadImportRow.create({
              data: {
                importId: job.id,
                rowIndex: row.rowIndex,
                status: "error",
                raw: JSON.stringify(row.raw),
                error: "Lead belongs to another tenant",
                idNumber,
              },
            });
            return { rowStatus: "error" as const };
          }

          let leadId: string;
          let rowStatus: "created" | "updated";

          if (existing) {
            const merged = { ...safeJSON<Record<string, unknown>>(existing.metadata, {}), ...row.metadata };
            const updated = await tx.lead.update({
              where: { id: existing.id },
              data: {
                ...stripUndefined(baseData),
                customerType: inferredCustomerType,
                metadata: JSON.stringify(merged),
                agentId: existing.agentId ?? me.id,
                agencyId: existing.agencyId ?? me.agencyId,
              },
            });
            leadId = updated.id;
            rowStatus = "updated";
          } else {
            const created = await tx.lead.create({
              data: {
                idNumber,
                ...stripUndefined(baseData),
                customerType: inferredCustomerType,
                status: importedStatus ?? "new",
                metadata: JSON.stringify(row.metadata ?? {}),
                agentId: me.id,
                agencyId: me.agencyId,
              },
            });
            leadId = created.id;
            rowStatus = "created";
          }

          if (importedStatus === "lost") {
            await tx.leadAppointment.updateMany({
              where: { leadId, status: "scheduled" },
              data: { status: "cancelled" },
            });
          }

          if (row.policy) {
            const policyNumber = row.policy.policyNumber ?? null;
            const existingPolicy = policyNumber
              ? await tx.leadPolicy.findFirst({ where: { leadId, policyNumber } })
              : null;
            const policyData = {
              leadId,
              policyNumber,
              type: row.policy.type,
              provider: row.policy.provider,
              status: row.policy.status,
              premium: row.policy.premium ?? null,
              startDate: row.policy.startDate ? new Date(row.policy.startDate) : null,
              endDate: row.policy.endDate ? new Date(row.policy.endDate) : null,
              raw: JSON.stringify(row.raw),
            };
            if (existingPolicy) {
              await tx.leadPolicy.update({ where: { id: existingPolicy.id }, data: policyData });
            } else {
              await tx.leadPolicy.create({ data: policyData });
            }
          }
          if (row.communication) {
            await tx.leadCommunication.create({
              data: {
                leadId,
                channel: row.communication.channel,
                direction: row.communication.direction ?? "outbound",
                outcome: row.communication.outcome,
                summary: row.communication.summary,
                occurredAt: row.communication.occurredAt ? new Date(row.communication.occurredAt) : new Date(),
              },
            });
          }
          if (row.appointment && importedStatus !== "lost") {
            const scheduledAt = new Date(row.appointment.scheduledAt);
            if (!Number.isNaN(scheduledAt.getTime())) {
              await tx.leadAppointment.create({
                data: {
                  leadId,
                  title: row.appointment.title,
                  scheduledAt,
                  status: row.appointment.status ?? "scheduled",
                  notes: row.appointment.notes,
                  createdById: me.id,
                },
              });
              await tx.lead.update({
                where: { id: leadId },
                data: {
                  nextFollowUpAt: scheduledAt,
                  ...(importedStatus === undefined && { status: "scheduled" }),
                },
              });
            }
          }

          await tx.leadImportRow.create({
            data: {
              importId: job.id,
              leadId,
              idNumber,
              rowIndex: row.rowIndex,
              status: rowStatus,
              raw: JSON.stringify(row.raw),
            },
          });

          return { rowStatus };
        });
      } catch (rowError) {
        errorCount++;
        processedCount++;
        await prisma.leadImportRow.create({
          data: {
            importId: job.id,
            rowIndex: row.rowIndex,
            status: "error",
            raw: JSON.stringify(row.raw),
            error: (rowError as Error).message ?? "Unexpected error",
            idNumber,
          },
        });
        continue;
      }

      processedCount++;
      if (result.rowStatus === "created") createdCount++;
      else if (result.rowStatus === "updated") updatedCount++;
      else errorCount++;

      if (processedCount % 100 === 0) {
        await prisma.customerImport.update({
          where: { id: job.id },
          data: { processedCount, createdCount, updatedCount, errorCount },
        });
      }
    }

    const finalised = await prisma.customerImport.update({
      where: { id: job.id },
      data: { status: "completed", processedCount, createdCount, updatedCount, errorCount },
    });

    await prisma.activityLog.create({
      data: {
        userId: me.id,
        type: "crm",
        message: `קובץ לקוחות "${finalised.fileName}" נטען: ${createdCount} חדשים, ${updatedCount} עדכונים`,
        icon: "📇",
      },
    }).catch(() => undefined);

    return ok(
      {
        import: {
          id: finalised.id,
          fileName: finalised.fileName,
          status: finalised.status,
          rowCount: finalised.rowCount,
          processedCount: finalised.processedCount,
          createdCount: finalised.createdCount,
          updatedCount: finalised.updatedCount,
          errorCount: finalised.errorCount,
          createdAt: finalised.createdAt.toISOString(),
        },
        sampleErrors: parsed
          .filter((r) => r.error)
          .slice(0, 10)
          .map((r) => ({ rowIndex: r.rowIndex, error: r.error })),
      },
      { status: 201 },
    );
  } catch (error) {
    if (jobId) {
      await prisma.customerImport.updateMany({
        where: { id: jobId, status: "running" },
        data: { status: "failed", processedCount, createdCount, updatedCount, errorCount },
      }).catch(() => undefined);
    }
    return handleError(error);
  }
}

const RUNNING_IMPORT_STALE_MS = 10 * 60 * 1000;

async function reconcileImport<T extends {
  id: string;
  status: string;
  rowCount: number;
  processedCount: number;
  createdCount: number;
  updatedCount: number;
  errorCount: number;
  createdAt: Date;
}>(job: T): Promise<T> {
  const countersEmpty = job.createdCount + job.updatedCount + job.errorCount === 0 && job.rowCount > 0;
  const runningStale = job.status === "running" && Date.now() - job.createdAt.getTime() >= RUNNING_IMPORT_STALE_MS;
  if (job.status === "running" && !runningStale) return job;
  if (!runningStale && !countersEmpty) return job;
  const grouped = await prisma.leadImportRow.groupBy({
    by: ["status"],
    where: { importId: job.id },
    _count: { _all: true },
  });
  const counts = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]));
  const createdCount = counts.created ?? 0;
  const updatedCount = counts.updated ?? 0;
  const errorCount = counts.error ?? 0;
  const processedCount = createdCount + updatedCount + errorCount + (counts.skipped ?? 0);
  if (processedCount === 0) return job;
  const status = processedCount >= job.rowCount ? "completed" : "failed";
  const updated = await prisma.customerImport.updateMany({
    where: { id: job.id, status: job.status },
    data: { status, processedCount, createdCount, updatedCount, errorCount },
  });
  if (updated.count === 0) return job;
  return {
    ...job,
    status,
    processedCount,
    createdCount,
    updatedCount,
    errorCount,
  };
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) (result as Record<string, unknown>)[k] = v;
  }
  return result;
}

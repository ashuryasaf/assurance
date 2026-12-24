import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { canAccessClient } from "@/lib/scope";
import { handleError, ok, err } from "@/lib/api";
import { collectEmbeddedIsraeliIds, parseRegulatoryPayload } from "@/lib/assessment/parse-regulatory";
import { replaceImportedFacts, runAssessment } from "@/lib/assessment/persist";
import { sha256Hex } from "@/lib/integrity/hash";
import { asIsraeliId, isValidIsraeliId } from "@/lib/identity/israeli-id";
import type { FactSource } from "@/lib/assessment/types";

const SOURCES = new Set(["maslaka", "har_bituach", "gamal_net"]);
const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_ROWS = 5000;

export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const contentLength = Number(req.headers.get("content-length") || "0");
    // Multipart wrappers add a small overhead on top of the file itself.
    if (Number.isFinite(contentLength) && contentLength > MAX_SIZE + 64 * 1024) {
      return err(413, "File too large (max 10 MB)");
    }
    const form = await req.formData();
    const source = String(form.get("source") || "");
    if (!SOURCES.has(source)) return err(400, "source must be maslaka, har_bituach or gamal_net");
    const clientIdRaw = form.get("clientId");
    const clientId = typeof clientIdRaw === "string" && clientIdRaw ? clientIdRaw : me.id;
    if (!(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");

    const file = form.get("file");
    const jsonField = form.get("payload");
    let rawText = "";
    if (file instanceof File) {
      if (file.size === 0) return err(400, "File is empty");
      if (file.size > MAX_SIZE) return err(413, "File too large (max 10 MB)");
      rawText = Buffer.from(await file.arrayBuffer()).toString("utf8");
    } else if (typeof jsonField === "string") {
      if (Buffer.byteLength(jsonField, "utf8") > MAX_SIZE) {
        return err(413, "Payload too large (max 10 MB)");
      }
      rawText = jsonField;
    } else {
      return err(400, "Provide a file or payload");
    }
    if (Buffer.byteLength(rawText, "utf8") > MAX_SIZE) {
      return err(413, "File too large (max 10 MB)");
    }

    const parsed = parseRegulatoryPayload(rawText, source as FactSource, sha256Hex(rawText));
    if (parsed.facts.length === 0) {
      return err(422, "No facts could be read from the uploaded file");
    }
    if (parsed.facts.length > MAX_ROWS) {
      return err(413, `Too many rows (got ${parsed.facts.length}, max ${MAX_ROWS}). Import a file with at most ${MAX_ROWS} rows.`);
    }
    const client = await prisma.user.findUnique({ where: { id: clientId }, select: { idNumber: true } });
    if (!client) throw new HttpError(404, "Client not found");
    const clientIdNumber = asIsraeliId(client.idNumber);
    if (!clientIdNumber) {
      return err(409, "Client is missing a valid Israeli ID");
    }
    const embeddedIds = Array.from(new Set([
      ...collectEmbeddedIsraeliIds(rawText),
      ...parsed.facts.map((fact) => asIsraeliId(String(fact.value.idNumber ?? "")) ?? ""),
    ].filter((id) => isValidIsraeliId(id))));
    if (embeddedIds.length === 0) {
      return err(409, "Imported file is missing the client's Israeli ID");
    }
    if (embeddedIds.some((id) => id !== clientIdNumber)) {
      return err(409, "Imported file belongs to a different Israeli ID");
    }

    await replaceImportedFacts(clientId, source, parsed.facts);

    if (parsed.snapshot) {
      await prisma.regulatoryReport.upsert({
        where: { clientId_type: { clientId, type: source } },
        create: {
          clientId,
          type: source,
          status: "fetched",
          data: JSON.stringify(parsed.snapshot),
          aiInsights: "[]",
          fetchedAt: new Date(),
        },
        update: {
          status: "fetched",
          data: JSON.stringify(parsed.snapshot),
          aiInsights: "[]",
          analyzedAt: null,
          fetchedAt: new Date(),
        },
      });
    }

    const institution = await prisma.institution.findUnique({
      where: { code: source === "maslaka" ? "MISLAKA" : source === "har_bituach" ? "HARBITUACH" : "GEMELNET" },
    });
    if (institution) {
      const existing = await prisma.companyConnection.findFirst({
        where: { clientId, source, institutionId: institution.id },
      });
      if (existing) {
        await prisma.companyConnection.update({
          where: { id: existing.id },
          data: { status: "imported", lastSyncAt: new Date(), lastError: null },
        });
      } else {
        await prisma.companyConnection.create({
          data: {
            clientId,
            source,
            institutionId: institution.id,
            status: "imported",
            lastSyncAt: new Date(),
          },
        });
      }
    }

    const assessment = await runAssessment(clientId, me.id);
    return ok({
      imported: parsed.facts.length,
      sha256: sha256Hex(rawText),
      assessment: {
        id: assessment.assessment.id,
        score: assessment.assessment.score,
        level: assessment.assessment.level,
        integritySha256: assessment.assessment.integritySha256,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

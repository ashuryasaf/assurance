import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { clientScopeIdsFor, canAccessClient } from "@/lib/scope";
import { handleError, ok, err } from "@/lib/api";
import { serializeDocument } from "@/lib/serializers";
import { removeUpload, writeUpload } from "@/lib/storage";
import { sha256Hex } from "@/lib/integrity/hash";
import { assertCompleteUpload, assertDocumentUpload } from "@/lib/uploads/inspect";

export async function GET(req: Request) {
  try {
    const me = await requireUser();
    const url = new URL(req.url);
    const clientId = url.searchParams.get("clientId");
    const status = url.searchParams.get("status");
    const ids = await clientScopeIdsFor(me);
    const where: {
      clientId?: string | { in: string[] };
      status?: string;
    } = {};
    if (clientId) {
      if (!(await canAccessClient(me, clientId))) {
        throw new HttpError(403, "Forbidden");
      }
      where.clientId = clientId;
    } else if (ids) {
      where.clientId = { in: ids };
    }
    if (status) where.status = status;

    const docs = await prisma.document.findMany({
      where,
      orderBy: { uploadDate: "desc" },
    });
    return ok({ documents: docs.map((d) => serializeDocument(d)) });
  } catch (error) {
    return handleError(error);
  }
}

const MAX_SIZE = 25 * 1024 * 1024; // 25 MB

export const maxDuration = 60;

export async function POST(req: Request) {
  let storedPath: string | null = null;
  let persisted = false;
  try {
    const me = await requireUser();
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_SIZE + 64 * 1024) {
      return err(413, "File too large (max 25 MB)");
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return err(400, "Missing 'file' field");
    }
    if (file.size === 0) {
      return err(400, "File is empty");
    }
    if (file.size > MAX_SIZE) {
      return err(413, "File too large (max 25 MB)");
    }
    const clientIdRaw = form.get("clientId");
    const targetClientId =
      typeof clientIdRaw === "string" && clientIdRaw.length > 0 ? clientIdRaw : me.id;

    if (!(await canAccessClient(me, targetClientId))) {
      throw new HttpError(403, "Cannot upload for this client");
    }

    const docType = (form.get("type") as string) || "other";
    const policyIdRaw = form.get("policyId");
    const policyId = typeof policyIdRaw === "string" && policyIdRaw.length > 0 ? policyIdRaw : null;

    if (policyId) {
      const policy = await prisma.policy.findUnique({
        where: { id: policyId },
        select: { clientId: true },
      });
      if (!policy || policy.clientId !== targetClientId) {
        return err(400, "Policy does not belong to the specified client");
      }
    }

    const tagsRaw = form.get("tags");
    let tags: string[] = [];
    if (typeof tagsRaw === "string" && tagsRaw.length > 0) {
      try {
        tags = JSON.parse(tagsRaw);
      } catch {
        tags = tagsRaw.split(",").map((s) => s.trim()).filter(Boolean);
      }
    }

    const buf = Buffer.from(await file.arrayBuffer());
    let mimeType: string;
    try {
      assertCompleteUpload(file.size, buf);
      mimeType = assertDocumentUpload(file.name || "file", buf).mimeType;
    } catch (inspectErr) {
      return err(400, (inspectErr as Error).message);
    }
    const { relPath } = await writeUpload(file.name || "file", buf);
    storedPath = relPath;

    const doc = await prisma.document.create({
      data: {
        name: file.name,
        type: docType,
        mimeType,
        size: buf.length,
        storagePath: relPath,
        status: "processed",
        policyId,
        clientId: targetClientId,
        uploadedById: me.id,
        tags: JSON.stringify(tags),
        sha256: sha256Hex(buf),
        aiAnalysis: null,
      },
    });
    persisted = true;

    await prisma.activityLog.create({
      data: {
        userId: me.id,
        type: "document",
        message: `מסמך חדש הועלה - ${file.name}`,
        icon: "📄",
      },
    });

    return ok({ document: serializeDocument(doc) }, { status: 201 });
  } catch (error) {
    if (storedPath && !persisted) await removeUpload(storedPath);
    return handleError(error);
  }
}

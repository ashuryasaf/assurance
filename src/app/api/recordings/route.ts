import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok, err } from "@/lib/api";
import { serializeRecording } from "@/lib/serializers";
import { removeUpload, writeUpload } from "@/lib/storage";
import { assertCompleteUpload, assertRecordingUpload } from "@/lib/uploads/inspect";
import { sha256Hex } from "@/lib/integrity/hash";

export const maxDuration = 60;

const MAX_SIZE = 25 * 1024 * 1024;

export async function GET() {
  try {
    const me = await requireUser();
    const ids = await clientScopeIdsFor(me);
    const where = ids ? { createdById: { in: ids } } : {};
    const recordings = await prisma.recording.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
    return ok({ recordings: recordings.map((r) => serializeRecording(r)) });
  } catch (error) {
    return handleError(error);
  }
}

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
    const durationRaw = Number(form.get("duration") ?? 0);
    const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : 0;
    const type = (form.get("type") as string) || "audio";
    const relatedTo = (form.get("relatedTo") as string) || null;
    if (!(file instanceof File) || file.size === 0) {
      return err(400, "A recording file is required");
    }
    if (file.size > MAX_SIZE) {
      return err(413, "File too large (max 25 MB)");
    }
    const buf = Buffer.from(await file.arrayBuffer());
    let mimeType: string;
    try {
      assertCompleteUpload(file.size, buf);
      mimeType = assertRecordingUpload(file.name || "recording.webm", buf, type).mimeType;
    } catch (inspectErr) {
      return err(400, (inspectErr as Error).message);
    }
    const { relPath } = await writeUpload(file.name || "recording.webm", buf);
    storedPath = relPath;
    const created = await prisma.recording.create({
      data: {
        type,
        mimeType,
        duration,
        storagePath: relPath,
        sha256: sha256Hex(buf),
        relatedTo,
        createdById: me.id,
      },
    });
    persisted = true;
    return ok({ recording: serializeRecording(created) }, { status: 201 });
  } catch (error) {
    if (storedPath && !persisted) await removeUpload(storedPath);
    return handleError(error);
  }
}

import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, err } from "@/lib/api";
import { readUpload } from "@/lib/storage";
import { contentDisposition } from "@/lib/uploads/inspect";
import { sha256Hex } from "@/lib/integrity/hash";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser();
    const { id } = await ctx.params;
    const recording = await prisma.recording.findUnique({ where: { id } });
    if (!recording) return err(404, "Recording not found");
    const ids = await clientScopeIdsFor(me);
    if (ids && !ids.includes(recording.createdById)) {
      throw new HttpError(403, "Forbidden");
    }
    if (!recording.storagePath) return err(404, "No file attached");
    const buf = await readUpload(recording.storagePath);
    if (recording.sha256 && sha256Hex(buf) !== recording.sha256) {
      return err(409, "Stored recording failed integrity check");
    }
    const arrBuf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const fallbackMime = recording.type === "video" ? "video/webm" : "audio/webm";
    const mime = recording.mimeType && !(recording.type === "video" && recording.mimeType === "audio/webm")
      ? recording.mimeType
      : fallbackMime;
    const ext = mime.includes("wav") ? "wav" : mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
    return new Response(arrBuf, {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": contentDisposition(`recording-${recording.id}.${ext}`, true),
        "Content-Length": String(buf.length),
        "X-Content-SHA256": recording.sha256 ?? sha256Hex(buf),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

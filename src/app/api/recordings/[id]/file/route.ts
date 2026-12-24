import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, err } from "@/lib/api";
import { readUpload } from "@/lib/storage";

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
    const arrBuf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const mime = recording.type === "video" ? "video/webm" : "audio/webm";
    return new Response(arrBuf, {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `inline; filename="${encodeURIComponent(`recording-${recording.id}.webm`)}"`,
        "Content-Length": String(buf.length),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

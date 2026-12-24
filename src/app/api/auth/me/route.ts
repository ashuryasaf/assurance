import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, toCurrentUser } from "@/lib/dal";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { isValidIsraeliId, normaliseIsraeliId } from "@/lib/identity/israeli-id";
import { findUserByIsraeliId } from "@/lib/identity/lookup";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return ok({ user });
  } catch (error) {
    return handleError(error);
  }
}

const updateSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  idNumber: z.string().min(1).optional(),
});

export async function PATCH(req: Request) {
  try {
    const me = await requireUser();
    const patch = await parseJSON(req, updateSchema);
    let idNumber = patch.idNumber;
    if (idNumber) {
      const normalised = normaliseIsraeliId(idNumber);
      if (!normalised || !isValidIsraeliId(normalised)) return err(400, "Invalid Israeli ID number");
      const taken = await findUserByIsraeliId(normalised);
      if (taken && taken.id !== me.id) return err(409, "ID number already registered");
      idNumber = normalised;
    }
    const updated = await prisma.user.update({
      where: { id: me.id },
      data: { ...patch, ...(idNumber ? { idNumber } : {}) },
    });
    return ok({ user: toCurrentUser(updated) });
  } catch (error) {
    return handleError(error);
  }
}

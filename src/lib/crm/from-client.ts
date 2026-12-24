import "server-only";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/dal";
import { asIsraeliId } from "@/lib/identity/israeli-id";
import { canModifyLead } from "@/lib/scope";
import { canAccessCustomerType } from "@/lib/crm/access";

export async function upsertLeadFromClient(
  me: CurrentUser,
  clientId: string,
  input: { source: string; notes: string; customerType?: string },
) {
  const client = await prisma.user.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      idNumber: true,
      agencyId: true,
      role: true,
    },
  });
  if (!client || client.role !== "client") {
    throw new Error("Client not found");
  }
  if (me.role === "client" && me.id !== clientId) {
    throw new Error("Forbidden");
  }
  const idNumber = asIsraeliId(client.idNumber);
  if (!idNumber) {
    throw new Error("Client is missing a valid Israeli ID");
  }
  const customerType = input.customerType ?? "insurance";
  if (me.role !== "client" && !canAccessCustomerType(me, customerType)) {
    throw new Error("Agent is not allowed to access this CRM data type");
  }

  const existing = await prisma.lead.findUnique({ where: { idNumber } });
  if (existing) {
    if (me.role === "client") {
      const sameAgency = Boolean(client.agencyId && existing.agencyId && client.agencyId === existing.agencyId);
      const unassigned = !existing.agentId && !existing.agencyId;
      const sameEmail = Boolean(
        client.email &&
        existing.email &&
        client.email.trim().toLowerCase() === existing.email.trim().toLowerCase(),
      );
      if (!sameAgency && !unassigned && !sameEmail) {
        throw new Error("Lead belongs to another tenant");
      }
      // Clients may attach a quote communication, but they cannot read or
      // overwrite an existing CRM record through a self-asserted ID.
      return existing;
    }
    if (!canModifyLead(me, existing)) {
      throw new Error("Lead belongs to another tenant");
    }
    return prisma.lead.update({
      where: { id: existing.id },
      data: {
        firstName: existing.firstName || client.firstName,
        lastName: existing.lastName || client.lastName,
        email: existing.email || client.email,
        phone: existing.phone || client.phone,
        source: existing.source || input.source,
        notes: input.notes,
        customerType: existing.customerType || customerType,
        agentId: existing.agentId ?? me.id,
        agencyId: existing.agencyId ?? client.agencyId ?? me.agencyId ?? null,
      },
    });
  }

  return prisma.lead.create({
    data: {
      idNumber,
      firstName: client.firstName,
      lastName: client.lastName,
      email: client.email,
      phone: client.phone,
      source: input.source,
      customerType,
      status: "new",
      notes: input.notes,
      agentId: me.role === "client" ? null : me.id,
      agencyId: client.agencyId ?? me.agencyId,
    },
  });
}

import { prisma } from "@/lib/db";
import { handleError, ok } from "@/lib/api";
import { safeJSON } from "@/lib/json";

export async function GET() {
  try {
    const [products, institutions] = await Promise.all([
      prisma.marketplaceProduct.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.institution.findMany({
        where: { isActive: true, kind: { in: ["insurer", "pension", "investment"] } },
        orderBy: { nameHe: "asc" },
      }),
    ]);
    return ok({
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        provider: p.provider,
        category: p.category,
        price: p.price,
        rating: p.rating,
        features: safeJSON<string[]>(p.features, []),
      })),
      institutions: institutions.map((i) => ({
        id: i.id,
        code: i.code,
        nameHe: i.nameHe,
        nameEn: i.nameEn,
        kind: i.kind,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

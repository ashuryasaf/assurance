import { NextResponse } from "next/server";
import { CRM_CSV_HEADERS } from "@/lib/crm/parse";

// Returns the exact CSV fields accepted by the importer. The export endpoint
// uses the same headers so a downloaded backup can be edited and re-uploaded.
export async function GET() {
  const rows = [[...CRM_CSV_HEADERS]];
  const csv = rows.map((r) => r.map(escapeCsv).join(",")).join("\n");
  // Prepend BOM so Excel detects UTF-8 with Hebrew characters.
  const body = "\uFEFF" + csv;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="customers-template.csv"',
    },
  });
}

function escapeCsv(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

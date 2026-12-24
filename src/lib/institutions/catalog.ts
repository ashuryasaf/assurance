export type InstitutionKind =
  | "insurer"
  | "pension"
  | "investment"
  | "bank"
  | "regulator";

export type InstitutionSeed = {
  code: string;
  nameHe: string;
  nameEn: string;
  kind: InstitutionKind;
  aliases: string[];
  mislakaCode?: string;
};

/** Licensed Israeli market participants used for matching imported facts. Reference data, not customer records. */
export const INSTITUTION_CATALOG: InstitutionSeed[] = [
  { code: "MIGDAL", nameHe: "מגדל", nameEn: "Migdal", kind: "insurer", aliases: ["מגדל", "migdal", "מגדל ביטוח"], mislakaCode: "01" },
  { code: "HAREL", nameHe: "הראל", nameEn: "Harel", kind: "insurer", aliases: ["הראל", "harel", "הראל ביטוח"], mislakaCode: "02" },
  { code: "CLAL", nameHe: "כלל", nameEn: "Clal", kind: "insurer", aliases: ["כלל", "clal", "כלל ביטוח"], mislakaCode: "03" },
  { code: "PHOENIX", nameHe: "הפניקס", nameEn: "The Phoenix", kind: "insurer", aliases: ["הפניקס", "פניקס", "phoenix", "הפניקס ביטוח"], mislakaCode: "04" },
  { code: "MENORA", nameHe: "מנורה מבטחים", nameEn: "Menora Mivtachim", kind: "insurer", aliases: ["מנורה", "מנורה מבטחים", "menora"], mislakaCode: "05" },
  { code: "AYALON", nameHe: "איילון", nameEn: "Ayalon", kind: "insurer", aliases: ["איילון", "ayalon"], mislakaCode: "06" },
  { code: "HACHSHARA", nameHe: "הכשרה", nameEn: "Hachshara", kind: "insurer", aliases: ["הכשרה", "hachshara"], mislakaCode: "07" },
  { code: "SHLOMO", nameHe: "שלמה ביטוח", nameEn: "Shlomo Insurance", kind: "insurer", aliases: ["שלמה", "שלמה ביטוח", "shlomo"], mislakaCode: "08" },
  { code: "IDI", nameHe: "ביטוח ישיר", nameEn: "IDI Direct", kind: "insurer", aliases: ["ביטוח ישיר", "ישיר", "idi", "איי. די. איי"] },
  { code: "AIG", nameHe: "AIG", nameEn: "AIG Israel", kind: "insurer", aliases: ["aig", "איי אי ג׳י", "איי אי ג'י"] },
  { code: "WESURE", nameHe: "ווישור", nameEn: "WeSure", kind: "insurer", aliases: ["ווישור", "wesure", "we sure"] },
  { code: "SHOMERA", nameHe: "שומרה", nameEn: "Shomera", kind: "insurer", aliases: ["שומרה", "shomera"] },
  { code: "HAKLAI", nameHe: "ביטוח חקלאי", nameEn: "Bituach Haklai", kind: "insurer", aliases: ["ביטוח חקלאי", "חקלאי"] },
  { code: "LIBRA", nameHe: "ליברה", nameEn: "Libra", kind: "insurer", aliases: ["ליברה", "libra"] },
  { code: "DAVIDSHIELD", nameHe: "דיויד שילד", nameEn: "DavidShield", kind: "insurer", aliases: ["דיויד שילד", "davidshield", "david shield"] },
  { code: "SHIRBIT", nameHe: "שירביט", nameEn: "Shirbit", kind: "insurer", aliases: ["שירביט", "shirbit"] },
  { code: "NINE", nameHe: "ביטוח 9 מיליון", nameEn: "Bituach 9 Million", kind: "insurer", aliases: ["9 מיליון", "ביטוח 9000000", "תשעה מיליון"] },
  { code: "ALTSHULER", nameHe: "אלטשולר שחם", nameEn: "Altshuler Shaham", kind: "investment", aliases: ["אלטשולר", "אלטשולר שחם", "altshuler"], mislakaCode: "09" },
  { code: "MEITAV", nameHe: "מיטב", nameEn: "Meitav", kind: "investment", aliases: ["מיטב", "מיטב דש", "meitav", "meitav dash"], mislakaCode: "10" },
  { code: "ANALYST", nameHe: "אנליסט", nameEn: "Analyst", kind: "investment", aliases: ["אנליסט", "analyst"], mislakaCode: "11" },
  { code: "PSAGOT", nameHe: "פסגות", nameEn: "Psagot", kind: "investment", aliases: ["פסגות", "psagot"], mislakaCode: "12" },
  { code: "MOR", nameHe: "מור", nameEn: "Mor", kind: "investment", aliases: ["מור", "מור בית השקעות", "mor"], mislakaCode: "13" },
  { code: "YELIN", nameHe: "ילין לפידות", nameEn: "Yelin Lapidot", kind: "investment", aliases: ["ילין", "ילין לפידות", "yelin"], mislakaCode: "14" },
  { code: "INFINITY", nameHe: "אינפיניטי", nameEn: "Infinity", kind: "investment", aliases: ["אינפיניטי", "infinity"] },
  { code: "EXCELLENCE", nameHe: "אקסלנס", nameEn: "Excellence", kind: "investment", aliases: ["אקסלנס", "excellence"] },
  { code: "HALMAN", nameHe: "הלמן אלדובי", nameEn: "Halman-Aldubi", kind: "investment", aliases: ["הלמן", "הלמן אלדובי", "halman"] },
  { code: "IBI", nameHe: "IBI", nameEn: "IBI Investment House", kind: "investment", aliases: ["ibi", "אי.בי.אי"] },
  { code: "MORE", nameHe: "More", nameEn: "More Investment House", kind: "investment", aliases: ["more", "מור השקעות"] },
  { code: "MIGDAL_PENSION", nameHe: "מגדל מקפת", nameEn: "Migdal Makefet", kind: "pension", aliases: ["מגדל מקפת", "מקפת"] },
  { code: "HAREL_PENSION", nameHe: "הראל פנסיה", nameEn: "Harel Pension", kind: "pension", aliases: ["הראל פנסיה"] },
  { code: "CLAL_PENSION", nameHe: "כלל פנסיה", nameEn: "Clal Pension", kind: "pension", aliases: ["כלל פנסיה"] },
  { code: "PHOENIX_PENSION", nameHe: "הפניקס פנסיה", nameEn: "Phoenix Pension", kind: "pension", aliases: ["הפניקס פנסיה"] },
  { code: "MENORA_PENSION", nameHe: "מנורה מבטחים פנסיה", nameEn: "Menora Pension", kind: "pension", aliases: ["מנורה פנסיה", "מבטחים"] },
  { code: "LEUMI", nameHe: "בנק לאומי", nameEn: "Bank Leumi", kind: "bank", aliases: ["לאומי", "בנק לאומי", "leumi"] },
  { code: "HAPOALIM", nameHe: "בנק הפועלים", nameEn: "Bank Hapoalim", kind: "bank", aliases: ["הפועלים", "בנק הפועלים", "hapoalim"] },
  { code: "DISCOUNT", nameHe: "בנק דיסקונט", nameEn: "Discount Bank", kind: "bank", aliases: ["דיסקונט", "בנק דיסקונט", "discount"] },
  { code: "MIZRAHI", nameHe: "מזרחי טפחות", nameEn: "Mizrahi Tefahot", kind: "bank", aliases: ["מזרחי", "טפחות", "mizrahi"] },
  { code: "FIBI", nameHe: "הבינלאומי", nameEn: "First International Bank", kind: "bank", aliases: ["הבינלאומי", "fibi", "בינלאומי"] },
  { code: "MERCANTILE", nameHe: "מרכנתיל", nameEn: "Mercantile", kind: "bank", aliases: ["מרכנתיל", "mercantile"] },
  { code: "JERUSALEM", nameHe: "בנק ירושלים", nameEn: "Bank of Jerusalem", kind: "bank", aliases: ["בנק ירושלים"] },
  { code: "ONEZERO", nameHe: "וואן זירו", nameEn: "One Zero", kind: "bank", aliases: ["וואן זירו", "one zero"] },
  { code: "MISLAKA", nameHe: "המסלקה הפנסיונית", nameEn: "Pension Clearing House", kind: "regulator", aliases: ["מסלקה", "מסלקה פנסיונית", "mislaka"] },
  { code: "HARBITUACH", nameHe: "הר הביטוח", nameEn: "Har HaBituach", kind: "regulator", aliases: ["הר הביטוח", "har habituach"] },
  { code: "GEMELNET", nameHe: "גמל נט", nameEn: "Gemel-Net", kind: "regulator", aliases: ["גמל נט", "גמלנט", "gemel net"] },
  { code: "HARKESEF", nameHe: "הר הכסף", nameEn: "Har HaKesef", kind: "regulator", aliases: ["הר הכסף"] },
  { code: "CMISA", nameHe: "רשות שוק ההון", nameEn: "Capital Market Authority", kind: "regulator", aliases: ["רשות שוק ההון", "cmisa"] },
];

function containsBounded(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "u").test(haystack);
}

function aliasScore(needle: string, alias: string): number {
  const value = alias.trim().toLowerCase();
  if (!value) return 0;
  if (needle === value) return 1000 + value.length;
  if (value.length >= 2 && containsBounded(needle, value)) return 500 + value.length;
  if (needle.length >= 4 && containsBounded(value, needle)) return needle.length;
  return 0;
}

export function matchInstitution(name: string | null | undefined): InstitutionSeed | undefined {
  if (!name) return undefined;
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  let best: { inst: InstitutionSeed; score: number } | undefined;
  for (const inst of INSTITUTION_CATALOG) {
    const aliases = [inst.nameHe, inst.nameEn, inst.code, ...inst.aliases];
    for (const alias of aliases) {
      const score = aliasScore(needle, alias);
      if (score > 0 && (!best || score > best.score)) best = { inst, score };
    }
  }
  return best?.inst;
}

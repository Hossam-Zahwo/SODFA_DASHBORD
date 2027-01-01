import { z } from "zod";
const s = z.string().trim().min(1).max(2500);
const list = z.array(s).max(12);
const evidence = z.object({
  name: s,
  market: z.enum(["egypt", "international"]),
  match: z.enum(["similar", "likely-same"]),
  price: z.number().positive().finite().max(1e8).nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  pack: s,
  quantity: z.number().int().positive().max(1000).nullable().optional(),
  url: z.string().max(2048),
  observation: s,
});
const review = z.object({ theme: s, url: z.string().max(2048) });
export const analysisSchema = z.object({
  categoryId: z.string().max(80),
  categoryReason: s,
  identification: s,
  unknowns: list,
  competitors: z.array(evidence).max(12),
  reviews: z.array(review).max(10),
  marketSummary: s,
  positioning: s,
  title: s,
  paragraphs: z.array(s).min(1).max(5),
  bullets: z.array(s).min(5).max(8),
  keywords: z.string().max(2500),
  photos: list,
  packaging: s,
  bundles: s,
  campaign: s,
  automatic: s,
  manual: s,
  adKeywords: list,
  negatives: list,
  creative: s,
  nextSteps: list,
});
export type AdvisorAnalysis = z.infer<typeof analysisSchema>;
export type AdvisorResult = AdvisorAnalysis & {
  searchedAt: string;
  imageAnalyzed: boolean;
  sources: { url: string; title: string }[];
  searchCompleted: boolean;
};
export function normalizeKeywords(value: string) {
  const items = [
    ...new Set(
      value
        .split(/[؛;\n]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  const out: string[] = [];
  for (const item of items) if ([...out, item].join("؛ ").length <= 500) out.push(item);
  return out.join("؛ ");
}
export function listingHtml(a: Pick<AdvisorAnalysis, "title" | "paragraphs" | "bullets">) {
  const esc = (x: string) =>
    x
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  return `<p><b>${esc(a.title)}</b></p>\n${a.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}\n<p><i>المميزات والاستخدامات:</i></p>\n<ul>${a.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`;
}

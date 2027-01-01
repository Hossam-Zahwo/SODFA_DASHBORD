// Amazon Egypt's public price table, checked 2027-01-01.
// https://sell.amazon.eg/pricing — fees exclude applicable VAT.
// Expired promotions / ambiguous current rates are deliberately manual.
export const AMAZON_FEE_SOURCE = "https://sell.amazon.eg/pricing";
export const AMAZON_ADS_SOURCE =
  "https://advertising.amazon.com/library/guides/targeting-with-sponsored-products";
export const FEE_CHECKED = "2027-01-01";
type Category = {
  id: string;
  ar: string;
  en: string;
  rate: number | null;
  min: number;
  tier?: "portion1000" | "portion5000" | "grocery" | undefined;
};
const category = (
  id: string,
  ar: string,
  en: string,
  rate: number | null,
  min = 5,
  tier?: Category["tier"],
): Category => ({ id, ar, en, rate, min, tier });
export const AMAZON_CATEGORIES = [
  category("home", "المنزل", "Home", 13),
  category("kitchen", "المطبخ", "Kitchen", 11.5),
  category("furniture", "الأثاث", "Furniture", 13),
  category("outdoor", "الحدائق والخارج", "Outdoor", 13),
  category("tools", "الأدوات وتحسين المنزل", "Tools & Home Improvement", 11),
  category(
    "electronics-accessories",
    "إكسسوارات الإلكترونيات",
    "Electronics Accessories",
    15,
    5,
    "portion1000",
  ),
  category("consumer-electronics", "الإلكترونيات", "Consumer Electronics", 8),
  category("wireless", "الاتصالات اللاسلكية", "Wireless", 15, 5, "portion1000"),
  category("portable-audio", "الصوتيات المحمولة", "Portable Audio", 15, 5, "portion1000"),
  category("baby", "الأطفال الرضع", "Baby", 9),
  category("beauty", "الجمال", "Beauty", 12),
  category("health", "الصحة والعناية الشخصية", "Health & Personal Care", 11.5),
  category("personal-appliances", "أجهزة العناية الشخصية", "Personal care Appliances", 11),
  category("small-appliances", "الأجهزة الصغيرة", "Small Appliances", 7),
  category("apparel", "الملابس", "Apparel", null),
  category("shoes", "الأحذية", "Shoes", null),
  category("luggage", "الحقائب", "Luggage", null),
  category("major-appliances", "الأجهزة الكبيرة", "Major appliances", null),
  category("home-entertainment", "الترفيه المنزلي", "Home Entertainment", null),
  category("televisions", "التلفزيونات", "Televisions", null),
  category("automotive", "السيارات", "Automotive", 12),
  category("books", "الكتب", "Books", 7),
  category("camera", "الكاميرات", "Camera", 7),
  category("gift-cards", "بطاقات الهدايا", "Gift Cards", 10),
  category("grocery", "البقالة", "Grocery", 4, 0, "grocery"),
  category("jewelry", "المجوهرات", "Jewelry", 19, 5, "portion5000"),
  category("mobile-phones", "الهواتف", "Mobile Phones", 4.5),
  category("music", "الموسيقى", "Music", 10),
  category("music-instruments", "الآلات الموسيقية", "Music instruments", 12),
  category("office", "المستلزمات المكتبية", "Office products", 12),
  category("computers", "الحواسب", "Personal computers", 4),
  category("perfumes", "العطور", "Perfumes", 13),
  category("pets", "الحيوانات الأليفة", "Pet Products", 14),
  category("software", "البرمجيات", "Software", 10),
  category("sports", "الرياضة", "Sports", 11.5),
  category("stamps", "الطوابع", "Stamps collectibles", 10),
  category("toys", "الألعاب", "Toys", 13),
  category("video", "الفيديو وDVD", "Video & DVD", 11),
  category("consoles", "أجهزة الألعاب", "Video Game Consoles", 4),
  category("video-games", "ألعاب الفيديو", "Video Games", 10),
  category("watches", "الساعات", "Watches", 12),
  category("other", "فئات أخرى (بعد التأكد)", "All Other Categories", 10),
] as const;
export type Referral = { categoryId: string; manualRate: number | null; manualMin: number | null };
export const nonnegative = (v: string): number | null => {
  if (!v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 1e7 ? n : null;
};
export function referralFee(total: number, r: Referral): number | null {
  if (!Number.isFinite(total) || total < 0) return null;
  if (r.manualRate !== null) {
    if (r.manualRate < 0 || r.manualRate > 100 || r.manualMin === null || r.manualMin < 0)
      return null;
    return Math.max(r.manualMin, (total * r.manualRate) / 100);
  }
  const c = AMAZON_CATEGORIES.find((x) => x.id === r.categoryId);
  if (!c || c.rate === null) return null;
  const val =
    c.tier === "portion1000"
      ? Math.min(total, 1000) * 0.15 + Math.max(0, total - 1000) * 0.08
      : c.tier === "portion5000"
        ? Math.min(total, 5000) * 0.19 + Math.max(0, total - 5000) * 0.05
        : c.tier === "grocery"
          ? total * (total <= 250 ? 0.04 : 0.1)
          : (total * c.rate) / 100;
  return Math.max(c.min, val);
}
export function easyShipFee(weight: number, sides: number[]): number | null {
  // Use the fully packed billable weight; no volumetric weight guessed from an image.
  if (
    !Number.isFinite(weight) ||
    weight <= 0 ||
    weight > 22 ||
    sides.length !== 3 ||
    sides.some((x) => !Number.isFinite(x) || x <= 0)
  )
    return null;
  const [l, w, h] = [...sides].sort((a, b) => b - a) as [number, number, number];
  if (weight <= 12 && l <= 45 && w <= 34 && h <= 26) {
    return weight <= 0.25
      ? 45.5
      : weight <= 0.5
        ? 51
        : weight <= 1
          ? 53
          : weight <= 1.5
            ? 57.5
            : 57.5 + Math.ceil((weight - 1.5) * 2 - 1e-9) * 2;
  }
  return 55.5 + Math.max(0, Math.ceil(weight - 1 - 1e-9)) * 2;
}
export type Offer = {
  qty: 1 | 2 | 4;
  unitCost: number;
  packaging: number;
  shipping: number;
  shippingCredit: number;
  extra: number;
  vat: number;
  ads: number;
  target: number;
  referral: Referral;
  amazonShipping: boolean;
};
export function offerAt(price: number, o: Offer) {
  const revenue = price + o.shippingCredit;
  const fee = referralFee(revenue, o.referral);
  if (fee === null || !Number.isFinite(price) || price < 0 || revenue <= 0) return null;
  const cost = o.unitCost * o.qty,
    adCost = (price * o.ads) / 100;
  const feeVat = ((fee + (o.amazonShipping ? o.shipping : 0)) * o.vat) / 100;
  const profit = revenue - cost - fee - feeVat - o.shipping - o.packaging - o.extra - adCost;
  return {
    price,
    revenue,
    cost,
    fee,
    feeVat,
    adCost,
    profit,
    margin: (profit / revenue) * 100,
    maxAds: Math.max(0, profit + adCost - (revenue * o.target) / 100),
    breakEvenAdsPct: price > 0 ? Math.max(0, ((profit + adCost) / price) * 100) : 0,
  };
}
export function minimumPrice(o: Offer, margin: number): number | null {
  const vals = [
    o.unitCost,
    o.packaging,
    o.shipping,
    o.shippingCredit,
    o.extra,
    o.vat,
    o.ads,
    margin,
  ];
  if (
    vals.some((x) => !Number.isFinite(x) || x < 0) ||
    margin >= 100 ||
    o.ads >= 100 ||
    o.vat > 100 ||
    referralFee(1, o.referral) === null
  )
    return null;
  const acceptable = (cents: number) => {
    const r = offerAt(cents / 100, o);
    return !!r && r.profit + 1e-8 >= (r.revenue * margin) / 100;
  };
  // Search within intervals separated by referral rate changes; Grocery has a discontinuity.
  const bounds = [
    1,
    ...[250, 1000, 5000]
      .map((x) => Math.floor((x - o.shippingCredit) * 100) + 1)
      .filter((x) => x > 1 && x < 100000000),
    100000001,
  ];
  for (let i = 0; i < bounds.length - 1; i++) {
    let low = bounds[i]!,
      high = bounds[i + 1]! - 1;
    if (acceptable(low)) return low / 100;
    if (!acceptable(high)) continue;
    while (low < high) {
      const m = Math.floor((low + high) / 2);
      if (acceptable(m)) high = m;
      else low = m + 1;
    }
    return low / 100;
  }
  return null;
}
export function bundlePrice(o: Offer, singlePrice: number, discount: number) {
  const target = minimumPrice(o, o.target);
  if (target === null) return null;
  const baseline = singlePrice * o.qty;
  const desired = Math.floor(baseline * (1 - discount / 100) * 100 + 1e-7) / 100;
  const price = Math.max(target, desired);
  if (price >= baseline) return null; // Never advertise a discount that's not real or profitable.
  const result = offerAt(price, o);
  if (!result || result.margin + 1e-7 < o.target) return null;
  return { ...result, savings: baseline - price, discount: ((baseline - price) / baseline) * 100 };
}

// A market observation is not a guaranteed achievable price. Only comparable
// single-unit Egyptian EGP listings with cited evidence enter this scenario.
export function marketPriceAdvice(
  floor: number | null,
  rows: {
    market: string;
    match: string;
    currency: string | null;
    price: number | null;
    quantity?: number | null | undefined;
    url: string;
  }[],
) {
  const comparable = [
    ...new Map(
      rows
        .filter(
          (r) =>
            r.market === "egypt" &&
            r.match === "likely-same" &&
            r.currency === "EGP" &&
            r.quantity === 1 &&
            r.price !== null &&
            Number.isFinite(r.price) &&
            r.price > 0,
        )
        .map((r) => [r.url, r.price!]),
    ).values(),
  ].sort((a, b) => a - b);
  if (comparable.length < 2) return null;
  const median =
    (comparable[Math.floor((comparable.length - 1) / 2)]! +
      comparable[Math.ceil((comparable.length - 1) / 2)]!) /
    2;
  const low = comparable[0]!,
    high = comparable[comparable.length - 1]!;
  // A price outside the observed band is a warning, not an automatic price raise.
  const price =
    floor === null || floor > high ? null : Math.max(floor, Math.ceil(median * 100) / 100);
  return { count: comparable.length, low, high, median, price };
}

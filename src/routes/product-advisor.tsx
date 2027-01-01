import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Sparkles,
  Search,
  Calculator,
  ExternalLink,
  ImagePlus,
  Loader2,
  Copy,
  PackageCheck,
  Globe2,
  AlertCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ProductImage } from "@/components/ProductImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useInventory } from "@/hooks/useSodfa";
import { useCompany } from "@/lib/company";
import { supabase } from "@/lib/supabase";
import type { Product } from "@/lib/api";
import { compressImage, fileToBase64, imageCandidates } from "@/lib/images";
import {
  AMAZON_CATEGORIES,
  AMAZON_FEE_SOURCE,
  AMAZON_ADS_SOURCE,
  FEE_CHECKED,
  nonnegative,
  easyShipFee,
  offerAt,
  minimumPrice,
  marketPriceAdvice,
  bundlePrice,
  type Offer,
} from "@/lib/productAdvisor";
import { listingHtml, type AdvisorResult } from "@/lib/productAdvisorResult";
import { toast } from "sonner";

export const Route = createFileRoute("/product-advisor")({
  head: () => ({ meta: [{ title: "مستشار المنتجات — SODFA" }] }),
  component: ProductAdvisorPage,
});
const card = "rounded-2xl border border-zinc-800 bg-[#111114] p-4 sm:p-5 min-w-0";
const input =
  "h-10 w-full min-w-0 rounded-lg border border-zinc-700 bg-[#18181b] px-3 text-sm text-white";
const line = "text-sm leading-7 text-zinc-300";
const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " ج.م";
const pct = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";
const quantities = [1, 2, 4] as const;
type Qty = (typeof quantities)[number];
type Pack = {
  packaging: string;
  weight: string;
  l: string;
  w: string;
  h: string;
  shipping: string;
  credit: string;
  extra: string;
};
const blankPack = (): Pack => ({
  packaging: "",
  weight: "",
  l: "",
  w: "",
  h: "",
  shipping: "",
  credit: "0",
  extra: "0",
});
function Field({
  label,
  value,
  onChange,
  hint,
  max = 1000000,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  max?: number;
}) {
  return (
    <label className="block min-w-0 space-y-1.5 text-xs text-zinc-400">
      <span>{label}</span>
      <Input
        dir="ltr"
        className={input}
        type="number"
        min="0"
        max={max}
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="—"
      />
      {hint && <span className="block text-[11px]">{hint}</span>}
    </label>
  );
}
function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "good" | "bad";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-zinc-800 bg-[#18181b] px-4 py-3">
      <p className="text-xs text-zinc-400">{label}</p>
      <p
        className={`mt-2 text-xl font-bold break-words ${tone === "good" ? "text-emerald-400" : tone === "bad" ? "text-rose-400" : "text-zinc-100"}`}
      >
        {value}
      </p>
    </div>
  );
}
function Section({
  title,
  children,
  icon: Icon,
}: {
  title: string;
  children: React.ReactNode;
  icon?: typeof Sparkles;
}) {
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-bold text-lg mb-4">
        {Icon && <Icon className="size-5 text-fuchsia-400" />}
        {title}
      </h2>
      {children}
    </section>
  );
}
function ProductAdvisorPage() {
  const { selectedCompany, selectedCompanyId } = useCompany();
  return (
    <AppShell title="مستشار المنتجات">
      <div dir="rtl" className="space-y-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Sparkles className="text-fuchsia-400" /> مستشار المنتجات الذكي
            </h1>
            <p className="mt-2 text-sm text-zinc-400">
              تحليل السوق وإعداد قائمة أمازون وتسعير كل منتج من مخزون {selectedCompany.name}.
            </p>
          </div>
          <span className="text-sm rounded-full border border-fuchsia-800 bg-fuchsia-950/40 text-fuchsia-200 px-3 py-1">
            {selectedCompany.name}
          </span>
        </div>
        <CompanyProducts key={selectedCompanyId} companyId={selectedCompanyId} />
      </div>
    </AppShell>
  );
}
function CompanyProducts({
  companyId,
}: {
  companyId: ReturnType<typeof useCompany>["selectedCompanyId"];
}) {
  const inventory = useInventory(companyId);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const products = inventory.data ?? [];
  const product = products.find((p) => p.product_id === selected);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) =>
        [p.product_name, p.name_ar, p.name_en, p.barcode].some((s) => s?.toLowerCase().includes(q)),
      )
      .slice(0, 100);
  }, [products, search]);
  return (
    <>
      <Section title="اختيار منتج" icon={Search}>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <label className="space-y-1 text-xs text-zinc-400">
            بحث بالاسم أو الباركود
            <Input
              className={input}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="اكتب اسم المنتج"
            />
          </label>
          <label className="space-y-1 text-xs text-zinc-400">
            منتجات الشركة
            <select
              className={input}
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              disabled={inventory.isLoading || inventory.isError}
            >
              <option value="">اختر منتجًا من المخزون</option>
              {product && !matches.some((p) => p.product_id === selected) && (
                <option value={selected}>{product.product_name}</option>
              )}
              {matches.map((p) => (
                <option key={p.product_id} value={p.product_id}>
                  {p.product_name} — {p.barcode}
                </option>
              ))}
            </select>
          </label>
        </div>
        {inventory.isLoading && <p className={line}>جاري تحميل المنتجات...</p>}
        {inventory.isError && (
          <div className="text-rose-300 text-sm mt-3">
            تعذر تحميل المنتجات.{" "}
            <button className="underline" onClick={() => inventory.refetch()}>
              أعد المحاولة
            </button>
          </div>
        )}
        {!inventory.isLoading && !inventory.isError && (
          <p className="text-xs text-zinc-500 mt-3">
            {matches.length} من {products.length} منتج. استخدم البحث للوصول لأي منتج.
          </p>
        )}
      </Section>
      {product ? (
        <Advisor key={companyId + product.product_id} product={product} companyId={companyId} />
      ) : (
        <div className="py-12 text-center text-zinc-400 border border-dashed rounded-2xl border-zinc-700">
          <PackageCheck className="mx-auto mb-3 size-8 text-zinc-500" />
          اختار المنتج لعرض بياناته وبدء التحليل والتسعير.
        </div>
      )}
    </>
  );
}
async function fromStoredImage(url: string) {
  for (const candidate of imageCandidates(url)) {
    if (
      !/^https:\/\//i.test(candidate) &&
      !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(candidate)
    )
      continue;
    try {
      const res = await fetch(candidate, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const blob = await res.blob();
      const compressed = await compressImage(new File([blob], "product", { type: blob.type }));
      return (
        "data:image/webp;base64," +
        (await fileToBase64(new File([compressed], "product.webp", { type: "image/webp" })))
      );
    } catch {
      /* try next candidate; never upload to storage */
    }
  }
  return undefined;
}
function Advisor({ product, companyId }: { product: Product; companyId: string }) {
  const imageUrl = product.primary_image_url || product.image_url || "";
  const [facts, setFacts] = useState("");
  const [localImage, setLocalImage] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AdvisorResult | null>(null);
  const [category, setCategory] = useState("");
  const [manual, setManual] = useState(false);
  const [manualRate, setManualRate] = useState("");
  const [manualMin, setManualMin] = useState("");
  const [cost, setCost] = useState(product.price > 0 ? String(product.price) : "");
  const [sale, setSale] = useState(
    product.selling_price != null && product.selling_price > 0 ? String(product.selling_price) : "",
  );
  const [vat, setVat] = useState("");
  const [ads, setAds] = useState("");
  const [conversion, setConversion] = useState("");
  const [target, setTarget] = useState("15");
  const [fulfillment, setFulfillment] = useState("easy");
  const [packs, setPacks] = useState<Record<Qty, Pack>>({
    1: blankPack(),
    2: blankPack(),
    4: blankPack(),
  });
  const [discounts, setDiscounts] = useState({ 2: "5", 4: "10" });
  const [tab, setTab] = useState<"market" | "listing" | "ads" | "creative">("market");
  const currentCategory = AMAZON_CATEGORIES.find((c) => c.id === category);
  const referral = {
    categoryId: category,
    manualRate: manual ? nonnegative(manualRate) : null,
    manualMin: manual ? nonnegative(manualMin) : null,
  };
  const validReferral = manual
    ? referral.manualRate !== null && referral.manualMin !== null && referral.manualRate <= 100
    : !!currentCategory && currentCategory.rate !== null;
  function setPack(q: Qty, key: keyof Pack, value: string) {
    setPacks((p) => ({ ...p, [q]: { ...p[q], [key]: value } }));
  }
  function shipping(q: Qty) {
    const p = packs[q],
      entered = nonnegative(p.shipping);
    if (p.shipping.trim()) return entered;
    if (fulfillment !== "easy") return null;
    const w = nonnegative(p.weight),
      sides = [p.l, p.w, p.h].map(nonnegative);
    return w === null || sides.some((v) => v === null) ? null : easyShipFee(w, sides as number[]);
  }
  function offer(q: Qty): Offer | null {
    const p = packs[q],
      u = nonnegative(cost),
      pv = nonnegative(vat),
      ad = nonnegative(ads),
      margin = nonnegative(target),
      pk = nonnegative(p.packaging),
      sh = shipping(q),
      credit = nonnegative(p.credit),
      extra = nonnegative(p.extra);
    if (
      !validReferral ||
      u === null ||
      pv === null ||
      ad === null ||
      margin === null ||
      pk === null ||
      sh === null ||
      credit === null ||
      extra === null ||
      pv > 100 ||
      ad >= 100 ||
      margin >= 100
    )
      return null;
    return {
      qty: q,
      unitCost: u,
      packaging: pk,
      shipping: sh,
      shippingCredit: credit,
      extra,
      vat: pv,
      ads: ad,
      target: margin,
      referral,
      amazonShipping: fulfillment !== "self",
    };
  }
  const conversionRate = nonnegative(conversion);
  const single = offer(1),
    price = nonnegative(sale),
    current = single && price !== null ? offerAt(price, single) : null;
  const min = single ? minimumPrice(single, 0) : null,
    targetPrice = single ? minimumPrice(single, single.target) : null;
  const recommended = targetPrice;
  const rawMarket = marketPriceAdvice(targetPrice, result?.competitors ?? []);
  const marketScenario =
    single && rawMarket?.price != null ? offerAt(rawMarket.price, single) : null;
  const market = rawMarket && {
    ...rawMarket,
    price:
      marketScenario && single && marketScenario.margin + 1e-7 >= single.target
        ? rawMarket.price
        : null,
  };
  async function chooseImage(file: File) {
    setPreparing(true);
    setError("");
    try {
      const b = await compressImage(file);
      setLocalImage(
        "data:image/webp;base64," +
          (await fileToBase64(new File([b], "product.webp", { type: "image/webp" }))),
      );
    } catch {
      setError("تعذر تجهيز الصورة. اختر JPG أو PNG أو WebP حتى 20 MB.");
    } finally {
      setPreparing(false);
    }
  }
  async function analyze() {
    if (loading || !consent) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const { data, error: authError } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (authError || !token) throw new Error("سجل الدخول مرة أخرى.");
      const image = localImage || (imageUrl ? await fromStoredImage(imageUrl) : undefined);
      // Do not silently substitute a name-only review when the user expects the photo.
      if (imageUrl && !image) {
        setError("تعذر قراءة صورة المخزون للـAI. اختر الصورة من جهازك أو اضغط «تحليل بالاسم فقط».");
        return;
      }
      await runAnalysis(token, image);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر إتمام التحليل.");
    } finally {
      setLoading(false);
    }
  }
  async function runAnalysis(token: string, image?: string) {
    const r = await fetch("/api/product-advisor", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        companyId,
        productId: product.product_id,
        facts,
        image,
        consent: true,
      }),
      signal: AbortSignal.timeout(115000),
    });
    const response = await r.json();
    if (!r.ok) throw new Error(response.error || "تعذر البحث.");
    const a = response as AdvisorResult;
    setResult(a);
    setTab("market");
    if (a.categoryId && !manual) setCategory(a.categoryId);
  }
  async function nameOnly() {
    if (loading || !consent) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.access_token) throw new Error("سجل الدخول مرة أخرى.");
      await runAnalysis(data.session.access_token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر التحليل.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="space-y-5">
      <Section title="بيانات المنتج والبحث" icon={Sparkles}>
        <div className="grid gap-5 lg:grid-cols-[200px_1fr]">
          <div className="space-y-3">
            <ProductImage
              url={localImage || imageUrl}
              alt={product.product_name}
              className="aspect-square w-full bg-white rounded-xl"
            />
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-700 p-2 text-xs hover:bg-zinc-800">
              <ImagePlus className="size-4" />{" "}
              {preparing ? "جاري تجهيز الصورة…" : "اختيار صورة أخرى للتحليل"}
              <input
                type="file"
                className="sr-only"
                accept="image/jpeg,image/png,image/webp"
                disabled={loading || preparing}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void chooseImage(f);
                  e.target.value = "";
                }}
              />
            </label>
            {localImage && (
              <button
                className="text-xs underline text-zinc-400"
                onClick={() => setLocalImage(undefined)}
                disabled={loading}
              >
                استخدام صورة المخزون
              </button>
            )}
            <p className="text-xs text-zinc-500">الصورة تُضغط ولا تُحفظ في المخزون.</p>
          </div>
          <div className="space-y-4">
            <div>
              <h3 className="font-bold text-xl">{product.product_name}</h3>
              <p className="text-xs text-zinc-500 mt-1" dir="ltr">
                {product.barcode}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <Stat label="تكلفة الوحدة المسجلة" value={money(product.price)} />
              <Stat label="سعر البيع المسجل" value={money(product.selling_price)} />
              <Stat label="المتبقي" value={String(product.remaining_qty)} />
            </div>
            <label className="block space-y-2 text-sm text-zinc-300">
              معلومات مؤكدة عن المنتج (اختياري)
              <textarea
                className="w-full rounded-lg border border-zinc-700 bg-[#18181b] p-3 text-sm min-h-20"
                maxLength={1000}
                value={facts}
                disabled={loading}
                onChange={(e) => setFacts(e.target.value)}
                placeholder="المقاس الحقيقي، الخامة، محتويات العبوة، الألوان المتاحة… بدون بيانات عملاء أو معلومات خاصة"
              />
            </label>
            <label className="flex gap-2 items-start text-xs text-zinc-400 leading-6">
              <input
                type="checkbox"
                className="mt-1.5 accent-fuchsia-500"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                disabled={loading}
              />
              أوافق على إرسال اسم المنتج وصورته والمعلومات المدخلة إلى خدمة الذكاء الاصطناعي والبحث.
              قد يستهلك التحليل رصيد AI؛ لا تُرسل إليه تكاليف المخزون أو بيانات العملاء.
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                className="bg-fuchsia-700 hover:bg-fuchsia-600 text-white"
                disabled={!consent || loading || preparing}
                onClick={() => void analyze()}
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {loading ? "جاري التحليل والبحث…" : "تحليل المنتج والبحث المباشر"}
              </Button>
              <Button
                variant="outline"
                className="border-zinc-700 bg-zinc-900"
                disabled={!consent || loading || preparing}
                onClick={() => void nameOnly()}
              >
                تحليل بالاسم فقط
              </Button>
            </div>
            {result && (
              <a className="inline-flex text-sm text-fuchsia-300 underline" href="#advisor-results">
                عرض نتائج البحث وقائمة أمازون ↓
              </a>
            )}
            {loading && (
              <p className="text-xs text-zinc-400" role="status">
                قد يستغرق البحث نحو دقيقة أو أكثر. لن يغير أي بيانات.
              </p>
            )}
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-rose-950/50 border border-rose-900 p-3 text-rose-200 text-sm"
              >
                <AlertCircle className="size-4 mt-0.5 shrink-0" />
                {error}
              </div>
            )}
          </div>
        </div>
      </Section>
      <Section title="حاسبة التسعير والربحية" icon={Calculator}>
        <p className="text-xs text-zinc-400 mb-4 leading-6">
          جدول أمازون مصر العام — مراجعة {FEE_CHECKED}. الرسوم تقديرية قبل الضريبة؛ راجع فئة المنتج
          والرسوم الفعلية في Seller Central.{" "}
          <a
            className="text-fuchsia-300 underline"
            href={AMAZON_FEE_SOURCE}
            target="_blank"
            rel="noreferrer"
          >
            المصدر الرسمي <ExternalLink className="inline size-3" />
          </a>
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <label className="space-y-1.5 text-xs text-zinc-400">
            فئة أمازون (تأكيد قبل الحساب)
            <select
              className={input}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">اختر الفئة</option>
              {AMAZON_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ar} · {c.en}{" "}
                  {c.rate === null ? "— راجع الرسوم" : c.tier ? "— شرائح" : "— " + c.rate + "%"}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-zinc-400">
            طريقة الشحن
            <select
              className={input}
              value={fulfillment}
              onChange={(e) => {
                setFulfillment(e.target.value);
                setPacks((p) => ({
                  1: { ...p[1], shipping: "" },
                  2: { ...p[2], shipping: "" },
                  4: { ...p[4], shipping: "" },
                }));
              }}
            >
              <option value="easy">Amazon Easy Ship</option>
              <option value="fba">FBA — رسوم فعلية يدوية</option>
              <option value="self">Self Ship — تكلفة الناقل</option>
            </select>
          </label>
          <Field label="تكلفة القطعة (ج.م)" value={cost} onChange={setCost} />
          <Field label="سعر بيع القطعة الحالي / المقترح" value={sale} onChange={setSale} />
          <Field
            label="ضريبة القيمة المضافة على رسوم أمازون (%)"
            value={vat}
            onChange={setVat}
            max={100}
            hint="أدخل النسبة الفعلية أو 0 إذا لا تنطبق"
          />
          <Field
            label="إعلان كنسبة من إجمالي سعر المنتج (%)"
            value={ads}
            onChange={setAds}
            max={99}
            hint="TACOS متوقع، وليس ACOS"
          />
          <Field
            label="هامش الربح المستهدف (%)"
            value={target}
            onChange={setTarget}
            max={99}
            hint="افتراضي 15%، قابل للتعديل"
          />
          <label className="flex gap-2 items-center self-center text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={manual}
              onChange={(e) => setManual(e.target.checked)}
              className="accent-fuchsia-500"
            />
            إدخال عمولة فعلية يدويًا
          </label>
        </div>
        {manual && (
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            <Field
              label="نسبة العمولة الفعلية (%)"
              value={manualRate}
              onChange={setManualRate}
              max={100}
            />
            <Field label="الحد الأدنى للعمولة (ج.م)" value={manualMin} onChange={setManualMin} />
          </div>
        )}
        {currentCategory && (
          <p className="text-xs mt-3 text-fuchsia-200">
            {currentCategory.rate === null
              ? "رسوم هذه الفئة غير محسومة بسبب عروض منتهية في الجدول؛ أدخل العمولة الفعلية."
              : currentCategory.tier === "grocery"
                ? "البقالة: 4% حتى 250 ج.م؛ 10% على الإجمالي بعد ذلك."
                : currentCategory.tier === "portion1000"
                  ? "15% حتى 1,000 ج.م و8% على الجزء الزائد (حد أدنى 5 ج.م)."
                  : currentCategory.tier === "portion5000"
                    ? "19% حتى 5,000 ج.م و5% على الجزء الزائد (حد أدنى 5 ج.م)."
                    : `العمولة ${currentCategory.rate}% بحد أدنى ${currentCategory.min} ج.م.`}
          </p>
        )}
        <p className="mt-4 text-xs text-zinc-400 leading-6">
          الإيراد = سعر المنتج + الشحن المحصل منك للطلب (إن وجد). العمولة على الإجمالي. أدخل تكلفة
          كل عبوة بالكامل، ووزن الطرد المحاسبي بعد التغليف والأبعاد الفعلية، أو رسوم الشحن من حسابك.
          أضف احتياطي المرتجعات والتخزين وأي مصاريف أخرى لكل طلب. لا تحسب الحاسبة ضرائب الدخل أو
          المبيعات المستحقة على المنتج.
        </p>
        <div className="grid lg:grid-cols-3 gap-3 mt-4">
          {quantities.map((q) => {
            const p = packs[q];
            return (
              <div key={q} className="rounded-xl border border-zinc-800 bg-[#151518] p-3 space-y-3">
                <h3 className="font-bold">
                  {q === 1 ? "قطعة واحدة" : q + " قطع"}{" "}
                  <span className="font-normal text-xs text-zinc-500">لكل عبوة</span>
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label="مواد التغليف"
                    value={p.packaging}
                    onChange={(v) => setPack(q, "packaging", v)}
                  />
                  <Field
                    label="مصاريف إضافية"
                    value={p.extra}
                    onChange={(v) => setPack(q, "extra", v)}
                  />
                  <Field
                    label="الشحن المحصل من العميل"
                    value={p.credit}
                    onChange={(v) => setPack(q, "credit", v)}
                  />
                  <Field
                    label={fulfillment === "self" ? "تكلفة الناقل النهائية" : "رسوم الشحن قبل VAT"}
                    value={p.shipping}
                    onChange={(v) => setPack(q, "shipping", v)}
                    hint={
                      fulfillment === "easy" ? "اتركها فارغة لحساب Easy Ship" : "أدخل قيمة فعلية"
                    }
                  />
                </div>
                {fulfillment === "easy" && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field
                      label="الوزن المحاسبي (كجم)"
                      value={p.weight}
                      onChange={(v) => setPack(q, "weight", v)}
                    />
                    {(["l", "w", "h"] as const).map((k, i) => (
                      <Field
                        key={k}
                        label={["الطول (سم)", "العرض (سم)", "الارتفاع (سم)"][i]!}
                        value={p[k]}
                        onChange={(v) => setPack(q, k, v)}
                      />
                    ))}
                  </div>
                )}
                <div className="flex justify-between text-sm border-t border-zinc-800 pt-2">
                  <span className="text-zinc-400">رسوم الشحن</span>
                  <strong>{money(shipping(q))}</strong>
                </div>
                {q !== 1 && (
                  <Field
                    label="الخصم المستهدف عن سعر المفرد (%)"
                    value={discounts[q]}
                    onChange={(v) => setDiscounts((d) => ({ ...d, [q]: v }))}
                    max={99}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mt-4">
          <Stat label="نقطة التعادل / أقل سعر" value={money(min)} />
          <Stat
            label="سعر يحقق الهامش المستهدف"
            value={money(recommended)}
            tone={recommended != null ? "good" : "default"}
          />
          <Stat
            label="ربح القطعة بالسعر المدخل"
            value={money(current?.profit)}
            tone={current ? (current.profit >= 0 ? "good" : "bad") : "default"}
          />
          <Stat
            label="هامش الربح الفعلي المتوقع"
            value={pct(current?.margin)}
            tone={current ? (current.margin >= 0 ? "good" : "bad") : "default"}
          />
        </div>
        {result && (
          <div className="mt-4 rounded-xl border border-fuchsia-900/70 bg-fuchsia-950/20 p-4">
            <h3 className="font-bold text-fuchsia-200 mb-2">سعر اختبار السوق المصري</h3>
            {market ? (
              <>
                <p className={line}>
                  نطاق {market.count} عروض مفردة قابلة للمقارنة: {money(market.low)} —{" "}
                  {money(market.high)} · الوسيط {money(market.median)}.
                </p>
                {market.price !== null ? (
                  <>
                    <p className="text-xl font-bold text-emerald-300 mt-2">{money(market.price)}</p>
                    <p className="text-xs text-zinc-400">
                      اقتراح اختباري يحافظ على الحد المالي مع مراعاة وسيط السوق. تحقق من تطابق
                      المنتج فعليًا.
                    </p>
                    <Button
                      className="mt-3 bg-fuchsia-700"
                      onClick={() => setSale(String(market.price))}
                    >
                      اختبار السعر في الحاسبة
                    </Button>
                  </>
                ) : (
                  <p className="text-amber-300 text-sm mt-2">
                    {targetPrice === null
                      ? "أكمل مدخلات الحاسبة لتحديد السعر."
                      : "السعر المقارن لا يحقق هامشك بأمان؛ راجع التكلفة والتغليف والإعلانات أو تمييز المنتج قبل البيع."}
                  </p>
                )}
              </>
            ) : (
              <p className={line}>
                لا توجد عروض مصرية مفردة متطابقة على الأرجح كافية (عرضان على الأقل). استخدم السعر
                المالي المستهدف وقارن يدويًا، بدل اقتراح سعر سوق غير مؤكد.
              </p>
            )}
          </div>
        )}
        {!single ? (
          <p role="status" className="text-amber-300 text-sm mt-3">
            أكمل الفئة والعمولة والتغليف والشحن والضريبة والإعلان لإظهار سعر محسوب، بدل التخمين.
          </p>
        ) : !recommended ? (
          <p className="text-rose-300 text-sm mt-3">
            المدخلات الحالية لا تسمح بسعر يحقق الهامش المستهدف ضمن نطاق الحاسبة.
          </p>
        ) : null}
        {current && (
          <div className="mt-4 rounded-xl border border-zinc-800 p-3 grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
            <div>
              العمولة <b className="block">{money(current.fee)}</b>
            </div>
            <div>
              ضريبة الرسوم <b className="block">{money(current.feeVat)}</b>
            </div>
            <div>
              الإعلان المتوقع <b className="block">{money(current.adCost)}</b>
            </div>
            <div>
              أقصى إعلان للطلب لتحقيق الهامش <b className="block">{money(current.maxAds)}</b>
            </div>
            <div>
              أقصى TACOS قبل الخسارة <b className="block">{pct(current.breakEvenAdsPct)}</b>
            </div>
          </div>
        )}
        {current && price !== null && price > 0 && (
          <div className="mt-4 rounded-xl border border-zinc-800 p-4">
            <h3 className="font-bold mb-3">حدود الإعلان المربح للمنتج</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
              <Stat
                label="سقف ACOS للطلب الممول لتحقيق الهامش"
                value={pct((current.maxAds / price) * 100)}
              />
              <Stat
                label="أقل ROAS مستهدف"
                value={
                  current.maxAds > 0
                    ? (price / current.maxAds).toFixed(2) + "×"
                    : "لا مساحة للإعلان"
                }
              />
              <Field
                label="نسبة تحويل النقرات إلى طلبات (%)"
                value={conversion}
                onChange={setConversion}
                max={100}
                hint="اختياري من تقرير الحملة الفعلي"
              />
              <Stat
                label="متوسط CPC الأقصى لتحقيق الهامش"
                value={
                  conversionRate !== null && conversionRate <= 100
                    ? money(Math.floor(current.maxAds * conversionRate + 1e-7) / 100)
                    : "—"
                }
              />
            </div>
            <p className="text-xs text-zinc-400 mt-3 leading-6">
              هذه الحدود للطلب الممول المفرد بالقيمة المدخلة؛ ACOS وROAS الفعليان من مبيعات الإعلان
              فقط، بينما TACOS من إجمالي المبيعات. راجع المرتجعات ونسبة التحويل الفعلية، ولا تعتبر
              الحد الأقصى عرض سعر للنقرة أو ميزانية تلقائية.
            </p>
          </div>
        )}
        {recommended !== null && price !== null && price > 0 && price < recommended && (
          <p className="text-amber-300 mt-3 text-sm">
            السعر المدخل أقل من السعر المطلوب لتحقيق هامشك بمقدار {money(recommended - price)}. قارن
            بالسوق قبل تغييره.
          </p>
        )}
        <h3 className="font-bold mt-6 mb-3">عروض الكميات</h3>
        <p className="text-xs text-zinc-400 mb-3">
          بالمقارنة مع سعر المفرد المدخل. يُقترح خصم حقيقي فقط إذا حافظت العبوة على هامش الربح
          المستهدف.
        </p>
        <div className="grid md:grid-cols-2 gap-3">
          {([2, 4] as const).map((q) => {
            const o = offer(q),
              d = nonnegative(discounts[q]),
              bundle = o && price && d !== null && d < 100 ? bundlePrice(o, price, d) : null;
            return (
              <div key={q} className="rounded-xl border border-zinc-800 p-4">
                <h4 className="font-bold mb-2">عرض {q} قطع</h4>
                <div className="text-xs text-zinc-400">
                  حد سعر العبوة لتحقيق الهامش: {money(o ? minimumPrice(o, o.target) : null)}
                </div>
                {bundle ? (
                  <>
                    <p className="text-2xl text-emerald-400 font-bold mt-2">
                      {money(bundle.price)}
                    </p>
                    <p className="text-sm text-zinc-300 mt-2">
                      سعر القطعة {money(bundle.price / q)} · وفر العميل {money(bundle.savings)} (
                      {pct(bundle.discount)})
                    </p>
                    <p className="text-xs text-zinc-400">
                      ربح العبوة {money(bundle.profit)} · هامش {pct(bundle.margin)}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-amber-300">
                    {o && price && d !== null
                      ? "لا يوجد خصم آمن بالمدخلات الحالية."
                      : "أكمل تكلفة وشحن العبوة وسعر القطعة."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-zinc-500 mt-3">
          هذه تقديرات مساهمة للطلب قبل التكاليف العامة غير المدخلة، وليست صافي ربح محاسبيًا. لا
          تُنشئ أو تعدّل أسعارًا أو عروضًا تلقائيًا.
        </p>
      </Section>
      {result && (
        <div id="advisor-results" className="scroll-mt-24">
          <Section title="نتائج المستشار" icon={Globe2}>
            <div className="flex flex-wrap gap-2 text-xs text-zinc-400 mb-4">
              <span className="rounded-full border border-emerald-800 bg-emerald-950/40 px-3 py-1 text-emerald-300">
                بحث مباشر مكتمل
              </span>
              <span className="rounded-full border border-zinc-700 px-3 py-1">
                {result.imageAnalyzed ? "تم إرسال الصورة للتحليل" : "تحليل بالاسم فقط"}
              </span>
              <span className="self-center">
                {new Date(result.searchedAt).toLocaleString("ar-EG", { timeZone: "Africa/Cairo" })}
              </span>
            </div>
            <div className="rounded-xl bg-[#18181b] border border-zinc-800 p-4 mb-4">
              <h3 className="font-bold">تعريف المنتج والفئة المقترحة</h3>
              <p className={line}>{result.identification}</p>
              <p className={line}>{result.categoryReason}</p>
              {result.unknowns.length > 0 && (
                <>
                  <p className="text-amber-300 text-sm mt-2">بيانات تحتاج التأكيد قبل النشر:</p>
                  <Bullets items={result.unknowns} />
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-3 mb-4">
              {(
                [
                  ["market", "السوق والمنافسون"],
                  ["listing", "قائمة أمازون"],
                  ["ads", "الإعلانات"],
                  ["creative", "الصور والتغليف والعروض"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`rounded-lg px-3 py-2 text-sm ${tab === id ? "bg-fuchsia-800 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "market" && (
              <div className="space-y-5">
                <p className={line}>{result.marketSummary}</p>
                {(["egypt", "international"] as const).map((m) => (
                  <div key={m}>
                    <h3 className="font-bold mb-2">
                      {m === "egypt" ? "السوق المصري" : "الأسواق العالمية"}
                    </h3>
                    <div className="space-y-2">
                      {result.competitors
                        .filter((c) => c.market === m)
                        .map((c, i) => (
                          <div
                            key={i}
                            className="rounded-xl border border-zinc-800 p-3 grid sm:grid-cols-[1fr_auto] gap-2"
                          >
                            <div>
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-fuchsia-300 font-semibold hover:underline"
                              >
                                {c.name} <ExternalLink className="inline size-3" />
                              </a>
                              <p className="text-xs text-zinc-400 mt-1">
                                {c.match === "similar"
                                  ? "مشابه، ليس تطابقًا مؤكدًا"
                                  : "متطابق على الأرجح، يحتاج تحقق"}{" "}
                                · {c.pack}
                              </p>
                              <p className={line}>{c.observation}</p>
                            </div>
                            <div className="font-bold text-xl" dir="ltr">
                              {c.price == null
                                ? "سعر غير متاح"
                                : c.price.toLocaleString("en-US") + " " + c.currency}
                            </div>
                          </div>
                        ))}
                      {!result.competitors.some((c) => c.market === m) && (
                        <p className="text-sm text-zinc-400">
                          لا توجد نتائج موثقة كافية في هذه الجولة.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                <div>
                  <h3 className="font-bold mb-2">ملاحظات من مراجعات العملاء</h3>
                  {result.reviews.length ? (
                    result.reviews.map((r, i) => (
                      <p key={i} className={line}>
                        {r.theme}{" "}
                        <a
                          className="text-fuchsia-300 underline"
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          المصدر
                        </a>
                      </p>
                    ))
                  ) : (
                    <p className={line}>لم يتم الوصول إلى مراجعات قابلة للتوثيق.</p>
                  )}
                </div>
                <h3 className="font-bold">فرصة تمييز المنتج</h3>
                <p className={line}>{result.positioning}</p>
                <p className="text-xs text-zinc-500">
                  الأسعار ملاحظات بحث وليست أسعارًا مضمونة؛ راجع العبوة والتوفر والشحن والتاريخ في
                  الرابط. لا تربط سعر السوق تلقائيًا بسعر البيع.
                </p>
              </div>
            )}
            {tab === "listing" && (
              <div className="space-y-4">
                <CopyBox title="العنوان المقترح" content={result.title} />
                <CopyBox title="الوصف (HTML جاهز للنسخ)" content={listingHtml(result)} />
                <CopyBox title="نقاط التعداد" content={result.bullets.join("\n")} />
                <CopyBox
                  title={`الكلمات المفتاحية (${result.keywords.length}/500 حرف)`}
                  content={result.keywords}
                />
                <p className="text-xs text-amber-300">
                  راجع المقاسات والخامات والمحتويات قبل النشر. لا تُستخدم مواصفات غير مؤكدة.
                </p>
              </div>
            )}
            {tab === "ads" && (
              <div className="space-y-4">
                <p className={line}>{result.campaign}</p>
                <TextBlock title="الحملة التلقائية" content={result.automatic} />
                <TextBlock title="الحملة اليدوية واستهداف المنتجات" content={result.manual} />
                <CopyBox title="كلمات استهداف مقترحة" content={result.adKeywords.join("\n")} />
                <CopyBox title="كلمات سلبية مرشحة للمراجعة" content={result.negatives.join("\n")} />
                <TextBlock title="فكرة إعلان ومحتوى" content={result.creative} />
                <p className="text-sm text-zinc-400">
                  سقف الإعلان للحفاظ على الهامش محسوب في الحاسبة. لا تنشئ الصفحة حملات أو تنفق
                  ميزانية.{" "}
                  <a
                    className="underline text-fuchsia-300"
                    href={AMAZON_ADS_SOURCE}
                    target="_blank"
                    rel="noreferrer"
                  >
                    دليل استهداف Amazon Ads
                  </a>
                </p>
              </div>
            )}
            {tab === "creative" && (
              <div className="space-y-4">
                <h3 className="font-bold">خطة تصوير المنتج</h3>
                <Bullets items={result.photos} />
                <TextBlock title="مواد التغليف واختبارها" content={result.packaging} />
                <TextBlock title="مفرد أو مجموعات" content={result.bundles} />
                <h3 className="font-bold">خطوات التنفيذ</h3>
                <Bullets items={result.nextSteps} />
              </div>
            )}
            <details className="mt-5 border-t border-zinc-800 pt-3 text-sm">
              <summary className="cursor-pointer text-zinc-300">
                مصادر البحث ({result.sources.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {result.sources.map((s) => (
                  <li key={s.url}>
                    <a
                      className="text-fuchsia-300 break-all hover:underline"
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {s.title} <ExternalLink className="inline size-3" />
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          </Section>
        </div>
      )}
    </div>
  );
}
function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc list-inside space-y-1 text-sm leading-7 text-zinc-300">
      {items.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ul>
  );
}
function TextBlock({ title, content }: { title: string; content: string }) {
  return (
    <div>
      <h3 className="font-bold mb-1">{title}</h3>
      <p className={line + " whitespace-pre-wrap"}>{content}</p>
    </div>
  );
}
function CopyBox({ title, content }: { title: string; content: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="font-bold text-sm">{title}</h3>
        <Button
          size="sm"
          variant="outline"
          className="bg-zinc-900 border-zinc-700"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(content);
              toast.success("تم النسخ");
            } catch {
              toast.error("تعذر النسخ، حدد النص وانسخه يدويًا.");
            }
          }}
        >
          <Copy className="size-4" />
          نسخ
        </Button>
      </div>
      <div className="whitespace-pre-wrap break-words text-sm leading-7 text-zinc-300" dir="auto">
        {content}
      </div>
    </div>
  );
}

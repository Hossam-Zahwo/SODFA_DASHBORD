import { test } from "node:test";
import assert from "node:assert/strict";
import {
  referralFee,
  easyShipFee,
  minimumPrice,
  offerAt,
  bundlePrice,
  type Offer,
} from "../src/lib/productAdvisor";
import { handleProductAdvisor, parseGateway } from "../src/lib/productAdvisorServer";
import { listingHtml, normalizeKeywords } from "../src/lib/productAdvisorResult";

const ref = (categoryId: string) => ({ categoryId, manualRate: null, manualMin: null });
const base: Offer = {
  qty: 1,
  unitCost: 80,
  packaging: 5,
  shipping: 51,
  shippingCredit: 0,
  extra: 3,
  vat: 14,
  ads: 12,
  target: 15,
  referral: ref("kitchen"),
  amazonShipping: true,
};
test("official fees, tiers, minimum, expired promotion manual", () => {
  assert.equal(referralFee(50, ref("home")), 6.5);
  assert.equal(referralFee(10, ref("kitchen")), 5);
  assert.equal(referralFee(200, ref("kitchen")), 23);
  assert.equal(referralFee(1500, ref("electronics-accessories")), 190);
  assert.equal(referralFee(6000, ref("jewelry")), 1000);
  assert.equal(referralFee(250, ref("grocery")), 10);
  assert.equal(referralFee(251, ref("grocery")), 25.1);
  assert.equal(referralFee(200, ref("apparel")), null);
  assert.equal(referralFee(200, { categoryId: "apparel", manualRate: 15, manualMin: 5 }), 30);
});
test("Easy Ship uses packed weight and ordered dimensions", () => {
  assert.equal(easyShipFee(0.25, [26, 34, 45]), 45.5);
  assert.equal(easyShipFee(0.25001, [26, 34, 45]), 51);
  assert.equal(easyShipFee(1, [10, 20, 30]), 53);
  assert.equal(easyShipFee(1.5, [10, 20, 30]), 57.5);
  assert.equal(easyShipFee(1.501, [10, 20, 30]), 59.5);
  assert.equal(easyShipFee(12, [10, 20, 30]), 99.5);
  assert.equal(easyShipFee(0.25, [46, 20, 20]), 55.5);
  assert.equal(easyShipFee(2.01, [46, 20, 20]), 59.5);
  assert.equal(easyShipFee(23, [10, 20, 30]), null);
  assert.equal(easyShipFee(1, [0, 20, 30]), null);
});
test("price covers expenses; never round the target down", () => {
  const r = offerAt(250, base)!;
  assert.equal(r.fee, 28.75);
  assert.equal(r.adCost, 30);
  assert.ok(Math.abs(r.feeVat - 11.165) < 1e-7);
  assert.ok(Math.abs(r.profit - 41.085) < 1e-7);
  const target = minimumPrice(base, 15)!;
  assert.ok(offerAt(target, base)!.margin >= 15 - 1e-7);
  assert.ok(offerAt(target - 0.01, base)!.margin < 15);
  const zero = minimumPrice(base, 0)!;
  assert.ok(offerAt(zero, base)!.profit >= -1e-7);
  assert.ok(offerAt(zero - 0.01, base)!.profit < 0);
  const shippingPaid = { ...base, shippingCredit: 20 };
  assert.equal(offerAt(250, shippingPaid)!.fee, 31.05);
  const external = { ...base, amazonShipping: false };
  assert.ok(Math.abs(offerAt(250, external)!.feeVat - 4.025) < 1e-7);
  assert.equal(minimumPrice({ ...base, ads: 99 }, 15), null);
  const grocery = { ...base, unitCost: 140, referral: ref("grocery") };
  const g = minimumPrice(grocery, 0)!;
  assert.ok(offerAt(g, grocery)!.profit >= -1e-7);
});
test("bundle discount must be real and preserve target", () => {
  const two: Offer = { ...base, qty: 2, packaging: 8, shipping: 53 };
  const b = bundlePrice(two, 250, 5)!;
  assert.ok(b.price < 500 && b.margin >= 15 - 1e-7 && b.savings > 0);
  assert.equal(bundlePrice({ ...two, shipping: 500 }, 250, 5), null);
});
const validAnalysis = {
  categoryId: "kitchen",
  categoryReason: "مقترح",
  identification: "منتج تجريبي",
  unknowns: ["المقاس"],
  competitors: [
    {
      name: "QA listing",
      market: "egypt",
      match: "similar",
      price: 200,
      currency: "EGP",
      pack: "واحدة",
      url: "https://example.com/item",
      observation: "سعر ظاهر",
    },
    {
      name: "Fake",
      market: "international",
      match: "similar",
      price: 100,
      currency: "USD",
      pack: "واحد",
      url: "https://invented.invalid/p",
      observation: "غير موثق",
    },
  ],
  reviews: [
    { theme: "QA review", url: "https://example.com/item" },
    { theme: "fake", url: "javascript:alert(1)" },
  ],
  marketSummary: "نتيجة تجربة",
  positioning: "تحسين",
  title: "عنوان <script>",
  paragraphs: ["وصف"],
  bullets: ["أ", "ب", "ج", "د", "هـ"],
  keywords: "مطبخ؛ kitchen؛ مطبخ",
  photos: ["صورة"],
  packaging: "تغليف",
  bundles: "عرض",
  campaign: "خطة",
  automatic: "تلقائي",
  manual: "يدوي",
  adKeywords: ["كلمة"],
  negatives: ["سلبية"],
  creative: "إبداع",
  nextSteps: ["تحقق"],
};
const responseFixture = {
  status: "completed",
  output: [
    { type: "web_search_call", status: "completed" },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: JSON.stringify(validAnalysis),
          annotations: [
            { type: "url_citation", url: "https://example.com/item", title: "QA source" },
          ],
        },
      ],
    },
  ],
};
test("rejects invented URLs, unsafe links, search not completed, and unknown categories", () => {
  const a = parseGateway(responseFixture, true);
  assert.equal(a.competitors.length, 1);
  assert.equal(a.reviews.length, 1);
  assert.equal(a.imageAnalyzed, true);
  assert.equal(a.keywords, "مطبخ؛ kitchen");
  assert.ok(listingHtml(a).includes("&lt;script&gt;"));
  assert.ok(!listingHtml(a).includes("<script>"));
  assert.throws(() => parseGateway({ ...responseFixture, status: "incomplete" }, true));
  assert.throws(() =>
    parseGateway({ ...responseFixture, output: responseFixture.output.slice(1) }, true),
  );
  assert.ok(
    normalizeKeywords(Array.from({ length: 140 }, (_, i) => "keyword" + i).join("؛ ")).length <=
      500,
  );
});
const companyId = "c42520ea-c682-4090-a41a-a6b2d03f9087";
const jwt =
  "eyJhbGciOiJIUzI1NiJ9." +
  Buffer.from(JSON.stringify({ sub: "qa-s1" })).toString("base64url") +
  ".test";
const payload = { companyId, productId: "P1", facts: "QA only", consent: true };
function request(body = payload, auth = true) {
  return new Request("https://app.example/api/product-advisor", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: "Bearer " + jwt } : {}),
    },
    body: JSON.stringify(body),
  });
}
test("API verifies scope, opt-in, bounded image and no gateway when disabled; no writes", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const mock = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/profiles?")) return Response.json([{ id: "qa" }]);
    if (String(url).includes("/inventory?"))
      return Response.json([{ product_id: "P1", product_name: "QA name", warehouse: "W1" }]);
    if (String(url).includes("/warehouses?")) return Response.json([{ warehouse_id: "W1" }]);
    return Response.json(responseFixture);
  }) as typeof fetch;
  assert.equal(
    (
      await handleProductAdvisor(
        request(payload, false),
        { enabled: true, credential: "mock" },
        mock,
      )
    ).status,
    401,
  );
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await handleProductAdvisor(
        request({ ...payload, image: "fake" } as typeof payload),
        { enabled: true, credential: "mock" },
        mock,
      )
    ).status,
    400,
  );
  assert.equal(calls.length, 0);
  assert.equal(
    (await handleProductAdvisor(request(), { enabled: false, credential: "" }, mock)).status,
    503,
  );
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => !c.init?.method));
  const result = await handleProductAdvisor(request(), { enabled: true, credential: "mock" }, mock);
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.competitors.length, 1);
  const gateway = calls.at(-1)!;
  assert.ok(gateway.url.includes("ai-gateway.vercel.sh"));
  const body = JSON.parse(String(gateway.init?.body));
  assert.equal(body.model, "openai/gpt-5.4-mini");
  assert.equal(body.max_tool_calls, 4);
  assert.ok(JSON.stringify(body).includes("QA name"));
  assert.ok(!JSON.stringify(body).includes(companyId));
  assert.ok(!JSON.stringify(body).includes(jwt));
  assert.equal(
    (await handleProductAdvisor(request(), { enabled: true, credential: "mock" }, mock)).status,
    429,
  );
  const denied = (async (url: RequestInfo | URL, init?: RequestInit) =>
    String(url).includes("/warehouses?") ? Response.json([]) : mock(url, init)) as typeof fetch;
  assert.equal(
    (await handleProductAdvisor(request(), { enabled: true, credential: "mock" }, denied)).status,
    403,
  );
});

test("price observation requires two distinct likely-same single-unit EGP offers", async () => {
  const { marketPriceAdvice } = await import("../src/lib/productAdvisor");
  const row = {
    market: "egypt",
    match: "likely-same",
    currency: "EGP",
    price: 250,
    quantity: 1,
    url: "https://example.com/one",
  };
  assert.equal(marketPriceAdvice(200, [row, row]), null);
  assert.equal(
    marketPriceAdvice(200, [row, { ...row, url: "https://example.com/two", quantity: 2 }]),
    null,
  );
  const rows = [row, { ...row, url: "https://example.com/two", price: 300 }];
  assert.equal(marketPriceAdvice(200, rows)!.price, 275);
  assert.equal(marketPriceAdvice(280, rows)!.price, 280);
  assert.equal(marketPriceAdvice(301, rows)!.price, null);
});

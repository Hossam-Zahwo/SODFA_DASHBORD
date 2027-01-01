// Temporary, protected preview only. Never part of the production commit.
import { createFileRoute } from "@tanstack/react-router";
import { gatewayConfig, runProductResearch } from "@/lib/productAdvisorServer";
let used = false;
export const Route = createFileRoute("/api/advisor-live-probe-20270101")({
  server: { handlers: { GET: async ({ request }) => {
    if (process.env["VERCEL_ENV"] !== "preview" ||
        process.env["VERCEL_GIT_COMMIT_REF"] !== "qa/product-advisor-live-20270101" ||
        process.env["SODFA_PRODUCT_ADVISOR_AI_ENABLED"] !== "true" ||
        Date.now() > Date.parse("2027-01-01T14:00:00Z")) return new Response("Not found", { status: 404 });
    if(used) return Response.json({status:"already tested"}, {status:429,headers:{"Cache-Control":"no-store"}});
    const cfg = gatewayConfig(request);
    if(!cfg.credential) return Response.json({status:"missing OIDC"}, {status:503,headers:{"Cache-Control":"no-store"}});
    used = true;
    const r = await runProductResearch(cfg.credential,"screen protector iphone 17 pro max","اسم منتج من المخزون فقط. لا تفترض الخامة أو العلامة التجارية.");
    const body = await r.json();
    return Response.json(r.ok ? {status:"ok",searched:body.searchCompleted,category:body.categoryId,competitors:body.competitors.length,reviews:body.reviews.length,sources:body.sources.slice(0,5),title:body.title,bullets:body.bullets?.length} : {status:"failed",code:r.status,error:body.error}, {status:r.status,headers:{"Cache-Control":"private,no-store"}});
  } } }
});

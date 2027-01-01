# Product adviser
New independent route /product-advisor. No DB migrations, writes, or changes to listing prices/ad campaigns. Product reads use existing company-scoped inventory; the endpoint verifies the user's Neon JWT and the warehouse's business_id before any AI request.

## Activation (requires owner approval)
- Vercel AI Gateway project budget: choose and verify a hard limit first; never enable spending implicitly. OIDC must be enabled in project's Security settings. Use the platform-injected project OIDC token on Vercel so requests count against the project budget. A server-only AI_GATEWAY_API_KEY is only used off Vercel for local development; never expose it as VITE_*. Set SODFA_PRODUCT_ADVISOR_AI_ENABLED=true server-side only after budget and access are confirmed.
- Model: openai/gpt-5-mini, native Responses web_search and vision; the model is eligible for free-tier credits, subject to Vercel account verification. Up to four web tool calls, 7,000 output tokens, 100s endpoint timeout; check Vercel execution timeout before activation. The endpoint only accepts a confirmed selected product and explicitly consented facts/photo. Best-effort per-instance cooldown (not a durable rate limiter; project budget is needed).
- Validate one approved, real, limited request. Check web_search_call completion, citation annotations, actual links and descriptions, model category/price, name+photo and disabled state. If third-party provider access, billing, or structured JSON fails, return a visible error, not made-up data. The local tests use synthetic inputs and never call AI or production services.
- Rates: public Amazon Egypt table as of 2027-01-01, https://sell.amazon.eg/pricing. Expired promotions and ambiguous category rates require manual entry. User enters billable packaged weight/dimensions or actual fee (FBA/self/manual), VAT on platform fees, ad share, packaging and other reserve. Excludes tax on the sale and unentered overhead. No automatic customer shipping credit. Review rates when Amazon changes them.
- Pricing only compares sourced likely-identical Egyptian EGP single-unit prices; require at least two unique URLs. AI recommendations are not claims of exact matching or guaranteed customer demand.
- Analysis is held in page state. Copy listing text before leaving this page; no persistence in DB. No data shared with AI apart from selected product name, consented image and user-entered facts.
## Test
`npx esbuild tests/sodfa-product-advisor.test.ts --bundle --platform=node --format=esm --outfile=/tmp/sodfa-advisor-test.mjs && node --test /tmp/sodfa-advisor-test.mjs`
Run local Vite with mock URLs, then browser test:
`VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=test VITE_NEON_AUTH_URL=http://127.0.0.1:4190/mock-auth VITE_NEON_DATA_API_URL=http://127.0.0.1:4190/mock-rest npm run dev -- --host 127.0.0.1 --port 4190`
`CHROMIUM_PATH=/path/to/chromium python tests/sodfa-product-advisor-ui.py`

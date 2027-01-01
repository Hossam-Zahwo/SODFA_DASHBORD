"""Browser smoke test for the product adviser, with mock inventory and AI only.
Run the app on localhost:4190 using the mock env from the sales UI test.
No live AI requests or database changes are permitted.
"""
import os, json, time, base64, re
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

BASE="http://127.0.0.1:4190"
S="c42520ea-c682-4090-a41a-a6b2d03f9087"
M="57bade9c-6b21-486a-a0d5-9e5a07b5a32e"
uid="00000000-0000-4000-8000-000000000001"
enc=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
jwt=enc({"alg":"HS256"})+"."+enc({"sub":uid,"exp":int(time.time())+7200})+".dummy"
user={"id":uid,"email":"qa@example.invalid","name":"QA","emailVerified":True,"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}
session={"id":"qa","token":jwt,"userId":uid,"expiresAt":(datetime.now(timezone.utc)+timedelta(hours=2)).isoformat(),"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}
tables={"warehouses":[{"warehouse_id":"QA-W1","warehouse_name":"S","business_id":S},{"warehouse_id":"QA-W2","warehouse_name":"M","business_id":M}],
"inventory":[{"product_id":"QA-S","product_name":"QA منتج مطبخ","barcode":"123","warehouse":"QA-W1","sale_price":80,"selling_price":250,"remaining_qty":6,"stock_qty":6},
{"product_id":"QA-M","product_name":"QA ميمي","barcode":"456","warehouse":"QA-W2","sale_price":20,"selling_price":100,"remaining_qty":4,"stock_qty":4}]}
calls=[]; writes=[]; errors=[]
fixture={"categoryId":"kitchen","categoryReason":"فئة مقترحة","identification":"تحليل تجريبي","unknowns":["المقاس"],"competitors":[{"name":"عرض تجريبي 1","market":"egypt","match":"likely-same","price":255,"currency":"EGP","pack":"قطعة واحدة","quantity":1,"url":"https://example.com/1","observation":"ملاحظة"},{"name":"عرض تجريبي 2","market":"egypt","match":"likely-same","price":265,"currency":"EGP","pack":"قطعة واحدة","quantity":1,"url":"https://example.com/2","observation":"ملاحظة"}],"reviews":[],"marketSummary":"نتائج تجريبية","positioning":"اقتراح","title":"عنوان تجريبي","paragraphs":["وصف تجريبي"],"bullets":["أ","ب","ج","د","هـ"],"keywords":"مطبخ؛ kitchen","photos":["صورة"],"packaging":"تغليف","bundles":"عرض","campaign":"خطة","automatic":"تلقائي","manual":"يدوي","adKeywords":["كلمة"],"negatives":["سلبية"],"creative":"إعلان","nextSteps":["تحقق"],"searchedAt":"2027-01-01T10:00:00Z","imageAnalyzed":False,"sources":[{"title":"QA Source","url":"https://example.com/1"}],"searchCompleted":True}
def respond(route):
    req=route.request; u=urlparse(req.url); q=parse_qs(u.query)
    if u.netloc!="127.0.0.1:4190":route.abort();return
    if u.path.startswith("/mock-auth"):
        route.fulfill(json={"token":jwt} if u.path.endswith("/token") else {"session":session,"user":user},headers={"set-auth-jwt":jwt});return
    if u.path.startswith("/mock-rest/"):
        if req.method not in ("GET","HEAD"):writes.append(req.url);route.fulfill(status=400,json={"message":"no writes"});return
        table=u.path.split("/")[-1]; rows=tables.get(table,[])
        if table=="warehouses" and q.get("business_id"):rows=[r for r in rows if r["business_id"]==q["business_id"][0].removeprefix("eq.")]
        if table=="inventory" and q.get("warehouse"):
            ids=q["warehouse"][0].removeprefix("in.").strip("()").split(",")
            rows=[r for r in rows if r["warehouse"] in ids]
        route.fulfill(json=rows);return
    if u.path=="/api/product-advisor":
        calls.append(req.post_data_json);route.fulfill(json={**fixture,"imageAnalyzed":bool(calls[-1].get("image"))});return
    route.continue_()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1440,"height":900})
    page.route("**/*",respond)
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(BASE+"/product-advisor")
    selector=page.get_by_label("منتجات الشركة")
    expect(selector.locator("option")).to_have_count(2,timeout=45000)
    selector.select_option("QA-S")
    expect(page.get_by_text("تكلفة الوحدة المسجلة")).to_be_visible()
    assert len(calls)==0
    expect(page.get_by_role("button",name="تحليل المنتج والبحث المباشر")).to_be_disabled()
    page.get_by_label("فئة أمازون").select_option("kitchen")
    page.get_by_label(re.compile("ضريبة القيمة المضافة")).fill("14")
    page.get_by_label(re.compile("إعلان كنسبة")).fill("12")
    page.get_by_label("مواد التغليف").nth(0).fill("5")
    page.get_by_label(re.compile("رسوم الشحن قبل VAT")).nth(0).fill("51")
    page.get_by_label("مصاريف إضافية").nth(0).fill("3")
    expect(page.get_by_text("41.09 ج.م",exact=True)).to_be_visible()
    page.get_by_label(re.compile("نسبة تحويل النقرات")).fill("2.7")
    expect(page.get_by_text("0.9 ج.م",exact=True)).to_be_visible()
    page.get_by_label("مواد التغليف").nth(1).fill("8")
    page.get_by_label(re.compile("رسوم الشحن قبل VAT")).nth(1).fill("53")
    expect(page.get_by_text("475 ج.م",exact=True)).to_be_visible()
    page.get_by_label(re.compile("أوافق على إرسال")).check()
    page.get_by_role("button",name="تحليل بالاسم فقط").click()
    expect(page.get_by_text("نتائج تجريبية",exact=True)).to_be_visible(timeout=20000)
    assert calls[0]["companyId"]==S and calls[0]["productId"]=="QA-S" and "image" not in calls[0]
    expect(page.get_by_role("button",name="اختبار السعر في الحاسبة")).to_be_visible()
    # Create an in-browser synthetic PNG (no real product or external data).
    png=page.evaluate("() => { const c=document.createElement('canvas');c.width=10;c.height=10;const x=c.getContext('2d');x.fillStyle='#ff6600';x.fillRect(0,0,10,10);return c.toDataURL('image/png').split(',')[1];}")
    page.locator('input[type=file]').set_input_files({"name":"qa.png","mimeType":"image/png","buffer":base64.b64decode(png)})
    expect(page.get_by_role("button",name="استخدام صورة المخزون")).to_be_visible(timeout=20000)
    page.get_by_role("button",name="تحليل المنتج والبحث المباشر").click()
    expect(page.get_by_text("تم إرسال الصورة للتحليل",exact=True)).to_be_visible(timeout=20000)
    assert calls[-1]["image"].startswith("data:image/webp;base64,")
    assert len(base64.b64decode(calls[-1]["image"].split(",")[1]))<=300*1024
    page.get_by_role("button",name="قائمة أمازون").click()
    expect(page.get_by_text("عنوان تجريبي",exact=True)).to_be_visible()
    page.get_by_role("button",name="الإعلانات",exact=True).click()
    expect(page.get_by_text("الحملة التلقائية")).to_be_visible()
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path="/tmp/sodfa-advisor-mobile.png",full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
    page.set_viewport_size({"width":1440,"height":900})
    page.screenshot(path="/tmp/sodfa-advisor-desktop.png",full_page=True)
    page.reload()
    expect(selector.locator("option")).to_have_count(2,timeout=20000)
    # Switching through the app's company selector must clear the analysis and list.
    company_select=page.locator("select").filter(has=page.locator("option[value='"+M+"']"))
    expect(company_select).to_have_count(1)
    company_select.select_option(M)
    expect(selector.locator("option")).to_have_count(2,timeout=20000)
    expect(selector.locator("option[value='QA-M']")).to_have_count(1)
    expect(selector.locator("option[value='QA-S']")).to_have_count(0)
    assert not writes,writes
    assert not errors,errors
    browser.close()
print("Product adviser browser smoke passed: mobile, calculator, mock analysis, company isolation, no writes.")

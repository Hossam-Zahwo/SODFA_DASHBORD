"""Local mocked-app smoke test. Never contacts a production API."""
import os, json, time, base64
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:4190"
company = "c42520ea-c682-4090-a41a-a6b2d03f9087"
uid = "00000000-0000-4000-8000-000000000001"
enc = lambda x: base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
jwt = enc({"alg":"HS256"})+"."+enc({"sub":uid,"exp":int(time.time())+7200})+".dummy"
user = {"id":uid,"email":"test@example.invalid","name":"QA","emailVerified":True,"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}
session = {"id":"test","token":jwt,"userId":uid,"expiresAt":(datetime.now(timezone.utc)+timedelta(hours=2)).isoformat(),"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}

def sale(id, product, date, qty, price, warehouse="QA-W1"):
    return {"sale_id":id,"product_id":product,"product_name":product,"qty":qty,"unit_sale_price":price,"total_sale_value":qty*price,"sale_date":date,"sale_time":"12:00:00","created_at":date+"T12:00:00Z","warehouse":warehouse}

# Recent rows force valid historical sales onto page two. Report must show all.
sales = [sale("recent-"+str(i),"RECENT","2026-12-20",1,5) for i in range(500)]
sales += [sale("before","A","2026-12-09",100,999),sale("after","A","2026-12-12",100,999),
          sale("A1","A","2026-12-10",2,100),sale("A2","A","2026-12-11",3,120),
          sale("other","B","2026-12-11",4,50,"QA-W2"),sale("missing","MISSING","2026-12-11",1,20)]
sales += [sale("extra-"+str(i),"Extra"+str(i),"2026-12-10",1,10) for i in range(13)]
sales.sort(key=lambda x: (x["created_at"],x["sale_id"]),reverse=True)
def product(id,cost,warehouse="QA-W1"):
    return {"product_id":id,"product_name":id,"barcode":id,"warehouse":warehouse,"purchase_price":0,"selling_price":123,"sale_price":cost,"stock_qty":20,"remaining_qty":20}
inventory = [product("A",40),product("B",0,"QA-W2"),product("RECENT",1)]+[product("Extra"+str(i),2) for i in range(13)]
tables = {
    "sales":sales,"inventory":inventory,
    "warehouses":[{"warehouse_id":"QA-W1","warehouse_name":"QA Warehouse 1","business_id":company,"active":True},{"warehouse_id":"QA-W2","warehouse_name":"QA Warehouse 2","business_id":company,"active":True}],
    "businesses":[{"id":company,"name":"SODFA"}],
}
reads=[];writes=[];errors=[];cost_failure=[False]
def respond(route):
    req=route.request; u=urlparse(req.url); path=u.path; method=req.method; query=parse_qs(u.query)
    if u.netloc!="127.0.0.1:4190":
        route.abort(); return
    if path.startswith("/mock-auth"):
        route.fulfill(json={"token":jwt} if path.endswith("/token") else {"session":session,"user":user},headers={"set-auth-jwt":jwt}); return
    if path.startswith("/mock-rest/"):
        table=path.split("/")[-1]
        if method not in ("GET","HEAD"):
            writes.append((table,method)); route.fulfill(status=400,json={"message":"No writes allowed in test"}); return
        data=tables.get(table,[])
        select=query.get("select",["*"])[0]
        cost_request=table=="inventory" and select=="product_id,sale_price"
        if cost_request and cost_failure[0]:
            route.fulfill(status=500,json={"message":"Mock cost failure"});return
        if "range" in req.headers:
            start,end=map(int,req.headers["range"].split("-"));limit=end-start+1
        else:
            start=int(query.get("offset",["0"])[0]);limit=int(query.get("limit",[str(len(data))])[0])
        reads.append((table,start,limit,select))
        route.fulfill(json=data[start:start+limit]); return
    route.continue_()

translate=str.maketrans("٠١٢٣٤٥٦٧٨٩٫٬","0123456789.,")
def text(locator):
    return locator.inner_text().translate(translate)
def expect_number(locator, value):
    actual=text(locator)
    assert str(value) in actual, (value,actual)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),headless=True,args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1440,"height":900})
    page.route("**/*",respond)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE+"/sales")
    page.get_by_role("button",name="فترة مخصصة",exact=True).click(timeout=30000)
    from_date=page.get_by_label("من تاريخ",exact=True)
    to_date=page.get_by_label("إلى تاريخ",exact=True)
    apply=page.get_by_role("button",name="تطبيق",exact=True)
    summary=page.get_by_role("region",name="إجماليات الفترة المطبقة")
    expect(summary).to_be_visible(timeout=20000)
    initial_summary=summary.inner_text()
    initial_period=page.locator("#sales-period-status").inner_text()
    from_date.fill("2026-12-10"); to_date.fill("2026-12-11")
    expect(page.get_by_text("اضغط تطبيق لتحديث النتائج بالفترة والمخزن المختارين.")).to_be_visible()
    assert summary.inner_text()==initial_summary
    assert page.locator("#sales-period-status").inner_text()==initial_period
    apply.click()
    table=page.get_by_role("table",name="تفاصيل المنتجات المباعة")
    expect(table).to_be_visible(timeout=20000)
    expect(table.locator("tbody tr")).to_have_count(16)
    expect(page.get_by_text("17 عملية بيع",exact=True)).to_be_visible()
    expect(page.locator("#sales-period-status")).to_contain_text("2026-12-10")
    expect(page.locator("#sales-period-status")).to_contain_text("2026-12-11")
    expect(summary.get_by_test_id("sold-quantity")).to_contain_text("23")
    expect_number(summary.get_by_test_id("sold-cost"),226)
    expect_number(summary.get_by_test_id("sold-revenue"),910)
    assert any(t=="inventory" and sel=="product_id,sale_price" for t,_,_,sel in reads)

    a=table.locator("tbody tr").filter(has=page.get_by_text("SKU: A",exact=True))
    expect(a).to_have_count(1)
    cells=a.locator("td")
    for idx,num in [(1,5),(2,40),(3,112),(4,200),(5,560)]:
        expect_number(cells.nth(idx),num)
    footer=table.locator("tfoot tr")
    for idx,num in [(1,23),(4,226),(5,910)]:
        expect_number(footer.locator("td").nth(idx),num)
    expect(footer).to_contain_text("جزئي")
    expect(table.locator("tbody tr").filter(has=page.get_by_text("SKU: MISSING",exact=True))).to_contain_text("غير متاح")
    history=page.get_by_role("table",name="سجل عمليات البيع")
    expect(history.locator("tbody tr")).to_have_count(17)
    expect(history.get_by_text("A1",exact=True)).to_be_visible()
    assert any(t=="sales" and o==500 for t,o,_,_ in reads),reads
    print("PASS: pagination, inclusive date range, 16 products, 17 sales, weighted price, quantity, cost and sales totals; missing costs marked",flush=True)

    # Same day and warehouse filtering
    from_date.fill("2026-12-11")
    expect(table.locator("tbody tr")).to_have_count(16)
    apply.click()
    expect(table.locator("tbody tr")).to_have_count(3)
    page.get_by_role("combobox").filter(has_text="كل المخازن").click()
    page.get_by_role("option",name="QA Warehouse 1").click()
    expect(table.locator("tbody tr")).to_have_count(3)
    apply.click()
    expect(table.locator("tbody tr")).to_have_count(2)
    expect_number(table.locator("tfoot tr td").nth(1),4)
    expect_number(table.locator("tfoot tr td").nth(5),380)
    from_date.fill("2026-12-12")
    expect(page.get_by_text("تاريخ البداية يجب ألا يكون بعد تاريخ النهاية.")).to_be_visible()
    expect(apply).to_be_disabled()
    expect(table.locator("tbody tr")).to_have_count(2)
    from_date.fill("")
    expect(page.get_by_text("اختر تاريخ البداية وتاريخ النهاية لعرض التقرير.")).to_be_visible()
    expect(apply).to_be_disabled()
    from_date.fill("2026-12-10"); to_date.fill("2026-12-11")
    apply.click()
    expect(table.locator("tbody tr")).to_have_count(15)
    print("PASS: single day, warehouse, invalid and empty dates",flush=True)

    page.set_viewport_size({"width":390,"height":844})
    expect(from_date).to_be_visible()
    expect(to_date).to_be_visible()
    expect(apply).to_be_visible()
    expect(summary).to_be_visible()
    from_date.scroll_into_view_if_needed()
    page.screenshot(path="/tmp/sodfa-sales-date-mobile.png",full_page=False)
    mobile=page.get_by_role("region",name="تفاصيل المنتجات المباعة للموبايل")
    expect(mobile).to_be_visible()
    expect(mobile.get_by_text("تكلفة القطعة الحالية",exact=True)).to_have_count(15)
    expect(mobile.get_by_text("متوسط بيع القطعة",exact=True)).to_have_count(15)
    mobile.get_by_text("SKU: A",exact=True).scroll_into_view_if_needed()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),"Page overflows mobile viewport"
    page.screenshot(path="/tmp/sodfa-sales-mobile.png",full_page=False)
    page.set_viewport_size({"width":1440,"height":900})
    table.locator("thead").scroll_into_view_if_needed()
    page.screenshot(path="/tmp/sodfa-sales-desktop.png",full_page=False)
    assert not writes, writes
    print("PASS: mobile layout and no database writes",flush=True)

    # Cost API failure must not be misrepresented as 0.
    cost_failure[0]=True
    page.reload()
    page.get_by_role("button",name="فترة مخصصة",exact=True).click(timeout=30000)
    page.get_by_label("من تاريخ").fill("2026-12-10"); page.get_by_label("إلى تاريخ").fill("2026-12-11")
    page.get_by_role("button",name="تطبيق",exact=True).click()
    expect(page.get_by_text("تعذر تحميل أسعار التكلفة؛ لا تُعتبر التكلفة صفرًا.")).to_be_visible(timeout=15000)
    expect(page.get_by_role("table",name="تفاصيل المنتجات المباعة").locator("tfoot tr td").nth(4)).to_have_text("غير متاح")
    assert not writes, writes
    assert not errors, errors
    print("PASS: costs API failure preserves sales and shows unavailable instead of zero",flush=True)
    browser.close()

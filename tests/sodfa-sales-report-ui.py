"""Local mocked-app smoke test. Never contacts a production API."""
import os, json, time, base64
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:4190"
company = "c42520ea-c682-4090-a41a-a6b2d03f9087"
mimi_company = "57bade9c-6b21-486a-a0d5-9e5a07b5a32e"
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
sales += [sale("mimi-active","MIMI-A","2026-12-10",7,30,"QA-M1"),
          sale("mimi-inactive","MIMI-B","2026-12-11",3,20,"QA-M2"),
          sale("unassigned","ORPHAN","2026-12-11",50,999,"REMOVED-WAREHOUSE")]
sales.sort(key=lambda x: (x["created_at"],x["sale_id"]),reverse=True)
def product(id,cost,warehouse="QA-W1"):
    return {"product_id":id,"product_name":id,"barcode":id,"warehouse":warehouse,"purchase_price":0,"selling_price":123,"sale_price":cost,"stock_qty":20,"remaining_qty":20}
inventory = [product("A",40),product("B",0,"QA-W2"),product("RECENT",1)]+[product("Extra"+str(i),2) for i in range(13)]
inventory += [product("MIMI-A",6,"QA-M1"),product("MIMI-B",4,"QA-M2"),product("ORPHAN",9,"REMOVED-WAREHOUSE")]
def ret(id, product_id, date, qty, value, wh):
    return {"return_id":id,"product_id":product_id,"product_name":product_id,"warehouse":wh,"return_date":date,"qty":qty,"return_total":value,"unit_sale_price":value/qty}
def expense(id, owner, description, amount, date, company_id=company, status="completed"):
    return {"id":id,"business_id":company_id,"transaction_date":date+"T12:00:00Z","amount":amount,"description":description,"expense_owner":owner,"status":status,"currency":"EGP","transaction_type":"expense"}
returns_data=[ret("R-A","A","2026-12-10",1,100,"QA-W1"),ret("R-M","MIMI-A","2026-12-10",2,60,"QA-M1"),
              ret("R-AFTER","A","2026-12-12",2,200,"QA-W1")]
expenses_data=[expense("EX-MOHAMED","","محمد",30,"2026-12-10"),expense("EX-VENDOR","MEME","دفعة",40,"2026-12-10"),
               expense("EX-PACK","","مواد تغليف",10,"2026-12-10"),expense("EX-MIMI","","محمد",100,"2026-12-10",mimi_company),
               expense("EX-PENDING","","راتب",999,"2026-12-10",status="pending"),
               expense("EX-AFTER","","راتب",999,"2026-12-12"),
               {**expense("TRANSFER","","تحويل",999,"2026-12-10"),"transaction_type":"transfer"}]
damaged_data=[{"damaged_return_id":"D-A","warehouse_id":"QA-W1","warehouse":"QA-W1","return_date":"2026-12-10","quantity":2,
              "total_value":90,"compensation_status":"partial","compensation_amount":20},
              {"damaged_return_id":"D-M","warehouse_id":"QA-M1","warehouse":"QA-M1","return_date":"2026-12-10","quantity":1,
              "total_value":30,"compensation_status":"pending","compensation_amount":0}]
tables = {
    "sales":sales,"inventory":inventory,"returns":returns_data,"transactions":expenses_data,"damaged_returns":damaged_data,
    "warehouses":[{"warehouse_id":"QA-W1","warehouse_name":"QA Warehouse 1","business_id":company,"active":True},{"warehouse_id":"QA-W2","warehouse_name":"QA Warehouse 2","business_id":company,"active":True},
        {"warehouse_id":"QA-M1","warehouse_name":"QA Mimi Active","business_id":mimi_company,"active":True},
        {"warehouse_id":"QA-M2","warehouse_name":"QA Mimi Inactive","business_id":mimi_company,"active":False}],
    "businesses":[{"id":company,"name":"SODFA"}],
}
reads=[];writes=[];errors=[];cost_failure=[False];membership_failure=[False]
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
        if table=="warehouses" and select=="warehouse_id,warehouse_name,business_id,active" and membership_failure[0]:
            route.fulfill(status=500,json={"message":"Mock membership failure"});return
        # Respect scoped warehouse/inventory requests, while the membership read
        # deliberately includes both companies and inactive warehouses.
        if table=="warehouses" and query.get("business_id"):
            bid=query["business_id"][0].removeprefix("eq.")
            data=[row for row in data if row.get("business_id")==bid]
        if table=="transactions":
            if query.get("business_id"):
                bid=query["business_id"][0].removeprefix("eq.")
                data=[row for row in data if row.get("business_id")==bid]
            if query.get("transaction_type"):
                tx_type=query["transaction_type"][0].removeprefix("eq.")
                data=[row for row in data if row.get("transaction_type")==tx_type]
        if table=="inventory" and query.get("warehouse"):
            ids=query["warehouse"][0].removeprefix("in.").strip("()").split(",")
            data=[row for row in data if row.get("warehouse") in ids]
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

    # Switch only the global company. The applied dates stay unchanged,
    # warehouse resets to the new company's all-warehouses scope, and every
    # figure/history row switches independently (including inactive warehouses).
    company_select=page.get_by_label("اختيار الشركة")
    company_select.select_option(mimi_company)
    expect(page.locator("#sales-period-status")).to_contain_text("ميمي (MEME)")
    expect(page.locator("#sales-period-status")).to_contain_text("2026-12-10")
    expect(page.locator("#sales-period-status")).to_contain_text("2026-12-11")
    expect(page.locator("#sales-period-status")).to_contain_text("كل مخازن الشركة")
    expect(table.locator("tbody tr")).to_have_count(2)
    expect_number(summary.get_by_test_id("sold-quantity"),10)
    expect_number(summary.get_by_test_id("sold-cost"),54)
    expect_number(summary.get_by_test_id("sold-revenue"),270)
    expect_number(page.get_by_test_id("returned-quantity"),2)
    expect_number(page.get_by_test_id("net-revenue"),210)
    expect_number(page.get_by_test_id("gross-profit"),168)
    expect_number(page.get_by_test_id("net-profit"),168)
    expect(page.get_by_role("checkbox",name="خصم محمد",exact=False)).to_have_count(1)
    expect(page.get_by_role("checkbox",name="خصم دفعة",exact=False)).to_have_count(0)
    expect(history.locator("tbody tr")).to_have_count(2)
    expect(history.get_by_text("mimi-inactive",exact=True)).to_be_visible()
    expect(history.get_by_text("A1",exact=True)).to_have_count(0)
    expect(page.get_by_text("توجد 1 عملية بيع في الفترة لا ترتبط بمخزن تابع لشركة معروفة",exact=False)).to_be_visible()
    page.get_by_role("combobox").filter(has_text="كل المخازن").click()
    expect(page.get_by_role("option",name="QA Warehouse 1")).to_have_count(0)
    expect(page.get_by_role("option",name="QA Mimi Inactive")).to_be_visible()
    page.get_by_role("option",name="QA Mimi Active").click()
    expect(table.locator("tbody tr")).to_have_count(2)
    apply.click()
    expect(table.locator("tbody tr")).to_have_count(1)
    expect_number(summary.get_by_test_id("sold-quantity"),7)
    company_select.select_option(company)
    expect(page.locator("#sales-period-status")).to_contain_text("صدفة (SODFA)")
    expect(page.locator("#sales-period-status")).to_contain_text("كل مخازن الشركة")
    expect(table.locator("tbody tr")).to_have_count(16)
    expect_number(summary.get_by_test_id("sold-quantity"),23)
    expect_number(summary.get_by_test_id("sold-cost"),226)
    expect_number(summary.get_by_test_id("sold-revenue"),910)
    expect(history.get_by_text("mimi-active",exact=True)).to_have_count(0)
    page.get_by_role("combobox").filter(has_text="كل المخازن").click()
    page.get_by_role("option",name="QA Warehouse 1").click()
    apply.click()
    expect(table.locator("tbody tr")).to_have_count(15)
    print("PASS: global company scope, inactive warehouses, reset warehouse, retain applied dates, exclude orphan sales",flush=True)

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

    # A day with fully known costs, one normal return and one damaged record.
    # The damaged record is reported separately, not treated as a refund.
    from_date.fill("2026-12-10"); to_date.fill("2026-12-10")
    apply.click()
    expect_number(page.get_by_test_id("returned-quantity"),1)
    expect_number(page.get_by_test_id("returned-value"),100)
    expect_number(page.get_by_test_id("returned-cost"),40)
    expect_number(page.get_by_test_id("net-quantity"),14)
    expect_number(page.get_by_test_id("net-revenue"),230)
    expect_number(page.get_by_test_id("net-cost"),66)
    expect_number(page.get_by_test_id("gross-profit"),164)
    expect_number(page.get_by_test_id("net-profit"),164)
    expect_number(page.get_by_test_id("expense-all"),80)
    expect_number(page.get_by_test_id("damaged-quantity"),2)
    expect_number(page.get_by_test_id("damage-compensation"),20)
    salary=page.get_by_role("checkbox",name="خصم محمد",exact=False)
    vendor=page.get_by_role("checkbox",name="خصم دفعة",exact=False)
    assert not salary.is_checked() and not vendor.is_checked()
    salary.check()
    expect_number(page.get_by_test_id("expense-people"),30)
    expect_number(page.get_by_test_id("net-profit"),134)
    vendor.check()
    expect_number(page.get_by_test_id("expense-selected"),70)
    expect_number(page.get_by_test_id("net-profit"),94)
    expect(page.get_by_text("اخترت دفعات موردين أو بضاعة",exact=False)).to_be_visible()
    vendor.uncheck()
    expect_number(page.get_by_test_id("net-profit"),134)
    page.get_by_role("button",name="إلغاء كل الخصومات",exact=True).click()
    expect_number(page.get_by_test_id("net-profit"),164)
    assert not writes, writes
    print("PASS: actual normal returns, net revenue/COGS, selectable individual salaries and supplier payments, separate damaged compensation; no writes",flush=True)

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
    cost_failure[0]=False
    membership_failure[0]=True
    page.reload()
    expect(page.get_by_text("تعذر تحميل ربط المخازن بالشركات؛ لا يمكن عرض إجماليات دقيقة.")).to_be_visible(timeout=15000)
    expect(page.get_by_role("region",name="إجماليات الفترة المطبقة")).to_have_count(0)
    expect(page.get_by_role("button",name="تطبيق",exact=True)).to_be_disabled()
    assert not writes, writes
    assert not errors, errors
    print("PASS: membership API failure never exposes unscoped sales or zero totals",flush=True)
    membership_failure[0]=False
    page.goto(BASE+"/insights")
    from_date=page.get_by_label("من تاريخ")
    to_date=page.get_by_label("إلى تاريخ")
    apply=page.get_by_role("button",name="تطبيق",exact=True)
    expect(page.get_by_test_id("insight-net")).to_be_visible(timeout=20000)
    initial=page.get_by_test_id("insight-period").inner_text()
    from_date.fill("2026-12-10"); to_date.fill("2026-12-10")
    assert page.get_by_test_id("insight-period").inner_text()==initial
    apply.click()
    expect_number(page.get_by_test_id("insight-net"),230)
    expect_number(page.get_by_test_id("insight-units"),14)
    expect_number(page.get_by_test_id("insight-cost"),66)
    expect_number(page.get_by_test_id("insight-gross"),164)
    table=page.get_by_role("table",name="تفاصيل تحليل الأعمال")
    row=table.locator('tr[data-product-id="A"]')
    expect(row).to_have_count(1)
    assert [text(row.locator("td").nth(i)) for i in (1,2,3,4,6,7,8)] == ["2","1","1","100","100","40","60"]
    assert any(t=="inventory" and "remaining_qty" in sel and "image" not in sel for t,_,_,sel in reads)

    page.get_by_label("عمولة البيع %").fill("16")
    page.get_by_label("الإعلانات % من المبيعات").fill("14")
    page.get_by_label("الشحن / قطعة").fill("20")
    page.get_by_label("التغليف / قطعة").fill("5")
    expect_number(page.get_by_test_id("insight-simulated"),"-280")
    page.get_by_role("tab",name="التسعير").click()
    page.get_by_label("بحث المنتجات").fill("A")
    row=table.locator('tr[data-product-id="A"]')
    expect(row).to_have_count(1)
    expect_number(row.locator("td").nth(5),"92.86")
    expect_number(row.locator("td").nth(6),"118.19")
    with page.expect_download() as download_info:
        page.get_by_role("button",name="تصدير التفاصيل CSV").click()
    download=download_info.value
    assert download.suggested_filename=="SODFA-SODFA-insights-2026-12-10-2026-12-10.csv"
    exported=download.path().read_text(encoding="utf-8-sig")
    assert "118.19" in exported and "MIMI-A" not in exported and "ORPHAN" not in exported
    page.get_by_role("tab",name="حركة المخزون").click()
    page.get_by_label("فلتر الحالة").select_option("low")
    expect(table.locator("tbody tr")).to_have_count(1)
    expect(table.locator('tr[data-product-id="A"]')).to_contain_text("قرب النفاد")
    page.get_by_role("tab",name="المخازن",exact=True).click()
    expect(table.get_by_text("QA Warehouse 1",exact=True)).to_be_visible()
    page.get_by_label("اختيار الشركة").select_option(mimi_company)
    expect(page.get_by_test_id("insight-period")).to_contain_text("MEME")
    expect(page.get_by_test_id("insight-period")).to_contain_text("2026-12-10")
    expect_number(page.get_by_test_id("insight-net"),150)
    expect_number(page.get_by_test_id("insight-gross"),120)
    expect(page.get_by_test_id("insight-simulated")).to_contain_text("لم تُدخل الرسوم")
    expect(table.get_by_text("QA Warehouse 1",exact=True)).to_have_count(0)
    page.get_by_label("اختيار الشركة").select_option(company)
    page.get_by_role("tab",name="ربحية المنتجات").click()
    from_date.fill("2026-12-10");to_date.fill("2026-12-11");apply.click()
    expect(page.get_by_test_id("insight-cost")).to_contain_text("غير متاح")
    expect(page.get_by_test_id("insight-gross")).to_contain_text("غير متاح")
    expect(table.locator('tr[data-product-id="MISSING"]')).to_be_visible()
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),"Insights mobile viewport overflows"
    page.screenshot(path="/tmp/sodfa-insights-mobile.png",full_page=False)
    page.set_viewport_size({"width":1440,"height":900})
    page.screenshot(path="/tmp/sodfa-insights-desktop.png",full_page=False)
    assert not writes,writes
    assert not errors,errors
    print("PASS: business insights date apply, previous period, returns, pricing simulation, CSV export, stock alerts, company switching, missing costs, mobile, no writes",flush=True)
    membership_failure[0]=True
    page.reload()
    expect(page.get_by_text("تعذر تحميل أحد مصادر البيانات",exact=False)).to_be_visible(timeout=20000)
    expect(page.get_by_test_id("insight-net")).to_have_count(0)
    assert not writes,writes
    print("PASS: business insights fails closed on membership read failure",flush=True)

    browser.close()

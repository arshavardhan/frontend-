# Browser journeys against a MOCKED Supabase API, mocked /api routes and a
# fake Razorpay Checkout. Verifies UI behaviour only (no real payments, no
# real Supabase). Server rules are covered by test/*.test.mjs and
# backend/supabase/tests.
#
#   VITE_SUPABASE_URL=https://fake-project.supabase.co VITE_SUPABASE_ANON_KEY=anon-test \
#     npx vite build --outDir /tmp/dist-qa --emptyOutDir
#   npx vite preview --outDir /tmp/dist-qa --port 4176 &
#   python3 test/ui/launch_journeys.py http://localhost:4176 /tmp/qa-shots
import asyncio, json, sys, time, os
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4176"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/qa-shots"
os.makedirs(OUT, exist_ok=True)
SB = "https://fake-project.supabase.co"
USER = {"id": "11111111-1111-4111-8111-111111111111", "email": "leader@example.com", "user_metadata": {"full_name": "Lead Person", "role": "management"}}
SESSION = {"access_token": "tok", "refresh_token": "ref", "expires_at": int(time.time()) + 3600, "token_type": "bearer", "user": USER}
results = []

def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""))

FAKE_RZP = """
window.Razorpay = function (opts) {
  this.opts = opts; this.handlers = {};
  this.on = (evt, fn) => { this.handlers[evt] = fn; };
  this.open = () => {
    window.__rzpOpened = (window.__rzpOpened || 0) + 1;
    window.__rzpOptions = { key: opts.key, amount: opts.amount, order_id: opts.order_id };
    const mode = window.localStorage.getItem('__rzpMode') || 'success';
    setTimeout(() => {
      if (mode === 'dismiss') return opts.modal.ondismiss();
      if (mode === 'fail-then-dismiss') { this.handlers['payment.failed']({ error: { description: 'Card declined.' } }); return opts.modal.ondismiss(); }
      if (mode === 'fail-then-success') this.handlers['payment.failed']({ error: { description: 'Card declined.' } });
      opts.handler({ razorpay_order_id: opts.order_id, razorpay_payment_id: 'pay_UiTest0001', razorpay_signature: 'a'.repeat(64) });
    }, 50);
  };
};
"""

async def mock(page, state):
    async def supabase(route):
        url = route.request.url
        if "/auth/v1/user" in url:
            return await route.fulfill(json=USER)
        if "/rest/v1/profiles" in url:
            return await route.fulfill(json=[{"role": state.get("role", "student")}])
        if "/rest/v1/club_applications" in url:
            return await route.fulfill(json=state.get("apps", []))
        if "/rest/v1/" in url:
            return await route.fulfill(json=[])
        return await route.fulfill(status=404, json={})
    await page.route(f"{SB}/**", supabase)

    async def api(route):
        req = route.request
        url = req.url
        state.setdefault("calls", []).append((url.split("/api/")[1], req.post_data, req.headers.get("authorization")))
        if url.endswith("/api/create-order"):
            return await route.fulfill(json={"ok": True, "order_id": "order_UiTest0001", "amount": 30000, "currency": "INR", "key_id": "rzp_test_ui"})
        if url.endswith("/api/hackathon/register"):
            body = json.loads(req.post_data or "{}")
            if body.get("checkDuplicateOnly"):
                return await route.fulfill(json={"ok": True, "eligible": True})
            status = state.get("register_status", 201)
            if status >= 400:
                return await route.fulfill(status=status, json={"ok": False, "error": "Temporary problem."})
            return await route.fulfill(status=201, json={"ok": True, "registration": {"id": "TK-EVT-2026-UITEST01", "eventId": "teklozy-hackathon-2026", "teamName": body.get("teamName"), "teamSize": 2, "fullName": "Lead Person", "email": USER["email"], "paymentStatus": "Paid", "status": "Confirmed", "teamMembers": [], "createdAt": "2026-12-05T10:00:00Z", "updatedAt": "2026-12-05T10:00:00Z"}})
        if url.endswith("/api/clubs/status"):
            body = json.loads(req.post_data or "{}")
            for a in state.get("apps", []):
                if a["id"] == body.get("applicationId"):
                    a["status"] = body.get("status")
            return await route.fulfill(json={"ok": True, "application": {"id": body.get("applicationId"), "status": body.get("status")}})
        return await route.fulfill(status=404, json={"ok": False})
    await page.route("**/api/**", api)
    await page.route("https://checkout.razorpay.com/**", lambda r: r.fulfill(body=FAKE_RZP, content_type="application/javascript"))

async def signed_in(context):
    await context.add_init_script(f"window.localStorage.setItem('teklozy_supabase_session', {json.dumps(json.dumps(SESSION))});")

async def fill_registration(page):
    await page.get_by_role("button", name="Register now").first.click()
    await page.wait_for_selector("input[placeholder='e.g. Priyanshu Roy']", timeout=10000)
    email = page.locator("input[placeholder='leader@college.edu']")
    check("leader e-mail is the signed-in account and read-only", await email.input_value() == USER["email"] and await email.get_attribute("readonly") is not None)
    await page.fill("input[placeholder='e.g. Priyanshu Roy']", "Lead Person")
    await page.fill("input[placeholder='+91 98765 43210']", "9876543210")
    await page.fill("input[placeholder='Your college or institution']", "CIET")
    await page.fill("input[placeholder='e.g. Computer Science']", "CSE")
    await page.get_by_role("button", name="Continue").click()
    await page.fill("input[placeholder='e.g. Neural Builders']", "UI Testers")
    await page.fill("input[placeholder='Full Name *']", "Mate One")
    await page.fill("input[placeholder='Email Address *']", "mate@example.com")
    await page.fill("input[placeholder='Phone Number *']", "9876543211")
    await page.fill("input[placeholder='College Name *']", "CIET")
    await page.get_by_role("button", name="Continue").click()
    await page.locator("input[type=checkbox]").last.check()

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # 1. Anonymous visitor: every public route renders without page errors
        ctx = await browser.new_context()
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        state = {}
        await mock(page, state)
        for route in ["/", "/login", "/team", "/events", "/#events/teklozy-hackathon-2026", "/clubs", "/opportunities", "/contact"]:
            await page.goto(BASE + route, wait_until="networkidle")
            await page.wait_for_timeout(600)
            text = await page.inner_text("body")
            check(f"route {route} renders", len(text) > 200, f"{len(text)} chars")
            check(f"route {route} does not mention Cashfree", "cashfree" not in text.lower())
        check("no uncaught page errors on public routes", not errors, "; ".join(errors[:3]))
        await page.goto(BASE + "/#login?mode=signup", wait_until="networkidle")
        await page.wait_for_timeout(500)
        body = await page.inner_text("body")
        check("sign-up shows no Mentor/Management role choice", "New accounts are student accounts" in body)
        await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
        await page.get_by_role("button", name="Register now").first.click()
        await page.wait_for_timeout(500)
        check("anonymous 'Register now' asks to log in instead of opening the form", await page.locator("input[placeholder='e.g. Priyanshu Roy']").count() == 0)
        await ctx.close()

        # 2. Signed-in leader pays (fake Checkout) and gets a pass
        ctx = await browser.new_context()
        await signed_in(ctx)
        page = await ctx.new_page()
        state = {}
        await mock(page, state)
        await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
        await fill_registration(page)
        await page.get_by_role("button", name="Pay ₹300 & Confirm").click()
        await page.wait_for_selector("text=TK-EVT-2026-UITEST01", timeout=10000)
        check("confirmed pass ID is shown after server confirmation", True)
        order = [c for c in state["calls"] if c[0] == "create-order"][0]
        check("create-order sends only the team size", json.loads(order[1]) == {"teamSize": 2}, order[1])
        check("create-order sends the login token", order[2] == "Bearer tok")
        reg = json.loads([c for c in state["calls"] if c[0] == "hackathon/register" and "razorpay_payment_id" in (c[1] or "")][0][1])
        check("register sends the Razorpay proof", reg["razorpay_payment_id"] == "pay_UiTest0001" and reg["razorpay_order_id"] == "order_UiTest0001")
        opts = await page.evaluate("window.__rzpOptions")
        check("Checkout opened with the server's order and key", opts == {"key": "rzp_test_ui", "amount": 30000, "order_id": "order_UiTest0001"}, str(opts))
        pending = await page.evaluate("window.localStorage.getItem('teklozy_pending_hackathon_payment_v1')")
        check("nothing left pending after confirmation", pending is None)
        await page.screenshot(path=f"{OUT}/paid-confirmed.png")
        await ctx.close()

        # 3. Cancel and fail-then-close: clear message, no registration call
        for mode, expect in [("dismiss", "Payment cancelled"), ("fail-then-dismiss", "Card declined")]:
            ctx = await browser.new_context()
            await signed_in(ctx)
            await ctx.add_init_script(f"window.localStorage.setItem('__rzpMode', '{mode}');")
            page = await ctx.new_page()
            state = {}
            await mock(page, state)
            await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
            await fill_registration(page)
            await page.get_by_role("button", name="Pay ₹300 & Confirm").click()
            await page.wait_for_selector(f"text={expect}", timeout=10000)
            body = await page.inner_text("body")
            regs = [c for c in state["calls"] if c[0] == "hackathon/register" and "razorpay_payment_id" in (c[1] or "")]
            check(f"{mode}: says the place is not confirmed and registers nothing", "not confirmed" in body and not regs)
            await ctx.close()

        # 4. Failed attempt then success inside the same Checkout still registers
        ctx = await browser.new_context()
        await signed_in(ctx)
        await ctx.add_init_script("window.localStorage.setItem('__rzpMode', 'fail-then-success');")
        page = await ctx.new_page()
        state = {}
        await mock(page, state)
        await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
        await fill_registration(page)
        await page.get_by_role("button", name="Pay ₹300 & Confirm").click()
        await page.wait_for_selector("text=TK-EVT-2026-UITEST01", timeout=10000)
        check("a retry inside Checkout after a failed attempt still confirms", True)
        await ctx.close()

        # 5. Paid but the server was unreachable: payment kept, resumed on reload
        ctx = await browser.new_context()
        await signed_in(ctx)
        page = await ctx.new_page()
        state = {"register_status": 502}
        await mock(page, state)
        await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
        await fill_registration(page)
        await page.get_by_role("button", name="Pay ₹300 & Confirm").click()
        await page.wait_for_selector("text=Do not pay again", timeout=20000)
        body = await page.inner_text("body")
        check("server failure after payment shows the payment ID and says not to pay again", "pay_UiTest0001" in body)
        pending = await page.evaluate("window.localStorage.getItem('teklozy_pending_hackathon_payment_v1')")
        check("paid registration kept in the browser for retry", pending is not None and "pay_UiTest0001" in pending)
        attempts = [c for c in state["calls"] if c[0] == "hackathon/register" and "razorpay_payment_id" in (c[1] or "")]
        check("registration retried automatically (3 attempts)", len(attempts) == 3, str(len(attempts)))
        state["register_status"] = 201
        await page.reload(wait_until="networkidle")
        await page.wait_for_selector("text=TK-EVT-2026-UITEST01", timeout=15000)
        pending = await page.evaluate("window.localStorage.getItem('teklozy_pending_hackathon_payment_v1')")
        check("reopening the page finishes the registration and clears the stored payment", pending is None)
        opened = await page.evaluate("window.__rzpOpened || 0")
        check("no second Checkout was opened on resume", opened == 0)
        await ctx.close()

        # 6. Clubs: places counter and withdraw for a student with two places
        ctx = await browser.new_context()
        await signed_in(ctx)
        page = await ctx.new_page()
        apps = [
            {"id": "TK-CLB-2026-UI000001", "club_id": "dev-club", "club_name": "Development Club", "student_id": USER["id"], "status": "Under Review", "email": USER["email"], "full_name": "Lead", "created_at": "2026-12-01T00:00:00Z", "skills": [], "projects": []},
            {"id": "TK-CLB-2026-UI000002", "club_id": "ai-data-club", "club_name": "Artificial Intelligence & Data Science Club", "student_id": USER["id"], "status": "Accepted", "membership_id": "TK-MBR-2026-UI000002", "email": USER["email"], "full_name": "Lead", "created_at": "2026-12-01T00:00:00Z", "skills": [], "projects": []},
        ]
        state = {"apps": apps, "role": "student"}
        await mock(page, state)
        await page.goto(BASE + "/clubs", wait_until="networkidle")
        await page.wait_for_timeout(800)
        body = await page.inner_text("body")
        check("students do not see the reviewer portal (even with role in user_metadata)", "Open reviewer portal" not in body)
        my = page.get_by_text("My Applications", exact=False)
        if await my.count():
            await my.first.click()
            await page.wait_for_timeout(500)
            places = await page.locator("[data-testid=club-places]").inner_text()
            check("places counter shows 2 of 2", "2 of 2" in places, places)
            page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await page.get_by_text("TK-CLB-2026-UI000001").first.click()
            await page.get_by_role("button", name="Withdraw application").click()
            await page.wait_for_timeout(800)
            calls = [c for c in state["calls"] if c[0] == "clubs/status"]
            check("withdraw calls the server with status Withdrawn", calls and json.loads(calls[0][1]) == {"applicationId": "TK-CLB-2026-UI000001", "status": "Withdrawn"})
            places = await page.locator("[data-testid=club-places]").inner_text()
            check("after withdrawing, the place is freed (1 of 2)", "1 of 2" in places, places)
        else:
            check("my applications view reachable", False, "link not found")
        await page.screenshot(path=f"{OUT}/clubs-my-applications.png", full_page=True)
        await ctx.close()

        # 7. Mobile layout of the hackathon page
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
        page = await ctx.new_page()
        await mock(page, {})
        await page.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle")
        await page.wait_for_timeout(600)
        overflow = await page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("hackathon page has no horizontal overflow on a phone", overflow <= 1, str(overflow))
        await page.screenshot(path=f"{OUT}/mobile-hackathon.png")
        await ctx.close()

        await browser.close()
    passed = sum(1 for _, ok in results if ok)
    print(f"\n{passed}/{len(results)} checks passed")
    sys.exit(0 if passed == len(results) else 1)

asyncio.run(main())

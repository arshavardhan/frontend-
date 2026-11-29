"""Mocked-backend UI smoke for policy pages, Privacy Center and grievance flow (NOT a live Supabase test)."""
import json, time
from playwright.sync_api import sync_playwright

BASE = "http://localhost:4173"
SUPA = "https://fake.supabase.test"
SHOTS = "/tmp"
CALLS = []
CONSENTS = {k: False for k in ("club_application", "resume_processing", "community_participation", "marketing_updates")}
results = []
def check(name, cond):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name, flush=True)

def consents():
    return [{"purpose": k, "title": k.replace("_", " ").title(), "description": "d", "required_for": None, "granted": v, "history": []} for k, v in CONSENTS.items()]

def rpc(fn, body):
    CALLS.append((fn, body))
    if fn == "get_my_policy_status":
        return {"policies": [{"slug": s, "current_version": "1.1.0-draft", "effective_date": None, "in_force": False, "requires_acceptance": s != "cookies",
                              "response_kind": {"terms": "accept", "privacy": "acknowledge", "cookies": "notice"}[s],
                              "accepted_current": s != "terms", "last_accepted_version": None} for s in ("terms", "privacy", "cookies")], "periodic_notice_due": False}
    if fn == "accept_policies":
        return {"policies": [{"slug": s, "current_version": "1.1.0-draft", "effective_date": None, "in_force": False, "response_kind": "accept" if s == "terms" else "acknowledge", "requires_acceptance": True, "accepted_current": True, "last_accepted_version": "1.1.0-draft"} for s in ("terms", "privacy")], "periodic_notice_due": False}
    if fn == "get_my_consents": return consents()
    if fn == "set_consent":
        CONSENTS[body["p_purpose"]] = body["p_granted"]; return consents()
    if fn == "get_my_eligibility":
        return {"mode": "not_configured", "minimum_age": None, "declared": False, "is_minor": False, "denial": "eligibility_policy_not_configured", "parental_consent_status": None}
    if fn == "list_my_privacy_requests": return []
    if fn == "export_my_data": return {"generated_at": "now", "account": {"email": "a@test"}}
    if fn == "request_account_erasure":
        return {"id": "r1", "reference": "DEL-2026-ABCDEF12", "request_type": "erasure", "status": "scheduled", "scheduled_for": "2026-12-05T10:00:00Z", "due_at": "2026-12-12T10:00:00Z", "created_at": "2026-11-28T10:00:00Z"}
    if fn == "submit_grievance":
        return {"reference": "GRV-2026-0A1B2C3D", "tracking_token": "f" * 64, "hidden_pending_review": False, "category": body["p_category"], "status": "acknowledged", "acknowledge_due_at": "2026-11-28T12:00:00Z", "resolve_due_at": "2026-11-28T12:00:00Z"}
    if fn == "get_grievance_status":
        if body.get("p_tracking_token") == "f" * 64:
            return {"reference": "GRV-2026-0A1B2C3D", "status": "acknowledged", "created_at": "2026-11-28T10:00:00Z", "resolve_due_at": "2026-11-28T12:00:00Z", "resolved_at": None, "decision_note": None, "events": []}
        return None
    if fn == "list_my_guardian_consents": return []
    return None

def install(context, signed_in):
    if signed_in:
        session = {"access_token": "tok", "refresh_token": "r", "token_type": "bearer", "expires_in": 3600, "expires_at": int(time.time()) + 3600,
                   "user": {"id": "aaaaaaaa-0000-4000-8000-000000000001", "email": "a@test", "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}}
        context.add_init_script(f"window.localStorage.setItem('teklozy-auth', {json.dumps(json.dumps(session))});")
    def handle(route):
        url = route.request.url
        if "/rest/v1/rpc/" in url:
            fn = url.split("/rest/v1/rpc/")[1].split("?")[0]
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(rpc(fn, json.loads(route.request.post_data or "{}"))))
        if "/rest/v1/grievance_categories" in url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps([{"key": "ncii", "label": "Intimate images", "acknowledge_hours": 24, "resolve_hours": 2, "priority": "urgent", "requires_subject_attestation": True}, {"key": "privacy", "label": "Privacy grievance", "acknowledge_hours": 24, "resolve_hours": 168, "priority": "normal"}]))
        if "/rest/v1/profiles" in url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"full_name": "Ada", "institution_name": "IIT"}))
        if "/auth/v1/user" in url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": "aaaaaaaa-0000-4000-8000-000000000001", "email": "a@test", "aud": "authenticated"}))
        return route.fulfill(status=404, body="{}")
    context.route(f"{SUPA}/**", handle)
    context.route("https://fonts.googleapis.com/**", lambda r: (CALLS.append(("GOOGLE_FONTS", {})), r.abort()))

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []
    for width, label in ((1280, "desktop"), (375, "mobile")):
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        install(ctx, signed_in=False)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
        for h in ("terms", "privacy", "community-guidelines", "cookies", "grievance", "privacy-rights", "children"):
            page.goto(f"{BASE}/#{h}"); page.wait_for_selector("main h1")
            overflow = page.evaluate("Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('main p, main h1, main h2, main li, main form')].map(e => Math.ceil(e.getBoundingClientRect().right))) - window.innerWidth")
            check(f"{label} #{h}: renders with draft banner, no page overflow ({overflow}px)", page.locator("text=not yet in effect").count() == 1 and overflow <= 1)
        check(f"{label}: placeholders shown as markers, no mailto links", page.locator("mark").count() > 0 and page.locator("a[href^='mailto:']").count() == 0)
        if label == "mobile":
            page.goto(f"{BASE}/#privacy"); page.wait_for_selector("main h1"); page.screenshot(path=f"{SHOTS}/L_privacy_mobile.png", full_page=False)
        ctx.close()

    # Footer links on the landing page
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}); install(ctx, False); page = ctx.new_page()
    page.goto(f"{BASE}/#clubs"); page.wait_for_timeout(1500)
    legal_nav = page.locator("nav[aria-label='Legal']")
    check("footer shows legal links", legal_nav.count() >= 1 and legal_nav.first.locator("a").count() == 6)
    legal_nav.first.get_by_role("link", name="Privacy", exact=True).click(); page.wait_for_selector("main h1")
    check("footer Privacy link opens the Privacy Policy", page.locator("main h1").inner_text() == "Privacy Policy")
    page.goto(f"{BASE}/#privacy-center"); page.wait_for_selector("main h1")
    check("Privacy Center asks signed-out visitors to sign in", page.get_by_role("button", name="Sign in").count() == 1)
    # Anonymous grievance
    page.goto(f"{BASE}/#grievance"); page.wait_for_selector("#g-category option[value='ncii']", state="attached")
    page.select_option("#g-category", "ncii"); page.fill("#g-description", "An intimate image of me was posted without consent")
    page.get_by_role("button", name="Submit complaint").click()
    check("anonymous complaint requires an e-mail", page.locator("text=Enter an e-mail address").count() == 1)
    page.fill("#g-email", "victim@example.test"); page.get_by_role("button", name="Submit complaint").click()
    check("2-hour category requires the 'shows me' confirmation", page.locator("text=Confirm that the content shows you").count() == 1)
    page.get_by_label("The content shows me").check(); page.get_by_role("button", name="Submit complaint").click()
    page.wait_for_selector("text=Complaint received")
    sent = [b for f, b in CALLS if f == "submit_grievance"][-1]
    check("complaint shows reference and one-time tracking code", page.locator("text=GRV-2026-0A1B2C3D").count() >= 1 and page.locator("[data-testid=tracking-token]").inner_text() == "f" * 64 and sent["p_subject_attested"] is True)
    page.fill("#g-ref", "GRV-2026-0A1B2C3D"); page.fill("#g-ref-token", "wrong"); page.get_by_role("button", name="Check").click(); page.wait_for_timeout(300)
    check("wrong tracking code reveals nothing", page.locator("text=No complaint matches").count() == 1)
    page.fill("#g-ref-token", "f" * 64); page.get_by_role("button", name="Check").click(); page.wait_for_timeout(300)
    check("correct tracking code shows minimal status", page.locator("text=Status:").count() == 1)
    check("no request to Google Fonts", not any(f == "GOOGLE_FONTS" for f, _ in CALLS))
    ctx.close()

    # Signed-in Privacy Center
    ctx = browser.new_context(viewport={"width": 390, "height": 900}, accept_downloads=True); install(ctx, True); page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{BASE}/#privacy-center"); page.wait_for_selector("text=Your consents")
    check("optional consents start off", page.get_by_role("switch").nth(3).is_checked() is False)
    page.get_by_role("switch").nth(3).click(); page.wait_for_timeout(400)
    check("granting marketing consent calls set_consent(true)", ("set_consent", {"p_purpose": "marketing_updates", "p_granted": True, "p_source": "privacy_center"}) in CALLS)
    page.get_by_role("switch").nth(3).click(); page.wait_for_timeout(400)
    check("withdrawal is one click and recorded", CALLS[-1][0] in ("set_consent",) and CALLS[-1][1]["p_granted"] is False)
    check("paused-eligibility notice shown", page.locator("text=has not yet published its eligibility policy").count() == 1)
    page.get_by_role("button", name="I have read and accept the updated Terms").click(); page.wait_for_timeout(300)
    check("privacy notice shown as read, not accepted", page.locator("text=· read").count() >= 1)
    check("re-acceptance sends only pending policies", ("accept_policies", {"p_slugs": ["terms"], "p_context": "settings"}) in CALLS)
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download (JSON)").click()
    check("export downloads a JSON file", dl.value.suggested_filename.startswith("teklozy-my-data-"))
    btn = page.get_by_role("button", name="Schedule deletion")
    check("deletion disabled until DELETE typed", btn.is_disabled())
    page.fill("#pc-delete-confirm", "DELETE"); btn.click(); page.wait_for_timeout(300)
    check("deletion request sent", any(f == "request_account_erasure" for f, _ in CALLS))
    overflow = page.evaluate("Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('main p, main h1, main h2, main li, main form')].map(e => Math.ceil(e.getBoundingClientRect().right))) - window.innerWidth")
    check(f"Privacy Center has no horizontal overflow on mobile ({overflow}px)", overflow <= 1)
    page.screenshot(path=f"{SHOTS}/L_privacy_center_mobile.png", full_page=True)
    ctx.close()
    check("no uncaught page errors", not errors)
    if errors: print(errors)
    browser.close()

print(json.dumps({"passed": sum(1 for _, ok in results if ok), "failed": sum(1 for _, ok in results if not ok)}))

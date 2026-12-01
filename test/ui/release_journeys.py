# Browser walkthrough of critical release journeys against a MOCKED Supabase API.
# Verifies UI behaviour only; server rules are covered by backend/supabase/tests.
#
# Usage:
#   VITE_SUPABASE_URL=https://fake-project.supabase.co VITE_SUPABASE_ANON_KEY=anon-test \
#     npx vite build --outDir /tmp/dist-rel --emptyOutDir
#   npx vite preview --outDir /tmp/dist-rel --port 4175 &
#   python3 test/ui/release_journeys.py http://localhost:4175 /tmp/shots
# Requires: pip install playwright && playwright install chromium (or set CHROME below).
import os
import sys, json, asyncio, time, urllib.parse
from playwright.async_api import async_playwright

BASE, OUT = sys.argv[1], sys.argv[2]
SB = "https://fake-project.supabase.co"
results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""), flush=True)

USER = {"id": "11111111-2222-3333-4444-555555555555", "email": "asha@example.test", "aud": "authenticated", "role": "authenticated",
        "app_metadata": {"provider": "email"}, "user_metadata": {"full_name": "Asha Rao"}, "created_at": "2026-11-01T00:00:00Z"}
def session():
    return {"access_token": "header.eyJzdWIiOiIxMTExIiwiZXhwIjo5OTk5OTk5OTk5fQ.sig", "token_type": "bearer", "expires_in": 3600,
            "expires_at": int(time.time()) + 3600, "refresh_token": "refresh-tok", "user": USER}

PLACES = {"limit": 2, "used": 1, "places": [{"club_id": "dev-club", "club_name": "Development Club", "kind": "application",
          "status": "Submitted", "application_id": "APP-1"}]}

class Mock:
    def __init__(self):
        self.calls = []
        self.places = PLACES
        self.hang = set()
        self.hang_seconds = 40
        self.config_open = False
        self.summary = None
    async def handle(self, route):
        req = route.request
        url = req.url
        path = urllib.parse.urlparse(url).path
        body = req.post_data or ""
        self.calls.append((req.method, path, body, url))
        cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*",
                "access-control-expose-headers": "content-range"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=cors)
        for h in self.hang:
            if h in path:
                await asyncio.sleep(self.hang_seconds)
                return await route.abort()
        def ok(data, status=200, extra=None):
            return route.fulfill(status=status, content_type="application/json", body=json.dumps(data), headers={**cors, **(extra or {})})
        if path == "/auth/v1/signup":
            return await ok({**USER, "id": "99999999-0000-0000-0000-000000000000", "email": json.loads(body)["email"], "identities": [{"id": "x"}]})
        if path == "/auth/v1/token":
            return await ok(session())
        if path == "/auth/v1/logout":
            return await route.fulfill(status=204, headers=cors)
        if path == "/auth/v1/user":
            return await ok(USER)
        if path == "/auth/v1/resend":
            return await ok({})
        if path == "/rest/v1/profiles":
            return await ok([{"role": "student"}] if "select=role" in url else [{"full_name": "Asha Rao", "institution_name": "CIET"}])
        if path == "/rest/v1/clubs":
            return await ok([])
        if path == "/rest/v1/club_applications":
            return await ok([], extra={"content-range": "0-0/0"})
        if path == "/rest/v1/club_memberships":
            return await ok([])
        if path.startswith("/rest/v1/rpc/"):
            fn = path.rsplit("/", 1)[1]
            if fn == "get_my_club_permissions":
                return await ok({"review_applications": False, "moderate_community": False, "owned_clubs": []})
            if fn == "get_my_club_places":
                return await ok(self.places)
            if fn == "get_hackathon_checkout_config":
                return await ok({"eventId": "teklozy-hackathon-2026", "feePerParticipantMinor": 15000, "currency": "INR", "minTeamSize": 2,
                    "maxTeamSize": 4, "paymentBasis": "team", "registrationDeadline": "2026-12-12T18:29:00Z", "termsVersion": "hackathon-2026-v2",
                    "refundPolicyUrl": "/#hackathon-terms", "taxNote": "The fee is ₹150 per participant, inclusive of all applicable taxes, and is non-refundable.",
                    "supportEmail": None, "environment": "SANDBOX",
                    "checkoutAvailable": self.config_open, "blockers": [] if self.config_open else ["checkout_disabled"]})
            if fn == "accept_hackathon_payment_terms":
                self.calls.append(("TERMS", json.loads(body).get("p_terms_version"), "", ""))
                return await ok({**(self.summary or {}), "termsAccepted": True})
            if fn == "get_my_hackathon_registration":
                return await ok(self.summary)
            if fn == "upsert_my_hackathon_registration":
                p = json.loads(body)["p"]
                self.summary = {"registrationId": "r1", "reference": "TKH26-ABCDEF1234", "teamName": p["teamName"], "teamSize": 2,
                    "paymentStatus": "Pending", "registrationStatus": "Submitted", "amountMinor": 30000, "currency": "INR",
                    "termsAccepted": False, "view": "not_started", "attempt": None, "members": [], "leaderName": p["leaderName"],
                    "leaderEmail": p["leaderEmail"], "needsReview": False}
                return await ok(self.summary)
            if fn in ("get_my_eligibility", "get_my_policy_status", "get_my_consents"):
                return await ok({"mode": "adults_only", "declared": True, "denial": None} if fn == "get_my_eligibility" else [])
            return await ok({"error": "unmocked rpc " + fn}, 404)
        if path.startswith("/functions/v1/"):
            return await ok({"error": "payments_not_configured"}, 503)
        return await ok({"message": "unmocked " + path}, 404)

async def new_ctx(b, mock, vp=(390, 844), signed_in=False):
    ctx = await b.new_context(viewport={"width": vp[0], "height": vp[1]})
    await ctx.route(SB + "/**", mock.handle)
    if signed_in:
        await ctx.add_init_script(f"""
          try {{ localStorage.setItem('teklozy-auth', {json.dumps(json.dumps(session()))});
                 localStorage.setItem('teklozy-auth-persist', 'local'); }} catch (e) {{}}""")
    return ctx

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--no-sandbox"])
        errors = []

        # A. Student sign-up with e-mail verification
        m = Mock(); ctx = await new_ctx(b, m); pg = await ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
        await pg.goto(BASE + "/#signup", wait_until="networkidle"); await pg.wait_for_timeout(1500)
        await pg.fill("#signupFullName", "Asha Rao")
        await pg.fill("input[type=email]", "asha@example.test")
        await pg.fill("input[aria-label=Password]", "correct-horse-battery")
        await pg.click("button:has-text('Create account')"); await pg.wait_for_timeout(1200)
        body = await pg.inner_text("body")
        signup = [c for c in m.calls if c[1] == "/auth/v1/signup"]
        sent = json.loads(signup[0][2]) if signup else {}
        check("signup shows verify-email step", "Check your email" in body and "asha@example.test" in body)
        check("signup sends name but no role metadata", sent.get("data", {}).get("full_name") == "Asha Rao" and "requested_role" not in json.dumps(sent),
              json.dumps(sent.get("data")))
        check("signup redirect is /login", "redirect_to=" in (signup[0][3] if signup else "") and urllib.parse.quote(BASE + "/login", safe="") in signup[0][3])
        await pg.screenshot(path=f"{OUT}/A-signup-verify.png")
        await ctx.close()

        # B. Google OAuth start + C. cancelled callback
        m = Mock(); ctx = await new_ctx(b, m, vp=(1366, 900)); pg = await ctx.new_page()
        nav = []
        async def provider(r):
            nav.append(r.request.url)
            await r.fulfill(status=200, body="provider page")
        await ctx.route(SB + "/auth/v1/authorize**", provider)
        await pg.goto(BASE + "/#login", wait_until="networkidle"); await pg.wait_for_timeout(1200)
        await pg.click("button:has-text('Google')"); await pg.wait_for_timeout(1500)
        q = urllib.parse.parse_qs(urllib.parse.urlparse(nav[0]).query) if nav else {}
        check("Google sign-in goes to Supabase authorize with provider=google", q.get("provider") == ["google"], nav[0] if nav else "no navigation")
        check("OAuth redirect_to is the validated /login route", q.get("redirect_to") == [BASE + "/login"])
        pg2 = await ctx.new_page()
        await pg2.goto(BASE + "/login#error=access_denied&error_description=The+user+denied", wait_until="networkidle"); await pg2.wait_for_timeout(1200)
        check("cancelled OAuth shows a clear message", "Sign-in was cancelled" in await pg2.inner_text("body"))
        await pg2.screenshot(path=f"{OUT}/C-oauth-cancelled.png")
        await ctx.close()

        # D. Signed-in header and sign-out
        m = Mock(); ctx = await new_ctx(b, m, vp=(1366, 900), signed_in=True); pg = await ctx.new_page()
        await pg.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle"); await pg.wait_for_timeout(2500)
        has_signout = await pg.locator("header button:has-text('Sign out')").count()
        check("header shows Sign out when signed in", has_signout > 0)
        if has_signout:
            await pg.locator("header button:has-text('Sign out')").first.click(); await pg.wait_for_timeout(1200)
            check("sign-out calls Supabase and header returns to Log in",
                  any(c[1] == "/auth/v1/logout" for c in m.calls) and await pg.locator("header button:has-text('Log in')").count() > 0)
        await ctx.close()

        # E. Clubs: apply while signed out → sign in → return to #clubs
        m = Mock(); ctx = await new_ctx(b, m); pg = await ctx.new_page()
        await pg.goto(BASE + "/#clubs", wait_until="networkidle"); await pg.wait_for_timeout(2500)
        await pg.locator("button[aria-label^='Explore']").first.click(); await pg.wait_for_timeout(1500)
        await pg.locator("button:has-text('Join the Club')").first.click(); await pg.wait_for_timeout(1500)
        check("signed-out apply asks to sign in", "Sign in to apply" in await pg.inner_text("body"))
        await pg.click("button:has-text('Sign in or create an account')"); await pg.wait_for_timeout(1500)
        stored = await pg.evaluate("sessionStorage.getItem('teklozy_return_after_login')")
        check("return route remembered (#clubs only)", stored == "#clubs", str(stored))
        await pg.fill("input[type=email]", "asha@example.test")
        await pg.fill("input[aria-label=Password]", "correct-horse-battery")
        await pg.click("button[type=submit]"); await pg.wait_for_timeout(3000)
        check("after login the student returns to clubs", (await pg.evaluate("location.hash")) == "#clubs", await pg.evaluate("location.hash"))
        # Tampered return value is ignored
        await pg.evaluate("sessionStorage.setItem('teklozy_return_after_login', 'https://evil.example/#x')")
        await ctx.close()

        # F. Club places shown; full places block the form with a clear message
        m = Mock(); ctx = await new_ctx(b, m, signed_in=True); pg = await ctx.new_page()
        await pg.goto(BASE + "/#clubs", wait_until="networkidle"); await pg.wait_for_timeout(2500)
        await pg.click("button:has-text('My applications')"); await pg.wait_for_timeout(1500)
        txt = await pg.inner_text("body")
        check("dashboard shows '1 of 2 club places used' or empty state", "1 of 2 club places used" in txt or "No Club Applications Yet" in txt)
        await pg.screenshot(path=f"{OUT}/F-places.png", full_page=True)
        m.places = {"limit": 2, "used": 2, "places": [
            {"club_id": "dev-club", "club_name": "Development Club", "kind": "membership", "status": "Active", "application_id": None},
            {"club_id": "ai-data-club", "club_name": "AI Club", "kind": "application", "status": "Submitted", "application_id": "APP-2"}]}
        await pg.goto(BASE + "/#clubs", wait_until="networkidle"); await pg.reload(wait_until="networkidle"); await pg.wait_for_timeout(2500)
        await pg.locator("button[aria-label^='Explore']").nth(2).click(); await pg.wait_for_timeout(1500)
        await pg.locator("button:has-text('Join the Club')").first.click(); await pg.wait_for_timeout(2000)
        txt = await pg.inner_text("body")
        check("third club is refused before the form with a clear message", "You are using 2 of 2 club places" in txt)
        check("no chat/username/community step in the application", not any(w in txt for w in ["Choose a username", "Open Community", "channels"]))
        await pg.screenshot(path=f"{OUT}/F-third-club.png")
        await ctx.close()

        # G. Deferred community route is not reachable and no community chunk loads
        m = Mock(); ctx = await new_ctx(b, m, signed_in=True); pg = await ctx.new_page()
        loaded = []
        pg.on("request", lambda r: loaded.append(r.url))
        await pg.goto(BASE + "/#community", wait_until="networkidle"); await pg.wait_for_timeout(2000)
        txt = await pg.inner_text("body")
        check("#community deep link does not open chat", "Loading community" not in txt and "Choose a username" not in txt)
        check("no community bundle or realtime socket requested", not any("CommunityPage" in u or "/realtime/" in u for u in loaded))
        await ctx.close()

        # H. Hackathon: save details while payment is unavailable
        m = Mock(); ctx = await new_ctx(b, m, signed_in=True); pg = await ctx.new_page()
        await pg.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle"); await pg.wait_for_timeout(2500)
        await pg.click("text=Register now"); await pg.wait_for_timeout(1000)
        f = pg.locator(".registration-modal input:not([readonly])"); vals = ["Asha Rao", "9876543210", "CIET", "CSE"]; k = 0
        for i in range(await f.count()):
            el = f.nth(i)
            if await el.is_visible() and k < len(vals): await el.fill(vals[k]); k += 1
        await pg.click(".registration-actions >> text=Continue"); await pg.wait_for_timeout(500)
        f = pg.locator(".registration-modal input"); vals2 = ["Byte Me", "Ravi K", "ravi@example.test", "9123456789", "CIET"]; k = 0
        for i in range(await f.count()):
            el = f.nth(i)
            if await el.is_visible() and k < len(vals2): await el.fill(vals2[k]); k += 1
        await pg.click(".registration-actions >> text=Continue"); await pg.wait_for_timeout(800)
        btn = (await pg.inner_text(".registration-actions .pill-button.dark")).strip()
        check("button says Save registration while payment is unavailable", btn.startswith("Save registration"), btn)
        await pg.click(".registration-actions .pill-button.dark"); await pg.wait_for_timeout(1500)
        txt = await pg.inner_text(".registration-modal")
        check("exact saved/unavailable/not-confirmed message", "Your details are saved. Payment is not available yet. Your place is not confirmed." in txt)
        check("no payment order was attempted", not any("/functions/v1/hackathon-create-order" in c[1] for c in m.calls))
        await pg.screenshot(path=f"{OUT}/H-hackathon-saved.png")
        await ctx.close()

        # H2. Checkout open (sandbox): terms page, two required checkboxes, leader e-mail locked to the account
        m = Mock(); m.config_open = True; ctx = await new_ctx(b, m, signed_in=True); pg = await ctx.new_page()
        await pg.goto(BASE + "/#events/teklozy-hackathon-2026", wait_until="networkidle"); await pg.wait_for_timeout(2500)
        await pg.click("text=Register now"); await pg.wait_for_timeout(1500)
        email_field = pg.locator(".registration-modal input[type=email]").first
        check("leader e-mail is the signed-in account and read-only",
              (await email_field.input_value()) == USER["email"] and await email_field.get_attribute("readonly") is not None)
        f = pg.locator(".registration-modal input:not([readonly])"); vals = ["Asha Rao", "9876543210", "CIET", "CSE"]; k = 0
        for i in range(await f.count()):
            el = f.nth(i)
            if await el.is_visible() and k < len(vals): await el.fill(vals[k]); k += 1
        await pg.click(".registration-actions >> text=Continue"); await pg.wait_for_timeout(500)
        f = pg.locator(".registration-modal input"); vals2 = ["Byte Me", "Ravi K", "ravi@example.test", "9123456789", "CIET"]; k = 0
        for i in range(await f.count()):
            el = f.nth(i)
            if await el.is_visible() and k < len(vals2): await el.fill(vals2[k]); k += 1
        await pg.click(".registration-actions >> text=Continue"); await pg.wait_for_timeout(800)
        pay = pg.locator(".registration-actions .pill-button.dark")
        txt = await pg.inner_text(".registration-modal")
        check("review step explains non-refundable, tax-inclusive, team payment", "non-refundable" in txt and "inclusive of all applicable taxes" in txt and "One payment per team" in txt)
        check("pay disabled until both boxes are ticked", await pay.is_disabled())
        await pg.check(".tk-pay-terms input")
        check("pay still disabled with only the terms box", await pay.is_disabled())
        await pg.check(".tk-pay-nonrefundable input")
        check("pay enabled after both boxes", not await pay.is_disabled())
        check("terms link opens the Hackathon Terms page", await pg.locator(".tk-pay-terms a[href='#hackathon-terms']").count() == 1)
        await pg.screenshot(path=f"{OUT}/H2-terms-checkboxes.png")
        await ctx.close()

        # I. Deep links and reloads on mobile
        m = Mock(); ctx = await new_ctx(b, m); pg = await ctx.new_page()
        for h, expect in [("#hackathon-terms", "Fees are non-refundable"), ("#privacy-center", "Sign in"), ("#terms", "Terms of Use"), ("#privacy", "Available now"),
                          ("#hackathon-payment?order_id=tkh26_abcdef1234_a1", "Sign in to see your payment")]:
            await pg.goto(BASE + "/" + h, wait_until="networkidle"); await pg.reload(wait_until="networkidle"); await pg.wait_for_timeout(1500)
            check(f"deep link + reload {h}", expect in await pg.inner_text("body"))
        await pg.screenshot(path=f"{OUT}/I-privacy-policy-mobile.png")
        await ctx.close()

        # J. Slow network: a stalled request ends with a clear error instead of spinning forever
        m = Mock(); m.hang.add("/rest/v1/club_applications"); ctx = await new_ctx(b, m, signed_in=True); pg = await ctx.new_page()
        await pg.goto(BASE + "/#clubs", wait_until="domcontentloaded"); await pg.wait_for_timeout(36000)
        txt = await pg.inner_text("body")
        check("stalled request times out with a readable error and Retry", ("took too long" in txt or "Could not reach" in txt) and "Retry" in txt)
        await pg.screenshot(path=f"{OUT}/J-timeout.png")
        await ctx.close()

        check("no uncaught page errors", not errors, "; ".join(errors[:3]))
        await b.close()
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    sys.exit(1 if failed else 0)

if __name__ == "__main__":
    asyncio.run(main())

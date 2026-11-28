"""
Mocked-backend UI smoke test (NOT a live Supabase verification).

Drives the real production build of the site in separate browser contexts
(member A, member B, moderator M, non-member C). Supabase REST/RPC, Auth and
the Realtime WebSocket (Phoenix protocol) are emulated in-process so the UI
flows can be exercised end to end: username onboarding, channel load, send,
live delivery to another session, offline failure + retry, moderator timeout,
non-member gating.
"""
import json, re, time, uuid, base64, sys
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

BASE = "http://localhost:4173"
SUPA = "https://fake.supabase.test"
SHOTS = "/tmp"
now = lambda: datetime.now(timezone.utc).isoformat()

USERS = {
    "A": {"id": "aaaaaaaa-0000-4000-8000-000000000001", "email": "a@test", "profile": None, "role": "member"},
    "B": {"id": "bbbbbbbb-0000-4000-8000-000000000002", "email": "b@test", "profile": {"username": "bob_dev", "display_name": "Bob", "avatar_color": "violet"}, "role": "member"},
    "M": {"id": "cccccccc-0000-4000-8000-000000000003", "email": "m@test", "profile": {"username": "mod_maya", "display_name": "Maya", "avatar_color": "emerald"}, "role": "moderator"},
    "C": {"id": "dddddddd-0000-4000-8000-000000000004", "email": "c@test", "profile": None, "role": None},
}
TOKEN_TO_USER = {}
CHANNELS = [
    {"id": f"{i:08d}-1111-4111-8111-000000000000", "club_id": "dev-club", "slug": s, "name": s, "topic": f"{s} topic",
     "kind": "announcement" if s in ("welcome", "announcements") else "text", "is_private": False, "position": i, "archived_at": None}
    for i, s in enumerate(["welcome", "announcements", "general", "introductions", "help", "resources", "showcase"])
]
GENERAL = CHANNELS[2]["id"]
MESSAGES = []
TIMED_OUT = set()
SOCKETS = []  # (ws, user_key, joined topics dict topic->join_ref)
LOG = []
OFFLINE = set()  # user keys whose requests are aborted like a dropped network
ANNOUNCEMENTS = []
JOINS = []  # (user_key, topic, join|leave, t) seen by the fake Realtime server
FRAMES = []  # (user_key, topic, event) broadcast frames delivered


def profile_of(key):
    u = USERS[key]
    if not u["profile"]:
        return None
    return {"user_id": u["id"], **u["profile"]}


def key_by_id(uid):
    return next(k for k, u in USERS.items() if u["id"] == uid)


def msg_view(m):
    return {**m, "reactions": [], "attachments": [], "reply_to": None}


def broadcast(topic, event, payload):
    for ws, _key, topics in SOCKETS:
        if topic in topics:
            FRAMES.append((_key, topic, event))
            frame = {"topic": f"realtime:{topic}", "event": "broadcast", "payload": {"type": "broadcast", "event": event, "payload": payload}, "ref": None}
            ws_send(ws, frame, topics[topic])


def ws_send(ws, frame, join_ref=None):
    if getattr(ws, "_vsn2", False):
        ws.send(json.dumps([join_ref, frame.get("ref"), frame["topic"], frame["event"], frame["payload"]]))
    else:
        ws.send(json.dumps(frame))


def rpc(key, fn, args):
    u = USERS[key]
    eligible = u["role"] is not None
    LOG.append((key, fn))
    if fn == "get_my_community_state":
        p = profile_of(key)
        return {"user_id": u["id"], "eligible": eligible, "is_staff": False, "profile": ({**p, "created_at": now()} if p else None)}
    if fn == "check_username_available":
        name = args["p_username"].lower()
        taken = any(x["profile"] and x["profile"]["username"] == name for x in USERS.values())
        return {"available": not taken, "reason": "taken" if taken else None, "username": name}
    if fn == "claim_username":
        u["profile"] = {"username": args["p_username"].lower(), "display_name": args["p_display_name"], "avatar_color": args["p_avatar_color"]}
        return profile_of(key)
    if fn == "list_community_clubs":
        return [{"club_id": "dev-club", "name": "Development Club", "slug": "development-club", "accent_color": "#0088E0", "role": u["role"],
                 "timed_out_until": "2099-01-01T00:00:00Z" if key in TIMED_OUT else None}]
    if fn == "list_club_channels":
        out = []
        for c in CHANNELS:
            denial = None
            if c["kind"] == "announcement" and u["role"] == "member":
                denial = "read_only_channel"
            if key in TIMED_OUT:
                denial = "timed_out"
            out.append({**c, "post_denial": denial, "unread_count": 0, "mention_count": 0, "last_message_at": None})
        return out
    if fn in ("list_direct_conversations",):
        return []
    if fn in ("get_unread_summary", "get_badges"):
        return {"channels": [], "conversations": [], "announcements": [{"club_id": "dev-club", "unread": len(ANNOUNCEMENTS)}]}
    if fn == "get_announcement_topic":
        return "ann:dev-club:feedkey1"
    if fn == "list_club_announcements":
        items = sorted(ANNOUNCEMENTS, key=lambda a: (a["published_at"], a["id"]), reverse=True)
        return {"items": items[:20], "has_more": False, "last_read_at": None, "last_read_id": None, "can_publish": u["role"] in ("owner", "moderator")}
    if fn == "publish_club_announcement":
        if u["role"] not in ("owner", "moderator"):
            return ("error", 403, {"message": "You are not allowed to publish announcements for this club.", "code": "42501"})
        dup = next((x for x in ANNOUNCEMENTS if x["request_id"] == args["p_client_request_id"]), None)
        if dup:
            return {**dup, "replayed": True}
        rec = {"id": str(uuid.uuid4()), "club_id": "dev-club", "title": args["p_title"], "content": args["p_content"], "is_important": args["p_is_important"],
               "visibility": args["p_visibility"], "published_at": now(), "author": profile_of(key), "request_id": args["p_client_request_id"]}
        ANNOUNCEMENTS.append(rec)
        broadcast("ann:dev-club:feedkey1", "feed_changed", {"club_id": "dev-club", "announcement_id": rec["id"]})
        return {**rec, "replayed": False}
    if fn == "mark_announcements_read":
        return {"club_id": "dev-club", "last_read_at": args["p_upto_at"], "last_read_id": args["p_upto_id"]}

    if fn == "get_realtime_topic":
        return f"ch:{args['p_channel_id']}:key1"
    if fn == "get_messages":
        rows = [msg_view(m) for m in MESSAGES if m["channel_id"] == args["p_channel_id"]]
        return {"messages": rows[-50:], "has_more": False}
    if fn == "get_messages_by_ids":
        return [msg_view(m) for m in MESSAGES if m["id"] in args["p_ids"]]
    if fn == "send_message":
        if key in TIMED_OUT:
            return ("error", 400, {"message": "timed_out", "code": "P0403"})
        existing = next((m for m in MESSAGES if m["author_id"] == u["id"] and m["client_request_id"] == args["p_client_request_id"]), None)
        if existing:
            return {**msg_view(existing), "replayed": True}
        m = {"id": str(uuid.uuid4()), "channel_id": args["p_channel_id"], "conversation_id": None, "author_id": u["id"],
             "client_request_id": args["p_client_request_id"], "content": args["p_content"], "reply_to_id": None,
             "has_attachments": False, "created_at": now(), "edited_at": None, "deleted_at": None, "deletion_kind": None, "mentions": []}
        MESSAGES.append(m)
        broadcast(f"ch:{m['channel_id']}:key1", "message_created", m)
        return {**msg_view(m), "replayed": False}
    if fn == "get_public_profiles":
        return [ {"user_id": i, **(USERS[key_by_id(i)]["profile"] or {"username": None, "display_name": None, "avatar_color": "slate"})} for i in args["p_user_ids"] ]
    if fn == "list_club_moderation":
        members = [{**profile_of(k), "role": USERS[k]["role"]} for k in ("A", "B", "M") if USERS[k]["profile"]]
        return {"members": members, "sanctions": [], "actions": []}
    if fn == "list_reports":
        return []
    if fn == "timeout_member":
        TIMED_OUT.add(key_by_id(args["p_user_id"]))
        return {"ok": True}
    if fn == "list_channel_members":
        return [{**profile_of(k), "role": USERS[k]["role"]} for k in ("A", "B", "M") if USERS[k]["profile"]]
    if fn in ("mark_read", "signal_typing", "presence_heartbeat", "report_client_metrics"):
        return True
    if fn == "list_channel_presence":
        return []
    # Privacy RPCs (migration 0008)
    if fn in ("get_my_policy_status", "accept_policies"):
        return {"policies": [{"slug": sl, "current_version": "1.0.0-draft", "effective_date": None, "requires_acceptance": True,
                              "accepted_current": True, "last_accepted_version": "1.0.0-draft"} for sl in ("terms", "privacy", "community_guidelines")],
                "periodic_notice_due": False}
    if fn in ("set_consent", "get_my_consents"):
        return []
    if fn == "acknowledge_periodic_notice":
        return None
    return ("error", 404, {"message": f"unmocked {fn}"})


def install(context, key):
    u = USERS[key]
    token = f"tok-{key}-{uuid.uuid4().hex[:6]}"
    TOKEN_TO_USER[token] = key
    session = {"access_token": token, "refresh_token": "r", "token_type": "bearer", "expires_in": 3600,
               "expires_at": int(time.time()) + 3600, "user": {"id": u["id"], "email": u["email"], "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}}
    context.add_init_script(f"window.localStorage.setItem('teklozy-auth', {json.dumps(json.dumps(session))});")

    def handle(route):
        req = route.request
        url = req.url
        auth = req.headers.get("authorization", "")
        who = TOKEN_TO_USER.get(auth.replace("Bearer ", ""), key)
        if who in OFFLINE:
            return route.abort("internetdisconnected")
        if "/rest/v1/rpc/" in url:
            fn = url.split("/rest/v1/rpc/")[1].split("?")[0]
            body = json.loads(req.post_data or "{}")
            out = rpc(who, fn, body)
            if isinstance(out, tuple):
                return route.fulfill(status=out[1], content_type="application/json", body=json.dumps(out[2]))
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(out))
        if "/auth/v1/user" in url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(session["user"]))
        return route.fulfill(status=404, body="{}")

    context.route(f"{SUPA}/**", handle)

    def on_ws(ws):
        entry = [ws, key, {}]
        SOCKETS.append(entry)
        ws._vsn2 = "vsn=2" in ws.url

        def on_message(raw):
            data = json.loads(raw)
            if isinstance(data, list):
                ws._vsn2 = True
                join_ref, ref, topic, event, payload = data
            else:
                join_ref, ref, topic, event, payload = data.get("join_ref"), data.get("ref"), data["topic"], data["event"], data.get("payload")
            if event == "phx_join":
                JOINS.append((key, topic.replace("realtime:", ""), "join", time.time()))
                entry[2][topic.replace("realtime:", "")] = join_ref
                ws_send(ws, {"topic": topic, "event": "phx_reply", "payload": {"status": "ok", "response": {"postgres_changes": []}}, "ref": ref}, join_ref)
            elif event == "heartbeat":
                ws_send(ws, {"topic": "phoenix", "event": "phx_reply", "payload": {"status": "ok", "response": {}}, "ref": ref}, None)
            elif event == "phx_leave":
                JOINS.append((key, topic.replace("realtime:", ""), "leave", time.time()))
                entry[2].pop(topic.replace("realtime:", ""), None)
                ws_send(ws, {"topic": topic, "event": "phx_reply", "payload": {"status": "ok", "response": {}}, "ref": ref}, join_ref)
            elif event == "access_token":
                pass
        ws.on_message(on_message)

    context.route_web_socket(re.compile(r".*fake\.supabase\.test/realtime.*"), on_ws)


results = []
def check(name, cond):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name, flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = {}
    pages = {}
    for key in ("A", "B", "M", "C"):
        ctx = browser.new_context(viewport={"width": 1280, "height": 800} if key != "B" else {"width": 390, "height": 844})
        install(ctx, key)
        page = ctx.new_page()
        errors[key] = []
        page.on("pageerror", lambda e, k=key: errors[k].append(str(e)))
        pages[key] = (ctx, page)

    # C: registered but not approved
    _, c = pages["C"]
    c.goto(f"{BASE}/#community")
    c.get_by_text("Approved membership required").wait_for(timeout=15000)
    check("non-member sees approved-membership gate", True)

    # A: username onboarding
    _, a = pages["A"]
    a.goto(f"{BASE}/#community")
    a.get_by_text("Choose your username").wait_for(timeout=15000)
    a.fill("#community-username", "bob_dev")
    a.get_by_text("That username is taken.").wait_for(timeout=5000)
    check("username availability shows taken", True)
    a.fill("#community-username", "Alice_Dev")
    a.get_by_text("@alice_dev is available.").wait_for(timeout=5000)
    a.fill("#community-display-name", "Alice")
    a.get_by_label("I have read and will follow").check()
    a.get_by_label("I consent to Teklozy showing my username").check()
    a.get_by_role("button", name="Enter the community").click()
    a.get_by_role("heading", name="general").wait_for(timeout=15000)
    check("A lands in #general after claiming username", True)
    a.get_by_text("Live", exact=True).first.wait_for(timeout=10000)
    check("A realtime status shows Live", True)
    a.screenshot(path=f"{SHOTS}/A_general.png")

    # B: mobile layout, existing profile
    _, b = pages["B"]
    b.goto(f"{BASE}/#community")
    b.get_by_role("heading", name="general").wait_for(timeout=15000)
    b.get_by_text("Live", exact=True).first.wait_for(timeout=10000)
    check("B (mobile) opens #general and is Live", True)

    # A sends -> B receives live via realtime broadcast (no reload)
    a.get_by_label("Message #general").fill("Hello Bob <script>alert(1)</script>")
    a.keyboard.press("Enter")
    a.get_by_text("Hello Bob <script>alert(1)</script>").wait_for(timeout=5000)
    b.get_by_text("Hello Bob <script>alert(1)</script>").wait_for(timeout=5000)
    check("B receives A's message live; HTML rendered as text", b.locator("script", has_text="alert(1)").count() == 0)
    b.screenshot(path=f"{SHOTS}/B_mobile_received.png")

    # B offline -> send fails -> retry after reconnect (same client_request_id)
    OFFLINE.add("B")
    b.get_by_label("Message #general").fill("sent while offline")
    b.keyboard.press("Enter")
    b.get_by_text("Not sent").wait_for(timeout=10000)
    check("offline send shows failed state with retry", b.get_by_role("button", name="Retry").count() >= 1)
    b.screenshot(path=f"{SHOTS}/B_offline_failed.png")
    OFFLINE.discard("B")
    b.get_by_role("button", name="Retry").first.click()
    a.get_by_text("sent while offline").wait_for(timeout=10000)
    check("retry after reconnect delivers exactly once",
          sum(1 for m in MESSAGES if m["content"] == "sent while offline") == 1)

    # ---- Subscription lifecycle and announcements
    # (page.wait_for_timeout, not time.sleep: the sync API only processes the
    #  fake server's WebSocket/route handlers while Playwright is waiting) -------------------------------------------
    def joined_now(k):
        state = {}
        for who, topic, kind, _t in JOINS:
            if who == k:
                state[topic] = state.get(topic, 0) + (1 if kind == "join" else -1)
        return {t: n for t, n in state.items() if n > 0}
    check("A in #general: no announcement subscription", not any(t.startswith("ann:") for t in joined_now("A")))
    check("no topic is joined twice at once (dedup incl. StrictMode)", all(n == 1 for k in ("A", "B") for n in joined_now(k).values()))
    check("only the open channel + personal topic are subscribed", all(len(joined_now(k)) <= 2 for k in ("A", "B")))

    _, m = pages["M"]
    m.goto(f"{BASE}/#community")
    m.get_by_role("button", name="Announcements", exact=True).first.wait_for(timeout=15000)
    m.get_by_role("button", name="Announcements", exact=True).first.click()
    m.get_by_label("Title").fill("Hack night Friday")
    m.get_by_label("Announcement text").fill("Lab 3, 6pm. Bring a laptop.")
    m.get_by_role("button", name="Publish").click()
    m.get_by_text("Lab 3, 6pm. Bring a laptop.").wait_for(timeout=5000)
    check("moderator publishes; shown only after the server confirms", len(ANNOUNCEMENTS) == 1)
    m.wait_for_timeout(500)
    check("members viewing chat receive no announcement frames", not any(k in ("A", "B") and t.startswith("ann:") for k, t, _e in FRAMES))

    a.get_by_role("button", name="Announcements", exact=True).first.click()
    a.get_by_text("Hack night Friday").wait_for(timeout=5000)
    check("A sees the announcement on opening the feed (authorised fetch)", True)
    a.get_by_text("live while this page is open").wait_for(timeout=5000)
    check("A subscribes to the feed only while it is open", any(t.startswith("ann:") for t in joined_now("A")))
    a.wait_for_timeout(2500)
    check("read marker sent once (batched)", sum(1 for k, f in LOG if k == "A" and f == "mark_announcements_read") == 1)
    m.get_by_label("Title").fill("Room change")
    m.get_by_label("Announcement text").fill("Now in Lab 4.")
    m.get_by_role("button", name="Publish").click()
    a.get_by_text("Now in Lab 4.").wait_for(timeout=8000)
    check("open feed refreshes after a content-free signal", True)
    a.screenshot(path=f"{SHOTS}/A_announcements.png")

    HIDE = "() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }"
    SHOW = "() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }"
    a.evaluate(HIDE)
    a.wait_for_timeout(2500)
    check("hidden tab leaves the announcement topic", not any(t.startswith("ann:") for t in joined_now("A")))
    a.evaluate(SHOW)
    a.get_by_text("live while this page is open").wait_for(timeout=8000)
    a.get_by_role("button", name="general").first.click()
    a.wait_for_timeout(2500)
    check("leaving the feed screen leaves its topic (after the short grace period)", not any(t.startswith("ann:") for t in joined_now("A")))

    # Moderator times out B
    m.get_by_role("button", name="Moderation").wait_for(timeout=15000)
    m.get_by_role("button", name="Moderation").click()
    m.get_by_role("button", name="members").click()
    row = m.locator("li", has_text="bob_dev")
    row.get_by_role("button", name="Timeout").click()
    row.get_by_label("Reason").fill("cool down please")
    row.get_by_role("button", name="Confirm timeout").click()
    m.get_by_text("timed out for 60 minutes").wait_for(timeout=5000)
    check("moderator can time out a member", "B" in TIMED_OUT)
    m.screenshot(path=f"{SHOTS}/M_moderation.png")
    b.reload()
    b.get_by_text("You are timed out in this club").wait_for(timeout=15000)
    check("timed-out member sees disabled composer", True)

    for k, errs in errors.items():
        check(f"no uncaught page errors in session {k}", not errs)
        if errs:
            print(k, errs[:3])
    browser.close()

print(json.dumps({"passed": sum(r[1] for r in results), "failed": sum(not r[1] for r in results)}))
sys.exit(0 if all(r[1] for r in results) else 1)

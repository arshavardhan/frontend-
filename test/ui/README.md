# UI smoke tests — MOCKED backend

`smoke.py` (community) and `legal_smoke.py` (policy pages, Privacy Center, grievance form) drive a production build in Chromium (Playwright) with **Supabase emulated in-process**. They check UI behaviour and wiring only; they are not evidence about any real Supabase project.

```bash
VITE_SUPABASE_URL=https://fake.supabase.test VITE_SUPABASE_ANON_KEY=fake-anon npx vite build --outDir /tmp/uibuild
(cd /tmp/uibuild && python3 -m http.server 4173 &)
python3 test/ui/legal_smoke.py && python3 test/ui/smoke.py
```

## release_journeys.py

Critical release journeys (sign-up, Google redirect and cancellation, sign-out, return-after-login, club places,
deferred community route, hackathon "payment not available", deep links, request timeouts) against a mocked
Supabase API. See the header of the file for the build/preview commands. 25 checks; mocked backend only.

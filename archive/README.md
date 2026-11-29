# Archived code (not part of the shipped application)

`teklozy-hackathon-landing/` is an early standalone prototype of the hackathon
page with an Express + Razorpay payment stub (`server/server.js`). It is:

* not imported by `src/` and not built by the root `vite.config.js`;
* not deployed (Vercel builds the repository root only);
* excluded from the root `npm run lint` via `eslint.config.js` (`archive/**`).

The live hackathon page is `src/components/events/TeklozyHackathonRedesign.tsx`
and payments use Cashfree through Supabase Edge Functions
(`backend/supabase/functions`). Do not run or deploy the Razorpay stub. It has
no persistence and was never connected to registrations.

Kept for reference only; delete when no longer needed.

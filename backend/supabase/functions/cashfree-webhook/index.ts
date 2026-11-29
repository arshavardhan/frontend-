import { handleWebhook } from '../_shared/payments.ts';
import { makeDeps } from '../_shared/runtime.ts';

Deno.serve((req) => handleWebhook(req, makeDeps()));

import { handleRefund } from '../_shared/payments.ts';
import { makeDeps } from '../_shared/runtime.ts';

Deno.serve((req) => handleRefund(req, makeDeps()));

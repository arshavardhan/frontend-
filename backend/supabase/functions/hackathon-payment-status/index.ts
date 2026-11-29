import { handlePaymentStatus } from '../_shared/payments.ts';
import { makeDeps } from '../_shared/runtime.ts';

Deno.serve((req) => handlePaymentStatus(req, makeDeps()));

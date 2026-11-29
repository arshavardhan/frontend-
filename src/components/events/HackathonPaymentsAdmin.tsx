import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, RefreshCw, AlertTriangle } from 'lucide-react';
import {
  type AdminPaymentRow,
  type CheckoutConfig,
  adminListPayments,
  adminPaymentAudit,
  formatInr,
  friendlyPaymentError,
  getCheckoutConfig,
  requestRefund,
} from '../../lib/hackathonPayments';
import '../../styles/hackathon-payments.css';

type AuditRow = { at: string; actor: string; action: string; orderId: string | null; detail: Record<string, unknown> };

/**
 * Staff view (#hackathon-admin-payments). Data comes from
 * admin_list_hackathon_payments, which refuses non-management accounts.
 * Pending payments are reconciled automatically by the scheduled
 * cashfree-reconcile function; this page never marks anything paid.
 */
export const HackathonPaymentsAdmin: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [rows, setRows] = useState<AdminPaymentRow[] | null>(null);
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'review' | 'paid' | 'pending'>('all');
  const [audit, setAudit] = useState<{ id: string; rows: AuditRow[] } | null>(null);
  const [refundBusy, setRefundBusy] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await adminListPayments());
      setConfig(await getCheckoutConfig());
    } catch (err) {
      setError(friendlyPaymentError(err));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { refresh(); }, []);

  const visible = useMemo(() => (rows ?? []).filter((r) => {
    if (filter === 'review') return r.needsReview;
    if (filter === 'paid') return r.paymentStatus === 'Paid';
    if (filter === 'pending') return r.paymentStatus !== 'Paid' && r.status !== 'Cancelled';
    return true;
  }), [rows, filter]);

  const showAudit = async (id: string) => {
    if (audit?.id === id) { setAudit(null); return; }
    try {
      setAudit({ id, rows: await adminPaymentAudit(id) });
    } catch (err) {
      setError(friendlyPaymentError(err));
    }
  };

  // Fees are non-refundable. Only a duplicate payment (a second successful
  // order for an already-paid team) or a wrong-amount payment can be refunded;
  // the server enforces this.
  const refundable = (row: AdminPaymentRow, a: AdminPaymentRow['attempts'][number]) =>
    a.payments.some((p) => p.status === 'SUCCESS') &&
    (a.status === 'AMOUNT_MISMATCH' || a.payments.some((p) => p.duplicate) || (row.paymentStatus === 'Paid' && a.orderId !== row.paidOrderId));
  const refund = async (row: AdminPaymentRow, a: AdminPaymentRow['attempts'][number]) => {
    const paid = a.payments.filter((p) => p.status === 'SUCCESS').reduce((sum, p) => sum + p.amountMinor, 0);
    if (!paid || refundBusy) return;
    const reason = window.prompt(`Refund the extra payment of ${formatInr(paid)} on ${a.orderId} for ${row.teamName}? Enter a reason (3–100 characters):`, 'Duplicate payment');
    if (!reason || reason.trim().length < 3) return;
    setRefundBusy(row.registrationId);
    try {
      const result = await requestRefund(row.registrationId, paid, reason.trim().slice(0, 100), a.orderId);
      setError(`Refund ${result.refund.refund_id}: ${result.refund.status}`);
      await refresh();
    } catch (err) {
      setError(friendlyPaymentError(err));
    } finally {
      setRefundBusy(null);
    }
  };

  const totals = useMemo(() => {
    const r = rows ?? [];
    return {
      confirmed: r.filter((x) => x.status === 'Confirmed').length,
      paid: r.filter((x) => x.paymentStatus === 'Paid').length,
      review: r.filter((x) => x.needsReview).length,
      pending: r.filter((x) => x.paymentStatus !== 'Paid' && x.status !== 'Cancelled').length,
    };
  }, [rows]);

  return (
    <div className="tk-payadmin">
      <button type="button" className="tk-paystatus-back" onClick={onBack}><ArrowLeft size={16} /> Back</button>
      <h1>Hackathon payments</h1>
      {config && (
        <p className="tk-payadmin-config">
          Mode: <b>{config.environment}</b> · Checkout: <b>{config.checkoutAvailable ? 'open' : 'closed'}</b>
          {config.blockers.length > 0 && <> · Missing: {config.blockers.join(', ')}</>}
          {' '}· Fee {formatInr(config.feePerParticipantMinor)} / participant
        </p>
      )}
      <div className="tk-payadmin-stats">
        <span>Confirmed teams <b>{totals.confirmed}</b></span>
        <span>Paid <b>{totals.paid}</b></span>
        <span>Awaiting payment <b>{totals.pending}</b></span>
        <span className={totals.review ? 'alert' : ''}>Needs review <b>{totals.review}</b></span>
      </div>
      <div className="tk-payadmin-toolbar">
        {(['all', 'review', 'paid', 'pending'] as const).map((f) => (
          <button key={f} type="button" className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f}</button>
        ))}
        <button type="button" onClick={refresh} disabled={loading}><RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}</button>
      </div>
      <p className="tk-payadmin-note">
        Open orders are re-checked with Cashfree every few minutes by the reconciliation job. Statuses here come only from
        verified provider data. Registration fees are non-refundable; "Refund extra payment" appears only for duplicate or wrong-amount payments.
      </p>
      {error && <div className="tk-paystatus-error" role="alert"><AlertTriangle size={15} /> {error}</div>}

      <div className="tk-payadmin-table-wrap">
        <table className="tk-payadmin-table">
          <thead>
            <tr>
              <th>Reference</th><th>Team</th><th>Leader</th><th>Amount</th><th>Payment</th><th>Registration</th>
              <th>Provider refs</th><th>Flags</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const last = r.attempts[r.attempts.length - 1];
              return (
                <React.Fragment key={r.registrationId}>
                  <tr className={r.needsReview ? 'review' : ''}>
                    <td className="mono">{r.reference}</td>
                    <td>{r.teamName} ({r.teamSize})</td>
                    <td>{r.leaderName}<br /><small>{r.leaderEmail}</small></td>
                    <td>{formatInr(r.amountMinor)}</td>
                    <td>{r.paymentStatus}{last ? <><br /><small>{last.status}{last.lastPaymentStatus ? ` · ${last.lastPaymentStatus}` : ''}</small></> : null}</td>
                    <td>{r.status}</td>
                    <td className="mono small">
                      {r.attempts.map((a) => (
                        <div key={a.orderId}>
                          {a.orderId} [{a.environment}]{a.cfOrderId ? ` cf:${a.cfOrderId}` : ''}
                          {a.payments.map((p) => <div key={p.cfPaymentId}>↳ pay {p.cfPaymentId} {p.status}{p.duplicate ? ' DUPLICATE' : ''}</div>)}
                          {a.refunds.map((x) => <div key={x.refundId}>↳ refund {x.refundId} {x.status}</div>)}
                        </div>
                      ))}
                    </td>
                    <td>{r.needsReview ? <span className="flag">{r.reviewReason}</span> : ''}</td>
                    <td className="actions">
                      <button type="button" onClick={() => showAudit(r.registrationId)}>{audit?.id === r.registrationId ? 'Hide' : 'History'}</button>
                      {r.attempts.filter((a) => refundable(r, a)).map((a) => (
                        <button key={a.orderId} type="button" onClick={() => refund(r, a)} disabled={refundBusy !== null}
                          title="Fees are non-refundable; this returns a duplicate or wrong-amount payment">
                          {refundBusy === r.registrationId ? 'Refunding…' : `Refund extra payment (${a.orderId.slice(-3)})`}
                        </button>
                      ))}
                    </td>
                  </tr>
                  {audit?.id === r.registrationId && (
                    <tr className="audit"><td colSpan={9}>
                      {audit.rows.length === 0 ? 'No history.' : audit.rows.map((a, i) => (
                        <div key={i}><small>{new Date(a.at).toLocaleString('en-IN')}</small> · {a.actor} · <b>{a.action}</b>{a.orderId ? ` · ${a.orderId}` : ''} {Object.keys(a.detail).length ? <code>{JSON.stringify(a.detail)}</code> : null}</div>
                      ))}
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}
            {rows && visible.length === 0 && <tr><td colSpan={9}>No registrations.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};

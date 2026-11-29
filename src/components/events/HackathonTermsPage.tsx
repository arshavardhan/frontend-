import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { HACKATHON_TERMS, HACKATHON_TERMS_VERSION } from '../../lib/hackathonTerms';
import '../../styles/hackathon-payments.css';

/** /#hackathon-terms — read and accepted by the team leader before payment. */
export const HackathonTermsPage: React.FC<{ onBackToHackathon: () => void }> = ({ onBackToHackathon }) => (
  <div className="tk-paystatus">
    <article className="tk-paystatus-card tk-terms" style={{ maxWidth: 760 }}>
      <button type="button" className="tk-paystatus-back" onClick={onBackToHackathon}>
        <ArrowLeft size={16} /> Back to Teklozy Hackathon 2026
      </button>
      <h1>Hackathon Terms &amp; Refund Policy</h1>
      <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 6px' }}>Teklozy Hackathon 2026 · version {HACKATHON_TERMS_VERSION}</p>
      <p style={{ fontSize: 14.5, lineHeight: 1.6, color: '#334155' }}>
        <strong>In short:</strong> the team leader signs up and pays ₹150 per participant (inclusive of all applicable taxes)
        for the whole team, the place is confirmed only after the payment is verified, and the fee is non-refundable.
      </p>
      {HACKATHON_TERMS.map((s) => (
        <section key={s.id} id={`ht-${s.id}`} style={{ marginTop: 18 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, margin: '0 0 6px', color: '#071A30' }}>{s.heading}</h2>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 14, lineHeight: 1.6, color: '#334155' }}>
            {s.points.map((p, i) => (
              <li key={i} style={p.startsWith('[to be confirmed') ? { color: '#92400E', fontStyle: 'italic' } : undefined}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
      <p style={{ fontSize: 13, color: '#64748b', marginTop: 20 }}>
        These terms apply together with the Teklozy <a href="#terms">Terms of Use</a> and <a href="#privacy">Privacy Policy</a>.
      </p>
    </article>
  </div>
);

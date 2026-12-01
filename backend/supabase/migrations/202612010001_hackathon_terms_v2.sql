-- ============================================================================
-- Hackathon Terms v2: cancellation / postponement clause decided.
--   * Teklozy cancels the event  -> full refund to every paid team.
--   * Teklozy postpones / moves online -> registration carries over; a team
--     that cannot take part may ask for a full refund within 7 days of the
--     announcement.
-- Bumping terms_version means any team that accepted v1 but has not paid must
-- accept v2 before checkout (accept_hackathon_payment_terms / create-order
-- compare against event_config.terms_version). Paid teams are unaffected.
-- General refunds stay disabled (refunds_enabled = false); a cancellation
-- refund run is an operator decision made by enabling refunds at that time.
-- ============================================================================

update payments.event_config set
  terms_version = 'hackathon-2026-v2',
  updated_at = now()
where event_id = 'teklozy-hackathon-2026';

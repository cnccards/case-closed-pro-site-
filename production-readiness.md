# Case Closed — Production Readiness Checklist

Use this before onboarding a real carrier or TPA.

## Must complete before first paying customer

- [ ] Live Postgres provisioned and `db/schema.sql` applied
- [ ] Backend (`server.js`) deployed with real `DATABASE_URL` and `JWT_SECRET`
- [ ] `ALLOWED_ORIGIN` locked to the production frontend domain (not `*`)
- [ ] Frontend `case-closed-pro.html` has `window.CCP_API_BASE` set to the live API
- [ ] Smoke tests from SETUP.md §8 passed:
  - New org + user created and persisted
  - Matter created, refreshed, still there
  - Defense-firm account sees only shared matters
  - Stripe test checkout + webhook updates subscription (if billing is on)
- [ ] Email sending configured (SMTP) if reports or digests are used
- [ ] Legal docs (Privacy, Terms, DPA) reviewed by counsel and placeholders filled
- [ ] Trust Center / security questionnaire response process ready (legal@cclosed.com)

## Strongly recommended

- [ ] TOTP / MFA enabled for admin users
- [ ] SSO configured for the customer if required
- [ ] Backup and restore tested
- [ ] Status page pointed at the production API
- [ ] Audit log retention policy agreed
- [ ] Data export tested end-to-end

## Already in place

- Multi-tenant schema with Row-Level Security
- Role-based access (owner / admin / member) and defense-firm case grants
- Closing checklist, readiness scoring, blockers, and package export
- Audit log
- TOTP support in schema
- Saved reports
- Public Security & Trust, Trust Center, Privacy, Terms, DPA (anonymized providers)
- Buyer FAQ addressing common objections

## Notes

- The public tour and demo mode use sample data only. Production accounts use isolated customer data.
- Regular users and defense counsel do not see security/legal admin pages inside the app.
- Sub-processors are described by category on public pages; a full list is available to customers on request.

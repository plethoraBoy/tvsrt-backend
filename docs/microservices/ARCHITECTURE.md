# Current architecture

```
clients → API Gateway :8000 → 12 Axum services :8001–:8012 → Supabase PostgreSQL
```

The former `rust-backend/` monolith has been removed from the repository. Its
versioned SQL was preserved in `migrations/`.

## Workspace

```
crates/     auth, common, config, contracts, observability
services/   api-gateway + 12 independently executable Axum services
migrations/ SQL applied manually in a safe environment
scripts/    dev-all.ps1, stop-all.ps1, health-check.ps1, test-all.ps1
docs/       architecture, ownership, deployment and verification status
```

## Gateway

- Single public entry point for `/api/v1/*`.
- JWT verification, CORS, request IDs, rate limit, timeouts, structured logs.
- Route registry maps prefixes to service names; unknown routes return 404.
- No legacy forwarding, no monolith fallback.

## Services

| Service | Port | Owns |
|---|---|---|
| identity | 8001 | auth, users, roles, permissions, attendance, shifts |
| orders | 8002 | orders, items, splits, POS drafts |
| catalog | 8003 | products, categories, variants, modifiers, recipes |
| kitchen | 8004 | KOT, tickets, stations |
| payments | 8005 | payments, refunds |
| billing | 8006 | invoices, taxes, receipts |
| inventory | 8007 | stock, suppliers, purchases, waste, batches |
| restaurant | 8008 | restaurants, branches, floors, tables, reservations, settings |
| customers | 8009 | customers, loyalty, discounts |
| reporting | 8010 | dashboard, sales, analytics |
| notifications | 8011 | notifications, integrations |
| platform | 8012 | audit, page access, plans, tenants, automation |

## Verification

Negative test with the monolith stopped: 47/48 probed endpoints passed; the
single 404 was a correct "no invoice for that order" response.

Still not implemented: transactional outbox and event consumers, browser-driven
E2E for every page, physical printer/WhatsApp hardware verification.

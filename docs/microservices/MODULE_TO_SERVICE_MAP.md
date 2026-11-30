# Module → service map

Derived from the former monolith source (now removed, preserved in git history), migrations and the live
Endpoint sweep. "Legacy" means the module still runs inside the monolith; the
gateway forwards `/api/*` to it until its service exists.

| Module(s) | Target service | Current runtime | Notes |
|---|---|---|---|
| auth, users, roles, permissions, page_access | identity | identity service + legacy | service owns login/refresh/logout/me, users list, roles list, permissions list; page_access still legacy |
| orders, pos_drafts | orders | legacy | idempotency and split logic in monolith |
| products, categories, menu, variants, modifiers, recipes | catalog | catalog service + legacy | first extracted service: categories + menu-items read/create/delete |
| kitchen, kitchen_stations, kot | kitchen | legacy | websocket stays with service when extracted |
| payments | payments | legacy | idempotency fixed; refund caps enforced |
| billing, invoices, taxes | billing | legacy | invoice PDF/receipt generated in monolith |
| inventory, suppliers, waste, purchase-orders | inventory | legacy | adjust/set transaction-safe |
| restaurants, branches, floors, tables, reservations, settings | restaurant | legacy | table merge/live routes in monolith |
| customers, loyalty, discounts | customers | legacy | duplicate phone validation added |
| reports, analytics | reporting | legacy | read-only over shared DB |
| notifications, integrations | notifications | legacy | provider credentials required |
| saas, subscriptions, enterprise, automation, audit_logs | platform | legacy | audit writes server-side only |
| generic.rs | compatibility layer | legacy | must not be copied into services as business logic |

Ownership rule: a service may read only its own tables. Cross-service reads go
through service APIs or events, never direct SQL joins.

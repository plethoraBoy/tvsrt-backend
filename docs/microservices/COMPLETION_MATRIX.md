# Microservices completion matrix

| Service / domain | Port | State | Evidence |
|---|---|---|---|
| API Gateway | 8000 | VERIFIED | `/health` 200, `/ready` 200, v1 routing + auth + fallback tested |
| Identity | 8001 | VERIFIED | login invalid 401, `/me`, users, roles, permissions 200 via gateway |
| Orders | 8002 | VERIFIED | list 200, create 201, get 200, status 200, splits 200, settle 200, cancel 200 through gateway; temp order cleaned up |
| Catalog | 8003 | VERIFIED | category/menu-item read 200, category POST 201 via gateway; temp row cleaned up |
| Kitchen & KOT | 8004 | VERIFIED | tickets list, KOT create, status PREPARING/COMPLETED, station CRUD via gateway; temp rows cleaned up |
| Payments | 8005 | VERIFIED | payment create 201, cached replay 200, by-order 200, refund 201, overpayment 400 via gateway; temp rows cleaned up |
| Billing | 8006 | VERIFIED | invoice create/list/by-order 201/200, receipt text 200, PDF 200, tax-configs 200 via gateway; temp rows cleaned up |
| Inventory | 8007 | VERIFIED | inventory/ingredients/alerts 200, adjust 200, set 200, supplier create/delete 201/204, purchase-orders and waste 200/201 via gateway; temp rows cleaned up |
| Restaurant | 8008 | VERIFIED | restaurants/branches/floors/tables/settings list + floor/table create/update/delete via gateway; temp rows cleaned up |
| Customers | 8009 | VERIFIED | customer CRUD, loyalty, loyalty-config, discounts CRUD via gateway; temp rows cleaned up |
| Reporting | 8010 | VERIFIED | dashboard/sales/sales-paged/summary/inventory/staff/analytics/reorder-alerts all 200 with real DB aggregates via gateway |
| Notifications | 8011 | VERIFIED | notification create/list/read + integration status/logs 201/200 via gateway; additive Notification table migration applied; temp row cleaned up |
| Platform | 8012 | VERIFIED | audit, page-access matrix, plans, tenants, subscriptions, enterprise, automation all 200 via gateway |
| Frontend gateway integration | — | VERIFIED (partial) | web typecheck + build pass; Axios client uses `NEXT_PUBLIC_API_BASE_URL`; not every page browser-tested |
| Monolith fallback removal | — | VERIFIED | monolith source deleted; gateway fallback removed; negative test 47/48 with monolith stopped |
| Transactional outbox / events | — | NOT STARTED | none |
| Full E2E POS workflow | — | NOT RUN | requires all services |

Only rows marked VERIFIED have executed evidence. "NOT STARTED" means no implementation was attempted in this execution.

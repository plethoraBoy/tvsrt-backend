# @restaurant-pos/receipts

Pure TypeScript receipt/invoice helpers for GST-compliant exports. The package has
no runtime dependencies and performs no database access, I/O, or tax calculation.

## API

- `buildA4InvoiceModel(source)` — presentation model for a portrait A4 tax invoice.
- `renderA4Html(model)` — optional HTML rendering that keeps Tamil as literal Unicode.
- `buildThermalReceipt(source, paper)` — builds 58mm (32 columns) or 80mm (48 columns)
  plain text plus an ESC-POS-ready payload.
- `buildWhatsAppShareUrl(input)` — builds a `wa.me` share link from a localized template.
- `buildTamilFallback(values, labels)`, `containsTamil(...)`, and
  `TAMIL_FALLBACK_CAPABILITIES` — Tamil detection and honest fallback metadata.
- `formatColumns`, `wrapText`, `formatMoney`, and `sanitizeForStandardFont` — layout helpers.

All user-visible strings come from the required `labels: ReceiptLabels` argument.
GST values (`cgst`, `sgst`, `igst`, tax totals and line tax amounts) are supplied
by the caller from the domain layer; this package never recalculates tax.

## Print branding

`ReceiptSource` accepts optional `brandName`, `logoDataUrl` and `logoPath`
fields. When omitted, `resolveBranding()` / `resolveBrandName()` use the
canonical defaults (`Sky View`, `brand/png/logo-dark-print.png`). The thermal
header prints the resolved restaurant name above the document title. A4 models
expose a `brand` object, and `renderA4Html()` renders the trimmed dark logo only
when a valid inline image data URL is supplied; a missing or malformed logo
never breaks receipt rendering. All image sizing preserves the source aspect
ratio.

## GST inputs

Provide decimal strings for every money value and pass the already-calculated GST
breakdown in `ReceiptSource.totals.gst`. The model exposes GSTIN, place of supply,
HSN/SAC, taxable value, CGST, SGST, IGST, tax total, grand total and paid/balance
rows so the caller can print a compliant tax invoice. Optional line-level HSN/SAC
and tax-rate strings are passed through unchanged.

## Tamil and PDF limitation

Standard PDF base fonts (for example Helvetica) use WinAnsi encoding and **cannot
embed Tamil**. This package therefore reports:

- `tamilFontRequired: true` when Tamil Unicode is present in printed content;
- `fallbackMode: "unicode-fallback"`;
- `embeddedPdfFontSupport: false` and `requiresTtfForEmbeddedPdf: true`.

HTML and plain-text/thermal payloads keep Tamil as Unicode. The generated model
adds `labels.tamilUnicodeNote` to its notes and the thermal payload. A renderer
that needs embedded Tamil must supply a Tamil TTF font; this package and the
backend PDF endpoint do **not** claim embedded Tamil PDF support. When Tamil is
detected, the backend PDF replaces characters it cannot encode with `?` and adds
`labels.pdfTamilFallbackNote`.

## Backend routes (registered by the existing Nest `InvoicesController`)

All routes use the existing JWT guard and `payments.view` permission.

- `GET /api/invoices/:id/pdf?format=a4|58mm|80mm` — `application/pdf`.
- `GET /api/invoices/:id/receipt?format=58mm|80mm` — UTF-8 plain text with ESC-POS
  reset/cut bytes.
- `GET /api/invoices/:id/share/whatsapp` — `{ "url": "https://wa.me/..." }`.

Optional query parameters: `labels` (URL-encoded JSON with `ReceiptLabels`
overrides), `placeOfSupply`, `hsnSac`, and `phone` (for the WhatsApp link).
Without `labels`, the backend uses the workspace EN/TA locale files where
possible and a small English fallback for keys not present in those files.

## Known limitations

- The Prisma schema has no invoice-level HSN/SAC or place-of-supply columns; the
  backend accepts them as optional query parameters instead of inventing values.
- Line tax rates are read from menu master data at render time; historical tax
  config overrides are not persisted on the invoice, so the amount columns (which
  come from stored invoice/order values) are authoritative over the displayed rate.
- PDF text is sanitized to printable ASCII for standard fonts. Tamil is preserved
  in HTML and plain-text/thermal output only.

## Verification

```bash
yarn workspace @restaurant-pos/receipts typecheck
yarn workspace @restaurant-pos/receipts test
```

import { isImageDataUrl, resolveBranding } from "./brand";
import { escapeHtml, formatMoney } from "./format";
import { collectSourceTexts, toPartyView } from "./source";
import { buildTamilFallback } from "./tamil";
import type {
  A4ColumnKey,
  A4InvoiceModel,
  A4LineModel,
  A4TotalRow,
  ReceiptSource,
} from "./types";

/** Builds a presentation model only. All GST values come from the caller. */
export function buildA4InvoiceModel(source: ReceiptSource): A4InvoiceModel {
  const { labels, totals, meta } = source;
  const seller = toPartyView(source.seller);
  const buyer = toPartyView(source.buyer);
  const tamil = buildTamilFallback(collectSourceTexts(source), labels);
  const notes = [...(meta?.notes ?? [])];
  if (tamil.tamilFontRequired) notes.push(labels.tamilUnicodeNote);

  const totalRows: A4TotalRow[] = [
    { key: "subtotal", label: labels.subtotal, value: formatMoney(totals.subtotal, labels), emphasis: false },
    { key: "discount", label: labels.discount, value: formatMoney(totals.discount, labels), emphasis: false },
    { key: "taxableValue", label: labels.taxableValue, value: formatMoney(totals.taxableValue, labels), emphasis: false },
    { key: "taxTotal", label: labels.taxTotal, value: formatMoney(totals.taxTotal, labels), emphasis: false },
  ];
  if (totals.serviceCharge !== undefined) {
    totalRows.push({ key: "serviceCharge", label: labels.serviceCharge, value: formatMoney(totals.serviceCharge, labels), emphasis: false });
  }
  if (totals.deliveryCharge !== undefined) {
    totalRows.push({ key: "deliveryCharge", label: labels.deliveryCharge, value: formatMoney(totals.deliveryCharge, labels), emphasis: false });
  }
  totalRows.push({ key: "grandTotal", label: labels.grandTotal, value: formatMoney(totals.grandTotal, labels), emphasis: true });
  if (totals.paid !== undefined) {
    totalRows.push({ key: "paid", label: labels.paid, value: formatMoney(totals.paid, labels), emphasis: false });
  }
  if (totals.balance !== undefined) {
    totalRows.push({ key: "balance", label: labels.balance, value: formatMoney(totals.balance, labels), emphasis: false });
  }

  const gstBreakdown: A4TotalRow[] = [
    { key: "cgst", label: labels.cgst, value: formatMoney(totals.gst.cgst, labels), emphasis: false },
    { key: "sgst", label: labels.sgst, value: formatMoney(totals.gst.sgst, labels), emphasis: false },
    { key: "igst", label: labels.igst, value: formatMoney(totals.gst.igst, labels), emphasis: false },
    { key: "taxTotal", label: labels.taxTotal, value: formatMoney(totals.taxTotal, labels), emphasis: false },
  ];

  const lines: A4LineModel[] = source.lines.map((line) => ({
    name: line.name,
    hsnSac: line.hsnSac ?? "",
    quantity: String(line.quantity),
    unitPrice: formatMoney(line.unitPrice, labels),
    discount: line.discount === undefined ? "" : formatMoney(line.discount, labels),
    taxableValue: line.taxableValue === undefined ? "" : formatMoney(line.taxableValue, labels),
    taxRate: line.taxRate ?? "",
    taxTotal: line.taxTotal === undefined ? "" : formatMoney(line.taxTotal, labels),
    total: formatMoney(line.total, labels),
  }));

  return {
    format: "a4",
    paperSize: { widthMm: 210, heightMm: 297, orientation: "portrait" },
    brand: resolveBranding(source),
    title: labels.title,
    invoiceNumber: source.invoiceNumber,
    issuedAt: source.issuedAt,
    seller,
    ...(buyer ? { buyer } : {}),
    compliance: {
      gstin: source.seller.gstin ?? "",
      placeOfSupply: meta?.placeOfSupply ?? "",
      hsnSac: meta?.hsnSac ?? "",
      interState: meta?.interState ?? false,
    },
    columns: [
      { key: "item", label: labels.item },
      { key: "hsnSac", label: labels.hsnSac },
      { key: "quantity", label: labels.quantity },
      { key: "rate", label: labels.rate },
      { key: "amount", label: labels.amount },
    ],
    lines,
    totals: totalRows,
    gstBreakdown,
    footer: { thankYou: labels.thankYou, notes },
    tamil,
  };
}

function lineColumnValue(line: A4LineModel, key: A4ColumnKey): string {
  switch (key) {
    case "item":
      return line.name;
    case "hsnSac":
      return line.hsnSac;
    case "quantity":
      return line.quantity;
    case "rate":
      return line.taxRate;
    case "amount":
      return line.total;
  }
}

/** Optional HTML rendering path; Tamil remains literal Unicode here. */
export function renderA4Html(model: A4InvoiceModel): string {
  const header = model.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("");
  const rows = model.lines
    .map(
      (line) =>
        `<tr>${model.columns
          .map((column) => `<td>${escapeHtml(lineColumnValue(line, column.key))}</td>`)
          .join("")}</tr>`
    )
    .join("");
  const totals = model.totals
    .map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`)
    .join("");
  const gst = model.gstBreakdown
    .map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`)
    .join("");
  const notes = model.footer.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("");
  const logo = model.brand.logoDataUrl && isImageDataUrl(model.brand.logoDataUrl)
    ? `<img class="report-brand-logo" src="${escapeHtml(model.brand.logoDataUrl)}" alt="" />`
    : "";
  const brandHeader = [
    '<div class="report-brand-header">',
    logo,
    `<span class="report-brand-name">${escapeHtml(model.brand.brandName)}</span>`,
    "</div>",
  ].join("");

  return [
    "<!doctype html>",
    '<html><head><meta charset="utf-8"><title></title>',
    "<style>",
    "@page{size:A4;margin:12mm}",
    'body{font-family:Arial,"Noto Sans Tamil",sans-serif;color:#12333B;font-size:10pt}',
    ".report-brand-header{display:flex;align-items:center;gap:4mm;min-height:22mm;margin-bottom:4mm;break-after:avoid}",
    ".report-brand-logo{max-width:30mm;max-height:22mm;width:auto;height:auto;object-fit:contain}",
    ".report-brand-name{font-size:14pt;font-weight:700}",
    "h1{font-size:14pt;margin:0 0 4mm}table{width:100%;border-collapse:collapse;margin-bottom:4mm}",
    "th,td{border:1px solid #cdd8da;padding:1.5mm;text-align:left}",
    "thead{display:table-header-group}",
    "tr,.report-row{break-inside:avoid;page-break-inside:avoid}",
    "</style></head><body>",
    brandHeader,
    `<h1>${escapeHtml(model.title)}</h1>`,
    `<p>${escapeHtml(model.invoiceNumber)}</p>`,
    `<p>${escapeHtml(model.issuedAt)}</p>`,
    `<p>${escapeHtml(model.seller.name)}</p>`,
    `<p>${escapeHtml(model.compliance.gstin)}</p>`,
    `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`,
    `<table>${totals}${gst}</table>`,
    `<p>${escapeHtml(model.footer.thankYou)}</p>`,
    notes,
    "</body></html>",
  ]
    .join("")
    .replace("<title></title>", `<title>${escapeHtml(model.title)}</title>`);
}

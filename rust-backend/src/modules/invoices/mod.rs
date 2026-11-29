use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde_json::Value;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::common::{audit, AppState};
use crate::errors::{AppError, Result};

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/", get(list))
        .route("/order/:orderId", get(by_order))
        .route("/orders/:orderId", axum::routing::post(create))
        .route("/:id/receipt", get(receipt))
        .route("/:id/pdf", get(pdf))
        .fallback(crate::modules::generic::handle)
}

fn escape_pdf(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('(', "\\(")
        .replace(')', "\\)")
}

fn build_pdf(lines: &[String]) -> Vec<u8> {
    let mut content = String::from("BT /F1 12 Tf 50 790 Td 16 TL\n");
    for line in lines {
        content.push('(');
        content.push_str(&escape_pdf(line));
        content.push_str(") Tj T*\n");
    }
    content.push_str("ET\n");

    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>".to_string(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
        format!("<< /Length {} >>\nstream\n{}endstream", content.len(), content),
    ];

    let mut pdf = String::from("%PDF-1.4\n");
    let mut offsets = Vec::new();
    for (index, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{}\nendobj\n", index + 1, object));
    }
    let xref = pdf.len();
    pdf.push_str(&format!(
        "xref\n0 {}\n0000000000 65535 f \n",
        objects.len() + 1
    ));
    for offset in offsets {
        pdf.push_str(&format!("{:010} 00000 n \n", offset));
    }
    pdf.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
        objects.len() + 1,
        xref
    ));
    pdf.into_bytes()
}

async fn invoice_json(pool: &sqlx::PgPool, id: &str) -> Result<Value> {
    let row = sqlx::query(
        r#"SELECT json_build_object(
               'id', id, 'orderId', "orderId", 'invoiceNumber', "invoiceNumber",
               'subtotal', subtotal::float8, 'cgst', cgst::float8, 'sgst', sgst::float8,
               'total', total::float8, 'createdAt', "createdAt",
               'order', (SELECT json_build_object(
                   'subtotal', o.subtotal::float8, 'tax', o.tax::float8, 'total', o.total::float8
               ) FROM "Order" o WHERE o.id = inv."orderId")
           ) AS value FROM "Invoice" inv WHERE id = $1"#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::NotFound)?;
    Ok(row.get("value"))
}

async fn list(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Value>>> {
    let rows = sqlx::query(
        r#"SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) AS value FROM (
               SELECT * FROM "Invoice" ORDER BY "createdAt" DESC LIMIT 100
           ) t"#,
    )
    .fetch_one(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let value: Value = rows.get("value");
    Ok(Json(value.as_array().cloned().unwrap_or_default()))
}

async fn by_order(
    State(state): State<Arc<AppState>>,
    Path(order_id): Path<String>,
) -> Result<Json<Value>> {
    let id: Option<String> = sqlx::query_scalar(
        r#"SELECT id FROM "Invoice" WHERE "orderId" = $1 ORDER BY "createdAt" DESC LIMIT 1"#,
    )
    .bind(&order_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    Ok(Json(
        invoice_json(&state.pool, &id.ok_or(AppError::NotFound)?).await?,
    ))
}

async fn create(
    State(state): State<Arc<AppState>>,
    Path(order_id): Path<String>,
) -> Result<(StatusCode, Json<Value>)> {
    let order: Option<(String, f64, f64, f64)> = sqlx::query_as(
        r#"SELECT "orderNumber", subtotal::float8, tax::float8, total::float8 FROM "Order" WHERE id = $1 AND "deletedAt" IS NULL"#,
    )
    .bind(&order_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;
    let (order_number, subtotal, tax, total) = order.ok_or(AppError::NotFound)?;

    let existing: Option<String> =
        sqlx::query_scalar(r#"SELECT id FROM "Invoice" WHERE "orderId" = $1"#)
            .bind(&order_id)
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?;
    if let Some(id) = existing {
        return Ok((StatusCode::OK, Json(invoice_json(&state.pool, &id).await?)));
    }

    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"INSERT INTO "Invoice" (id, "orderId", "invoiceNumber", cgst, sgst, subtotal, total, "createdAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,NOW()) ON CONFLICT ("orderId") DO NOTHING"#,
    )
    .bind(&id)
    .bind(&order_id)
    .bind(format!("INV-{order_number}"))
    .bind(tax / 2.0)
    .bind(tax / 2.0)
    .bind(subtotal)
    .bind(total)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;
    audit::record(&state.pool, None, "CREATE", "Invoice", Some(&id), None)
        .await
        .map_err(AppError::Db)?;
    Ok((
        StatusCode::CREATED,
        Json(invoice_json(&state.pool, &id).await?),
    ))
}

async fn receipt(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse> {
    let invoice = invoice_json(&state.pool, &id).await?;
    let text = format!(
        "INVOICE {}\n{}\nSubtotal: {:.2}\nTax: {:.2}\nTotal: {:.2}\n",
        invoice
            .get("invoiceNumber")
            .and_then(Value::as_str)
            .unwrap_or(""),
        "-".repeat(24),
        invoice
            .get("subtotal")
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        invoice.get("cgst").and_then(Value::as_f64).unwrap_or(0.0)
            + invoice.get("sgst").and_then(Value::as_f64).unwrap_or(0.0),
        invoice.get("total").and_then(Value::as_f64).unwrap_or(0.0),
    );
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        text,
    ))
}

async fn pdf(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse> {
    let invoice = invoice_json(&state.pool, &id).await?;
    let lines = vec![
        format!(
            "Invoice {}",
            invoice
                .get("invoiceNumber")
                .and_then(Value::as_str)
                .unwrap_or("")
        ),
        format!(
            "Subtotal: {:.2}",
            invoice
                .get("subtotal")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
        ),
        format!(
            "Tax: {:.2}",
            invoice.get("cgst").and_then(Value::as_f64).unwrap_or(0.0)
                + invoice.get("sgst").and_then(Value::as_f64).unwrap_or(0.0)
        ),
        format!(
            "Total: {:.2}",
            invoice.get("total").and_then(Value::as_f64).unwrap_or(0.0)
        ),
    ];
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/pdf")],
        Body::from(build_pdf(&lines)),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_is_well_formed() {
        let bytes = build_pdf(&["Invoice INV-1".to_string(), "Total: 100.00".to_string()]);
        let text = String::from_utf8(bytes.clone()).expect("utf8");
        assert!(text.starts_with("%PDF-1.4"));
        assert!(text.contains("/Type /Catalog"));
        assert!(text.ends_with("%%EOF\n"));
        assert!(text.contains("startxref\n"));
    }

    #[test]
    fn pdf_escapes_parentheses() {
        assert_eq!(escape_pdf("a(b)\\c"), "a\\(b\\)\\\\c");
    }
}

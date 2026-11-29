use crate::errors::{AppError, Result};

/// Money is stored as DECIMAL(12,2); allow half a cent of float drift.
const EPSILON: f64 = 0.005;

pub fn validate_quantity(quantity: i32) -> Result<()> {
    if quantity <= 0 {
        return Err(AppError::BadRequest(
            "Item quantity must be greater than zero.".to_string(),
        ));
    }
    Ok(())
}

pub fn validate_payment(amount: f64, total: f64, already_paid: f64) -> Result<()> {
    if !amount.is_finite() || amount <= 0.0 {
        return Err(AppError::BadRequest(
            "Payment amount must be greater than zero.".to_string(),
        ));
    }
    if already_paid + amount > total + EPSILON {
        return Err(AppError::BadRequest(
            "Payment exceeds the outstanding order total.".to_string(),
        ));
    }
    Ok(())
}

pub fn is_fully_paid(total: f64, paid: f64) -> bool {
    paid + EPSILON >= total
}

/// Interstate supplies use IGST; intrastate supplies use CGST + SGST.
pub fn effective_tax_rate(cgst: f64, sgst: f64, igst: f64) -> f64 {
    if igst > 0.0 {
        igst
    } else {
        cgst + sgst
    }
}

pub fn validate_refund(amount: f64, paid: f64, already_refunded: f64) -> Result<()> {
    if !amount.is_finite() || amount <= 0.0 {
        return Err(AppError::BadRequest(
            "Refund amount must be greater than zero.".to_string(),
        ));
    }
    if already_refunded + amount > paid + EPSILON {
        return Err(AppError::BadRequest(
            "Refund exceeds the amount paid for this order.".to_string(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_zero_and_negative_amounts() {
        assert!(validate_payment(0.0, 100.0, 0.0).is_err());
        assert!(validate_payment(-5.0, 100.0, 0.0).is_err());
        assert!(validate_payment(f64::NAN, 100.0, 0.0).is_err());
        assert!(validate_refund(0.0, 100.0, 0.0).is_err());
    }

    #[test]
    fn allows_partial_payments_but_not_overpayment() {
        assert!(validate_payment(40.0, 100.0, 0.0).is_ok());
        assert!(validate_payment(60.0, 100.0, 40.0).is_ok());
        assert!(validate_payment(60.01, 100.0, 40.0).is_err());
        assert!(!is_fully_paid(100.0, 40.0));
        assert!(is_fully_paid(100.0, 99.999));
    }

    #[test]
    fn caps_refunds_at_amount_paid() {
        assert!(validate_refund(30.0, 100.0, 0.0).is_ok());
        assert!(validate_refund(70.0, 100.0, 30.0).is_ok());
        assert!(validate_refund(70.01, 100.0, 30.0).is_err());
    }

    #[test]
    fn uses_one_tax_regime() {
        assert_eq!(effective_tax_rate(2.5, 2.5, 0.0), 5.0);
        assert_eq!(effective_tax_rate(2.5, 2.5, 5.0), 5.0);
    }

    #[test]
    fn rejects_invalid_quantities() {
        assert!(validate_quantity(1).is_ok());
        assert!(validate_quantity(0).is_err());
        assert!(validate_quantity(-2).is_err());
    }
}

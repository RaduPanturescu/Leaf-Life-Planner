use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Credentials {
    pub email: String,
    pub password: String,
}

#[derive(Serialize, FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub is_admin: bool,
}

#[derive(Serialize, FromRow)]
pub struct AdminUser {
    pub id: Uuid,
    pub email: String,
    pub is_active: bool,
    pub is_admin: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegistrationSetting {
    pub registration_open: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AccountStatus {
    pub is_active: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Preferences {
    pub colors: Colors,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Colors {
    pub event: String,
    pub todo: String,
    pub admin: String,
    #[serde(default = "default_anniversary_color")]
    pub anniversary: String,
}

fn default_anniversary_color() -> String {
    "#b77ab7".into()
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            colors: Colors {
                event: "#5281dd".into(),
                todo: "#ca9453".into(),
                admin: "#628e86".into(),
                anniversary: default_anniversary_color(),
            },
        }
    }
}

impl Preferences {
    pub fn validate(&self) -> Result<(), &'static str> {
        for color in [
            &self.colors.event,
            &self.colors.todo,
            &self.colors.admin,
            &self.colors.anniversary,
        ] {
            let bytes = color.as_bytes();
            if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(u8::is_ascii_hexdigit)
            {
                return Err("Colors must be six-digit hex strings such as #5281dd.");
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod admin_tests {
    use super::*;

    #[test]
    fn admin_inputs_require_boolean_and_no_extra_fields() {
        assert!(
            serde_json::from_str::<RegistrationSetting>(r#"{"registration_open":false}"#).is_ok()
        );
        assert!(
            serde_json::from_str::<RegistrationSetting>(r#"{"registration_open":"false"}"#)
                .is_err()
        );
        assert!(
            serde_json::from_str::<AccountStatus>(r#"{"is_active":true,"is_admin":true}"#).is_err()
        );
        assert!(serde_json::from_str::<AccountStatus>("{}").is_err());
    }

    #[test]
    fn user_responses_only_expose_account_metadata() {
        let user = User {
            id: Uuid::nil(),
            email: "user@example.com".into(),
            is_admin: false,
        };
        assert_eq!(
            serde_json::to_value(user).unwrap(),
            json!({
                "id": Uuid::nil(), "email": "user@example.com", "is_admin": false
            })
        );
    }
}

#[derive(Deserialize)]
pub struct ItemInput {
    pub kind: String,
    pub title: String,
    pub date: Option<String>,
    pub priority: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub completed: bool,
    #[serde(default = "empty_object")]
    pub details: Value,
}

fn empty_object() -> Value {
    json!({})
}

#[derive(Serialize, FromRow)]
pub struct Item {
    pub id: Uuid,
    pub kind: String,
    pub title: String,
    pub date: Option<NaiveDate>,
    pub priority: String,
    pub notes: String,
    pub completed: bool,
    pub details: Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

pub fn validate_item(input: &ItemInput) -> Result<Option<NaiveDate>, &'static str> {
    if !matches!(
        input.kind.as_str(),
        "event"
            | "todo"
            | "shopping"
            | "anniversary"
            | "document"
            | "vehicle"
            | "medication"
            | "pet"
            | "budget"
            | "loan"
    ) {
        return Err("Invalid item category.");
    }
    if input.title.trim().is_empty() || input.title.len() > 200 || input.title.contains('\0') {
        return Err("A title of at most 200 bytes is required.");
    }
    if !matches!(input.priority.as_str(), "low" | "medium" | "high") {
        return Err("Invalid priority.");
    }
    if input.notes.len() > 20_000 || input.notes.contains('\0') {
        return Err("Invalid item details.");
    }
    validate_details(&input.kind, &input.details)?;
    if input.details.get("entity_type").and_then(Value::as_str) == Some("record")
        && input.date.is_some()
    {
        return Err("A record must not have a calendar date.");
    }
    let date = input
        .date
        .as_deref()
        .filter(|value| !value.is_empty())
        .map(|value| NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| "Invalid date."))
        .transpose()?;
    if input.kind == "anniversary" && date.is_none() {
        return Err("An anniversary requires a date.");
    }
    if input.kind == "shopping" && input.details.get("entity_type").is_some() {
        if input.date.is_some() || !input.notes.is_empty() || input.completed {
            return Err("A shopping list must not have a date, notes or completion status.");
        }
    }
    if input.kind == "medication" {
        let recurrence = input.details.get("recurrence");
        let end = input.details.get("end_date");
        if recurrence.is_some() && recurrence.and_then(Value::as_str) != Some("daily") {
            return Err("Invalid medication recurrence.");
        }
        if recurrence.is_some() || end.is_some() {
            let start = date.ok_or("A medication requires a start date.")?;
            if input.date.as_deref() != Some(start.format("%Y-%m-%d").to_string().as_str())
                || start.format("%Y").to_string().len() != 4
                || start < NaiveDate::from_ymd_opt(1, 1, 1).unwrap()
            {
                return Err("Invalid medication start date; use YYYY-MM-DD.");
            }
            if let Some(end) = end {
                let end = end.as_str().ok_or("Invalid medication end date.")?;
                if !end.is_empty() {
                    let parsed = NaiveDate::parse_from_str(end, "%Y-%m-%d")
                        .map_err(|_| "Invalid medication end date.")?;
                    if end.len() != 10
                        || parsed.format("%Y-%m-%d").to_string() != end
                        || parsed < start
                    {
                        return Err("Invalid medication end date.");
                    }
                }
            }
        }
    }
    if input.kind == "budget" && input.details.get("budget_type").is_some() {
        validate_budget_item(input, date)?;
    }
    Ok(date)
}

fn validate_budget_item(input: &ItemInput, date: Option<NaiveDate>) -> Result<(), &'static str> {
    let fields = input.details.as_object().ok_or("Invalid budget details.")?;
    let kind = fields.get("budget_type").and_then(Value::as_str);
    let allowed: &[&str] = match kind {
        Some("transaction") => &["budget_type", "direction", "amount", "category"],
        Some("card") => &["budget_type", "debt", "limit", "brand", "expiry_month"],
        Some("net_worth") => &["budget_type", "amount"],
        _ => return Err("Invalid budget type."),
    };
    if fields.keys().any(|key| !allowed.contains(&key.as_str()))
        || (matches!(kind, Some("transaction" | "net_worth")) && fields.len() != allowed.len())
    {
        return Err("Invalid budget details.");
    }
    if !input.notes.is_empty() || input.completed {
        return Err("Budget entries cannot contain notes or completion status.");
    }
    let money = |key: &str, positive: bool, signed: bool| -> Result<u64, &'static str> {
        let value = fields
            .get(key)
            .and_then(Value::as_str)
            .ok_or("Invalid amount.")?;
        let value = if signed {
            value
                .strip_prefix('-')
                .or_else(|| value.strip_prefix('+'))
                .unwrap_or(value)
        } else {
            value
        };
        let (whole, fractional) = value.split_once('.').unwrap_or((value, ""));
        if whole.is_empty()
            || whole.len() > 10
            || !whole.bytes().all(|b| b.is_ascii_digit())
            || fractional.len() > 2
            || !fractional.bytes().all(|b| b.is_ascii_digit())
            || (value.contains('.') && fractional.is_empty())
        {
            return Err("Enter an amount with at most two decimal places.");
        }
        let euros = whole.parse::<u64>().map_err(|_| "Invalid amount.")?;
        let cents = if fractional.is_empty() {
            0
        } else {
            fractional.parse::<u64>().map_err(|_| "Invalid amount.")?
                * if fractional.len() == 1 { 10 } else { 1 }
        };
        let total = euros * 100 + cents;
        if total > 100_000_000_000 || (positive && total == 0) {
            return Err("Amount is out of range.");
        }
        Ok(total)
    };
    match kind {
        Some("transaction") => {
            if date.is_none()
                || input.date.as_ref().is_none_or(|value| {
                    value.len() != 10 || date.unwrap().format("%Y-%m-%d").to_string() != *value
                })
            {
                return Err("A transaction requires a valid date (YYYY-MM-DD).");
            }
            if !matches!(
                fields.get("direction").and_then(Value::as_str),
                Some("income" | "expense")
            ) || !matches!(
                fields.get("category").and_then(Value::as_str),
                Some(
                    "food"
                        | "housing"
                        | "transport"
                        | "shopping"
                        | "health"
                        | "leisure"
                        | "bills"
                        | "income"
                        | "other"
                )
            ) {
                return Err("Invalid transaction type or category.");
            }
            money("amount", true, false)?;
        }
        Some("net_worth") => {
            if date.is_none()
                || input.date.as_ref().is_none_or(|value| {
                    value.len() != 10 || date.unwrap().format("%Y-%m-%d").to_string() != *value
                })
            {
                return Err("A net worth baseline requires a valid date (YYYY-MM-DD).");
            }
            money("amount", false, true)?;
        }
        Some("card") => {
            if input.date.is_some() {
                return Err("A credit card must not have a date.");
            }
            let trimmed = input.title.trim();
            if trimmed.bytes().all(|b| b.is_ascii_digit())
                || trimmed
                    .split(|c: char| !c.is_ascii_digit() && c != ' ' && c != '-')
                    .any(|part| part.bytes().filter(u8::is_ascii_digit).count() >= 3)
            {
                return Err("Use a nickname, not a card number or security code.");
            }
            money("debt", false, false)?;
            money("limit", true, false)?;
            if let Some(brand) = fields.get("brand") {
                if !matches!(
                    brand.as_str(),
                    Some("visa" | "mastercard" | "revolut" | "bancontact")
                ) {
                    return Err("Invalid card brand.");
                }
            }
            if let Some(expiry) = fields.get("expiry_month") {
                let expiry = expiry.as_str().ok_or("Invalid card expiry.")?;
                let bytes = expiry.as_bytes();
                if bytes.len() != 7
                    || bytes[4] != b'-'
                    || !bytes[..4].iter().all(u8::is_ascii_digit)
                    || !bytes[5..].iter().all(u8::is_ascii_digit)
                    || !matches!(expiry[..4].parse::<u16>(), Ok(2000..=2100))
                    || !matches!(expiry[5..].parse::<u8>(), Ok(1..=12))
                {
                    return Err("Invalid card expiry; use YYYY-MM.");
                }
            }
        }
        _ => unreachable!(),
    }
    Ok(())
}

fn validate_details(kind: &str, details: &Value) -> Result<(), &'static str> {
    let fields = details.as_object().ok_or("Invalid item details.")?;
    if kind == "budget" && fields.contains_key("budget_type") {
        return Ok(());
    }
    if kind == "shopping" && fields.contains_key("entity_type") {
        let name = fields
            .get("list")
            .and_then(Value::as_str)
            .ok_or("A shopping list requires a name.")?;
        if fields.len() != 2
            || fields.get("entity_type").and_then(Value::as_str) != Some("list")
            || name.trim().is_empty()
            || name.len() > 500
            || name.contains('\0')
        {
            return Err("Invalid shopping list details.");
        }
        return Ok(());
    }
    let grouped =
        matches!(kind, "vehicle" | "pet" | "document") && fields.contains_key("entity_type");
    let entity_type = if grouped {
        match fields.get("entity_type").and_then(Value::as_str) {
            Some("record") => {
                if kind == "document" {
                    if fields
                        .get("expiry_date")
                        .and_then(Value::as_str)
                        .is_some_and(|s| !s.is_empty())
                        && fields
                            .get("reminder_days")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                            .is_none()
                    {
                        return Err("A document record requires reminder days.");
                    }
                }
                "record"
            }
            Some("activity") => {
                let parent = fields
                    .get("parent_id")
                    .and_then(Value::as_str)
                    .ok_or("An activity requires a parent ID.")?;
                Uuid::parse_str(parent).map_err(|_| "Invalid parent ID.")?;
                if !matches!(
                    fields.get("activity_type").and_then(Value::as_str),
                    Some(
                        "maintenance" | "repair" | "receipt" | "reminder" | "appointment" | "other"
                    )
                ) {
                    return Err("Invalid activity type.");
                }
                "activity"
            }
            _ => return Err("Invalid entity type."),
        }
    } else {
        ""
    };
    let allowed: &[&str] = match (kind, entity_type) {
        (_, "record") => &[
            "entity_type",
            "vehicle",
            "make",
            "model",
            "registration",
            "mileage",
            "year",
            "pet_name",
            "species",
            "breed",
            "color",
            "birthday",
            "neutered",
            "chipped",
            "document_type",
            "reference",
            "issued_date",
            "expiry_date",
            "reminder_days",
            "receipts",
        ],
        (_, "activity") => &["entity_type", "parent_id", "activity_type", "receipts"],
        ("event", _) => &["time", "location"],
        ("todo", _) => &["list"],
        ("shopping", _) => &["list", "quantity"],
        ("anniversary", _) => &["person", "photo", "gift_ideas"],
        ("document", _) => &["document_type", "reference"],
        ("vehicle", _) => &["vehicle", "mileage", "record_type", "receipts"],
        ("medication", _) => &["doses_per_day", "dosage", "recurrence", "end_date"],
        ("pet", _) => &["pet_name", "breed"],
        ("budget", _) => &["direction", "amount"],
        ("loan", _) => &[
            "principal",
            "interest",
            "years",
            "loan_type",
            "property_price",
            "down_payment",
            "term_months",
            "first_payment_date",
            "payment_day",
            "property_tax_annual",
            "home_insurance_annual",
            "pmi_monthly",
            "hoa_monthly",
            "maintenance_monthly",
            "closing_costs",
            "extra_payment",
            "monthly_rent",
            "payments_made",
            "history_locked",
        ],
        _ => return Err("Invalid item category."),
    };
    for (key, value) in fields {
        if !allowed.contains(&key.as_str()) {
            return Err("Invalid item detail field.");
        }
        if key == "color" && (kind != "pet" || entity_type != "record") {
            return Err("Invalid item detail field.");
        }
        if matches!(key.as_str(), "neutered" | "chipped") {
            if kind != "pet" || entity_type != "record" || !value.is_boolean() {
                return Err("Invalid pet status.");
            }
            continue;
        }
        if key == "receipts" {
            let receipts = value.as_array().ok_or("Invalid receipt photos.")?;
            if receipts.len() > 20 {
                return Err("Too many receipt photos.");
            }
            let mut size = 0;
            for receipt in receipts {
                let receipt = receipt.as_str().ok_or("Invalid receipt photo.")?;
                let (prefix, data) = receipt.split_once(',').ok_or("Invalid receipt photo.")?;
                if !matches!(
                    prefix,
                    "data:image/jpeg;base64" | "data:image/png;base64" | "data:image/webp;base64"
                ) || data.is_empty()
                    || !data.bytes().all(|byte| {
                        byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'=')
                    })
                {
                    return Err("Invalid receipt photo.");
                }
                size += receipt.len();
            }
            if size > 3 * 1024 * 1024 {
                return Err("Receipt photos are too large.");
            }
            continue;
        }
        let text = value.as_str().ok_or("Invalid item detail value.")?;
        if kind == "anniversary" && key == "photo" {
            if !text.is_empty() && !valid_anniversary_photo(text) {
                return Err("Invalid anniversary photo.");
            }
            continue;
        }
        let max_len = if kind == "anniversary" && key == "gift_ideas" {
            5000
        } else {
            500
        };
        if text.len() > max_len || text.contains('\0') {
            return Err("Invalid item detail value.");
        }
        if key == "reminder_days"
            && !text.is_empty()
            && (!text.bytes().all(|b| b.is_ascii_digit())
                || text.parse::<u32>().map(|n| n > 3650).unwrap_or(true))
        {
            return Err("Reminder days must be an integer from 0 to 3650.");
        }
        if !text.is_empty() {
            if matches!(
                key.as_str(),
                "birthday" | "issued_date" | "expiry_date" | "first_payment_date"
            )
                && (text.len() != 10
                    || NaiveDate::parse_from_str(text, "%Y-%m-%d")
                        .map(|date| date.format("%Y-%m-%d").to_string() != text)
                        .unwrap_or(true))
            {
                return Err("Invalid detail date; use YYYY-MM-DD.");
            }
            let bounds = match key.as_str() {
                "mileage" => Some((0.0, 100_000_000.0)),
                "doses_per_day" => Some((1.0, 100.0)),
                "amount"
                | "principal"
                | "property_price"
                | "down_payment"
                | "property_tax_annual"
                | "home_insurance_annual"
                | "pmi_monthly"
                | "hoa_monthly"
                | "maintenance_monthly"
                | "closing_costs"
                | "extra_payment"
                | "monthly_rent" => Some((0.0, 1_000_000_000_000.0)),
                "interest" => Some((0.0, 100.0)),
                "years" => Some((0.01, 100.0)),
                "term_months" => Some((0.0, 11.0)),
                "payment_day" => Some((1.0, 31.0)),
                "payments_made" => Some((0.0, 1211.0)),
                _ => None,
            };
            if let Some((min, max)) = bounds {
                let number = text.parse::<f64>().map_err(|_| "Invalid numeric detail.")?;
                if !number.is_finite()
                    || number < min
                    || number > max
                    || (matches!(
                        key.as_str(),
                        "mileage" | "doses_per_day" | "term_months" | "payment_day" | "payments_made"
                    )
                        && number.fract() != 0.0)
                {
                    return Err("Invalid numeric detail.");
                }
            }
            if (key == "direction" && !matches!(text, "income" | "expense"))
                || (key == "record_type" && !matches!(text, "maintenance" | "repair" | "vehicle"))
                || (key == "loan_type" && !matches!(text, "mortgage" | "auto" | "personal"))
                || (key == "history_locked" && text != "1")
            {
                return Err("Invalid item detail choice.");
            }
            if key == "time" && chrono::NaiveTime::parse_from_str(text, "%H:%M").is_err() {
                return Err("Invalid time.");
            }
        }
    }
    if kind == "loan" {
        let property_price = fields.get("property_price").and_then(Value::as_str);
        let down_payment = fields.get("down_payment").and_then(Value::as_str);
        if let (Some(price), Some(down)) = (property_price, down_payment) {
            let price = price.parse::<f64>().map_err(|_| "Invalid numeric detail.")?;
            let down = down.parse::<f64>().map_err(|_| "Invalid numeric detail.")?;
            if down > price {
                return Err("The down payment cannot exceed the property price.");
            }
        }
    }
    Ok(())
}

fn valid_anniversary_photo(photo: &str) -> bool {
    let Some((prefix, data)) = photo.split_once(',') else {
        return false;
    };
    if !matches!(
        prefix,
        "data:image/jpeg;base64" | "data:image/png;base64" | "data:image/webp;base64"
    ) || data.is_empty()
        || data.len() % 4 != 0
        || data.len() > ((1024 * 1024 + 2) / 3) * 4
    {
        return false;
    }
    let bytes = data.as_bytes();
    let padding = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let decode = |byte: u8| -> Option<u8> {
        match byte {
            b'A'..=b'Z' => Some(byte - b'A'),
            b'a'..=b'z' => Some(byte - b'a' + 26),
            b'0'..=b'9' => Some(byte - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let data_len = bytes.len() - padding;
    if bytes[..data_len].iter().any(|&b| decode(b).is_none())
        || data_len / 4 * 3
            + match data_len % 4 {
                2 => 1,
                3 => 2,
                _ => 0,
            }
            > 1024 * 1024
        || (padding == 2 && decode(bytes[data_len - 1]).unwrap_or(1) & 15 != 0)
        || (padding == 1 && decode(bytes[data_len - 1]).unwrap_or(1) & 3 != 0)
    {
        return false;
    }
    let mut header = Vec::with_capacity(12);
    for chunk in bytes.chunks_exact(4).take(4) {
        let a = decode(chunk[0]).unwrap_or(0);
        let b = decode(chunk[1]).unwrap_or(0);
        header.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = decode(chunk[2]).unwrap_or(0);
            header.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                header.push((c << 6) | decode(chunk[3]).unwrap_or(0));
            }
        }
    }
    match prefix {
        "data:image/png;base64" => header.starts_with(b"\x89PNG\r\n\x1a\n"),
        "data:image/jpeg;base64" => header.starts_with(b"\xff\xd8\xff"),
        "data:image/webp;base64" => {
            header.len() >= 12 && &header[..4] == b"RIFF" && &header[8..12] == b"WEBP"
        }
        _ => false,
    }
}

pub fn normalize_email(email: &str) -> Result<String, &'static str> {
    let email = email.trim().to_lowercase();
    if email.len() > 254
        || !email.contains('@')
        || email.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Enter a valid email address.");
    }
    let (local, domain) = email
        .split_once('@')
        .ok_or("Enter a valid email address.")?;
    if local.is_empty() || domain.is_empty() || domain.contains('@') {
        return Err("Enter a valid email address.");
    }
    Ok(email)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item() -> ItemInput {
        ItemInput {
            kind: "todo".into(),
            title: "Plan the week".into(),
            date: Some("2026-12-20".into()),
            priority: "medium".into(),
            notes: String::new(),
            completed: false,
            details: json!({}),
        }
    }

    #[test]
    fn medication_ranges_validate_dates_and_keep_legacy_entries_compatible() {
        let mut input = item();
        input.kind = "medication".into();
        input.date = Some("2024-02-28".into());
        input.details = json!({"dosage":"10 mg","doses_per_day":"2","recurrence":"daily","end_date":"2024-03-01"});
        assert!(validate_item(&input).is_ok());
        input.details["end_date"] = json!("");
        assert!(validate_item(&input).is_ok());
        input.details.as_object_mut().unwrap().remove("end_date");
        assert!(validate_item(&input).is_ok());
        for invalid in [json!("weekly"), json!(""), json!(null), json!(true)] {
            input.details["recurrence"] = invalid;
            assert!(validate_item(&input).is_err());
        }
        input.details["recurrence"] = json!("daily");
        for invalid in ["2024-02-27", "2024-02-30", "2024-2-29", "0000-01-01"] {
            input.details["end_date"] = json!(invalid);
            assert!(validate_item(&input).is_err(), "{invalid}");
        }
        input.details["end_date"] = json!(42);
        assert!(validate_item(&input).is_err());
        input.details["end_date"] = json!("2024-03-01");
        for invalid in ["2024-2-28", "2024-02-30", "0000-01-01"] {
            input.date = Some(invalid.into());
            assert!(validate_item(&input).is_err(), "{invalid}");
        }
        input.date = None;
        assert!(validate_item(&input).is_err());
        input.details = json!({"dosage":"10 mg","doses_per_day":"2"});
        assert!(validate_item(&input).is_ok());
    }

    mod budget_tests {
        use super::*;

        fn budget(details: Value, date: Option<&str>) -> ItemInput {
            ItemInput {
                kind: "budget".into(),
                title: "Example".into(),
                date: date.map(str::to_owned),
                priority: "medium".into(),
                notes: String::new(),
                completed: false,
                details,
            }
        }

        #[test]
        fn budget_transactions_are_strict_and_legacy_items_still_work() {
            let valid = json!({"budget_type":"transaction","direction":"expense","amount":"12.50","category":"food"});
            assert!(validate_item(&budget(valid.clone(), Some("2026-12-20"))).is_ok());
            for invalid in [
                json!({"budget_type":"transaction","direction":"expense","amount":"0","category":"food"}),
                json!({"budget_type":"transaction","direction":"expense","amount":"1.001","category":"food"}),
                json!({"budget_type":"transaction","direction":"expense","amount":"1e2","category":"food"}),
                json!({"budget_type":"transaction","direction":"expense","amount":"1000000000.01","category":"food"}),
                json!({"budget_type":"transaction","direction":"expense","amount":"1","category":"invalid"}),
                json!({"budget_type":"transaction","direction":"expense","amount":"1","category":"food","card_number":"123"}),
                json!({"budget_type":null}),
            ] {
                assert!(validate_item(&budget(invalid, Some("2026-12-20"))).is_err());
            }
            assert!(validate_item(&budget(valid.clone(), None)).is_err());
            assert!(validate_item(&budget(valid, Some("2026-2-01"))).is_err());
            assert!(
                validate_item(&budget(json!({"direction":"expense","amount":"5"}), None)).is_ok()
            );
        }

        #[test]
        fn net_worth_baselines_require_signed_money_and_canonical_date() {
            for amount in [
                "0", "-0", "+0", "0.01", "-0.01", "+12.50", "1000000000", "-1000000000.00",
                "+1000000000.00",
            ] {
                let details = json!({"budget_type":"net_worth","amount":amount});
                assert!(
                    validate_item(&budget(details, Some("2024-02-29"))).is_ok(),
                    "{amount}"
                );
            }
            for amount in [
                "", "-", "+", ".1", "1.", "1.001", "-1.001", "1e2", " 1", "1 ", "--1", "+-1",
                "1000000000.01", "-1000000000.01", "10000000000",
            ] {
                let details = json!({"budget_type":"net_worth","amount":amount});
                assert!(
                    validate_item(&budget(details, Some("2024-02-29"))).is_err(),
                    "{amount}"
                );
            }
            for details in [
                json!({"budget_type":"net_worth"}),
                json!({"budget_type":"net_worth","amount":null}),
                json!({"budget_type":"net_worth","amount":1}),
                json!({"budget_type":"net_worth","amount":"1","extra":true}),
            ] {
                assert!(validate_item(&budget(details, Some("2024-02-29"))).is_err());
            }
            let details = json!({"budget_type":"net_worth","amount":"-1"});
            for date in [
                None,
                Some(""),
                Some("2024-2-29"),
                Some("2023-02-29"),
                Some("2024-02-29T00:00:00"),
            ] {
                assert!(
                    validate_item(&budget(details.clone(), date)).is_err(),
                    "{date:?}"
                );
            }
            let mut input = budget(details, Some("2024-02-29"));
            input.notes = "note".into();
            assert!(validate_item(&input).is_err());
            input.notes.clear();
            input.completed = true;
            assert!(validate_item(&input).is_err());
        }

        #[test]
        fn budget_cards_are_manual_and_reject_sensitive_fields() {
            let valid = json!({"budget_type":"card","debt":"120.25","limit":"1000"});
            assert!(validate_item(&budget(valid.clone(), None)).is_ok());
            assert!(validate_item(&budget(valid.clone(), Some("2026-12-20"))).is_err());
            let mut with_notes = budget(valid, None);
            with_notes.notes = "secret".into();
            assert!(validate_item(&with_notes).is_err());
            for invalid in [
                json!({"budget_type":"card","debt":"1","limit":"0"}),
                json!({"budget_type":"card","debt":"-1","limit":"10"}),
                json!({"budget_type":"card","debt":"1","limit":"10","cvv":"123"}),
                json!({"budget_type":"card","debt":1,"limit":"10"}),
            ] {
                assert!(validate_item(&budget(invalid, None)).is_err());
            }
        }

        #[test]
        fn card_presentation_fields_are_validated_without_sensitive_data() {
            let valid = json!({"budget_type":"card","debt":"1","limit":"10",
                "brand":"visa","expiry_month":"2030-02"});
            assert!(validate_item(&budget(valid.clone(), None)).is_ok());
            for brand in ["visa", "mastercard", "revolut", "bancontact"] {
                let mut value = valid.clone();
                value["brand"] = json!(brand);
                assert!(validate_item(&budget(value, None)).is_ok());
            }
            for (key, value) in [
                ("brand", json!("other")), ("brand", json!(null)),
                ("expiry_month", json!("2030-00")), ("expiry_month", json!("2030-13")),
                ("expiry_month", json!("2030-1")), ("expiry_month", json!(1)),
                ("expiry_month", json!("1999-01")), ("expiry_month", json!("2101-01")),
                ("expiry_month", json!("30-01")), ("expiry_month", json!("2030-02-01")),
                ("expiry", json!("2030-02")), ("cvc", json!("123")),
                ("card_number", json!("4111111111111111")),
            ] {
                let mut invalid = valid.clone();
                invalid[key] = value;
                assert!(validate_item(&budget(invalid, None)).is_err(), "{key}");
            }
            let mut legacy = valid.clone();
            legacy.as_object_mut().unwrap().remove("expiry_month");
            assert!(validate_item(&budget(legacy, None)).is_ok());
            for title in ["123", "Card 123", "4111 1111 1111 1111", "Card 4111-1111-1111-1111"] {
                let mut input = budget(valid.clone(), None);
                input.title = title.into();
                assert!(validate_item(&input).is_err());
            }
            let mut input = budget(valid, None);
            input.title = "My card 2".into();
            assert!(validate_item(&input).is_ok());
        }
    }

    #[test]
    fn validates_items_and_dates() {
        let mut input = item();
        assert_eq!(
            validate_item(&input).unwrap(),
            NaiveDate::from_ymd_opt(2026, 12, 20)
        );
        input.date = Some("2026-02-30".into());
        assert!(validate_item(&input).is_err());
        input.date = None;
        input.kind = "unknown".into();
        assert!(validate_item(&input).is_err());
        input.kind = "todo".into();
        input.title = " ".into();
        assert!(validate_item(&input).is_err());
        input.title = "Test".into();
        input.details = json!([]);
        assert!(validate_item(&input).is_err());
    }

    #[test]
    fn normalizes_account_email() {
        assert_eq!(
            normalize_email(" Person@Example.com ").unwrap(),
            "person@example.com"
        );
        assert!(normalize_email("@example.com").is_err());
        assert!(normalize_email("person@example@com").is_err());
    }

    #[test]
    fn validates_category_details() {
        let mut input = item();
        input.details = json!({"list":"Home"});
        assert!(validate_item(&input).is_ok());
        input.details = json!({"unknown":"value"});
        assert!(validate_item(&input).is_err());
        input.kind = "loan".into();
        input.details = json!({"principal":"200000", "interest":"3.5", "years":"25"});
        assert!(validate_item(&input).is_ok());
        input.details = json!({
            "loan_type":"mortgage", "property_price":"300000", "down_payment":"60000",
            "principal":"240000", "interest":"3.5", "years":"30", "term_months":"6",
            "first_payment_date":"2027-01-31", "payment_day":"31",
            "property_tax_annual":"3600", "home_insurance_annual":"1200",
            "pmi_monthly":"0", "hoa_monthly":"100", "maintenance_monthly":"150",
            "closing_costs":"8000", "extra_payment":"50", "monthly_rent":"2200",
            "payments_made":"12"
        });
        assert!(validate_item(&input).is_ok());
        input.details["payments_made"] = json!("1211");
        assert!(validate_item(&input).is_ok());
        input.details["payments_made"] = json!("1212");
        assert!(validate_item(&input).is_err());
        input.details["payments_made"] = json!("12");
        input.details["down_payment"] = json!("300001");
        assert!(validate_item(&input).is_err());
        input.details = json!({"principal":"200000", "interest":"3.5", "years":"25", "unexpected":"x"});
        assert!(validate_item(&input).is_err());
        input.details = json!({"loan_type":"adjustable", "principal":"200000", "interest":"3.5", "years":"25"});
        assert!(validate_item(&input).is_err());
        input.details = json!({"principal":"NaN"});
        assert!(validate_item(&input).is_err());
        input.kind = "vehicle".into();
        input.details = json!({"receipts":["data:image/svg+xml;base64,abc"]});
        assert!(validate_item(&input).is_err());
        input.kind = "anniversary".into();
        input.details = json!({"person":"Sam"});
        input.date = None;
        assert!(validate_item(&input).is_err());
        input.date = Some("2000-02-29".into());
        assert!(validate_item(&input).is_ok());
    }

    #[test]
    fn validates_anniversary_photo_and_gift_ideas() {
        let mut input = item();
        input.kind = "anniversary".into();
        for photo in [
            "data:image/png;base64,iVBORw0KGgo=",
            "data:image/jpeg;base64,/9j/",
            "data:image/webp;base64,UklGRgAAAABXRUJQ",
            "",
        ] {
            input.details = json!({"person":"Sam", "photo":photo, "gift_ideas":"x".repeat(5000)});
            assert!(validate_item(&input).is_ok(), "{photo}");
        }
        for photo in [
            "data:image/svg+xml;base64,PHN2Zz4=",
            "data:image/png;base64,aGVsbG8=",
            "data:image/png;base64,iVBORw0KGgo",
            "data:image/png;base64,iVBORw0KGg==",
            "data:image/jpeg;base64,/9j/====",
            "data:image/png;base64,/9j/",
        ] {
            input.details = json!({"photo":photo});
            assert!(validate_item(&input).is_err(), "{photo}");
        }
        input.details = json!({"gift_ideas":"x".repeat(5001)});
        assert!(validate_item(&input).is_err());
        input.details = json!({"gift_ideas":"a\0b"});
        assert!(validate_item(&input).is_err());
        input.details = json!({"photo":[]});
        assert!(validate_item(&input).is_err());
        let maximum = format!(
            "data:image/png;base64,iVBORw0KGgoA{}AA==",
            "AAAA".repeat(349_522)
        );
        input.details = json!({"photo":maximum});
        assert!(validate_item(&input).is_ok());
        let too_large = format!(
            "data:image/png;base64,iVBORw0KGgoA{}",
            "AAAA".repeat(349_524)
        );
        input.details = json!({"photo":too_large});
        assert!(validate_item(&input).is_err());
        input.details = json!({"person":"Sam"});
        assert!(validate_item(&input).is_ok());
    }

    #[test]
    fn validates_grouped_records_and_legacy_items() {
        let mut input = item();
        input.kind = "vehicle".into();
        input.details = json!({"vehicle":"Car","record_type":"repair","mileage":"123"});
        assert!(validate_item(&input).is_ok());
        input.details = json!({"entity_type":"record","make":"Example","mileage":"123","receipts":["data:image/png;base64,YQ=="]});
        assert!(validate_item(&input).is_err());
        input.date = None;
        assert!(validate_item(&input).is_ok());
        input.details["receipts"] = json!(["data:image/svg+xml;base64,YQ=="]);
        assert!(validate_item(&input).is_err());
        input.details =
            json!({"entity_type":"record", "birthday":"2024-02-29", "issued_date":"2024-01-01"});
        assert!(validate_item(&input).is_ok());
        input.details["birthday"] = json!("2023-02-29");
        assert!(validate_item(&input).is_err());
        input.details["birthday"] = json!("2024-2-29");
        assert!(validate_item(&input).is_err());
        input.kind = "document".into();
        input.details =
            json!({"entity_type":"record","expiry_date":"2026-12-20","reminder_days":"3650"});
        assert!(validate_item(&input).is_ok());
        for invalid in ["3651", "-1", "1.5", "", "NaN"] {
            input.details["reminder_days"] = json!(invalid);
            assert!(validate_item(&input).is_err());
        }
        input.details = json!({"entity_type":"record","reminder_days":"0"});
        assert!(validate_item(&input).is_ok());
        input.kind = "pet".into();
        input.details = json!({"entity_type":"record","pet_name":"Pip"});
        assert!(validate_item(&input).is_ok());
        input.details = json!({"pet_name":"Pip","breed":"Mixed"});
        assert!(validate_item(&input).is_ok());
        input.kind = "document".into();
        input.details = json!({"document_type":"Passport","reference":"123"});
        assert!(validate_item(&input).is_ok());
    }

    #[test]
    fn pet_record_status_fields_are_optional_booleans_only() {
        let mut input = item();
        input.kind = "pet".into();
        input.date = None;
        input.details = json!({"entity_type":"record","pet_name":"Pip"});
        assert!(validate_item(&input).is_ok());
        input.details = json!({"entity_type":"record","pet_name":"Pip","color":"Brown and white","neutered":true,"chipped":false});
        assert!(validate_item(&input).is_ok());
        input.details["color"] = json!(true);
        assert!(validate_item(&input).is_err());
        for field in ["neutered", "chipped"] {
            for value in [json!("true"), json!(1), json!(null), json!([]), json!({})] {
                let mut details = json!({"entity_type":"record","pet_name":"Pip"});
                details[field] = value;
                input.details = details;
                assert!(validate_item(&input).is_err(), "{field}: {}", input.details);
            }
        }
        input.kind = "vehicle".into();
        input.details = json!({"entity_type":"record","neutered":true});
        assert!(validate_item(&input).is_err());
        input.kind = "pet".into();
        input.details = json!({"pet_name":"Pip","chipped":true});
        assert!(validate_item(&input).is_err());
        input.details = json!({"entity_type":"activity","parent_id":Uuid::nil(),"activity_type":"other","chipped":true});
        assert!(validate_item(&input).is_err());
    }

    #[test]
    fn shopping_list_markers_are_strict_and_legacy_items_still_work() {
        let mut input = item();
        input.kind = "shopping".into();
        input.date = None;
        input.details = json!({"entity_type":"list","list":"Groceries"});
        assert!(validate_item(&input).is_ok());
        for invalid in [
            json!({"entity_type":"list"}),
            json!({"entity_type":"list","list":""}),
            json!({"entity_type":"list","list":"  "}),
            json!({"entity_type":"list","list":"x\0y"}),
            json!({"entity_type":"list","list":"é".repeat(251)}),
            json!({"entity_type":"list","list":false}),
            json!({"entity_type":"list","list":"A","quantity":"1"}),
            json!({"entity_type":"other","list":"A"}),
            json!({"entity_type":null,"list":"A"}),
        ] {
            input.details = invalid;
            assert!(validate_item(&input).is_err(), "{}", input.details);
        }
        input.details = json!({"entity_type":"list","list":"Groceries"});
        input.date = Some("2026-12-20".into());
        assert!(validate_item(&input).is_err());
        input.date = None;
        input.completed = true;
        assert!(validate_item(&input).is_err());
        input.completed = false;
        input.notes = "notes".into();
        assert!(validate_item(&input).is_err());
        input.notes.clear();
        input.details = json!({"list":"Groceries","quantity":"2"});
        input.date = Some("2026-12-20".into());
        assert!(validate_item(&input).is_ok());
    }

    #[test]
    fn validates_activities() {
        let mut input = item();
        input.kind = "pet".into();
        let parent = Uuid::new_v4().to_string();
        for kind in [
            "maintenance",
            "repair",
            "receipt",
            "reminder",
            "appointment",
            "other",
        ] {
            input.details = json!({"entity_type":"activity","parent_id":parent,"activity_type":kind,"receipts":[]});
            assert!(validate_item(&input).is_ok());
        }
        for details in [
            json!({"entity_type":"activity","parent_id":"bad","activity_type":"other"}),
            json!({"entity_type":"activity","activity_type":"other"}),
            json!({"entity_type":"activity","parent_id":parent,"activity_type":"bad"}),
            json!({"entity_type":"record","parent_id":parent}),
            json!({"entity_type":"wrong"}),
            json!({"entity_type":null}),
            json!({"entity_type":"activity","parent_id":parent,"activity_type":"other","extra":"x"}),
        ] {
            input.details = details;
            assert!(validate_item(&input).is_err());
        }
    }

    #[test]
    fn validates_preferences() {
        let defaults = Preferences::default();
        assert_eq!(
            serde_json::to_value(&defaults).unwrap(),
            json!({
                "colors":{"event":"#5281dd","todo":"#ca9453","admin":"#628e86","anniversary":"#b77ab7"}
            })
        );
        assert!(defaults.validate().is_ok());
        for body in [
            json!({"colors":{"event":"#aAbBcC","todo":"#000000","admin":"#FFFFFF"}}),
            json!({"colors":{"event":"#abc","todo":"#000000","admin":"#ffffff"}}),
            json!({"colors":{"event":"#gg0000","todo":"#000000","admin":"#ffffff"}}),
            json!({"colors":{"event":"#ffffff","todo":"#000000","admin":"#ffffff","anniversary":"#bad"}}),
        ]
        .into_iter()
        .enumerate()
        {
            let preferences: Preferences = serde_json::from_value(body.1).unwrap();
            assert_eq!(preferences.validate().is_ok(), body.0 == 0);
        }
        let legacy: Preferences = serde_json::from_value(
            json!({"colors":{"event":"#123456","todo":"#234567","admin":"#345678"}}),
        )
        .unwrap();
        assert_eq!(legacy.colors.event, "#123456");
        assert_eq!(legacy.colors.anniversary, "#b77ab7");
        assert!(legacy.validate().is_ok());
        let customized: Preferences = serde_json::from_value(
            json!({"colors":{"event":"#123456","todo":"#234567","admin":"#345678","anniversary":"#abcdef"}}),
        )
        .unwrap();
        assert!(customized.validate().is_ok());
        assert_eq!(serde_json::to_value(customized).unwrap()["colors"]["anniversary"], "#abcdef");
        assert!(serde_json::from_value::<Preferences>(
            json!({"colors":{"event":"#ffffff","todo":"#ffffff"}})
        )
        .is_err());
        assert!(serde_json::from_value::<Preferences>(json!({"colors":{"event":"#ffffff","todo":"#ffffff","admin":"#ffffff","extra":"#ffffff"}})).is_err());
    }
}

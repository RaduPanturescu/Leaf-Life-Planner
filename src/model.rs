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
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            colors: Colors {
                event: "#5281dd".into(),
                todo: "#ca9453".into(),
                admin: "#628e86".into(),
            },
        }
    }
}

impl Preferences {
    pub fn validate(&self) -> Result<(), &'static str> {
        for color in [&self.colors.event, &self.colors.todo, &self.colors.admin] {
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
    Ok(date)
}

fn validate_details(kind: &str, details: &Value) -> Result<(), &'static str> {
    let fields = details.as_object().ok_or("Invalid item details.")?;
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
            "birthday",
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
        ("anniversary", _) => &["person"],
        ("document", _) => &["document_type", "reference"],
        ("vehicle", _) => &["vehicle", "mileage", "record_type", "receipts"],
        ("medication", _) => &["doses_per_day", "dosage"],
        ("pet", _) => &["pet_name", "breed"],
        ("budget", _) => &["direction", "amount"],
        ("loan", _) => &["principal", "interest", "years"],
        _ => return Err("Invalid item category."),
    };
    for (key, value) in fields {
        if !allowed.contains(&key.as_str()) {
            return Err("Invalid item detail field.");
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
        if text.len() > 500 || text.contains('\0') {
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
            if matches!(key.as_str(), "birthday" | "issued_date" | "expiry_date")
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
                "amount" | "principal" => Some((0.0, 1_000_000_000_000.0)),
                "interest" => Some((0.0, 100.0)),
                "years" => Some((0.01, 100.0)),
                _ => None,
            };
            if let Some((min, max)) = bounds {
                let number = text.parse::<f64>().map_err(|_| "Invalid numeric detail.")?;
                if !number.is_finite()
                    || number < min
                    || number > max
                    || (matches!(key.as_str(), "mileage" | "doses_per_day")
                        && number.fract() != 0.0)
                {
                    return Err("Invalid numeric detail.");
                }
            }
            if (key == "direction" && !matches!(text, "income" | "expense"))
                || (key == "record_type" && !matches!(text, "maintenance" | "repair" | "vehicle"))
            {
                return Err("Invalid item detail choice.");
            }
            if key == "time" && chrono::NaiveTime::parse_from_str(text, "%H:%M").is_err() {
                return Err("Invalid time.");
            }
        }
    }
    Ok(())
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
                "colors":{"event":"#5281dd","todo":"#ca9453","admin":"#628e86"}
            })
        );
        assert!(defaults.validate().is_ok());
        for body in [
            json!({"colors":{"event":"#aAbBcC","todo":"#000000","admin":"#FFFFFF"}}),
            json!({"colors":{"event":"#abc","todo":"#000000","admin":"#ffffff"}}),
            json!({"colors":{"event":"#gg0000","todo":"#000000","admin":"#ffffff"}}),
        ]
        .into_iter()
        .enumerate()
        {
            let preferences: Preferences = serde_json::from_value(body.1).unwrap();
            assert_eq!(preferences.validate().is_ok(), body.0 == 0);
        }
        assert!(serde_json::from_value::<Preferences>(
            json!({"colors":{"event":"#ffffff","todo":"#ffffff"}})
        )
        .is_err());
        assert!(serde_json::from_value::<Preferences>(json!({"colors":{"event":"#ffffff","todo":"#ffffff","admin":"#ffffff","extra":"#ffffff"}})).is_err());
    }
}

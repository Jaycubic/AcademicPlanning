/// SQL expression text — mirrors server/service/planning/normalizers.js and allocationSql.js exactly.
pub fn area_sql(col: &str) -> String {
    format!(
        r"REGEXP_REPLACE(REPLACE(UPPER(TRIM(COALESCE({col}, ''))), '&', 'AND'), '\s+', ' ', 'g')"
    )
}

pub fn batch_sql(col: &str) -> String {
    format!(
        r"REGEXP_REPLACE(REGEXP_REPLACE(UPPER(TRIM(COALESCE({col}, ''))), '(^|[^A-Z])DES\s*([0-9]{{4}})', '\1BDES\2', 'g'), '\s+', '', 'g')"
    )
}

pub fn year_number_sql(col: &str) -> String {
    format!(
        r"CASE WHEN TRIM(COALESCE({col}, '')) ~* '^(YEAR[[:space:]]*)?([1-4])(ST|ND|RD|TH)?([[:space:]]*YEAR)?$' THEN (regexp_match(TRIM(COALESCE({col}, '')), '^(YEAR[[:space:]]*)?([1-4])(ST|ND|RD|TH)?([[:space:]]*YEAR)?$', 'i'))[2]::integer ELSE NULL END"
    )
}

/// Rust-side equivalent of area_sql, used to compare names in memory.
pub fn area_key(value: &str) -> String {
    let upper = value.trim().to_uppercase().replace('&', "AND");
    upper.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Rust-side batch key: uppercase, strip spaces, DES2023 -> BDES2023.
pub fn batch_key(value: &str) -> String {
    let compact: String = value.trim().to_uppercase().split_whitespace().collect();
    if compact.starts_with("DES")
        && compact.len() == 7
        && compact[3..].chars().all(|c| c.is_ascii_digit())
    {
        format!("B{compact}")
    } else {
        compact
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn area_key_normalizes_ampersand_and_spaces() {
        assert_eq!(area_key("  Finance  &  Banking "), "FINANCE AND BANKING");
    }
    #[test]
    fn batch_key_maps_des_to_bdes() {
        assert_eq!(batch_key("DES2023"), "BDES2023");
        assert_eq!(batch_key(" ugle 2025 "), "UGLE2025");
        assert_eq!(batch_key("BDES2023"), "BDES2023");
    }
}

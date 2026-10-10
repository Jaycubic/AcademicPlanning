// rust-planning-service/src/engine/section_id_v2.rs
// Database-independent section ID construction.
// This module contains only pure functions for building and validating section IDs.
// No database lookups or SQL queries.

/// Builds a section ID from a prefix and letter.
/// Example: "UGSEM3" + "A" -> "UGSEM3A"
pub fn build_section_id(prefix: &str, letter: &str) -> String {
    format!("{}{}", prefix, letter)
}

/// Validates that a section ID follows the expected pattern.
/// Basic validation: non-empty, contains only allowed characters.
pub fn validate_section_id(id: &str) -> bool {
    if id.is_empty() {
        return false;
    }
    
    // Section IDs should contain only alphanumeric characters
    id.chars().all(|c| c.is_alphanumeric())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_section_id() {
        assert_eq!(build_section_id("UGSEM3", "A"), "UGSEM3A");
        assert_eq!(build_section_id("UGSEM3", "B"), "UGSEM3B");
        assert_eq!(build_section_id("UGTERM4", "A"), "UGTERM4A");
        assert_eq!(build_section_id("UGTERM4", "Z"), "UGTERM4Z");
    }

    #[test]
    fn test_validate_section_id() {
        assert!(validate_section_id("UGSEM3A"));
        assert!(validate_section_id("UGSEM3B"));
        assert!(validate_section_id("UGTERM4A"));
        assert!(validate_section_id("UGTERM4Z"));
        
        // Invalid cases
        assert!(!validate_section_id(""));
        assert!(!validate_section_id("UGSEM3-A")); // hyphen not allowed
        assert!(!validate_section_id("UGSEM3 A")); // space not allowed
    }
}

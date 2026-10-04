// rust-planning-service/src/engine/letters.rs
// Section lettering generation, merging, tokenizing, and reservation.

use std::collections::HashSet;

/// Returns the section letter token for a given 0-based index.
/// 0 -> "A" ... 25 -> "Z"
/// 26 -> "AA" ... 51 -> "ZZ"
/// 52 -> "AAA" ...
pub fn letters_for(index: usize) -> String {
    let char_code = b'A' + (index % 26) as u8;
    let letter = char_code as char;
    let count = (index / 26) + 1;
    letter.to_string().repeat(count)
}

/// Merges an array of letter tokens into a single combined string.
/// e.g. ["M", "N", "AA", "BB", "CC", "DD"] -> "MNAABBCCDD"
pub fn merge(tokens: &[String]) -> String {
    tokens.concat()
}

/// Splits a combined section letters string by grouping consecutive identical letters.
/// Emulates regex `([A-Z])\1*` without requiring regex backreferences.
/// e.g. "MNAABBCCDD" -> ["M", "N", "AA", "BB", "CC", "DD"]
///      "ABCD"       -> ["A", "B", "C", "D"]
///      "AA"         -> ["AA"]
pub fn tokenize(s: &str) -> Vec<String> {
    let s = s.trim();
    if s.is_empty() {
        return vec![];
    }

    let chars: Vec<char> = s.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        let mut j = i + 1;
        while j < chars.len() && chars[j] == c {
            j += 1;
        }
        let token: String = chars[i..j].iter().collect();
        tokens.push(token);
        i = j;
    }

    tokens
}

#[derive(Debug, Clone)]
pub enum LetterSource {
    Custom(Vec<String>),
    Generated,
}

impl LetterSource {
    pub fn nth(&self, i: usize) -> String {
        match self {
            LetterSource::Custom(list) => {
                if i < list.len() {
                    list[i].clone()
                } else {
                    letters_for(i)
                }
            }
            LetterSource::Generated => letters_for(i),
        }
    }
}

/// Returns the first `count` letter tokens from `source` that are not present in `used`.
pub fn next_free(source: &LetterSource, used: &HashSet<String>, count: usize) -> Vec<String> {
    let mut res = Vec::with_capacity(count);
    let mut i = 0;
    while res.len() < count {
        let candidate = source.nth(i);
        if !used.contains(&candidate) {
            res.push(candidate);
        }
        i += 1;
    }
    res
}

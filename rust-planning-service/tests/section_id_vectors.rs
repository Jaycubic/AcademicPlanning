// rust-planning-service/tests/section_id_vectors.rs
// Cross-language verification asserting parity between Rust engine and Node fixtures.

use rust_planning_service::engine::letters::{letters_for, merge, tokenize};
use rust_planning_service::engine::section_id::{
    build, resolve_rule, CompiledRule, NumberMode, Rule, SingleSuffix,
};
use rust_planning_service::engine::semester;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct FixtureData {
    letters: Vec<(usize, String)>,
    merge: Vec<(Vec<String>, String)>,
    ids: Vec<IdVector>,
}

#[derive(Debug, Deserialize)]
struct IdVector {
    batch: String,
    semester: String,
    letters: String,
    total: usize,
    expect: Option<String>,
}

fn seed_rules() -> Vec<Rule> {
    vec![
        Rule {
            id: Some(1),
            priority: 10,
            batch_regex: r"^UGLE\d{4}/BDES\d{4}$".into(),
            unit_regex: "TERM".into(),
            program_prefix: "UG".into(),
            unit_token: "TERM".into(),
            number_mode: NumberMode::Fixed,
            fixed_number: Some(4),
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(2),
            priority: 20,
            batch_regex: r"^(UGLE|BDES)\d{4}$".into(),
            unit_regex: "TERM".into(),
            program_prefix: "UG".into(),
            unit_token: "TERM".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(3),
            priority: 30,
            batch_regex: r"^(UGLE|BDES)\d{4}$".into(),
            unit_regex: "SEM".into(),
            program_prefix: "UG".into(),
            unit_token: "SEM".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(4),
            priority: 40,
            batch_regex: r"^PG[BC]\d{4}$".into(),
            unit_regex: "TERM".into(),
            program_prefix: "PG".into(),
            unit_token: "TERM".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(5),
            priority: 50,
            batch_regex: r"^PGPEI\d{4}$".into(),
            unit_regex: "TERM".into(),
            program_prefix: "PGPEI".into(),
            unit_token: "T".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(6),
            priority: 60,
            batch_regex: r"^MSC\d{4}$".into(),
            unit_regex: "SEM".into(),
            program_prefix: "MSC".into(),
            unit_token: "SEM".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
        Rule {
            id: Some(7),
            priority: 70,
            batch_regex: r"^PHD\d{4}$".into(),
            unit_regex: "SEM".into(),
            program_prefix: "PHD".into(),
            unit_token: "SEM".into(),
            number_mode: NumberMode::FromSemester,
            fixed_number: None,
            enabled: true,
            notes: Some("seed:excel-2027-28".into()),
        },
    ]
}

#[test]
fn test_shared_section_id_vectors() {
    let raw = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../server/service/planning/__fixtures__/section_id_vectors.json"
    ));
    let fixture: FixtureData = serde_json::from_str(raw).expect("valid section_id_vectors.json");

    // 1. Verify letters_for vectors
    for (idx, expected) in fixture.letters {
        assert_eq!(
            letters_for(idx),
            expected,
            "letters_for({}) mismatch",
            idx
        );
    }

    // 2. Verify merge vectors and tokenize reversibility
    for (tokens, expected) in fixture.merge {
        assert_eq!(merge(&tokens), expected, "merge({:?}) mismatch", tokens);
        assert_eq!(
            tokenize(&expected),
            tokens,
            "tokenize({}) mismatch",
            expected
        );
    }

    // Additional tokenize edge cases
    assert_eq!(tokenize(""), Vec::<String>::new());
    assert_eq!(tokenize("AA"), vec!["AA"]);
    assert_eq!(tokenize("AABB"), vec!["AA", "BB"]);

    // 3. Verify section ID resolution and building
    let compiled = CompiledRule::compile_all(seed_rules());

    for v in fixture.ids {
        let parsed = semester::parse(Some(&v.semester));
        let rule = resolve_rule(&compiled, &v.batch, &parsed);
        let actual = build(
            rule,
            &parsed,
            Some(&v.letters),
            v.total,
            SingleSuffix::None,
        );

        assert_eq!(
            actual, v.expect,
            "Failed section ID: batch='{}', semester='{}', letters='{}', total={}",
            v.batch, v.semester, v.letters, v.total
        );
    }
}

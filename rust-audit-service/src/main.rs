// rust-audit-service: the student audit engines as a loopback HTTP service.
//
// The engine code is NOT copied: it is compiled from server/audit-engine-native/src/engines, the same files
// the napi addon uses, so there is one implementation (see docs/architecture/2026-11-26-adr-multicore-*.md).
//
//   POST /internal/v1/audit/{engine}   body: JSON array of the engine's string arguments
//        header x-internal-key: AUDIT_INTERNAL_KEY  ->  200 with the engine's JSON string, 422 {error} on bad input
//   GET  /health
// Env: AUDIT_PORT (8077), AUDIT_BIND (127.0.0.1), AUDIT_INTERNAL_KEY (required), AUDIT_THREADS (8),
//      AUDIT_MAX_BODY_MB (256)
#[path = "../../server/audit-engine-native/src/engines/mod.rs"]
mod engines;

use actix_web::{get, post, web, App, HttpRequest, HttpResponse, HttpServer};
use once_cell::sync::Lazy;
use std::env;

type EngineResult = Result<String, Box<dyn std::error::Error + Send + Sync>>;

static POOL: Lazy<rayon::ThreadPool> = Lazy::new(|| {
    let n = env::var("AUDIT_THREADS").ok().and_then(|v| v.parse().ok()).unwrap_or(8);
    rayon::ThreadPoolBuilder::new()
        .num_threads(n)
        .thread_name(|i| format!("audit-rayon-{i}"))
        .build()
        .expect("audit rayon pool")
});

/// Same dispatch as the ten #[napi] functions in server/audit-engine-native/src/lib.rs.
fn dispatch(engine: &str, a: &[String]) -> Option<EngineResult> {
    let r = match (engine, a.len()) {
        ("cgpa", 2) => engines::cgpa::run(&a[0], &a[1]),
        ("sports", 3) => engines::sports::run(&a[0], &a[1], &a[2]),
        ("foundation_core", 2) => engines::foundation_core::run(&a[0], &a[1]),
        ("experiential_learning", 4) => engines::experiential_learning::run(&a[0], &a[1], &a[2], &a[3]),
        ("specialization", 2) => engines::specialization::run(&a[0], &a[1]),
        ("uok", 2) => engines::uok::run(&a[0], &a[1]),
        ("others_shortfall", 2) => engines::others_shortfall::run(&a[0], &a[1]),
        ("pg_cgpa", 2) => engines::pg_cgpa::run(&a[0], &a[1]),
        ("pg_global_mandate", 3) => engines::pg_global_mandate::run(&a[0], &a[1], &a[2]),
        ("credits", 2) => engines::credits::run(&a[0], &a[1]),
        _ => return None,
    };
    Some(r)
}

fn same_key(given: Option<&str>, expected: &str) -> bool {
    let g = given.unwrap_or("").as_bytes();
    let e = expected.as_bytes();
    g.len() == e.len() && g.iter().zip(e).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[post("/internal/v1/audit/{engine}")]
async fn run_audit(
    req: HttpRequest,
    path: web::Path<String>,
    body: web::Json<Vec<String>>,
    key: web::Data<String>,
) -> HttpResponse {
    let given = req.headers().get("x-internal-key").and_then(|v| v.to_str().ok());
    if !same_key(given, key.get_ref()) {
        return HttpResponse::Unauthorized().json(serde_json::json!({ "error": "unauthorized" }));
    }
    let engine = path.into_inner();
    let args = body.into_inner();
    let started = std::time::Instant::now();
    // CPU work leaves the async runtime: blocking thread -> bounded Rayon pool (same pool model as the addon).
    let name = engine.clone();
    let out = web::block(move || POOL.install(|| dispatch(&name, &args))).await;
    match out {
        Ok(Some(Ok(json))) => {
            tracing::info!(engine = %engine, ms = started.elapsed().as_millis() as u64, bytes = json.len(), "audit ok");
            HttpResponse::Ok().content_type("application/json").body(json)
        }
        Ok(Some(Err(e))) => HttpResponse::UnprocessableEntity().json(serde_json::json!({ "error": e.to_string() })),
        Ok(None) => HttpResponse::NotFound().json(serde_json::json!({ "error": format!("unknown engine or argument count: {engine}") })),
        Err(e) => HttpResponse::InternalServerError().json(serde_json::json!({ "error": e.to_string() })),
    }
}

#[get("/health")]
async fn health() -> HttpResponse {
    HttpResponse::Ok().json(serde_json::json!({ "ok": true, "service": "rust-audit-service" }))
}

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    dotenv::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let key = env::var("AUDIT_INTERNAL_KEY").unwrap_or_default();
    if key.is_empty() {
        eprintln!("AUDIT_INTERNAL_KEY is required");
        std::process::exit(2);
    }
    let bind = env::var("AUDIT_BIND").unwrap_or_else(|_| "127.0.0.1".into());
    let port: u16 = env::var("AUDIT_PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(8077);
    let max_body = env::var("AUDIT_MAX_BODY_MB").ok().and_then(|v| v.parse::<usize>().ok()).unwrap_or(256) * 1024 * 1024;
    Lazy::force(&POOL);
    tracing::info!(%bind, port, "rust-audit-service listening");
    let key = web::Data::new(key);
    HttpServer::new(move || {
        App::new()
            .app_data(key.clone())
            .app_data(web::JsonConfig::default().limit(max_body))
            .service(run_audit)
            .service(health)
    })
    .workers(2)
    .bind((bind.as_str(), port))?
    .run()
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dispatch_rejects_unknown_engine_and_wrong_arity() {
        assert!(dispatch("nope", &["[]".into(), "{}".into()]).is_none());
        assert!(dispatch("cgpa", &["[]".into()]).is_none());
        assert!(dispatch("sports", &["[]".into(), "[]".into()]).is_none());
    }

    #[test]
    fn dispatch_returns_engine_errors_instead_of_panicking() {
        let r = dispatch("cgpa", &["not json".into(), "{}".into()]).unwrap();
        assert!(r.is_err());
    }

    #[test]
    fn key_comparison() {
        assert!(same_key(Some("abc"), "abc"));
        assert!(!same_key(Some("abd"), "abc"));
        assert!(!same_key(None, "abc"));
        assert!(!same_key(Some("ab"), "abc"));
    }
}

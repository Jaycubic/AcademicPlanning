mod admin;
mod auth;
mod health;
mod student;

use actix_web::web;

pub fn configure(config: &mut web::ServiceConfig) {
    config
        .service(web::resource("/health").route(web::get().to(health::health)))
        .service(web::resource("/ready").route(web::get().to(health::ready)))
        .service(
            web::scope("/internal/v1")
                .service(
                    web::scope("/auth")
                        .route("/request-code", web::post().to(auth::request_code))
                        .route("/code-status", web::post().to(auth::code_status))
                        .route("/verify-code", web::post().to(auth::verify_code))
                        .route("/logout", web::post().to(auth::logout))
                        .route("/session", web::get().to(auth::session)),
                )
                .service(student::scope())
                .service(admin::scope()),
        );
}

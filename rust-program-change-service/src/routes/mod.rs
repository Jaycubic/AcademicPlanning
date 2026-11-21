mod admin;
mod health;
mod staff;
mod student;

use actix_web::web;

pub fn configure(config: &mut web::ServiceConfig) {
    config
        .service(web::resource("/health").route(web::get().to(health::health)))
        .service(web::resource("/ready").route(web::get().to(health::ready)))
        .service(
            web::scope("/internal/v1")
                .service(student::scope())
                .service(staff::scope())
                .service(admin::scope()),
        );
}

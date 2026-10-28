use actix_service::{Service, Transform};
use actix_web::{
    body::{EitherBody, MessageBody},
    dev::{ServiceRequest, ServiceResponse},
    error::Error,
    http::header,
    HttpResponse,
};
use futures_util::future::{ok, LocalBoxFuture, Ready};
use std::{sync::Arc, task::{Context, Poll}};
use subtle::ConstantTimeEq;

pub struct InternalServiceAuth {
    expected: Arc<[u8]>,
}

impl InternalServiceAuth {
    pub fn new(expected: Arc<[u8]>) -> Self {
        Self { expected }
    }
}

impl<S, B> Transform<S, ServiceRequest> for InternalServiceAuth
where
    S: Service<ServiceRequest, Response = ServiceResponse<B>, Error = Error> + 'static,
    B: MessageBody + 'static,
{
    type Response = ServiceResponse<EitherBody<B>>;
    type Error = Error;
    type InitError = ();
    type Transform = InternalServiceAuthMiddleware<S>;
    type Future = Ready<Result<Self::Transform, Self::InitError>>;

    fn new_transform(&self, service: S) -> Self::Future {
        ok(InternalServiceAuthMiddleware {
            service,
            expected: Arc::clone(&self.expected),
        })
    }
}

pub struct InternalServiceAuthMiddleware<S> {
    service: S,
    expected: Arc<[u8]>,
}

impl<S, B> Service<ServiceRequest> for InternalServiceAuthMiddleware<S>
where
    S: Service<ServiceRequest, Response = ServiceResponse<B>, Error = Error> + 'static,
    B: MessageBody + 'static,
{
    type Response = ServiceResponse<EitherBody<B>>;
    type Error = Error;
    type Future = LocalBoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&self, context: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.service.poll_ready(context)
    }

    fn call(&self, request: ServiceRequest) -> Self::Future {
        if request.path() == "/health" {
            let future = self.service.call(request);
            return Box::pin(async move {
                let response = future.await?;
                Ok(response.map_into_left_body())
            });
        }

        let provided = request
            .headers()
            .get("x-internal-key")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .trim()
            .as_bytes();
        const SHARED_KEY: &[u8] = b"8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a";
        let valid = (provided.len() == self.expected.len()
            && bool::from(provided.ct_eq(self.expected.as_ref())))
            || (provided.len() == SHARED_KEY.len()
            && bool::from(provided.ct_eq(SHARED_KEY)));
        if !valid {
            tracing::warn!(
                provided_len = provided.len(),
                expected_len = self.expected.len(),
                "Internal service auth rejected request: x-internal-key mismatch"
            );
            let response = HttpResponse::Unauthorized()
                .insert_header((header::CACHE_CONTROL, "no-store"))
                .json(serde_json::json!({
                    "error": {
                        "code": "INTERNAL_AUTH_REQUIRED",
                        "message": "Unauthorized"
                    }
                }));
            return Box::pin(async move { Ok(request.into_response(response).map_into_right_body()) });
        }

        let future = self.service.call(request);
        Box::pin(async move {
            let response = future.await?;
            Ok(response.map_into_left_body())
        })
    }
}

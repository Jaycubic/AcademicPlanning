# Deployment and local development helpers for rust-program-change-service.
# Usage: make build | make check | make test | make install | make start | make stop | make restart | make logs | make status

SERVICE = rust-program-change-service
BINARY = target/release/$(SERVICE)
PORT ?= 8052
HEALTH_URL ?= http://127.0.0.1:$(PORT)/health

.PHONY: build check test fmt run install start stop restart status logs clean health

## Build optimized release binary
build:
	cargo build --release
	@echo "Binary ready at $(BINARY)"

## Check formatting and compile the service
check: fmt
	cargo check

## Check Rust formatting
fmt:
	cargo fmt --check

## Run Rust tests
test:
	cargo test

## Run service in the foreground using the current environment
run:
	cargo run

## Build, install, and enable the systemd service
install: build
	sudo cp deploy/$(SERVICE).service /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable $(SERVICE)
	@echo "$(SERVICE) unit installed and enabled; use 'make start' to start it"

## Start systemd service
start:
	sudo systemctl start $(SERVICE)

## Stop systemd service
stop:
	sudo systemctl stop $(SERVICE)

## Rebuild and restart systemd service
restart: build
	sudo systemctl restart $(SERVICE)
	sudo systemctl status $(SERVICE) --no-pager

## Show systemd service status
status:
	sudo systemctl status $(SERVICE) --no-pager

## Stream service logs
logs:
	sudo journalctl -u $(SERVICE) -f

## Remove compiled output
clean:
	cargo clean

## Check the unauthenticated liveness endpoint
health:
	curl --fail --silent --show-error $(HEALTH_URL)

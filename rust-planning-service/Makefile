# rust-planning-service/Makefile
# Deployment and build helpers for the Ubuntu server.
# Usage:  make build | make test | make start | make stop | make restart | make logs | make status | make health

SERVICE   = rust-planning-service
BINARY    = target/release/$(SERVICE)

.PHONY: build test start stop restart status logs clean health install

## Build release binary
build:
	cargo build --release
	@echo "✓ Binary ready at $(BINARY)"

## Run test suite
test:
	cargo test
	@echo "✓ All tests passed"

## Start systemd service
start:
	sudo systemctl start $(SERVICE)
	@echo "✓ $(SERVICE) started"

## Stop systemd service
stop:
	sudo systemctl stop $(SERVICE)
	@echo "✓ $(SERVICE) stopped"

## Rebuild + restart (typical deploy)
restart: build
	sudo systemctl restart $(SERVICE)
	sudo systemctl status $(SERVICE) --no-pager
	@echo "✓ $(SERVICE) restarted with new binary"

## Show service status
status:
	sudo systemctl status $(SERVICE) --no-pager

## Stream live logs
logs:
	sudo journalctl -u $(SERVICE) -f

## Remove compiled output
clean:
	cargo clean
	@echo "✓ target/ removed"

## Check health endpoint
health:
	curl -s http://127.0.0.1:8078/health | python3 -m json.tool

## Install systemd unit (first-time setup only)
install:
	sudo cp deploy/rust-planning-service.service /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable $(SERVICE)
	@echo "✓ $(SERVICE) unit installed and enabled"

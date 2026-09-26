# rust-masterclass-service/Makefile
# Deployment helpers for the Ubuntu server.
# Usage:  make build | make start | make stop | make restart | make logs | make status

SERVICE   = rust-masterclass-service
BINARY    = target/release/$(SERVICE)

.PHONY: build start stop restart status logs clean health install

## Build release binary
build:
	cargo build --release
	@echo "✓ Binary ready at $(BINARY)"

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
	curl -s http://127.0.0.1:8087/health | python3 -m json.tool

## Install systemd unit (first-time setup only)
install:
	sudo cp deploy/rust-masterclass-service.service /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable $(SERVICE)
	@echo "✓ $(SERVICE) unit installed and enabled"

# ── Worker Targets ────────────────────────────────────────────────────────────
WORKER_SERVICE = rust-masterclass-worker

## Install worker systemd unit
install-worker:
	sudo cp deploy/rust-masterclass-worker.service /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable $(WORKER_SERVICE)
	@echo "✓ $(WORKER_SERVICE) unit installed and enabled"

## Start worker
start-worker:
	sudo systemctl start $(WORKER_SERVICE)
	@echo "✓ $(WORKER_SERVICE) started"

## Stop worker
stop-worker:
	sudo systemctl stop $(WORKER_SERVICE)
	@echo "✓ $(WORKER_SERVICE) stopped"

## Restart worker
restart-worker:
	sudo systemctl restart $(WORKER_SERVICE)
	sudo systemctl status $(WORKER_SERVICE) --no-pager
	@echo "✓ $(WORKER_SERVICE) restarted"

## Worker live logs
logs-worker:
	sudo journalctl -u $(WORKER_SERVICE) -f

## Worker status
status-worker:
	sudo systemctl status $(WORKER_SERVICE) --no-pager

## Restart both API service and worker
restart-all: build
	sudo systemctl restart $(SERVICE)
	sudo systemctl restart $(WORKER_SERVICE)
	@echo "✓ Both $(SERVICE) and $(WORKER_SERVICE) restarted"

## Status of both services
status-all:
	@echo "=== $(SERVICE) ==="
	@sudo systemctl status $(SERVICE) --no-pager || true
	@echo ""
	@echo "=== $(WORKER_SERVICE) ==="
	@sudo systemctl status $(WORKER_SERVICE) --no-pager || true

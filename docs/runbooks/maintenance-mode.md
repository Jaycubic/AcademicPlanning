# Runbook - security maintenance mode

Shows everybody who opens the live site the **"System is under Security Maintenance"** page and blocks the API (HTTP 503).

## Switch on (no restart, takes effect within 5 seconds)
```bash
ssh jofrey@192.168.8.10
touch /opt/View/AcademicPlanning/server/MAINTENANCE_ON
```
Optional message / ETA: set `MAINTENANCE_MESSAGE`, `MAINTENANCE_ETA=2026-12-01T10:00:00+05:30`, `MAINTENANCE_RETRY_AFTER=1800` in the PM2 env (needs `pm2 reload ACPserver --update-env`), or use `MAINTENANCE_MODE=on` instead of the file.

## Test it yourself while it is on
Set `MAINTENANCE_BYPASS_TOKEN` (long random value), then open `https://<site>/api/maintenance/bypass?token=<value>` once in your browser: an 8-hour httpOnly cookie lets that browser through. Without the variable nobody can bypass (fail closed).

## Switch off
```bash
rm /opt/View/AcademicPlanning/server/MAINTENANCE_ON
```
The page polls every 30 s and returns to sign-in on its own.

## Edge fallback
`Code/public/maintenance.html` is a standalone copy of the page. If the Node API or the SPA host is down, point Cloudflare / the reverse proxy at it.

## What it does not do
It does not stop the Rust microservices (they are internal, behind the Node proxy) or cron jobs. Stop those separately if the maintenance requires it.

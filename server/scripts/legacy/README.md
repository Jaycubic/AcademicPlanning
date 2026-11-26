# Legacy one-off scripts

Debug / one-off utilities that used to sit in the `server/` root. Nothing in the application, PM2 or cron
references them (checked 2026-11-26). Kept for history; delete when no longer needed.

* `hash.js` printed a bcrypt hash for the literal password `12345678` (a default-password helper). Do not reuse.

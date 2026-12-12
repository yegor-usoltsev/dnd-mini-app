# Party wallet

- Run `bun run build` before importing `worker.js` directly. The build generates the ignored `app-html.js` from the React bundle and inlines it into the Worker. Register new source files in both the allowlist in `.gitignore` and Wrangler's `build.watch_dir`.
- Keep the balance and unsold items in the same `wallet:v1` snapshot, independent of the 200-entry history. Older snapshots have no `items`. Estimates are not income; only a sale credits the negotiated amount.

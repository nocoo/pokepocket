# Poké Pocket

Browser GB/GBC/GBA cartridge tray and mGBA WASM player (React + Vite, TS strict); Worker (`worker/index.ts`) only enforces Access and serves assets.
Docs: [README](README.md) · [Docs](docs/README.md) · [Native FS](docs/05-native-filesystem.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Dev: `https://pokepocket.dev.hexly.ai` (`:7047`, COOP/COEP); preview `:17047` (Access on). Access vars live in `cloudflare.config.ts`.
- Gates: `bun run cf:typegen`, `bun run quality:l2` (`:17048`; `POKEPOCKET_L2_SKIP_BUILD=1`), `bun run check:distribution`, `bun run test:l1-gate`.
- Hooks (`bun run prepare`): `commit-msg` enforces lowercase `<type>: <desc>` (no scope, <=50c); `pre-commit` checks matching `bun.lock` + `package-lock.json`.

## Invariants

- Never commit or ship ROMs, saves, or snapshots; `bun run build` and `bun run check:distribution` must fail if any exist in `public/` or `.cloudflare/output/`.
- Prod Worker serves no ROM routes, emulation, or save DBs (`GET /api/live` only public API); keep `workers.dev` and `preview_urls` `false`.
- Access issuer/team is hardcoded `nocoo` (env cannot move it); ROMs, saves, and snapshots stay in IndexedDB (SHA-256 keyed, no D1).
- Keep viewmodels DOM-free and Worker routes thin; mGBA `fd_sync` stays synchronous on MEMFS ([Native FS](docs/05-native-filesystem.md)).
- `package.json` `"version"` (`X.Y.Z`, shown `vX.Y.Z`) is canonical; run `bun run cf:typegen` after every `cf` or `cloudflare.config.ts` update.
- Never kill unowned Vite/workerd processes; Git test fixtures must strip `GIT_*` env vars; use local Miniflare and never deploy remote `-test`.
- Prod deploy (`bun run deploy`, `main` push, `workflow_dispatch` `deploy=true` in [pipeline.yml](.github/workflows/pipeline.yml), `verify:release`) needs auth.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml), `quality / Z1: Gate` on `main`).

- All 12 slots enforced (`L2`/`L4`/`P1` reuse `B1` `.cloudflare/output`; `P1` runs `check:distribution` + `cf deploy --prebuilt --dry-run`).
- `L1 Unit`: 80% on `src/lib/**` and `worker/**` (excl. View `.tsx` and `scripts/**`, `allowOnly: false`, `passWithNoTests: false`).

## Resources & Isolation

| Lane | Endpoint / State | Boundary |
| --- | --- | --- |
| Dev/Preview | `:7047` / `:17047` | Daily play / manual preview; never recycle |
| L2/L3 | `:17048`, tmp root | Isolated Miniflare; never deploy `-test` |
| Prod | `pokepocket.hexly.ai` | Access-protected; read-only unless authorized |

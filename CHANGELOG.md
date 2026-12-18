# Changelog

## 2.3.0

First public release, distributed from the GitHub repository (no npm package, no build step).

- Renamed the package from the local scope `@local/deep-dive-heartbeat` to `dsh-deep-dive-heartbeat`, so the same manifest works for anyone installing `github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat`. The `cordis.patch.yml` row and the Client module id follow the new name.
- Each request row now carries its turn and step, so the panel's request column shows `T1·S2 model` instead of only the model name. The projection's `stateVersion` moved from 5 to 6; the pair comes from `assistant/message`, with `step/start` as the fallback for a stop that closed the turn early.
- Dropped the unused `modelError` field from request records.
- Added the distribution metadata a public repository needs: `license`, `repository`, `homepage`, `bugs`, `keywords`, and the `./package.json` export; `engines.dsh` now names the verified runtime (`^0.3.0-rc.3`). The `private` flag is gone.
- Added `README.md` (English), `README.zh.md` (Chinese), `LICENSE`, `CHANGELOG.md`, and `.gitignore`.
- Split the plugin detail document: `docs/DETAIL.md` is English, `docs/DETAIL.zh.md` is Chinese, and each locale points at its own file. Both show one feature image, `docs/preview.svg`.
- Redrew `icon.svg` on a 36-unit grid with consistent stroke weight, and added `assets/icon-512.png` for plugin-market cards, which accept only raster images.
- Shortened both `meta.description` values so they read as one paragraph in a plugin row.

## 2.2.0

- Send-time column: each finished request shows the local `HH:MM:SS` it was sent, anchored to `step/start` (or `llm/retry-started`).
- Tool execution time is excluded from the silence counter and shown separately as `⚙ N · elapsed`.
- Failed attempts and manual stops stay in the list with their error codes.

## 2.1.0

- Request panel: fifteen most recent model requests with first-token latency, average speed, total duration, and status.

## 2.0.0

- Projection-backed request history (`deepDiveRequests`) and the always-present header trigger.
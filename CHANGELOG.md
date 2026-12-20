# Changelog

## 2.4.1

- Published the plugin on npm as `dsh-deep-dive-heartbeat`, so it can be installed with `dsh plugin --profile web add dsh-deep-dive-heartbeat` without a Git fetch. The GitHub tag install remains available and now pins `v2.4.1`.
- Added a direct link to the author's GitHub profile in both READMEs and the `author.url` package metadata, alongside the existing repository links.

## 2.4.0

- The speed column now has two selectable bases. **Decode** is the number the panel has always shown: output tokens ÷ the window between the first and the last token, so the wait for the first token is excluded — the basis of Ollama's eval rate, llama.cpp's `predicted_per_second` and inter-token latency. **End-to-end** divides by the request's whole wall time from send to last token, so the first-token wait, prefill and any reasoning generated before the first visible chunk sit inside the denominator — the basis Artificial Analysis v3, OpenRouter throughput and NVIDIA's TPS per user use.
- A two-option segmented control sits beside the panel title (`最近请求` / `Recent requests`), not in the session title row: both bases stay visible, the active one is filled, and each option carries the formula in its tooltip. The choice is stored in `localStorage` (`dsh-deep-dive-heartbeat.speed-mode`), so every session under that origin and every other tab read the same basis; a `storage` event keeps open tabs in step, and a blocked storage still keeps the choice for the page. Decode stays the default, so nothing changes until a user switches.
- The speed column header follows the basis ("Decode" / "End-to-end"), and each cell's tooltip names its numerator and denominator, so a number can be reproduced by hand.
- Switching the basis never closes or repositions the panel — the control lives inside it and every row updates in place, so the same request can be compared under both bases.
- README, plugin descriptions and the changelog now state both bases and which public benchmark each one matches.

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

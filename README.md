# Deep-dive heartbeat

An always-visible heartbeat in the DeepSeek Harness session title row, with a panel of the fifteen most recent model requests.

A running turn normally shows only a turn timer, which says nothing about whether the model is actually responding. This plugin turns that silence into something you can see and act on.

By [@joker-ryan](https://github.com/joker-ryan) · [Source and issues on GitHub](https://github.com/joker-ryan/deepseek-harness-plugin-deepdiveheartbeat)

![Trigger in the session title row and the recent-request panel](docs/preview.svg)

## What it shows

**The trigger** (session title row, always present):

- While a turn runs: a phase dot plus the seconds since the last *visible* output, measured from the text, reasoning, and tool-argument deltas that actually arrive. Amber at 20 s of silence, red at 60 s; hover for the full state sentence.
- **Tool execution time is excluded.** After a tool call is dispatched (arguments finished streaming, waiting on the result) the counter switches to `⚙ N · X` — the elapsed time of that batch — and the dot stays informational. A large download never reads as "provider unresponsive or retrying"; only real model wait escalates to amber or red. A `preparing` call (still streaming its arguments) still counts as model time.
- While idle: a neutral dot and `···`. The trigger never hides, so the request history stays reachable without sending a message.
- It costs nothing while idle: the clock runs only during a turn or while the panel is open.

**The panel** (click the trigger):

- The fifteen most recent model requests in six columns: **sent at**, request (turn·step and model), **first-token latency**, **output speed**, total duration, and status (ok / error + code / in flight / interrupted).
- **Output speed has two selectable bases**, switched by a two-option control beside the panel title; the column header follows the choice:
  - **Decode** (default): output tokens ÷ (last token − first token), excluding the first-token wait and prefill. This is the basis of Ollama's `eval_count/eval_duration`, llama.cpp's `predicted_per_second`, and inter-token latency, so it reads the model's own generation rate. Its denominator starts after the first token, so reasoning tokens a provider bills without streaming land in the numerator only.
  - **End-to-end**: output tokens ÷ (last token − request sent), with the first-token wait, prefill and any hidden reasoning inside the denominator. This is the basis of Artificial Analysis v3, OpenRouter throughput and NVIDIA's TPS per user, so it answers how long a user actually waits.
  - The choice is stored in the browser's `localStorage`, so **every session and tab sharing that page's origin reads the same basis**; another browser or machine does not follow, and a surface served from a different origin (a throwaway `http://127.0.0.1:<port>` address rather than the Desktop app's stable `dsh-app://app` scheme) starts at the default again. Hovering a cell shows its numerator and denominator; a suppressed `—` explains which input is missing.
- **Sent at** is the local `HH:MM:SS` the request left this machine — the anchor the latency is measured from (`step/start`, or `llm/retry-started` for a retried attempt). It is shown for finished rows only; an in-flight row already reports how long it has been running.
- Latency, speed, and total duration come from the request's own stream timestamps, so **no tool execution time is included**: "total" is the wall time of that one API request, which is also the end-to-end speed denominator.
- **Failed attempts are kept with their error code** (for example `TIMEOUT`) instead of being overwritten by the retry that follows, and **a manual Stop is kept too**, marked interrupted with the time you actually waited — even when no token arrived. Each attempt is timed separately: a retry restarts the clock at `llm/retry-started` instead of absorbing the failed attempt's duration.

## Requirements

- DeepSeek Harness `0.3.0-rc.3` or newer on the same `0.3.x` line (`engines.dsh`).
- The Web/Desktop client: this is a client-visible plugin.

## Install

The plugin ships prebuilt, with no build step and no `node_modules`.

### From npm

```sh
# Web
dsh plugin --profile web add dsh-deep-dive-heartbeat

# Desktop app
dsh plugin --profile desktop add dsh-deep-dive-heartbeat
```

Pin a version with `dsh-deep-dive-heartbeat@2.4.1`. pnpm may not pick a version published within the last 24 hours, so name the version explicitly to install it immediately.

### From GitHub

You can also install directly from this repository:

```sh
# Pin a release tag (reproducible, simplest to quote)
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#v2.4.1

# Desktop app: the profile is called desktop
dsh plugin --profile desktop add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#v2.4.1

# Or pin the full commit, which is the only form the Plugins page can update
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#<40-char-commit>

# Follow the default branch instead (no version pin)
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat
```

You can also paste the same `github:...` spec into **Plugins → Add plugin** in the app.

The manager checks that the repository is reachable with `git ls-remote` before installing (`githubConnectionTimeoutMs`, 5 s by default). If your network needs a proxy, configure it for Git first — otherwise the install stops with `failedAt: 'spec-host'` even though the plugin is fine.

**Updating.** For an npm install, adding the explicit new version updates the dependency, for example `dsh plugin --profile web add dsh-deep-dive-heartbeat@2.4.1`. A Git install is only updatable when it is pinned to a full 40-character commit; a branch or tag install has no Update action in the Plugins page. Either way, to move to a newer version you can remove and reinstall:

```sh
dsh plugin --profile web remove dsh-deep-dive-heartbeat
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#<new-commit>
```

A git package is checked for `engines.dsh` *after* it installs, so an incompatible host rolls the profile manifest and lockfile back and reports `incompatible-version`.

**Uninstall.** Remove it from the Plugins page, or run `dsh plugin --profile <profile> remove dsh-deep-dive-heartbeat`.

## Limitations

- The 20 s / 60 s thresholds are constants at the top of `client.js` (`WARN_MS`, `DANGER_MS`); they are not configurable.
- Only the last fifteen requests are kept, per session, and they are rebuilt from the session log on reload.
- Timestamps are rendered in the browser's local timezone and show a clock only, with no date: a session created in another timezone reads shifted, and a session resumed across midnight appears to wrap.
- While the connection to the host is down, the clock is affected the same way as the host's own running timers.
- The plugin only displays and measures; it never intercepts or times out a model request.

## Development

The package has no dependencies and no build step. `index.js` is the Host half (a `sessionProjections` unit named `deepDiveRequests`); `client.js` is the browser half, registering into the `conversation.session.header.actions` slot. Edit a file, then re-run **Enable** on the plugin row to recompose the profile.

## License

MIT — see [LICENSE](LICENSE).

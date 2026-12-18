/**
 * Deep-dive heartbeat — Client half.
 *
 * A compact trigger that is ALWAYS present in the session header's action row:
 * a phase dot plus "seconds since the last visible output" while a turn runs
 * (amber/red escalation so a silent wait never reads as a frozen UI), or a
 * neutral dot when idle. Because it never hides, the request history stays
 * reachable without sending a message.
 *
 * The silence counter measures MODEL WAIT ONLY: wall time while DISPATCHED tool
 * calls wait for their result is tracked and subtracted, the numeric slot shows
 * "⚙N · elapsed" for that phase, and it keeps the informational color instead
 * of escalating. A tool downloading a large file therefore never reads as a
 * provider timeout, while a preparing (argument-streaming) call still counts as
 * API time.
 *
 * Clicking it opens a popover (portalled to the document body, because the
 * header action row clips overflow) with:
 *   - the fifteen most recent model requests (turn/step, model, status,
 *     local send time, first-token latency, average token speed) from the
 *     `deepDiveRequests` host projection, correct across paging and reloads.
 *     The send-time column reads only FINISHED requests: an in-flight row
 *     already reports how long it has been running.
 *
 * The speed column has two bases, chosen by a small segmented control beside
 * the panel title: `end-to-end` divides output tokens by the request's whole
 * wall time from send to last token (the public-benchmark basis: Artificial
 * Analysis, OpenRouter, NVIDIA's TPS per user); `decode` divides by the window
 * after the first token (Ollama's eval rate, llama.cpp's predicted_per_second,
 * 1/ITL). The choice lives in localStorage, so every session and tab under that
 * origin reads the same basis; a `storage` event keeps open tabs in step.
 */
window.__ModuleLoader__.load({
  id: 'dsh-deep-dive-heartbeat',
  factory(require) {
    const React = require('react');
    const { useEffect, useRef, useState } = React;
    let ReactDOM = null;
    try { ReactDOM = require('react-dom'); } catch { /* hosts without portals keep the inline panel */ }

    /** Silent-after-this turns amber. */
    const WARN_MS = 20_000;
    /** Silent-after-this turns red and shows guidance. */
    const DANGER_MS = 60_000;
    /** Local clock tick. */
    const CLOCK_MS = 1_000;
    /** Text-presentation gear (VS15) so the tool indicator stays on the text baseline. */
    const TOOL_GLYPH = '\u2699\uFE0E';

    /** Speed basis identifiers; the persisted values are these exact strings. */
    const SPEED_DECODE = 'decode';
    const SPEED_E2E = 'e2e';
    const SPEED_MODES = [SPEED_DECODE, SPEED_E2E];
    /** Browser-wide preference key: one basis for every session in this origin. */
    const SPEED_MODE_KEY = 'dsh-deep-dive-heartbeat.speed-mode';
    /** Default basis: the one the panel has always reported. */
    const SPEED_MODE_DEFAULT = SPEED_DECODE;

    /** Widget copy; the Client locale service owns the active language. */
    const DICTS = {
      en: {
        active: 'Streaming · last output {sec}s ago',
        silentWarn: 'No visible output for {sec}s · the provider is still generating or the network is waiting',
        silentDanger: 'No output for {sec}s · provider is slow or retrying; keep waiting or stop this turn',
        waiting: 'Waiting for the first model response · {sec}s',
        toolPhase: 'Tools running ×{n} · {dur} (not counted as model wait)',
        modelAria: 'Waiting on the model',
        slowAria: 'No visible model output for a while',
        toolAria: 'Tools running ×{n}',
        retryScheduled: 'retry scheduled',
        retryStarted: 'retrying model request',
        panelTitle: 'Recent requests',
        colSentAt: 'Sent',
        colRequest: 'Request',
        colFirstToken: 'First token',
        colSpeedDecode: 'Decode',
        colSpeedE2e: 'End-to-end',
        colSpeedTitleDecode: 'Output tokens ÷ (last token − first token): the wait before the first token is excluded',
        colSpeedTitleE2e: 'Output tokens ÷ (last token − request sent): the wait before the first token is included, matching public benchmarks',
        speedModeDecode: 'Decode',
        speedModeE2e: 'End-to-end',
        speedModeGroup: 'Speed basis',
        speedTitleDecode: '{tokens} output tokens ÷ {dur}s after the first token',
        speedTitleE2e: '{tokens} output tokens ÷ {dur}s from sending the request',
        speedNoTokens: 'The provider reported no output token count for this request',
        speedNoWindow: 'This basis has no usable window: no first-token time was recorded, or it equals the last token',
        colTotal: 'Total',
        colStatus: 'Status',
        statusOk: 'ok',
        statusError: 'error',
        statusInFlight: 'in flight',
        statusInterrupted: 'interrupted',
        inFlightFor: 'in flight {dur}',
        tokensPerSec: '{v} tok/s',
        noTokens: '—',
        sentAtTitle: 'Local time the request was sent (24h HH:MM:SS)',
        sentAtPending: 'Shown once the request finishes',
        expand: 'Show recent requests',
        collapse: 'Hide recent requests',
        idleHint: 'No turn running',
      },
      zh: {
        active: '输出活跃 · 距上次输出 {sec}s',
        silentWarn: '已 {sec}s 无可见输出 · 供应商仍在生成或网络等待中',
        silentDanger: '已 {sec}s 无输出 · 供应商响应缓慢或正在重试，可继续等待或停止本轮',
        waiting: '等待模型首个响应 · {sec}s',
        toolPhase: '工具执行中 ×{n} · 已运行 {dur}（不计入模型等待）',
        modelAria: '等待模型输出',
        slowAria: '模型较长时间无可见输出',
        toolAria: '工具执行中 ×{n}',
        retryScheduled: '重试已排期',
        retryStarted: '正在重试模型请求',
        panelTitle: '最近请求',
        colSentAt: '发送时间',
        colRequest: '请求',
        colFirstToken: '首字延迟',
        colSpeedDecode: '解码',
        colSpeedE2e: '端到端',
        colSpeedTitleDecode: '输出 token ÷（末 token − 首 token）：不含首字延迟与 prefill',
        colSpeedTitleE2e: '输出 token ÷（末 token − 请求发出）：含首字延迟，与公开榜单口径一致',
        speedModeDecode: '解码',
        speedModeE2e: '端到端',
        speedModeGroup: '速度口径',
        speedTitleDecode: '{tokens} 个输出 token ÷（首字之后 {dur}s）',
        speedTitleE2e: '{tokens} 个输出 token ÷（发出请求起 {dur}s）',
        speedNoTokens: '供应商没有报告这条请求的输出 token 数',
        speedNoWindow: '该口径没有可用的时间窗：未记录首字时间，或首字与末字间隔为 0',
        colTotal: '总耗时',
        colStatus: '状态',
        statusOk: '成功',
        statusError: '失败',
        statusInFlight: '进行中',
        statusInterrupted: '已中断',
        inFlightFor: '进行中 {dur}',
        tokensPerSec: '{v} tok/s',
        noTokens: '—',
        sentAtTitle: '该请求发出的本地时间（24 小时制）',
        sentAtPending: '请求结束后显示',
        expand: '查看最近请求',
        collapse: '收起最近请求',
        idleHint: '当前无运行中的回合',
      },
    };

    /** Replace every `{name}` placeholder in one template string. */
    function interpolate(template, values) {
      let out = template;
      for (const [name, value] of Object.entries(values)) {
        out = out.split('{' + name + '}').join(String(value));
      }
      return out;
    }

    /** `m:ss` for a millisecond duration; hours fold into minutes. */
    function formatDuration(ms) {
      const total = Math.max(0, Math.floor(ms / 1000));
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return minutes > 0
        ? minutes + ':' + String(seconds).padStart(2, '0')
        : seconds + 's';
    }

    /** Short model label: the segment after the last `/`. */
    function shortModel(model) {
      const name = typeof model === 'string' ? model : '';
      const cut = name.lastIndexOf('/');
      return cut >= 0 ? name.slice(cut + 1) : name;
    }

    /** 24-hour local `HH:MM:SS` clock of one absolute instant. */
    function formatClock(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
      const at = new Date(ms);
      return [at.getHours(), at.getMinutes(), at.getSeconds()]
        .map((part) => String(part).padStart(2, '0')).join(':');
    }

    /** The persisted basis, falling back to the default on any storage failure. */
    function readSpeedMode() {
      try {
        if (typeof window === 'undefined') return SPEED_MODE_DEFAULT;
        const stored = window.localStorage.getItem(SPEED_MODE_KEY);
        return SPEED_MODES.includes(stored) ? stored : SPEED_MODE_DEFAULT;
      } catch {
        return SPEED_MODE_DEFAULT;
      }
    }

    /**
     * One browser-wide speed basis shared by every mounted panel in this page
     * and, through localStorage plus the `storage` event, by every other tab
     * and every other session. Module scope is deliberate: the header action
     * slot can be occupied by more than one session view at a time, and they
     * must switch together.
     */
    const speedModeStore = {
      mode: null,
      listeners: new Set(),
      get() {
        if (this.mode === null) this.mode = readSpeedMode();
        return this.mode;
      },
      set(next) {
        if (!SPEED_MODES.includes(next) || next === this.get()) return;
        this.mode = next;
        try {
          if (typeof window !== 'undefined') window.localStorage.setItem(SPEED_MODE_KEY, next);
        } catch { /* a blocked storage still keeps the choice for this page */ }
        this.emit();
      },
      /** Re-read storage after another tab changed it. */
      refresh() {
        const next = readSpeedMode();
        if (next === this.mode) return;
        this.mode = next;
        this.emit();
      },
      emit() {
        for (const listener of [...this.listeners]) listener();
      },
      subscribe(listener) {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
      },
    };

    /** Subscribe one component to the shared basis. */
    function useSpeedMode() {
      const [mode, setMode] = useState(() => speedModeStore.get());
      useEffect(() => speedModeStore.subscribe(() => setMode(speedModeStore.get())), []);
      useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onStorage = (event) => {
          // A null key means the whole storage area was cleared.
          if (event.key === SPEED_MODE_KEY || event.key === null) speedModeStore.refresh();
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
      }, []);
      return mode;
    }

    /**
     * Milliseconds the speed denominator covers for one request, or null when
     * that basis has no usable window (no first token for `decode`, no
     * duration for either).
     */
    function speedWindowMs(request, mode) {
      const end = request.endMs;
      if (typeof end !== 'number' || !(end > 0)) return null;
      if (mode === SPEED_E2E) return end;
      const first = request.firstTokenMs;
      if (typeof first !== 'number' || !(end > first)) return null;
      return end - first;
    }

    /** Output tokens per second under one basis, or null when it cannot be shown. */
    function speedOf(request, mode) {
      const tokens = request.outputTokens;
      if (typeof tokens !== 'number' || !(tokens > 0)) return null;
      const windowMs = speedWindowMs(request, mode);
      if (windowMs === null) return null;
      return tokens / (windowMs / 1000);
    }

    /** Session running bit. */
    function selectRunning(session) {
      return session.running === true;
    }

    /** Start time of the latest open Turn, or 0 while none is open. */
    function selectTurnStart(snapshot) {
      const anchor = snapshot.navigation.items().at(-1)?.anchorKey;
      if (anchor === undefined) return 0;
      const location = snapshot.nodes.get(anchor)?.location;
      if (location?.kind !== 'turn' && location?.kind !== 'step') return 0;
      if (location.turn.status !== 'open') return 0;
      return location.turn.start?.time ?? 0;
    }

    /**
     * Primitive-valued fingerprint of every visible-output signal: the running
     * Assistant's step and its accumulated text/reasoning/tool-arg lengths, and
     * the live tool-call set. A change here means the transcript visibly moved.
     */
    function selectProgress(snapshot) {
      const legacy = snapshot.legacy;
      let out = '';
      const partial = legacy.partial;
      if (partial !== null && partial !== undefined) {
        out += 't' + partial.turn + '.' + partial.step;
        const blocks = Array.isArray(partial.blocks) ? partial.blocks : [];
        for (let i = 0; i < blocks.length; i++) {
          const block = blocks[i];
          if (block.kind === 'text' || block.kind === 'reasoning') {
            out += '|' + block.kind.charCodeAt(0) + ':' + (typeof block.text === 'string' ? block.text.length : 0);
          } else if (block.kind === 'tool-call') {
            out += '|k:' + (typeof block.argsRaw === 'string' ? block.argsRaw.length : 0);
          } else {
            out += '|o:' + block.kind;
          }
        }
      }
      const calls = legacy.runningCalls;
      out += '|c' + calls.length;
      for (let i = 0; i < calls.length; i++) {
        const call = calls[i];
        out += '|' + call.callId + ':' + call.phase + ':'
          + (typeof call.argsRaw === 'string' ? call.argsRaw.length : 'p');
      }
      return out;
    }

    /** `state:seq` of the newest live model-retry notice in the loaded window. */
    function selectRetry(snapshot) {
      const nodes = snapshot.legacy.nodes;
      const floor = Math.max(0, nodes.length - 30);
      for (let i = nodes.length - 1; i >= floor; i--) {
        const node = nodes[i];
        if (node.kind === 'model-retry' && node.retryState !== 'cancelled') {
          return node.retryState + ':' + node.seq;
        }
      }
      return '';
    }

    /**
     * Number of tool calls past argument streaming and awaiting a result.
     * A `preparing` call is still streaming its model arguments — that time is
     * API time. Anything not `preparing` is treated as executing, so a future
     * phase can never silently fall back into counting tool time as silence.
     */
    function selectExecutingCalls(snapshot) {
      const calls = snapshot.legacy.runningCalls;
      let count = 0;
      for (let i = 0; i < calls.length; i += 1) {
        if (calls[i].phase !== 'preparing') count += 1;
      }
      return count;
    }

    /** Whether the running step has shown any output at all. */
    function selectFirstWait(snapshot) {
      const partial = snapshot.legacy.partial;
      if (partial === null || partial === undefined) return true;
      return !Array.isArray(partial.blocks) || partial.blocks.length === 0;
    }

    /** The fifteen most recent requests, newest first, from the host projection. */
    function selectRequests(view) {
      const requests = view?.requests;
      if (!Array.isArray(requests)) return null;
      return requests.slice(-15).reverse();
    }

    const CSS = [
      '.ddhb-trigger{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;',
      'border-radius:999px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);}',
      '.ddhb-trigger:hover{background:var(--dsw-alias-bg-layer-2);}',
      '.ddhb-dot{width:8px;height:8px;border-radius:999px;flex:none;',
      'animation:ddhb-pulse 2s ease-in-out infinite;}',
      '.ddhb-dot[data-phase="idle"]{background:var(--dsw-alias-state-idle-primary);}',
      '.ddhb-dot[data-phase="info"]{background:var(--dsw-alias-state-success-primary);}',
      '.ddhb-dot[data-phase="warn"]{background:var(--dsw-alias-state-warn-primary);}',
      '.ddhb-dot[data-phase="danger"]{background:var(--dsw-alias-state-error-primary);',
      'animation-duration:1s;}',
      '.ddhb-count{font-variant-numeric:tabular-nums;min-width:36px;}',
      '.ddhb-trigger[data-phase="warn"] .ddhb-count{color:var(--dsw-alias-state-warn-primary);}',
      '.ddhb-trigger[data-phase="danger"] .ddhb-count{color:var(--dsw-alias-state-error-primary);}',
      '.ddhb-popover{position:fixed;z-index:1000;display:flex;flex-direction:column;gap:8px;',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:10px;',
      'background:var(--dsw-alias-bg-overlay);padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,0.16);',
      'color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;',
      'max-height:calc(100vh - 96px);overflow-y:auto;}',
      // Title on the left, basis control on the right; the state sentence sits
      // under both. `align-items:flex-start` keeps the label box from growing
      // when the control is taller than the title line.
      '.ddhb-pop-head{display:flex;flex-wrap:wrap;align-items:flex-start;gap:2px 8px;}',
      '.ddhb-pop-head-main{display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-width:0;}',
      // A two-option segmented control: one outlined track, the active option
      // filled. `aria-pressed` carries the state, so the fill is decoration.
      '.ddhb-modes{display:inline-flex;flex:none;padding:1px;gap:1px;border-radius:999px;',
      'border:1px solid var(--dsw-alias-border-l1);}',
      '.ddhb-mode{padding:1px 8px;border:0;border-radius:999px;background:transparent;',
      'color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-family:inherit;',
      'cursor:pointer;white-space:nowrap;}',
      '.ddhb-mode:hover{color:var(--dsw-alias-label-primary);}',
      '.ddhb-mode[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);',
      'color:var(--dsw-alias-label-primary);font-weight:600;}',
      // The host draws its own focus ring in the business accent; a state
      // color would read as "success".
      '.ddhb-mode:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ddhb-pop-title{font-weight:600;}',
      // One inline paragraph (no flex items) so a long state sentence and its
      // badge text wrap organically instead of breaking at a flex boundary.
      '.ddhb-pop-status{color:var(--dsw-alias-label-secondary);}',
      '.ddhb-pop-status[data-phase="warn"]{color:var(--dsw-alias-state-warn-primary);}',
      '.ddhb-pop-status[data-phase="danger"]{color:var(--dsw-alias-state-error-primary);}',
      // The speed column is wider than its widest number so that either basis
      // label ("Decode" / "End-to-end") fits on one line without wrapping;
      // the request column keeps enough width that a model id does not wrap.
      '.ddhb-grid{display:grid;grid-template-columns:0.75fr 1.42fr 0.7fr 0.88fr 0.7fr 0.95fr;',
      'gap:6px 10px;align-items:baseline;}',
      '.ddhb-grid-head{opacity:0.65;}',
      '.ddhb-grid-head>span{white-space:nowrap;}',
      '.ddhb-num{font-variant-numeric:tabular-nums;}',
      '.ddhb-sent{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);}',
      '.ddhb-sent,.ddhb-grid-head>span:first-child{white-space:nowrap;font-size:11px;}',
      '.ddhb-status-ok{color:var(--dsw-alias-state-success-primary);}',
      '.ddhb-status-error,.ddhb-status-interrupted{color:var(--dsw-alias-state-error-primary);}',
      '.ddhb-status-in-flight{color:var(--dsw-alias-state-warn-primary);}',
      '@media (max-width:560px){.ddhb-grid{grid-template-columns:1fr 1fr;}}',
      '@keyframes ddhb-pulse{0%,100%{opacity:1;}50%{opacity:0.35;}}',
    ].join('');

    /** One request row of the popover grid. */
    function RequestRow({ request, t, now, mode }) {
      // "T1·S2 model", or just the model when the turn/step pair is unknown
      // (a stop before any step/start, or a folded record from an older log).
      const position = [];
      if (request.turn !== null && request.turn !== undefined) position.push('T' + request.turn);
      if (request.step !== null && request.step !== undefined) position.push('S' + request.step);
      const label = (position.length > 0 ? position.join('·') + ' ' : '') + shortModel(request.model);
      let statusText;
      let statusClass;
      if (request.status === 'in-flight') {
        statusText = interpolate(t('inFlightFor'), { dur: formatDuration(Math.max(0, now - request.startMs)) });
        statusClass = 'ddhb-status-in-flight';
      } else if (request.status === 'error') {
        statusText = t('statusError') + (request.failureCode ? ' · ' + request.failureCode : '');
        statusClass = 'ddhb-status-error';
      } else if (request.status === 'interrupted') {
        statusText = t('statusInterrupted');
        statusClass = 'ddhb-status-interrupted';
      } else {
        statusText = t('statusOk');
        statusClass = 'ddhb-status-ok';
      }
      const firstToken = request.firstTokenMs === null || request.firstTokenMs === undefined
        ? t('noTokens') : formatDuration(request.firstTokenMs);
      // Only the selected basis is printed; the tooltip names the numerator
      // and denominator so a row's number is always reproducible by hand.
      const perSec = speedOf(request, mode);
      let speed = t('noTokens');
      // A suppressed cell explains what is missing instead of repeating the
      // em-dash: the two reasons need different fixes by the user's provider.
      let speedTitle = typeof request.outputTokens === 'number' && request.outputTokens > 0
        ? t('speedNoWindow')
        : t('speedNoTokens');
      if (perSec !== null) {
        speed = interpolate(t('tokensPerSec'), { v: perSec >= 10 ? Math.round(perSec) : perSec.toFixed(1) });
        speedTitle = interpolate(t(mode === SPEED_E2E ? 'speedTitleE2e' : 'speedTitleDecode'), {
          tokens: request.outputTokens,
          dur: (speedWindowMs(request, mode) / 1000).toFixed(2),
        });
      }
      const total = typeof request.endMs === 'number' ? formatDuration(request.endMs) : t('noTokens');
      // The send clock is a property of a completed request; an in-flight row
      // already shows how long it has been running.
      const settled = request.status !== 'in-flight';
      const sentAt = settled ? formatClock(request.startMs) : t('noTokens');
      return React.createElement(
        'div',
        { className: 'ddhb-grid ddhb-grid-row' },
        React.createElement('span', {
          className: 'ddhb-sent',
          title: settled ? t('sentAtTitle') : t('sentAtPending'),
          // The raw instant stays on the node: the printed clock is local and
          // can repeat after midnight or across a DST fold, while this cannot.
          'data-start': request.startMs,
        }, sentAt),
        React.createElement('span', { className: 'ddhb-req-label', title: String(request.provider || '') + ' · ' + String(request.model || '') }, label),
        React.createElement('span', { className: 'ddhb-num' }, firstToken),
        React.createElement('span', { className: 'ddhb-num', title: speedTitle }, speed),
        React.createElement('span', { className: 'ddhb-num' }, total),
        React.createElement('span', { className: statusClass }, statusText),
      );
    }

    function Heartbeat({ useChat, useSession, useProjection, t }) {
      const running = useSession(selectRunning);
      const turnStart = useChat(selectTurnStart);
      const progress = useChat(selectProgress);
      const retry = useChat(selectRetry);
      const executingTools = useChat(selectExecutingCalls);
      const firstWait = useChat(selectFirstWait);
      const requests = useProjection('deepDiveRequests', selectRequests);
      const speedMode = useSpeedMode();
      const lastActivity = useRef(Date.now());
      // Tool execution is not model wait: the wall time spent with tool calls
      // running is subtracted from the silence clock, so a long download never
      // reads as a stalled provider and never escalates to the timeout colors.
      const toolSilence = useRef({ closedMs: 0, since: null });
      const [now, setNow] = useState(Date.now);
      const [open, setOpen] = useState(false);
      const btnRef = useRef(null);
      const popRef = useRef(null);
      const [anchor, setAnchor] = useState(null);

      // Any change in visible output refreshes the heartbeat clock and starts a
      // fresh silence window; accumulated tool time belongs to the old window.
      // A new turn (or a fresh run) resets the baseline the same way.
      useEffect(() => {
        lastActivity.current = Date.now();
        // Preserve an already-open tool interval: a parallel call finishing or
        // a tool streaming its own transcript is not a new wait window, and
        // restarting the elapsed number would read as if tools had stopped.
        toolSilence.current = {
          closedMs: 0,
          since: executingTools > 0 ? (toolSilence.current.since ?? Date.now()) : null,
        };
      }, [progress, turnStart, running]);

      // Open and close the tool-running interval. Tool time is tracked here only
      // so it can be excluded; it must never feed sinceActivityMs.
      useEffect(() => {
        const at = Date.now();
        const bucket = toolSilence.current;
        if (executingTools > 0) {
          if (bucket.since === null) bucket.since = at;
        } else if (bucket.since !== null) {
          bucket.closedMs += at - bucket.since;
          bucket.since = null;
        }
      }, [executingTools]);

      // One local tick per second while the turn runs or the popover is open.
      useEffect(() => {
        if (!running && !open) return undefined;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
        return () => clearInterval(timer);
      }, [running, open]);

      // Anchor, outside-click, and Escape handling for the header popover.
      // The header action row clips overflow, so the panel is portalled.
      useEffect(() => {
        if (!open) return undefined;
        const updatePos = () => {
          const rect = btnRef.current?.getBoundingClientRect?.();
          if (!rect) return;
          // The send-time column is a sixth cell: keep the request column at
          // its previous width instead of squeezing it.
          const width = Math.max(300, Math.min(480, window.innerWidth - 24));
          const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
          const top = Math.round(rect.bottom + 6);
          setAnchor({
            top,
            left: Math.round(left),
            width,
            maxHeight: Math.max(200, window.innerHeight - top - 12),
          });
        };
        updatePos();
        const onDocClick = (event) => {
          if (btnRef.current?.contains?.(event.target) || popRef.current?.contains?.(event.target)) return;
          setOpen(false);
        };
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
        if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
        window.addEventListener('resize', updatePos);
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onKey);
        return () => {
          window.removeEventListener('resize', updatePos);
          document.removeEventListener('mousedown', onDocClick);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);

      // The trigger is deliberately ALWAYS rendered: request history must stay
      // reachable without sending a message or running a turn.
      const toolSince = toolSilence.current.since;
      const toolMs = running && toolSince !== null ? Math.max(0, now - toolSince) : 0;
      const sinceActivityMs = running
        ? Math.max(0, now - lastActivity.current - toolSilence.current.closedMs - toolMs)
        : 0;
      const seconds = Math.floor(sinceActivityMs / 1000);
      const toolRunning = running && executingTools > 0;
      // A running tool is expected local work, not provider silence: keep the
      // indicator informational instead of warning about a slow/retrying model.
      const phase = toolRunning ? 'info'
        : sinceActivityMs >= DANGER_MS ? 'danger'
          : sinceActivityMs >= WARN_MS ? 'warn' : 'info';

      let template;
      if (!running) template = '';
      else if (toolRunning) template = t('toolPhase');
      else if (firstWait) template = t('waiting');
      else if (phase === 'info') template = t('active');
      else if (phase === 'warn') template = t('silentWarn');
      else template = t('silentDanger');
      const values = toolRunning
        ? { n: executingTools, dur: formatDuration(toolMs) }
        : { sec: seconds };
      // The numeric slot reports MODEL wait, except during an executing tool
      // batch where it reports that batch's own elapsed time behind a gear.
      // Tool time is never added to the model-wait statistic.
      const counter = running
        ? (toolRunning ? TOOL_GLYPH + ' ' + executingTools + ' · ' + formatDuration(toolMs) : seconds + 's')
        : '···';
      // The visible state must reach assistive technology too. The accessible
      // name stays coarse (phase and tool count) so it does not churn every
      // second; the exact sentence remains the title and the popover status.
      const action = open ? t('collapse') : t('expand');
      const stateText = running ? interpolate(template, values) : '';
      const ariaState = !running ? ''
        : toolRunning ? interpolate(t('toolAria'), { n: executingTools })
          : phase === 'info' ? t('modelAria') : t('slowAria');
      const ariaLabel = ariaState === '' ? action : ariaState + ' — ' + action;

      const badges = [];
      if (retry !== '') {
        badges.push(interpolate(t(retry.startsWith('started') ? 'retryStarted' : 'retryScheduled'), {}));
      }

      const gridHead = React.createElement(
        'div',
        { className: 'ddhb-grid ddhb-grid-head', key: 'head' },
        React.createElement('span', { title: t('sentAtTitle') }, t('colSentAt')),
        React.createElement('span', null, t('colRequest')),
        React.createElement('span', null, t('colFirstToken')),
        React.createElement(
          'span',
          { title: t(speedMode === SPEED_E2E ? 'colSpeedTitleE2e' : 'colSpeedTitleDecode') },
          t(speedMode === SPEED_E2E ? 'colSpeedE2e' : 'colSpeedDecode'),
        ),
        React.createElement('span', null, t('colTotal')),
        React.createElement('span', null, t('colStatus')),
      );

      // The basis switch: a two-option segmented control beside the panel
      // title. Both options stay visible, so the current basis is readable and
      // the alternative is one click away without reading a tooltip. Each
      // option is a real button whose pressed state is exposed (`aria-pressed`)
      // for assistive technology; the visible label and the group name carry
      // the meaning, so no `aria-label` contradicts the label.
      const speedModes = React.createElement(
        'div',
        { className: 'ddhb-modes', role: 'group', 'aria-label': t('speedModeGroup') },
        ...SPEED_MODES.map((option) => React.createElement(
          'button',
          {
            key: option,
            className: 'ddhb-mode',
            type: 'button',
            'data-ddhb': 'speed-mode',
            'data-mode': option,
            'aria-pressed': option === speedMode ? 'true' : 'false',
            title: t(option === SPEED_E2E ? 'colSpeedTitleE2e' : 'colSpeedTitleDecode'),
            onClick: () => speedModeStore.set(option),
          },
          t(option === SPEED_E2E ? 'speedModeE2e' : 'speedModeDecode'),
        )),
      );

      const popover = open ? React.createElement(
        'div',
        {
          ref: popRef,
          className: 'ddhb-popover',
          'data-ddhb': 'popover',
          role: 'dialog',
          'aria-label': t('panelTitle'),
          style: anchor ? {
            position: 'fixed',
            top: anchor.top + 'px',
            left: anchor.left + 'px',
            width: anchor.width + 'px',
            maxHeight: anchor.maxHeight + 'px',
          } : undefined,
        },
        React.createElement(
          'div',
          { className: 'ddhb-pop-head' },
          React.createElement(
            'div',
            { className: 'ddhb-pop-head-main' },
            React.createElement('span', { className: 'ddhb-pop-title' }, t('panelTitle')),
            running ? React.createElement(
              'span',
              { className: 'ddhb-pop-status', 'data-phase': phase },
              interpolate(template, values),
              ...badges.map((text, index) =>
                React.createElement('span', { key: index }, '· ' + text)),
            ) : React.createElement('span', { className: 'ddhb-pop-status' }, t('idleHint')),
          ),
          speedModes,
        ),
        gridHead,
        ...(requests === null ? [] : requests.map((request, index) =>
          React.createElement(RequestRow, { request, t, now, mode: speedMode, key: index }))),
      ) : null;

      return React.createElement(
        'div',
        { className: 'ddhb-root', 'data-ddhb': 'heartbeat' },
        React.createElement('style', null, CSS),
        React.createElement(
          'button',
          {
            ref: btnRef,
            className: 'ddhb-trigger',
            type: 'button',
            'data-phase': running ? phase : 'info',
            'aria-expanded': open ? 'true' : 'false',
            'aria-haspopup': 'dialog',
            'aria-label': ariaLabel,
            title: stateText === '' ? action : stateText,
            onClick: () => setOpen(!open),
          },
          React.createElement('span', { className: 'ddhb-dot', 'data-phase': running ? phase : 'idle' }),
          React.createElement('span', { className: 'ddhb-count' }, counter),
        ),
        popover !== null && ReactDOM !== null && typeof document !== 'undefined'
          ? ReactDOM.createPortal(popover, document.body)
          : popover,
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('deep-dive-heartbeat', 'en', DICTS.en), 'heartbeat locale en');
        ctx.effect(() => ctx.locale.register('deep-dive-heartbeat', 'zh', DICTS.zh), 'heartbeat locale zh');
        const bound = ctx.locale.bind('deep-dive-heartbeat');
        // Defensive translation: fall back to the English dict, then the key.
        const t = (key) => {
          try {
            const value = bound(key);
            if (typeof value === 'string' && value.length > 0) return value;
          } catch { /* fall through */ }
          const fallback = DICTS.en[key];
          return typeof fallback === 'string' ? fallback : key;
        };
        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () =>
          ctx.slots.register(
            { name: 'conversation.session.header.actions', id: 'deep-dive-heartbeat', order: 2 },
            (props) => React.createElement(Heartbeat, { ...props, t }),
          )), 'heartbeat header action');
      },
    };
  },
});

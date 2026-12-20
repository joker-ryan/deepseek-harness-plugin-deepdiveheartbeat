# 深度探索心跳

会话标题行常驻的心跳指示，外加最近十五条模型请求的浮层。

回合运行时通常只有一个回合计时器，它并不能说明模型到底在不在响应。本插件把「没动静」变成看得见、可处置的信号。

作者 [@joker-ryan](https://github.com/joker-ryan) · [GitHub 仓库与问题反馈](https://github.com/joker-ryan/deepseek-harness-plugin-deepdiveheartbeat)

![标题行触发器与最近请求浮层](docs/preview.svg)

## 它显示什么

**触发器**（会话标题行，始终可见）：

- 回合运行时：相位圆点 + 距上次**可见输出**的秒数，依据聊天流里实际到达的文本、推理与工具参数增量计时。静默 20 s 转琥珀色，60 s 转红；悬停可见完整状态句。
- **工具执行时间不计入**。工具分派之后（参数已流完、等待结果），秒数位换成 `⚙ N · X`（该批工具已运行的时长），相位圆点保持中性色。下载大文件不会被误报成「供应商无响应或正在重试」；只有真正在等模型 API 输出的时间才会升到琥珀/红色。仍在流式输出参数（`preparing`）的调用仍按模型时间计算。
- 会话空闲时：中性圆点 + `···`。触发器**从不隐藏**，不运行任务时也能随时点开查看历史。
- 空闲不占运行资源：时钟只在运行中或浮层打开时走。

**浮层**（点触发器）：

- 最近 15 条模型请求，六列：**发送时间**、请求（回合·步 + 模型）、**首字延迟**、**输出速度**、总耗时、状态（成功 / 失败+错误码 / 进行中 / 已中断）。
- **输出速度有两种口径**，用浮层标题右侧的两段式控件切换，列头会跟着变：
  - **解码**（默认）：输出 token ÷（末 token − 首 token），不含首字等待与 prefill。与 Ollama 的 `eval_count/eval_duration`、llama.cpp 的 `predicted_per_second`、ITL/TPOT 同口径，适合看模型本身生成得快不快。分母从首字之后起算，provider 若计了未流出的推理 token，它会进分子而不进分母。
  - **端到端**：输出 token ÷（末 token − 请求发出），首字等待、prefill 与首字节前的隐藏推理都计入分母。与 Artificial Analysis v3、OpenRouter throughput、NVIDIA 的 TPS per user 同口径，适合回答「用户实际等多久」。
  - 切换结果存在浏览器 `localStorage` 里，**同一个页面来源（origin）下的所有会话与标签页共享**；换浏览器或换机器不会跟随，用另一来源打开（例如每次启动都换端口的 `http://127.0.0.1:<port>`，而非 Desktop 稳定的 `dsh-app://app`）会回到默认口径。悬停单元格会显示该格的分子与分母；显示 `—` 时会说明缺的是哪一项。
- **发送时间**是该请求发出的本地时间 `HH:MM:SS`，也是首字延迟的计时锚点（`step/start`；重试为 `llm/retry-started`）。只有已结束的行显示时间；进行中的行本来就在显示已运行多久。
- 首字延迟、速度、总耗时只取自请求自身的流时间戳，**不含工具执行时间**；「总耗时」就是这一条 API 请求的墙钟时间，也正是端到端口径的分母。
- **失败尝试会保留并带错误码**（例如 `TIMEOUT`），不会被随后的重试覆盖；**手动终止（Stop）也会保留**，标为已中断并显示你实际等待的时长（首字未出、空流同样记录）。每次尝试单独计时：重试从 `llm/retry-started` 重新起算，不把失败 attempt 的时间算进重试行。

## 运行要求

- DeepSeek Harness `0.3.0-rc.3` 或同 `0.3.x` 线上的更新版本（见 `engines.dsh`）。
- Web / Desktop 客户端：这是带前端界面的插件。

## 安装

插件已经预构建，没有构建步骤，也不需要 `node_modules`。

### 从 npm 安装

```sh
# Web
dsh plugin --profile web add dsh-deep-dive-heartbeat

# Desktop 应用
dsh plugin --profile desktop add dsh-deep-dive-heartbeat
```

固定版本可写 `dsh-deep-dive-heartbeat@2.4.1`。pnpm 可能不会选中发布未满 24 小时的版本，想立即安装请显式写出版本号。

### 从 GitHub 安装

也可以直接从仓库安装：

```sh
# 钉住发行 tag（可复现，最方便转述）
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#v2.4.1

# Desktop 应用：profile 名是 desktop
dsh plugin --profile desktop add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#v2.4.1

# 或钉完整 commit —— 只有这种写法在 Plugins 页会显示「更新」
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#<40 位 commit>

# 跟随默认分支（不钉版本）
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat
```

也可以在应用里 **Plugins → Add plugin** 直接粘贴同样的 `github:...` 地址。

安装前管理器会用 `git ls-remote` 探活仓库（`githubConnectionTimeoutMs`，默认 5 秒）。需要代理的网络请先给 Git 配好代理，否则会以 `failedAt: 'spec-host'` 中止，看起来像插件坏了，实际只是探活失败。

**更新**：npm 安装可以显式指定新版本更新依赖，例如 `dsh plugin --profile web add dsh-deep-dive-heartbeat@2.4.1`。Git 安装只有钉到完整 40 位 commit 时才在 Plugins 页显示 Update；分支或 tag 安装没有更新入口。无论哪种写法，换版本都可以先移除再装：

```sh
dsh plugin --profile web remove dsh-deep-dive-heartbeat
dsh plugin --profile web add github:joker-ryan/deepseek-harness-plugin-deepdiveheartbeat#<新 commit>
```

Git 包的 `engines.dsh` 是**装完之后**才校验的，宿主不兼容会回滚 `package.json` 与锁文件并报 `incompatible-version`。

**卸载**：在 Plugins 页移除，或运行 `dsh plugin --profile <profile> remove dsh-deep-dive-heartbeat`。

## 限制

- 20 s / 60 s 阈值是 `client.js` 顶部的常量（`WARN_MS`、`DANGER_MS`），不可配置。
- 每个会话只保留最近 15 条请求，重载时由会话日志重算。
- 时间按观看端浏览器的本地时区渲染，且只有钟点没有日期：跨时区打开别处建立的会话会整体偏移，跨午夜恢复的会话里时间看起来会「回绕」。
- 与宿主断开连接期间，时钟与宿主自己的运行计时器同样受影响。
- 本插件只做显示与统计，不拦截、也不终止任何模型请求。

## 开发

包内零依赖、无构建步骤。`index.js` 是 Host 半（一个名为 `deepDiveRequests` 的 `sessionProjections` 单元）；`client.js` 是浏览器半，注册进 `conversation.session.header.actions` 插槽。改完文件后在插件行上重新「启用」即可重组 profile。

## 许可证

MIT — 见 [LICENSE](LICENSE)。

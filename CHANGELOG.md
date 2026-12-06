# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增 / Added

- 完整体检通过后，在原操作区点击“添加到模型”，只填 Provider ID 和显示名称，保存当前 profile 的新提供商与单一实际验证模型；不改变当前或默认模型。
- 同次检测的 Host 内存快照、参数/profile 失效、owner 设置权限、冲突保护、提交幂等、状态查询与目录失败重试。
- 中文/英文确认说明、凭据保存说明及恢复反馈；仅确认后调用宿主凭据机制，普通配置只保留引用。
- Capability-gated registration against inspected DSH 0.2.2-rc.5 APIs; older hosts retain check/report functionality. OpenAI Bearer and equivalent Anthropic `/v1` + X-Api-Key routes are supported; non-equivalent authentication, Gemini registration, proxy and insecure TLS are explicitly blocked.
- Provider ID follows the Host custom-provider grammar with no plugin-added length cap; names are trimmed on blur and submit, matching Host schema behavior.
- 新增快照、客户端交互、宿主保存适配 mock 测试，保留原三个套件；使用和兼容细节见 [verified-provider.md](docs/verified-provider.md)。

## [1.0.3] — 2026-12-06

### 修复

- 检测进行中时，结果区原先会显示「还没开始」，与进度条上的「检测中」互相矛盾。
  现改为蓝色运行态，说明正在逐层探测网络、Key、真实对话和速度，中英文文案同步补齐。
- 运行中隐藏底部「Key 和地址、模型名都不记」提示，避免与当前状态混在同一视觉层级。

## [1.0.1] — 2026-11-04

### 修复

- 高级设置里的「超时」标签原先标注为「秒」，但宿主端把该值直接传给
  `request.setTimeout()`，单位实际上是**毫秒**。按「秒」填 20 实际只等
  20 毫秒，所有服务商都显示 No response。现将中英标签统一改为
  「超时（毫秒）/ Timeout (ms)」，默认值改为 20000（20 秒），输入范围
  1000–120000 毫秒；前后端全程以毫秒为准，不再做任何单位换算。
  （对应 issue #1）

## [1.0.0] — 2026-10-09

首个公开版本。

### 新增

- **API 体检面板**：在 Harness 左侧栏填入 API 地址与 Key，测出它能不能用、快不快。
- **四层诊断**：网络连通（DNS / 端口 / TLS / 证书有效期）→ Key 与模型 →
  流式对话 → 连测 N 次算首字延迟、输出速度、成功率。
- **证据化的失败归因**：每次失败都标明卡在第几步，并报出实际写出的字节数，
  区分「一个字节都没发出去」和「请求已发出但对端没回」。
- **37 家服务商预设 + 自定义**：OpenAI 兼容为主，另支持 Anthropic 原生与
  Google Gemini 原生协议。
- **模型名改由服务商自己提供**：预设不带任何模型 ID，留空时插件会调用该地址的
  `/models` 接口取真实列表，并以可点芯片呈现。
- **拼写提示**：填的模型名不在对方列表里时给出最接近的一个，**只警告不中断**。
- **HTTP 代理支持**（高级设置，可选）。
- **三套测试共 230 项**：`run_tests.js` 129 / `run_client_tests.mjs` 75 /
  `run_route_tests.js` 26。
- **`tests/check_providers.mjs`**：批量核对全部预设地址，在线模式逐个探测，
  离线模式只做结构校验。

### 修复

- `normBase()` 原先只在 `readConfig()` 里被调用，直接调用 `runProbe()` 时
  裸域名不会补 `/v1`，请求会打到错误路径。现已使其成为 `runProbe()` 自身的契约。
- `joinUrl()` 是字符串拼接，当 base URL 里带查询串时，路径会被拼进 query，
  导致全部请求 404。现已在规范化时清除 `search` 与 `hash`。
- 404 提示曾断言「地址必须以 `/v1` 结尾」。实测（NVIDIA：`/v1/chat/completions`
  返回 405 而 `/chat/completions` 返回 404）说明该断言对其它服务商并不成立，
  现改为如实报告实际请求的路径。

### 已知边界

- 诊断文案为中文，界面其余部分中英双语。
- HTTP/2 不支持（走 HTTP/1.1），对测速结果无影响。
- 不支持 SSE 中途断流后的续传，也不支持流式中途改参数。

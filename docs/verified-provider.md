# Verified provider registration

中文 | English below

## 使用

1. 按原方式完成 API 体检。最终结论可用且真实对话成功时，结果操作区启用“添加到模型”。响应慢、无法测出逐字速度本身不会阻止添加。
2. 点击“添加到模型”，只填写 **Provider ID** 和 **显示名称**。地址、宿主协议、实际验证的模型 ID、当前 profile 都来自同一次检测，只读展示。
3. 阅读凭据说明后“确认添加”。**仅检测不会保存 API Key；确认添加后，将由 DSH 凭据存储保存此 Key。** 普通配置只记录凭据引用。
4. 保存和模型目录核对成功后，点击 **前往模型设置** 查看提供商，并在模型选择器中自行选择模型。插件不修改默认模型，也不切换已有会话。若宿主没有 `settingsNavigation` 能力，则显示侧栏 **设置 → 模型** 的文字指引。

Provider ID 沿用宿主自定义提供商的格式：小写字母开头，字母或数字组成的段之间可用单个短横线连接，例如 `company-gateway`。长度不设插件额外上限，与宿主 schema 一致；名称在失焦和提交时去除首尾空白，显示名称允许中文，宿主未限制长度。已有、内置和部署方占用的 ID 全部拒绝，不能覆盖或自动改名。

## 兼容范围

本实现核查的是 Desktop 安装版 DSH **0.2.2-rc.5** 的源码契约；不是对所有更高版本的无条件保证。基础体检保持原有版本范围，新增保存功能采用能力检查。缺少连接认证、活动 profile、配置编辑器、可编辑的 pi-ai 配置条目、凭据服务或模型目录 API 时，显示不支持，基础体检和报告继续可用。配置条目的 ID 可以不同，适配层通过实际插件类型发现它，不硬编码 profile、entry ID 或配置/凭据文件路径。

直接打开模型设置需要配套 DSH 改动提供的 `settingsNavigation.openSection(sectionId)` 服务。该宿主改动独立位于 `dsh-host-settings-opener` 分支 `feat-settings-open-command`，基于标签 `dsh-v0.2.2-rc.5`；尚未并入安装版。缺少此服务时按钮降级为文字指引，保存和体检不受影响。

| 检测 | 保存 | 等价条件 |
|---|---|---|
| `openai` | `openai-completions` | 本次真实使用 Bearer；保留完整规范化路径前缀 |
| `anthropic` | `anthropic-messages` | 本次使用 `x-api-key`，地址以 `/v1` 结尾；排除宿主会识别成 OAuth 的 key |
| `gemini` | 阻止一键保存 | 宿主支持 `google-generative-ai`，但当前体检鉴权与宿主推理的 `x-goog-api-key` 不能对任意网关证明等价，不做错误兜底 |

Anthropic 体检请求为 `{base}/messages`，宿主 SDK 请求为 `{root}/v1/messages`，因此仅在检测地址末尾恰好为 `/v1` 时，宿主配置去掉该最后一段。前面的路径全部保留：检测 `https://example.test/gateway/v1/messages` 与保存后的 SDK 请求必须命中同一地址。确认区展示检测使用的规范化地址。没有该后缀的特殊网关不会被猜测转换。

本次使用代理、跳过 TLS 验证、无法等价表达的鉴权或协议时，显示具体原因并阻止保存，不能静默丢弃条件。文本测试只登记一个真实验证模型，不推断图片、工具、推理档位或容量，宿主使用自己的合法默认值。

新增写入遵守原生设置 HTTP 调用的 **owner-only** 权限边界：通过 `connection.admit(request)` 取得实际 peer，只有未失效的 owner 能写。配对设备可按原规则运行体检，不因此获得设置写权限。

## 快照、重复操作与恢复

- Host 使用不可预测的短期 token 关联规范化请求、原始内存 Key、真实选中模型、实际鉴权方式和可信 profile。注册请求只发送 token、操作 ID 和两个名称；不会从编辑后的表单或打码报告取 Key。
- 参数改动（包括改回）、清空、重新检测、取消、profile 变化使未提交结果失效；仅修改两个名称无需重测。前置名称冲突、非法 ID 或空名称没有写入，修正后可直接重试；旧操作回执仍幂等。快照有效期 15 分钟，未消费 Key 到期自动清理（清理任务每分钟运行），最多持有 64 份。
- 确认前取消不写配置/凭据。提交期间禁止重复提交和确认区域关闭；切换面板可能卸载组件，操作身份仅留在模块内存中，回来时可查询。**已提交后关闭不是撤销。** 刷新整个页面会丢失浏览器内存身份，需先到设置检查结果，再运行新检测；同 ID 仍不会被覆盖或创建第二份。
- Host 配置编辑在宿主 profile 锁内检查唯一性并派生最新配置；保留其他 provider、其他配置字段和默认值。浏览器双击及同操作重试只执行一次；跨标签页同 ID 最多一条。
- 保存响应丢失或状态不明时，只查询原操作，不能盲目再创建。恢复验证必须匹配本操作独占凭据引用、协议、地址与单模型记录，不能将同名旧提供商误认成本操作。
- 凭据失败、配置失败和目录失败分别显示。保存成功但目录核对失败显示“已保存，刷新失败”，按钮仅重试目录核对，不重复创建或再次保存 Key。目录检查不额外调用推理 API。
- 凭据与配置不是跨服务事务。公开接口无法在“检查全部引用”到“删除凭据”之间维持共同锁，因此本实现**不自动删除已尝试写入的凭据**。确定失败仍区分 `credential-failed` / `config-failed`，并通过 `credentialRetained:true` 提示本操作专用资源可能留存；其他提供商或共享凭据始终不删除。状态不明时先查询；确定失败可重新检测后重试，孤立资源需由宿主管理员经凭据服务核查。当前没有自动孤立资源回收或跨重启操作恢复；这些是明确限制。
- 报告流会脱敏提供商可能回显的原始 Key 及 URL 编码形式，保存响应与错误不返回原始异常。Key 不进入浏览器持久化存储。

## 验证与演示

运行 `npm test` 会依次执行原来的三个套件与新增快照、客户端交互和宿主适配 mock 套件。全部测试使用合成凭据与本地 mock API，不调用付费 API、不修改真实 profile。实际执行记录、独立审查和未覆盖项会随 PR 材料提供。

当前开发环境的浏览器调试连接不可用，未完成真实安装后的主题、窄屏、键盘视觉回归、模型选择器可见性与前后截图。测试中的 React hook 驱动只验证处理函数和请求状态，不是浏览器或布局证明。仓库原有截图仅代表原版；不能用它们冒充新增功能截图。真实交互演示步骤：完整体检 → 添加到模型 → 填两个名称 → 确认添加 → 设置/模型检查 → 模型选择器手动选择；另录一次参数失效和目录重试。

配套 DSH 接口提供后，“前往模型设置”通过 `settingsNavigation.openSection('models')` 打开模型设置，不占用或覆盖宿主现有 launcher；旧宿主显示“设置 → 模型”文字指引。该接口已通过独立验证（含双实例隔离探针、declarer reload 与卸载清理组合测试）；真实双 root Cordis 组合与真实浏览器行为仍未验证。真实命令、独立验证结果及未覆盖范围见 [VALIDATION.md](contribution/VALIDATION.md)。

## English

Run the complete check, select **Add to models**, enter only a **Provider ID** and **display name**, then confirm. The normalized endpoint, protocol, original credential, selected model and active profile are captured from that exact check. A successful chat sample and the existing final usability verdict are required; slow timing or a missing speed measurement is not an additional failure.

Checking alone never stores the key. Confirmation stores it through the DSH credential service; ordinary provider configuration holds only a credential reference. Keys are not written to browser persistent storage, reports, save responses or logs. The registration handler authenticates the actual connection and accepts only the same owner role allowed by native settings writes.

The inspected host is DSH Desktop **0.2.2-rc.5**. Registration requires its connection admission, profile context, configuration editor, editable pi-ai entry, credentials and model directory APIs. Capability detection preserves check-only behavior on older or incomplete hosts. OpenAI Chat Completions with Bearer auth is supported. Anthropic Messages with `x-api-key` is supported only when the verified base ends in `/v1`; the host SDK appends `/v1/messages`, so the stored root omits exactly that final version segment and preserves preceding prefixes. OAuth-like keys that change the SDK auth carrier are rejected. Gemini registration is blocked because the probe's authentication cannot yet be proven equivalent to the host's `x-goog-api-key` inference carrier for arbitrary gateways. Proxy, insecure TLS or other non-equivalent authentication also blocks registration with an explanation.

IDs use the host's lowercase hyphen-separated identifier grammar without an extra plugin length cap, matching the Host schema; names are trimmed on blur and submit, and the Host sets no display-name length limit. Existing, built-in and deployment IDs are refused, never overwritten or renamed automatically. One operation adds only the actually tested model, never all discovered candidates or inferred capabilities. No selected/default model or existing session is changed.

Every probe parameter change, cancellation, rerun or profile switch invalidates an unused snapshot, even if a value is changed back. Names alone may be edited without testing again; pre-write name validation or conflict failures keep that snapshot usable for correction while old operation receipts remain idempotent. Unused snapshots expire after 15 minutes and keys are cleared by the next minute's cleanup. After submission, closing a view is not cancellation. Lost responses trigger status reconciliation of the same operation; catalog failures retry only catalog verification. A full browser reload loses in-memory recovery identity: inspect Settings → Models before testing again. Credential/config persistence is not one atomic service transaction. The implementation never automatically deletes a credential after attempting a write: public APIs cannot keep reference inspection and deletion under one shared lock. Definite failures retain their credential/config stage code and may report `credentialRetained:true`; administrators must inspect orphaned resources through the Host credential service. Automatic orphan cleanup and operation recovery across Host restarts are not implemented.

Use `npm test` for the original three suites and the new mock suites. Real installed-UI screenshots and theme/narrow-screen/selector checks remain unexecuted while browser control is unavailable; hook tests are not layout evidence. Follow the demo steps above when an authorized development host with browser control is available.

With the companion DSH change, **Open model settings** calls `settingsNavigation.openSection('models')` without occupying or replacing the Host launcher. The interface passed independent verification, including a two-instance isolation probe, declarer reload and disposal composite tests; real double-root Cordis composition and real browser behavior remain unverified. The companion change is in `dsh-host-settings-opener` on `feat-settings-open-command`, based on `dsh-v0.2.2-rc.5`, and is not merged into the installed Host. Older hosts show a **Settings → Models** text instruction instead. See [VALIDATION.md](contribution/VALIDATION.md) for actual commands, independent results and remaining evidence gates.

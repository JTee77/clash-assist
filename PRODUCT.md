# Clash伴侣 / Clash Assist — 产品说明（v0.3.10）

## 定位
**Clash伴侣**（Clash Assist）是 macOS（Apple Silicon）与 Windows 10 / 11（x64）的桌面应用，诊断代理**出口质量**——不只是「能不能打开国外网站」。

一句话：**看看你的代理会不会漏 DNS、关心的服务能不能用、实际够不够快。**

**不提供**任何节点或 VPN 服务。macOS 与 Windows 都支持 **Clash Verge / Clash Verge Rev** 与 **FlClash**。

许可证：**GPL-3.0**（GNU 通用公共许可证第 3 版；可商用，分发改版须同样开源）。

## 受众
- 已在 macOS 或 Windows 上使用 Clash Verge / Clash Verge Rev 或 FlClash 的用户
- 需要比「能开 Google」更深的检查
- 普通用户使用 GUI；进阶用户可在 Mac 与 Windows 上使用同一套 CLI

## 平台
- **macOS**：仅 Apple Silicon（arm64），未经公证（v1 不做 Intel）
- **Windows**：Windows 10 / 11 x64。安装版支持应用内一键更新，便携版不支持。支持 Clash Verge Rev 与 FlClash
- 命令行工具在 macOS 与 Windows 上提供，命令与 Mac 版一致
- Intel Mac 与移动端不在范围内
- 分发：GitHub Releases（macOS `.dmg`，Windows 安装包 `.exe` 与便携 zip）

## 架构（两层）
1. **通用出口诊断** — 测当前系统出口（系统代理 / TUN 开启时）
2. **Mihomo 适配** — 本地 `external-controller` / secret / Unix 套接字（Windows 上经命名管道连接）：节点列表、延迟、切换、深测

文案统一称：**「Mihomo / Clash Meta 兼容客户端」**。

## 明确不做
- Shadowrocket / Surge / Quantumult / 封闭商业 VPN 一键适配
- 提供或售卖节点 / 订阅
- 账号体系、云同步、可识别用户的遥测
- 对无开放 API 的客户端假装「全节点扫遍」
- 宣称「翻墙 / 突破防火墙」
- **在软件内直接切换/选用日常节点**：本软件严格定位为「只做检测（只读观察者）」，深测临时切换后必原样切回，绝不永久修改用户的代理策略组选择（避免破坏 Rule 分流 / URL-Test 自动选择，保持零副作用心智与极简卡片）
- **Claude 解锁检测**：Claude 封号受多重风控因素影响（共享 IP 池密度、IP 跳变、指纹、账号/支付等），匿名探针仅能看网页可达性，无法判断账号安全；为避免给出虚假的「可用」安全感导致用户被封号并归咎软件，坚决不测

## 近期版本更新

**当前版本：0.3.10**（产品名 Clash伴侣 / Clash Assist）

- **0.3.10**：检测卡片正面只留一句判断，详细说明放在「查看过程」。WebRTC 同时探测国内地址，规则模式下不再把泄漏判成通过。分流检查改为比较一次直连出口和一次代理出口。
- **0.3.9**：节点卡片「出口类型」详情中的提示文案移入「查看过程」，默认只展示结论。精简各项检测展开说明，去掉冗余的否定性解释。地区筛选栏按窗口宽度自动折进「更多地区」，不再固定数量。修复 Windows 任务栏图标发糊，恢复小尺寸像素对齐图标。
- **0.3.8**：Windows 也可以用命令行，命令和 Mac 上已有的一致。启动时如果上次整批延迟探测失败，不再把所有节点显示成不可用；旁边只标一条带日期的历史记录。当场测全部时，整批没测完也不再标成不可用。重新检查环境会重新获取代理出口 IP；之前没拿到时也不会再跳过。DNS 出口不再把解析器地址当成出口。节点卡片上的出口 IP 只显示地区，不再附加「不一」「双栈」；展开详情里仍可见。
- **0.3.7**：软件开着时，「使用中」会跟上 Clash Verge / FlClash 里实际选中的节点，不必再点「刷新节点」。ChatGPT 判为不通时不再附带 Cloudflare 地区后缀（不再出现「不通 · JP」）；通的时候仍显示地区，与 Gemini 一致。出口 IP 格子只写地区；出口类型单独一格，有证据时写「较像家宽」或「疑似机房」，证据不足留空，不再写「未判定」。抽样带宽改到第二行右侧。较像家宽出口分 65（大约给总分 +2），疑似机房和证据不足都是 50。机房关键词或明确的过境/批发网络都标疑似机房，并且优先于家宽。检测时可标出分站出口不一致（「不一」）和同时出现 IPv4/IPv6（「双栈」），详情里可见各站出口。目录站点改用铺满图标；Windows 任务栏图标加大了安全边距，减少被圆角裁切。
- **0.3.6**：出口 IP 证据不足时标「未判定」，不再默认标成住宅，也不再因此加住宅分；只有组织名等明确命中机房关键词时才标「疑似机房」。规则模式下，优先策略组不含目标节点、且恰好只有另一个选择器含该节点时，改切那一组；订阅下发的节点也会并入切换校验，避免误报「切换失败」。
- **0.3.5**：Windows 版支持 FlClash（与 Mac 版同一套刷新、当前节点、测节点和测完切回）。外部控制器仍需在 FlClash「设置 → 常规 → 入站」里打开。命令行工具仍只在 Mac 上提供。
- **0.3.4**：规则模式下测节点，不再切到错误的策略组。
- **0.3.3**：去掉诊断报告导出，以及把结果存成图片和文字摘要的分享。发送错误报告成功后不再误报失败；这个按钮只在需要开发者看的错误上出现。发出的报告不再附带非官方说明和仓库地址。
- **0.3.2**：可以把去掉订阅地址、密钥、IP 和本机路径的诊断报告存成 Markdown；出错时先预览再发送，失败可以重试，也不会自动发送；可以把不含节点名和 IP 的结果存成图片，并附上一段可分享的说明。
- **0.3.1**：Windows 版应用图标与安装包图标换成与 macOS 一致的圆角图块；以后某个平台没有改动时，该平台不再提示更新。
- **0.3.0**：首个 Windows 版（x64，Windows 10 / 11，目前只支持 Clash Verge Rev）。提供安装版（按当前用户安装，不需要管理员权限，支持应用内一键更新）与便携版（不提供一键更新）。Windows 上经命名管道连接 Verge（服务模式与管理员身份运行均可），连接前校验管道属主与权限；控制器密钥只在 Rust 侧使用，不交给前端。发现日志新增一行成功结论（来源与通道），并合并短时间内重复的候选失败记录；release 构建的启动日志不再打印开发服务器地址。macOS 版行为不变。
- **0.2.9**：安全修复版本，日常使用无可见变化。应用内「一键更新」加固：下载地址改为按 URL 规范解析后精确比对 `github.com/JTee77/clash-assist/releases/download/<tag>/<文件>.dmg`（拒绝 `..`、反斜杠、编码绕过等），下载地址与 SHA-256 由 Rust 侧自行查询 Release 元数据决定、不再信任前端传参，Release 未提供安装包摘要时拒绝一键更新并引导前往下载页手动更新（fail closed），校验改为进程内计算 SHA-256；打开 Release 页面不再经 shell 解析（Windows 弃用 `cmd /C start`）。WebView 启用严格内容安全策略（CSP）。控制器请求只允许回环地址（127.0.0.1 / localhost）与 Mihomo API 路径，出口探针只允许内置的探针主机，跳转不再跟到内网 / IP 地址；响应体大小上限改为边读边校验；Unix 套接字只连接当前用户或 root 拥有的 sock，不再向其他用户的 sock 发送控制器密钥。另修复非 macOS 目标的编译问题（为后续 Windows 版做准备）。
- **0.2.8**：维护版本，产品行为对使用者无可见变化。修复两处「非阻塞标志继承」类缺陷（macOS/BSD 上 accept 出的连接会继承监听 socket 的 O_NONBLOCK，Linux 无此行为）：测试夹具在 macos-14 runner 高负载下偶发把「请求字节未达」误判为读失败，导致节点测试报「TCP 不可用」（只在 CI 红，已加确定性锁定测试）；CLI `serve` 生产路径同样受影响——延迟到达的请求会被丢弃不应答（`--cli serve` 用户偶发「处理连接失败」，已加锁定测试并显式清标志恢复读超时语义）。清理英文文案表两条失效的 FlClash「即将支持」死条目。README 与现行行为对齐：打开软件默认自动识别客户端并拉取节点、机房 IP 判定如实表述为「疑似」。

- **0.2.7**：修复「当前使用中节点」在 Rust 与前端各有一套推导、并已漂移到会挑出不同节点的问题（组名恰好为 `Select` / `select` 的订阅最明显）——现在判定只在前端一处，Rust 只负责把策略组表原样搬运过去，两端共用同一份判定语料（15 条订阅形态）互相钉死；拉取节点列表不再把已解析的 JSON 重新序列化再解析、订阅缺失节点统计也不再反复全量扫描（实测单次处理 160 µs → 47 µs）；18 处提示文案与首页步骤引导中残留的旧按钮名「获取节点」统一改为现行名称。

- **0.2.6**：修复 TUN fake-ip（198.18.0.0/15）/ CGNAT（100.64.0.0/10）/ IPv4-mapped 地址被 WebRTC 泄露检测误判为「公网暴露」的问题；应用内自更新改为流式下载（不再整包驻留内存，30 秒无数据自动中止）并新增实时下载进度显示；CLI 帮助与 envelope 版本号改为随包版本动态生成（杜绝硬编码漂移）；新增 GitHub Actions CI（push/PR 自动跑前后端全量测试）；Assets.car 改为构建时自动生成、不再纳入版本库。
- **0.2.5**：打开软件自动嗅探并拉取节点；修复测非当前节点时出口 IP 未正确切换的问题；移除顶栏步骤条，优化窄窗下的按钮排布与搜索框宽度；启动时环境泄漏检查保持收起，不再默认展示历史卡片。
- **0.2.4**：新增应用内「一键更新」（直接下载替换并清除隔离属性，后续升级免 Gatekeeper 拦截弹窗与手动拖拽）；补齐 `proxy-providers` 订阅节点读取与单节点 healthcheck 延迟探测回退；新增入站认证（Authentication）与混合代理端口关闭（mixed-port=0）预检提示；抽离节点地区静态规则表与预编译正则缓存；重构主页节点筛选与检测调度 Hooks。
- **0.2.3**：正式支持 FlClash 客户端接入与外部控制器未开启引导；新增实时混合代理端口同步；CLI 支持 `--cached` 读取本地缓存；大幅增强 6 类机场节点命名地区识别。
- **0.2.2**：新增节点按地区与关键词筛选、支持仅测筛选出的节点；新增检测结果本地自动保存（重开应用自动回填上次结果）；优化 Gemini 解锁检测准确性。
- **0.2.1**：新增简体中文 / 繁體中文 / English 多语言支持（可跟随系统或手动切换）；优化不同窗口宽度下的按钮与布局自适应表现。
- **0.2.0**：正式更名为 **Clash伴侣 / Clash Assist**，更换全新应用图标与安装包界面，新增启动更新提示。

## 当前产品形态（0.1.12 基线 → 0.1.17）

### 单页 GUI（无侧栏多模式）
- **无**「首页 | 节点 | 设置 | 关于」侧栏多页；工作区是一条渐进流程：选软件 → 刷新节点 → 环境检查 / 测节点
- 节点瀑布流卡片；测过后可 **详情 + 再测** 并存
- 主题：浅色 / 深色 / 跟随系统（右上角切换）

### 检测分工（已定）
| 动作 | 实现 | 说明 |
|------|------|------|
| 测单个（含「再测」） | `runNodeDiagnostics` | **完整**深测（延迟、full 带宽、流媒体/商店/AI 等） |
| 测全部 | `runNodeDiagnostics` | **完整**深测（与测单个相同：延迟、full 带宽、流媒体/商店/AI 等） |
| 环境泄漏 | `runEnv` / `runEnvDiagnostics` | DNS / IPv6 / WebRTC / 分流 / 直连旁路；第二入口，不默认每次强跑 |

前端业务调度在 **`src/lib/runner`**（无 React）；GUI 只接线。评分读 **`CheckCard.metrics`**（不再文案反解 Mbps）。

### 轻量门槛
刷新节点后先 `runLightGate`：客户端是否连上、海外是否大致通、是否像未走代理直连。不过则口语提示，不进入节点测评。

### CLI（0.1.12 骨架；0.1.16 收口 + 最小 serve；0.1.17 面向 AI 助手补齐）
与 GUI **共用** `lib/runner` + `egress` + `score` + `mihomo`。**支持 `--client verge`**（Clash Verge / Clash Verge Rev）与 **`--client flclash`**（FlClash）。macOS 与 Windows 使用同一套命令；Windows 上 Verge 走命名管道，FlClash 走本机 `127.0.0.1:9090`。macOS 14 以下的 `check` / `env` 返回 `os_unsupported`。

```text
clash-assist --cli discover --client verge
clash-assist --cli nodes --client verge [--region 日本] [--match 关键词] [--limit N]
clash-assist --cli gate --client verge
clash-assist --cli check current|node <名>|all --client verge
clash-assist --cli check all --client verge --region HK --limit 3
clash-assist --cli check nodes "香港 01" "日本 02" --client verge
clash-assist --cli help --json        # data.spec 机器可读
clash-assist --cli install-shim       # 之后可直接 clash-assist …
clash-assist --cli env --client verge
clash-assist --cli check all --mock --no-json
clash-assist --cli serve --client verge [--port 17890]
clash-assist --cli serve --mock
```

- 一次性命令：stdout 为一行 **CliEnvelope** JSON（`ok/version/command/ranAt/data|error`）；`--no-json` 输出人类摘要。
- **`serve`**：只绑 `127.0.0.1`（默认端口 17890）；启动打印一次性 token；请求需 `Authorization: Bearer` 或 `X-Egress-Token`；路由映射到上述命令（`GET /health` + `POST /v1/…`）。隐藏窗 + WebView 调度，**请求串行**。Ctrl+C 停服。不是通用 Web API（无 CORS / WebSocket / 浏览器 GUI）。
- 退出码：`0` = ok:true（serve 正常停服亦为 0），`1` = ok:false；强制中断（第二次 Ctrl+C / 等待切回超时）为 `130`。
- 严格解析：未知命令 / 未知选项 / 多余参数 / 非法 `--client` 都是 ok:false，不静默变成 help、不回落。
- `check node` / `check all` 切回失败 → `restore_failed`，`data.restoreError` 与 GUI 红字同一句。
- Ctrl+C：`check all` 在当前节点测完后停止并切回（同 GUI「停止并切回」）。

- 进度：`check` / `env` 往 stderr 写 NDJSON（`--no-progress` 关闭）；错误带中文 `hint`；数字取整；macOS < 14 的 `check` / `env` 直接 `os_unsupported`。

错误码、三种 `check` 数据形状、`discover` 节点截断、serve 鉴权与路由等细节见 [docs/CLI.md](./docs/CLI.md)。

## 非目标回顾（仍成立）
见上文「明确不做」。深度测速可能耗流量；DNS/WebRTC 在桌面 WebView 下为启发式结论。

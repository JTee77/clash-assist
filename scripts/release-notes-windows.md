## Clash伴侣 {{VERSION}}

<!-- clash-assist:platforms macos={{MACOS_VERSION}} windows={{WINDOWS_VERSION}} -->

### 更新

- 应用保持打开时，「使用中」会跟着客户端当前节点更新。
- ChatGPT 不通时不再带地区后缀。
- 出口 IP 和出口类型拆成两格。有明确证据时标「较像家宽」或「疑似机房」，证据不足则类型留空，不再用「未判定」。
- 检测时可标出分站出口不一致（「不一」）和同时出现 IPv4/IPv6（「双栈」），详情里可见各站出口。
- 目录站点改用铺满图标；Windows 任务栏图标加大了安全边距，减少被圆角裁切。

### Windows（x64，Windows 10 / 11）

- `Clash.Assist_{{VERSION}}_x64-setup.exe`：安装版，支持一键更新。
- `Clash.Assist_{{VERSION}}_x64-portable.zip`：便携版，解压即用，不支持一键更新。

Windows 与 Mac 都支持 Clash Verge Rev 和 FlClash。

### macOS

- `Clash.Assist_{{VERSION}}_aarch64.dmg`：仅支持 Apple Silicon（M 系列芯片）。

首次安装后打开若提示「无法验证」，到 **系统设置 › 隐私与安全性** 点 **「仍要打开」**。已安装旧版的用户直接点顶部 **「一键更新」** 即可。

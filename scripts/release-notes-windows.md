## Clash伴侣 {{VERSION}}

<!-- clash-assist:platforms macos={{MACOS_VERSION}} windows={{WINDOWS_VERSION}} -->

### 更新

- Windows 也可以用命令行，命令和 Mac 上已有的一致。
- 启动时如果上次整批延迟探测失败，不再把所有节点显示成不可用；旁边只标一条带日期的历史记录。当场测全部时，整批没测完也不再标成不可用。
- 重新检查环境会重新获取代理出口 IP；之前没拿到时也不会再跳过。DNS 出口不再把解析器地址当成出口。
- 节点卡片上的出口 IP 只显示地区，不再附加「不一」「双栈」；展开详情里仍可见。

### Windows（x64，Windows 10 / 11）

- `Clash.Assist_{{VERSION}}_x64-setup.exe`：安装版，支持一键更新。
- `Clash.Assist_{{VERSION}}_x64-portable.zip`：便携版，解压即用，不支持一键更新。

Windows 与 Mac 都支持 Clash Verge Rev 和 FlClash。

### macOS

- `Clash.Assist_{{VERSION}}_aarch64.dmg`：仅支持 Apple Silicon（M 系列芯片）。

首次安装后打开若提示「无法验证」，到 **系统设置 › 隐私与安全性** 点 **「仍要打开」**。已安装旧版的用户直接点顶部 **「一键更新」** 即可。

# iOS 与 Android 客户端

KeepMemo 客户端使用 Tauri 2，共用 Web 前端和自部署服务。移动端登录页会保存用户填写的 KeepMemo 服务地址，之后所有 tRPC、文件上传和附件请求都发往该地址。

## Android

需要 Android SDK、NDK、Rust Android target 和 Java 17。构建前设置 SDK 路径：

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export NDK_HOME="$ANDROID_HOME/ndk/28.2.13676358"
cd app
bun run tauri:android:build
```

仓库脚本固定构建 `aarch64`，避免在没有安装 32 位 Rust target 的环境中触发无关失败。

输出 APK 或 AAB 会放在 `app/src-tauri/gen/android/app/build/outputs/` 下。应用标识是 `com.keepmemo.app`，快捷方式和语音小组件使用 `keepmemo://shortcut/...`。

截至 2026 年 12 月 22 日，Android release 包已经构建完成：

- APK：`app-universal-release.apk`
- AAB：`app-universal-release.aab`
- 应用标识：`com.keepmemo.app`
- APK SHA-256：`37f38ae00e79fb5fb1bb34cea3cc8a384d5c18e12d682e2a68fd1ccbaa13a9e6`
- AAB SHA-256：`6c5800e5fdb7fb53b0671112ef1e72475bed29e9413c02162b41d3267649fbf5`
- GitHub Release：[`v0.1.0 Android Preview`](https://github.com/geekhuashan/keepmemo/releases/tag/v0.1.0)
- 直接下载 APK：[`keepmemo-v0.1.0-android.apk`](https://github.com/geekhuashan/keepmemo/releases/download/v0.1.0/keepmemo-v0.1.0-android.apk)

构建结果已经验证，Android 真机安装、登录、录音、音频上传、转录刷新和跨端同步仍待验收。

## iOS

需要 Xcode、CocoaPods、Rust iOS target 和可用的 Apple signing 环境。首次生成 Xcode 工程：

```bash
cd app
bunx tauri ios init --ci --skip-targets-install
bun run tauri:ios:build
```

设备版本构建需要 Apple signing 环境。模拟器 Debug 构建可以运行 `bun run tauri:ios:simulator`。当前工程最低支持 iOS 15.0，应用标识是 `com.keepmemo.app`。工程声明了麦克风权限、局域网连接说明，并兼容用户自行部署的 HTTP 服务地址。

截至 2026 年 12 月 22 日，iOS Simulator Debug 应用已经生成并安装启动。iOS 真机包还需要 Apple Development Team 和签名配置，当前未完成真机安装验收。

## 共同验收流程

1. 启动自部署 KeepMemo 服务
2. 在客户端登录页填写服务地址，例如 `http://192.168.1.20:1111`
3. 完成登录并创建一条文字笔记
4. 录制一段语音，确认音频附件上传成功
5. 配置语音模型后确认转录状态从 `processing` 变为 `completed` 或 `failed`
6. 打开 Agent 页面，测试搜索、读取和确认后追加笔记

没有连接真机时，构建成功只代表包能编译，不能代替麦克风、局域网访问和上传流程的真机验收。

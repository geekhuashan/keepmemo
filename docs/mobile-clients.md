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

截至 2026 年 12 月 23 日（北京时间），Android release 包已按当前 `main` 提交 `e07fc33f8184dbe0f644276c7ac12fcd5ff22382` 重新构建：

- APK：`app-universal-release.apk`
- AAB：`app-universal-release.aab`
- 应用标识：`com.keepmemo.app`
- APK SHA-256：`7334769d5d493aaa82416cb0ca0a539b103ee6dec56da1bdc1008c623964a115`
- AAB SHA-256：`64b2640e72cbab8bf1d83a20f8b38154f2d27733eee4471dae5cbeb4aebe9eff`
- GitHub Release：[`v0.1.1 Android Preview`](https://github.com/geekhuashan/keepmemo/releases/tag/v0.1.1)
- 直接下载 APK：[`keepmemo-v0.1.1-android.apk`](https://github.com/geekhuashan/keepmemo/releases/download/v0.1.1/keepmemo-v0.1.1-android.apk)

本次构建使用 Java 17、Android SDK 和 NDK 28.2，生成了 arm64 APK 与 AAB。当前没有连接 Android 设备，Android 真机安装、登录、录音、音频上传、转录刷新和跨端同步仍待验收。

## iOS

需要 Xcode、CocoaPods、Rust iOS target 和可用的 Apple signing 环境。首次生成 Xcode 工程：

```bash
cd app
bunx tauri ios init --ci --skip-targets-install
bun run tauri:ios:build
```

设备版本构建需要 Apple signing 环境。模拟器 Debug 构建可以运行 `bun run tauri:ios:simulator`。当前工程最低支持 iOS 15.0，应用标识是 `com.keepmemo.app`。工程声明了麦克风权限、局域网连接说明，并兼容用户自行部署的 HTTP 服务地址。

截至 2026 年 12 月 22 日，iOS 工程已经补齐 UIKit Scene 生命周期配置，兼容当前 Xcode 27.3 和 iOS 27.3 SDK。Xcode 底层构建成功，生成的 Debug `.app` 已安装并启动于 iPhone 17 Simulator 和 iPad Air 11-inch (M2) Simulator。两台模拟器都能显示登录页，移动端表单可见，未出现启动崩溃或白屏。

当前 `bun run tauri:ios:simulator` 仍会在 Tauri 的归档整理阶段返回 `Directory not empty (os error 66)`。这个错误发生在 Xcode 已经报告 `BUILD SUCCEEDED` 之后，DerivedData 中的 `.app` 仍然可以安装和运行。iOS 真机包还需要 Apple Development Team 和签名配置，已连接的 iPhone 17 真机目前没有安装 KeepMemo，因此真机启动、麦克风权限、局域网访问和上传流程尚未验收。

## 共同验收流程

1. 启动自部署 KeepMemo 服务
2. 在客户端登录页填写服务地址，例如 `http://192.168.1.20:1111`
3. 完成登录并创建一条文字笔记
4. 录制一段语音，确认音频附件上传成功
5. 配置语音模型后确认转录状态从 `processing` 变为 `completed` 或 `failed`
6. 打开 Agent 页面，测试搜索、读取和确认后追加笔记

没有连接真机时，构建成功只代表包能编译，不能代替麦克风、局域网访问和上传流程的真机验收。

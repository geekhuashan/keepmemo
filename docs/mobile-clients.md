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

### 1.8.10 预览包

`com.keepmemo.app` 的版本号为 `1008010`。本次使用 Java 17 和 NDK 28.2 构建 arm64-v8a 的 release 变体，APK 和 AAB 都使用本地 Android Debug 自签名证书。APK 适合在签名一致的旧预览版上覆盖安装，AAB 用于构建交付。

| 文件 | SHA-256 |
| --- | --- |
| `app-universal-release.apk` | `f86929a14b4ff032996edcecfc07ee348680e09d5c3bb331fad5890f65ff52f1` |
| `app-universal-release.aab` | `f53b3cf2220519f365ad4bf0d3303de386eb06dc53e38da5543a99d035a58eac` |

Android 15（API 35）模拟器已验证从 1.8.9 覆盖安装、填写服务地址并登录、查看桌面端写入的记录、手机速记和桌面回读。Agent 助手支持发送所选来源、接收测试客户端的 MCP 回复、确认另存为待办并返回首页。平板布局使用同一模拟器的 948 dp 宽度验收。

### 旧版下载

[Android Preview v0.1.1](https://github.com/geekhuashan/keepmemo/releases/tag/v0.1.1) 对应历史构建 [1.8.9](https://github.com/geekhuashan/keepmemo/commit/e07fc33f8184dbe0f644276c7ac12fcd5ff22382)。[旧版 APK](https://github.com/geekhuashan/keepmemo/releases/download/v0.1.1/keepmemo-v0.1.1-android.apk) 的 SHA-256 为 `7334769d5d493aaa82416cb0ca0a539b103ee6dec56da1bdc1008c623964a115`，AAB 的 SHA-256 为 `64b2640e72cbab8bf1d83a20f8b38154f2d27733eee4471dae5cbeb4aebe9eff`。

## iOS

需要 Xcode、CocoaPods、Rust iOS target 和可用的 Apple signing 环境。首次生成 Xcode 工程：

```bash
cd app
bunx tauri ios init --ci --skip-targets-install
bun run tauri:ios:build
```

设备版本构建需要 Apple signing 环境。模拟器 Debug 构建可以运行 `bun run tauri:ios:simulator`。当前工程最低支持 iOS 15.0，应用标识是 `com.keepmemo.app`。工程声明了麦克风权限、局域网连接说明，并兼容用户自行部署的 HTTP 服务地址。

1.8.10 已通过 Xcode 27.3 的 arm64 模拟器构建。测试使用 iOS 27.3 的 iPhone 17 和 iPad Air 11-inch (M2)，覆盖登录、横竖屏、速记、Agent 收发与引用、从桌面读回保存结果。构建产物位于 `app/src-tauri/gen/apple/build/arm64-sim/KeepMemo.app`。

如果 Tauri 归档阶段报告 `Directory not empty`，先核对并移走旧版模拟器归档再重试。安装前检查生成的应用标识与版本。本次验收使用模拟器，iPhone、iPad 的设备包需要对应开发团队和签名描述文件。

## 多端验收

1. 启动自部署服务，确保设备可连接。在客户端填写服务地址，例如 `http://192.168.1.20:1111`。粘贴中文输入法产生的全角标点后，离开地址框时会自动转换。
2. 用同一测试账号登录。网页写一条记录，在手机查看原文，再从手机新建记录并刷新网页确认。草稿和待同步记录按服务与账号保存。恢复未标明归属的旧版草稿前需核对当前账号。
3. 断网后新增文字记录，恢复网络后确认服务端仅出现一份。已经上传的数据和本地排队中的新记录应各自保留。
4. 通过「Agent 助手」选取来源并发送「提取待办」。用已连接的测试客户端领取、读取指定来源并回传草稿。在收件箱确认后，核对新增待办、标签和原文引用。详见[连接和审阅指南](./agent-actions.md)。
5. 在真机上复验麦克风授权、录音与上传。启用语音模型后，检查转录状态从 `processing` 转为 `completed` 或 `failed`。

Android、iPhone 和 iPad 的实体设备安装、真实局域网、麦克风和语音转录仍待实机验收。

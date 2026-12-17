# Android 与 iOS 构建说明

> 前端源码在 `web/`，构建产物输出到 `server/public/`（Web/PWA 与 Capacitor 共用同一份前端）。
> Capacitor 配置在 `web/capacitor.config.json`：`appId=com.couplespace.app`、`appName=双人窝`、`webDir=../server/public`。

## 一、前端与 API 地址

- Web 版本（同源部署）：不设置 `VITE_API_BASE` 直接构建，前端使用同源 `/api` 与 `/ws`。
- 原生 App：页面运行在 Capacitor WebView（`http://localhost`），前端会使用内置兜底地址 `http://192.168.3.6:8088`；也可以在构建时通过 `VITE_API_BASE` 指定：
  ```bash
  cd web
  VITE_API_BASE=http://192.168.3.6:8088 npm run build   # 局域网 NAS 地址
  # 或正式 HTTPS 域名：VITE_API_BASE=https://couple.example.com npm run build
  npx cap sync
  ```
- 注意：重新执行 `npx cap sync` 会把当前 `server/public` 的产物复制到 `android/` 与 `ios/`。如果要更新 App 内的前端，先按上面的方式重新构建前端，再 `npx cap sync`，再重新打包。

## 二、Android

### 2.1 环境要求

- JDK 21（Capacitor 8 的 Android 库要求 Java 21；本机已安装到 `/opt/jdk21`）
- Android SDK（本机 `/opt/android-sdk`，platform `android-36`、build-tools `36.0.0`）
- Gradle 8.14.3（wrapper 已改为腾讯云镜像 `https://mirrors.cloud.tencent.com/gradle/gradle-8.14.3-all.zip`）
- 路径包含中文时需设置 UTF-8 locale（`LANG=C.UTF-8 LC_ALL=C.UTF-8`），否则 Gradle wrapper 可能找不到自身 jar

### 2.2 构建命令

```bash
cd web
npm install
npx cap sync android
cd android
LANG=C.UTF-8 LC_ALL=C.UTF-8 \
JAVA_HOME=/opt/jdk21 PATH=/opt/jdk21/bin:$PATH \
ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk \
./gradlew assembleDebug --no-daemon
```

产物：`web/android/app/build/outputs/apk/debug/app-debug.apk`

本周期已构建并放到：`dist/双人窝-Android-debug.apk`
- 包名：`com.couplespace.app`，应用名：双人窝，versionName 1.0
- 大小约 4.2 MB，Debug 签名（可直接安装）
- sha256：`c3fd3bec33d8652586149a19a888bf68b66008a791fa781dc7caf08a3bd6ea00`

### 2.3 安装到手机

- 把 APK 传到手机（数据线 / 文件管理器 / 局域网下载），点击安装并允许「安装未知来源应用」。
- 或使用 adb：`adb install -r dist/双人窝-Android-debug.apk`（本机 adb 当前没有在线真机）。

### 2.4 已做的原生配置

- `AndroidManifest.xml`：`android:usesCleartextTraffic="true"`（允许访问 `http://192.168.3.6:8088`）；`INTERNET` 与 `RECORD_AUDIO` 权限。
- 语音消息：浏览器端已验证；Android WebView 的麦克风运行时授权需在真机上确认（首次录音会弹出权限请求）。
- App 默认访问局域网地址 `http://192.168.3.6:8088`。如果在外网使用，需要用公网 HTTPS 地址重新构建（见第一节），并确保手机能访问该地址。

### 2.5 正式签名（可选）

Debug 包适合自用安装；如需长期升级/分享，可生成 release keystore：

```bash
keytool -genkey -v -keystore couple-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias couple
```

然后在 `web/android/app/build.gradle` 配置 `signingConfigs.release`，用 `./gradlew assembleRelease` 构建正式包。

## 三、iOS

### 3.1 工程位置

- `web/ios/App/`（Capacitor 8，使用 Swift Package Manager 管理依赖，无 CocoaPods Podfile）
- 已同步前端资产到 `web/ios/App/App/public/`
- 已配置 `Info.plist`：ATS 允许明文 HTTP（`NSAllowsArbitraryLoads`）、麦克风权限描述（`NSMicrophoneUsageDescription`）、本地网络权限描述（`NSLocalNetworkUsageDescription`）

### 3.2 在 macOS 上构建

1. 把项目复制到 Mac（至少需要 `web/ios/` 目录；如果之后要同步新前端，需要完整的 `web/` 与 `server/public/`）。
2. 安装 Xcode 15+（从 App Store 安装）。
3. 在 Mac 上同步最新前端（如需要）：
   ```bash
   cd web
   npm install
   VITE_API_BASE=http://192.168.3.6:8088 npm run build   # 或 HTTPS 域名
   npx cap sync ios
   ```
4. 打开工程：
   ```bash
   npx cap open ios
   # 或直接用 Xcode 打开 web/ios/App/App.xcodeproj
   ```
5. 在 Xcode 中选择 `App` target → Signing & Capabilities：
   - 设置 Team（登录 Apple ID 后选择 Personal Team）；
   - 修改 Bundle Identifier 为唯一值（例如 `com.yourname.couplespace`，避免与他人冲突）；
   - 连接 iPhone，选择真机运行（⌘R）。
6. 自用签名说明：
   - 免费 Apple ID 的 Personal Team 签名有效期为 7 天，到期后需在 Xcode 中重新运行安装；
   - 长期使用可使用 TestFlight（需要 Apple Developer Program，99 美元/年）或付费开发者账号直接安装。
7. 首次在 iPhone 上打开时，会提示「本地网络」和「麦克风」权限，请允许；访问局域网 NAS 需要手机与 NAS 在同一网络，或使用公网 HTTPS 地址。

### 3.3 注意

- 当前工程使用 HTTP 明文地址（局域网）。如果使用公网 HTTPS 域名，可移除 ATS 的 `NSAllowsArbitraryLoads` 并改用 HTTPS。
- 本周期在 Linux 环境中无法编译/签名 iOS 包，因此未产出 `.ipa`；iOS 工程文件已生成并配置好权限与 ATS，按上述步骤即可在 Mac 上构建。
- iOS 后台音频与推送需要额外的原生配置（`UIBackgroundModes: audio`、APNs 证书/描述文件），属于后续增强项。

## 四、常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Gradle 报 `invalid source release: 21` | 使用了 Java 17 | 设置 `JAVA_HOME=/opt/jdk21` |
| Gradle 报找不到 `gradle-wrapper.jar`（路径乱码） | 项目路径含中文且 locale 非 UTF-8 | `LANG=C.UTF-8 LC_ALL=C.UTF-8` |
| Gradle 下载超时 | services.gradle.org 不可达 | 使用腾讯云镜像（已配置）或配置代理 |
| App 打开后一直「重连中」 | API 地址不可达（手机不在局域网/地址错误） | 确认手机能访问 `http://192.168.3.6:8088`；外网使用需用公网地址重新构建 |
| App 内图片/媒体不加载 | 明文 HTTP 被拦截 | 已加 `usesCleartextTraffic="true"`；若改用 HTTPS 需重新构建 |
| 跟随端音乐不播放 | 自动播放策略 | 点击画面上的「点一下继续播放」 |

# Android 与 iOS 构建说明

> 前端源码在 `web/`，构建产物输出到 `server/public/`（Web/PWA 与 Capacitor 共用同一份前端）。
> Capacitor 配置在 `web/capacitor.config.json`：`appId=com.couplespace.app`、`appName=双人窝`、`webDir=../server/public`。

## 一、前端与 API 地址

- Web 版本（同源部署）：不设置 `VITE_API_BASE` 直接构建，前端使用同源 `/api` 与 `/ws`。
- 原生 App：页面运行在 Capacitor WebView（`http://localhost`），默认服务器地址为 `https://couple.ppcat.online`（作者实例）；**登录页「服务器地址」可改成任意自部署地址**（保存到 `localStorage.couple_api_base`，Web 端不显示该字段）；构建时也可用 `VITE_API_BASE` 覆盖默认值：
  ```bash
  cd web
  VITE_API_BASE=https://你的域名 npm run build          # 或 http://192.168.3.6:8088（局域网）
  npx cap sync
  ```
- 登录页页脚的开源「源代码」链接默认指向 `https://github.com/zmm863-commits/couple-space`，自部署/再分发时用 `VITE_SOURCE_URL=你的对应源码地址 npm run build` 覆盖（AGPL-3.0-only 第 13 条）；「许可证」链接固定指向 `/LICENSE`。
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

已构建并放到：`dist/双人窝-Android-debug.apk`
- 包名：`com.couplespace.app`，应用名：双人窝，versionName 1.0
- 大小约 9.5 MB（2026-12-18 起含 `@capacitor/camera` 原生相机插件），Debug 签名（可直接安装）
- sha256：`e13e41e2b4d104ed3629551ee4302d26a123bac1d526e9a50ac2078729d9eba5`
- 2026-12-18 版本包含：拍照分享/共享相册、聊天拍照、「回忆」页（相册/纪念日/一起做的事/日记）；前端资产为 `index-wG7hb3qe.js`

### 2.3 安装到手机

- 把 APK 传到手机（数据线 / 文件管理器 / 局域网下载），点击安装并允许「安装未知来源应用」。
- 或使用 adb：`adb install -r dist/双人窝-Android-debug.apk`（本机 adb 当前没有在线真机）。

### 2.4 已做的原生配置

- `AndroidManifest.xml`：`android:usesCleartextTraffic="true"`（允许访问 `http://192.168.3.6:8088`）；`INTERNET` 与 `RECORD_AUDIO` 权限。
- 相机：`web/package.json` 已加入 `@capacitor/camera`（8.2.8）；`npx cap sync android` 会把插件注册进 Android 工程（`android/capacitor.settings.gradle`、`app/capacitor.build.gradle`），APK 内已包含 `com.capacitorjs.plugins.camera`；插件的系统相机/选图 Intent 通过 `<queries>` 声明，不需要 `CAMERA` 权限（不调用 saveToGallery）。
- 拍照流程：原生端「拍照」按钮调用系统相机（`CameraSource.Camera` / `Photos` / `Prompt`），Web 端使用 `<input type="file" accept="image/*" capture="environment">` 降级；Web 端已验证（浏览器模拟文件选择），**原生端系统相机与权限弹窗需在真机上确认**。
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
- 已配置 `Info.plist`：ATS 允许明文 HTTP（`NSAllowsArbitraryLoads`）、相机（`NSCameraUsageDescription`）、照片库（`NSPhotoLibraryUsageDescription`、`NSPhotoLibraryAddUsageDescription`）、麦克风（`NSMicrophoneUsageDescription`）、本地网络（`NSLocalNetworkUsageDescription`）用途描述
- 相机插件已通过 `npx cap sync ios` 写入 `ios/App/CapApp-SPM/Package.swift`（`CapacitorCamera` 依赖），wasm/SPM 会在 Xcode 中自动解析；首次打开工程需等待包依赖解析完成

### 3.2 在 macOS 上构建

1. 把项目复制到 Mac（至少需要 `web/ios/` 目录；如果之后要同步新前端，需要完整的 `web/` 与 `server/public/`）。
2. 安装 Xcode 15+（从 App Store 安装）。
3. 在 Mac 上同步最新前端（如需要）：
   ```bash
   cd web
   npm install
   VITE_API_BASE=https://你的域名 npm run build   # 可选；App 登录页也可改服务器地址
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
| Android 点「拍照」没反应/闪退 | 旧 APK 未包含相机插件，或系统相机不可用 | 安装最新 APK（9.5 MB，含 `@capacitor/camera`）；确认手机系统相机可正常打开；首次使用允许相机权限 |
| iOS 拍照崩溃/提示无权限 | `Info.plist` 缺少相机/照片库用途描述或同步了旧工程 | 确认 `Info.plist` 包含 3 条相机/照片权限描述；用 Xcode 重新构建安装 |
| Web 点「拍照」弹出文件选择 | HTTP 非安全上下文不能用 `getUserMedia`；桌面浏览器忽略 `capture` | 正常降级行为；手机浏览器会调起系统相机；原生 App 用原生相机；启用 HTTPS 后可做应用内取景 |

## Phase 3（2026-12-18）更新

### Android

- 新 APK：`dist/双人窝-Android-debug.apk`，9.5 MB（9,906,829 字节），Debug 签名；包名 `com.couplespace.app`、应用名「双人窝」、versionName 1.0。
- sha256：`71ee51a2d221f37aec1b5d1b8f398c8ba995c2f950465eeb911796a7618ea56e`。
- 本轮变更：`AndroidManifest.xml` 新增 `CAMERA` 权限（WebView 视频通话的 getUserMedia 需要；`INTERNET`、`RECORD_AUDIO` 原有）；`npx cap sync` 同步最新前端（`index-BvrdO3De.js`、`sw.js`）；`assembleDebug` 成功。
- 构建命令同前（JDK 21、`LANG=C.UTF-8 LC_ALL=C.UTF-8`、Android SDK 36、Gradle 镜像）；改完前端记住顺序：`cd web && npm run build && npx cap sync` → `cd android && ./gradlew assembleDebug --no-daemon` → 复制 `app/build/outputs/apk/debug/app-debug.apk` 到 `dist/双人窝-Android-debug.apk` → 更新本文件的 sha256/大小。
- 原生能力说明：
  - 原生相机/相册仍走 `@capacitor/camera`（优先）；HTML5 应用内实时相机仅在 Web 安全上下文（HTTPS 域名）下启用——原生 App 内仍用 Capacitor Camera。
  - App 内视频通话：WebView 通过 `getUserMedia` 需要 CAMERA/RECORD_AUDIO 权限；**未在真机验证**，首次使用请允许相机与麦克风权限。
  - 系统通知：WebView 不支持 Web Push（`PushManager` 不可用）；系统通知请用 HTTPS 浏览器访问 `https://couple.ppcat.online`（可添加到主屏）。App 内推送需另接 FCM（未做）。
  - 当前 APK（v1.0.0）默认 API 地址为 `https://couple.ppcat.online`；自部署用户可在登录页「服务器地址」改成自己的实例地址，或在构建时用 `VITE_API_BASE` 覆盖（应用内相机/通话可用；系统通知在 WebView 中仍不可用）。
- **真机验证仍未完成**：本环境 `adb devices` 中 `100.66.1.2:5555` 为 offline，`adb connect` 失败。需要在真机上确认：系统相机/相册权限弹窗与返回图片、应用内视频通话（CAMERA 权限）、界面显示正常。

### iOS

- `npx cap sync ios` 已执行：同步最新前端资产并保持 `CapacitorCamera` 依赖（`ios/App/CapApp-SPM/Package.swift`）；`Info.plist` 已含相机、照片库、麦克风、本地网络用途描述（本轮无新增）。
- 仍需在 macOS + Xcode 中打开 `web/ios/App`，配置 Team/Bundle ID 后构建签名；当前 Linux 环境无法完成（远程 Mac 需人工操作）。
- 系统通知：iOS Safari 需先将 `https://couple.ppcat.online`「添加到主屏幕」，在 PWA 中允许通知（iOS 16.4+）；未验证真机投递。
- 应用内相机（HTTPS Web）在 iOS Safari 需要相机权限；原生 App 内使用 Capacitor Camera。
- iOS 上的 WebRTC 视频通话需要相机/麦克风权限（Info.plist 已有用途描述），未在真机验证。

### 故障排查补充

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| App 内视频通话打不开摄像头/麦克风 | 缺少运行时权限或 WebView 未授权 | 在系统设置中允许「双人窝」的相机与麦克风权限；仍不行则先用 HTTPS 浏览器通话；等待真机验证结果 |
| App 内点 🔔 提示不支持 | Android WebView 不支持 PushManager | 用 HTTPS 浏览器访问并开启通知；App 原生推送未做 |
| App 无法登录/加载 | 登录页「服务器地址」填错（默认是作者实例 `https://couple.ppcat.online`） | 在登录页「服务器地址」改成你的实例地址；或构建时用 `VITE_API_BASE` 指定 |
| APK 包体积变化 | 新增前端资源/权限/插件 | 本轮 9.5 MB（Debug）；sha256 见上 |

## Phase 5（2026-12-18）更新：手机客户端视觉升级

### Android

- 新 APK：`dist/双人窝-Android-debug.apk`，9.5 MB（9,907,045 字节），Debug 签名；包名 `com.couplespace.app`、应用名「双人窝」、versionName 1.0。
- sha256：`702cc9d5b4829392530142c63984e5af7a4447001b0b3a26ce5ae2586f67160d`。
- 本轮变更：前端移动端视觉升级（`index-C9l5VWkG.js`、`index-xZXJENvT.css`）、PWA 图标 `icon-180.png`/`icon-192.png`/`icon-512.png`、新版 `manifest.webmanifest`、`index.html` 元信息；`npx cap sync` 同步到 Android/iOS 后 `assembleDebug` 成功（1m53s）。
- 原生权限/插件无新增（`CAMERA`、`RECORD_AUDIO`、`INTERNET` 沿用；`@capacitor/camera` 插件沿用）。
- 构建/更新流程不变：`cd web && npm run build && npx cap sync` → `cd android && ./gradlew assembleDebug --no-daemon`（JDK 21、`LANG=C.UTF-8 LC_ALL=C.UTF-8`、Android SDK 36）→ 复制 APK 到 `dist/` → 更新 sha256/大小。
- 注意：APK 内 WebView 的移动端页面使用本地 `http://localhost`（安全上下文），布局/样式与 HTTPS 浏览器一致；真机上的系统状态栏安全区、字体粗细、emoji（💗/🌱 等）渲染仍需真机确认（本环境 adb 设备 offline，无法安装验证）。

### iOS

- `npx cap sync ios` 已同步最新前端资产、PNG 图标与 manifest；`Info.plist` 权限无新增（相机/照片库/麦克风/本地网络描述沿用）。
- 在 Mac 上打开 `web/ios/App`，配置 Team/Bundle ID 后构建签名；未真机验证（环境限制同前）。
- PWA 主屏图标：iOS 使用 `apple-touch-icon`（180 PNG），Safari「添加到主屏幕」后生效；已添加的旧图标需删除后重新添加。
- 真机视觉确认项：iOS 状态栏/灵动岛安全区、底部 Home Indicator 与悬浮 Dock 的间距、`100dvh` 下聊天输入栏与键盘、相机/通话全屏页；如需微调在 `styles.css` 的 `@media (max-width: 720px)` 内修改后重新构建同步。

### 故障排查补充

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 安装新 APK 后仍是旧界面 | 旧 APK 未覆盖或 WebView 缓存 | 卸载重装/覆盖安装新 APK（核对 sha256）；重启应用 |
| 手机主屏图标没变 | 系统缓存了旧图标 | 删除主屏图标后重新「添加到主屏幕」/重新安装 APK |
| 手机端通话/相机不可用 | App WebView 或 HTTP 地址非安全上下文 | 原生 App 内相机用 Capacitor Camera；视频通话在 HTTPS 浏览器使用；App 内通话权限待真机确认 |
| 通知在 App 内不可用 | WebView 不支持 Web Push | 使用 HTTPS 浏览器访问 `https://couple.ppcat.online` 并允许通知 |

## Phase 6（2026-12-18）更新：奶油蜜桃主题 + 拍立得相册

- 新 APK：`dist/双人窝-Android-debug.apk`，9.5 MB（9,907,045 字节），Debug 签名；sha256 `96f61c1476932f29d665dba69225e4f2b1876aa88bb0bb106ce6f8ea530f01e2`。
- 内含最新前端：`index-DCcgJdh5.js`（366,136 字节）、`index-ClWCxcQT.css`（86,033 字节）、新版 manifest/图标；默认主题「奶油蜜桃」，拍立得相册、封面 hero、双人头像、今日情话、粒子。
- 本轮无新原生权限/插件；`npx cap sync` 已同步 Android/iOS；`assembleDebug --no-daemon` 成功（8s，27 tasks executed）。
- 真机确认项（同前）：WebView 的 `theme-color` 状态栏、浅色主题下中文衬线（Songti/Noto Serif）是否回退、emoji 渲染、安全区与键盘（聊天输入栏）、`prefers-reduced-motion` 是否隐藏花瓣；如衬线回退成黑体属系统缺字体，不影响布局。
- 主题切换/拍立得偏好存在 WebView 的 localStorage：清除应用数据会回到默认「奶油蜜桃 + 拍立得」。
- iOS：`cap sync ios` 已同步；需 Mac + Xcode 签名构建；亮色主题下 `apple-mobile-web-app-status-bar-style` 沿用 `black-translucent`（状态栏文字为浅色）；如真机在亮色主题下看不清状态栏，后续可改为按主题切 `default`（需真机验证后决定）。

## 开源许可与分发合规（2026-12-18，周期 008）

- 项目为 **AGPL-3.0-only**。APK 对外分发时必须同时提供 LICENSE 与对应源代码获取方式（链接或源码包），不能只发 APK；修改后通过网络提供服务的场合需遵守第 13 条。构建/发布 Release 时打 tag 并附许可与源码链接。
- 下次构建前请确认 `web/public/LICENSE` 存在（已加入仓库）→ `npx cap sync` 会带入 APK 的 `assets/public/LICENSE`；当前仓库里该文件已放置，但尚未重新构建 APK（按约定打包前先确认）。
- 本轮未重建 APK/未同步原生工程（仅加许可与文档）；既有 `dist/双人窝-Android-debug.apk` 仍为上一轮产物，不应对外发布（未含补充许可声明）。重建完整包时勿出精简包。
- 第三方依赖：直接依赖 MIT，除 web-push（MPL-2.0，未修改，保留其许可）；本项目无打包第三方字体/图片/代码。

## 周期 009（2026-12-18）：观影不卡顿 / 简单部署（与本轮 APK 状态）

- Web 已上线：双端缓冲协同（player:buffer）、追帧优化、码率显示提示、新资产 `index-BUYqgHWc.js`/`index-DbEiIp_R.css`、`server/public/LICENSE`（`/LICENSE`）。
- **APK 未重建**（按约定打包前先确认）：`dist/双人窝-Android-debug.apk` 仍为上一轮产物（无缓冲协同/追帧/码率提示）；重建时会随 `npx cap sync` 带入新前端与 `assets/public/LICENSE`。确认后执行完整构建（勿出精简包）。
- 新部署文件：`Dockerfile`（node:22-alpine + npm ci --omit=dev + server/public + LICENSE，镜像内含 `LICENSE`/`server/public/LICENSE`）、`.dockerignore`、`docker-compose.simple.yml`、`scripts/simple-deploy.sh`；均带 AGPL-3.0-only SPDX；与 APK 构建无关。
- 后端新增 WS 消息 `player:buffer` 与 `/api/media` 的 `sizeBytes/bitrate` 字段；旧 APK 可继续用（忽略新字段；没有缓冲协同/码率提示，不报错）。

## 周期 010（2026-12-18）：甜窝同款（LoveStudio）

- 纯 Web 新增（`web/src/components/LoveStudio.jsx`、Memories 入口、styles）；已 `npm run build` 上线 Web（`index-DzUUoM5k.js`）；后端无改动；**APK 未重建**（打包前按约定先确认）。
- 重建时：`npx cap sync` 带入新前端与 `assets/public/LICENSE`；Canvas 模板中中文衬线字体在 iOS/Android WebView 可能回退为系统字体（不影响布局）；emoji 贴纸用系统彩色 emoji；`crossOrigin="anonymous"` 加载 `/uploads?...token=`（Capacitor 指向 LAN/HTTPS API 跨域时依赖服务端 `Access-Control-Allow-Origin: *`，当前已设置）。
- 旧 APK 仍可用（无同款工坊与上轮缓冲协同）；建议与周期 009 的 APK 重建一起做，避免多次出包；禁止精简包。

## 周期 011（2026-12-18）：哄哄急救站（台阶卡）

- 新增 `server/soothe.mjs`（服务端，随 app 容器重启生效并自动建表）+ `web/src/components/Soothe.jsx` + App/Chat 接入 + 样式；Web 构建已上线（`index-DjidOH2y.js` / `index-DE6gBX3N.css`）；**APK 未重建**（打包前按约定确认，旧 APK 无此 UI）。
- 重建时 `npx cap sync` 带入新前端；无需新权限/新插件（WS、离线推送已存在）；输入框在软键盘弹出时的滚动位置需真机确认。

## 周期 012（2026-12-18）：更名「双人小窝」

- 已改：`web/capacitor.config.json` appName、`web/android/app/src/main/res/values/strings.xml`（app_name/title_activity_main）、`web/ios/App/App/Info.plist`（CFBundleDisplayName + 本地网络说明）、已同步的 `capacitor.config.json` 副本；iOS/Android 工程下次构建显示新名称。
- **APK 未重建**：`dist/双人窝-Android-debug.apk` 是旧包（旧名 + 无周期 010/011 新功能）；重建完整包后输出 `dist/双人小窝-Android-debug.apk`（按约定打包前先确认；不要只改文件名冒充新包；禁止精简包）。重建命令见上文，构建后更新 README 大小/sha256 与 SKILL.md。
- iOS 未在 Xcode 构建；如需显示新名需重新构建（`npx cap sync ios` 已带新配置）。

## 周期 013（2026-12-19）：完整 APK 已重建并真机验收

- **当前 APK**：`dist/双人小窝-Android-debug.apk`，**9,907,116 字节**，sha256 `fc05de37409ca81f0203149df915d95625fdb8be45a3edc7b5a7f43a6578ce9e`；Debug 签名；包名 `com.couplespace.app`、应用名「双人小窝」（aapt2 badging 已验证）、versionCode 1 / versionName 1.0；内嵌 `assets/public/LICENSE`（34,523 B，AGPL-3.0-only）、`index.html`（新 title）、`manifest.webmanifest`、`sw.js`、`assets/public/assets/index-DRVHKUHW.js`（415,563 B）、`index-DE6gBX3N.css`（109,629 B）。旧 `dist/双人窝-Android-debug.apk` 已删除（勿保留旧名旧包）。
- **构建环境要点**：默认 `java` 是 17 → `@capacitor/camera` 的 Java toolchain 21 找不到导致 BUILD FAILED；改用：
  ```bash
  cd web && npm run build && npx cap sync android
  export JAVA_HOME=/opt/jdk21 ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk LANG=C.UTF-8 LC_ALL=C.UTF-8
  cd android && ./gradlew assembleDebug --no-daemon -Dorg.gradle.java.installations.paths=/opt/jdk21
  cp app/build/outputs/apk/debug/app-debug.apk "../../dist/双人小窝-Android-debug.apk"
  ```
  （JDK 21 在 `/opt/jdk21`；二次增量构建 ~11s，首次 ~1m41s。）
- **真机测试流程**（本次用 `192.168.3.7:36969`，设备 XT2551-3，WebView 373×913@3.275）：
  1. `adb connect 192.168.3.7:36969`；`adb -s … install -r dist/双人小窝-Android-debug.apk`；`adb -s … shell monkey -p com.couplespace.app -c android.intent.category.LAUNCHER 1`。
  2. `adb -s … shell cat /proc/net/unix | grep webview_devtools_remote` 取 socket；`adb -s … forward tcp:9223 localabstract:<socket>`。
  3. 服务端先 `node scripts/seed-demo.mjs`（小明/小红 test1234）→ 运行 `node scripts/verify-android-device.mjs`（自动清 token、登录、测同款 Canvas 与哄哄入口，并用 adb screencap 存 `docs/screenshots/device-*.png`；`ADB_SERIAL` 可覆盖设备）。测完用 `reset-test-data.mjs` 清数据。
  * 截图坑：`adb exec-out screencap -p` 可能拿到损坏 PNG → 用 `adb shell screencap -p /sdcard/x.png && adb pull`；CDP `Page.captureScreenshot` 对 WebView 的硬件加速 Canvas 会截成空白（实际屏幕正常），真机截图一律用 adb。设备方向若横屏（w/h 互换）先 `settings put system user_rotation 0; accelerometer_rotation 0`。
- **本次真机修复**：`Login.jsx` 在原生 App 隐藏「手机扫码打开」二维码（原在 APK 内指向 `localhost/`）；Web 登录页仍保留。修复后重新 build/sync/APK 构建/安装/真机复验通过。
- 真机验收结果：登录页/标题/顶栏新名、无旧名/无 QR/无溢出；WS 已连接；同款工坊真机 Canvas 1080×1440 渲染 162–363ms（toDataURL 1,675,242 字符）；哄哄写卡 18 chips/185 字/预览卡；pageErrors 0；4 张真机截图 `docs/screenshots/device-{login,home,studio,soothe}.png`。
- iOS：未在 Xcode 构建（无签名环境）。

## 周期 014（2026-12-19）：同款 2.0 APK 重建 / 真机

- **当前 APK**：`dist/双人小窝-Android-debug.apk`，**9,907,116 字节**，sha256 `5c885e94beb1f6ec8317cd89ac4870890beff1ddba67f7aa4bf58248d54ccf2d`；Debug 签名；application-label「双人小窝」；内嵌 `assets/public/assets/index-yRyTqBTE.js`（429,435 B）、`index-BqC7x8Ji.css`（114,405 B）、`LICENSE`（34,523 B）、manifest/sw/index.html。旧 013 包（sha fc05de37…）已被替换。
- 重建命令同前：`cd web && npm run build && npx cap sync android` → `JAVA_HOME=/opt/jdk21 … ./gradlew assembleDebug --no-daemon -Dorg.gradle.java.installations.paths=/opt/jdk21` → 复制 `app/build/outputs/apk/debug/app-debug.apk` 到 `dist/双人小窝-Android-debug.apk` → `adb -s <ip:port> install -r …` → 启动 → `adb forward tcp:9223 localabstract:webview_devtools_remote_<pid>` → `node scripts/verify-android-device.mjs`（需 seed）。
- 真机（XT2551-3 / 192.168.3.7:36969）：12 模板、胶片滤镜生效、自由贴纸 1 枚、作品小窗（已喜欢 1 / 留言 1）、哄哄 18 选项、pageErrors 0；竖屏 373×913（测前若横屏，锁 accelerometer_rotation=0/user_rotation=0，测后恢复 accelerometer_rotation=1）。
- 新增 `scripts/verify-ui-studio2.mjs`（Web 端 2.0 验收）；`scripts/verify-ui-studio.mjs` 更新为 12 模板。

## 周期 015（2026-12-19）：视频同款 APK

- **当前 APK**：`dist/双人小窝-Android-debug.apk`，**9,907,116 字节**，sha256 `d95563fbb6ca1359b6a17ff58a883d2db075107c376d7a094c0ea2c3777e227a`；Debug 签名；application-label「双人小窝」；内嵌 `assets/public/assets/index-DFn5KWYE.js`（459,047 B）、`index-DcOFAHcX.css`（120,035 B）、`LICENSE`（34,523 B）。旧 014 包（sha 5c885e94…）被替换。
- 构建同前（`npm run build && npx cap sync android` → `JAVA_HOME=/opt/jdk21 … ./gradlew assembleDebug --no-daemon -Dorg.gradle.java.installations.paths=/opt/jdk21`，增量 ~7s）。
- 真机（XT2551-3 / 192.168.3.7:36969）视频同款实测：视频模板 3 张；心动卡点静态首帧 720×1280；点生成 → 9.7 秒后得到 720×1280 / 1.95MB WEBM（readyState 4）并发布到相册（mediaType video）。脚本 `scripts/verify-android-device.mjs` 已含视频步骤；注意真机页面 origin 是 `http://localhost`，脚本里直接 `fetch` API 必须写绝对地址 `http://192.168.3.6:8088/...`（产品代码 `api()` 自带 base）。
- 兼容性：Android WebView（Chrome）支持 `captureStream`+`MediaRecorder`（webm/vp9+opus 已验）；iOS Safari 的 MP4 回退未真机验证；旧 WebView 不支持时会提示「这台设备暂不支持视频生成」。生成期间保持应用在前台约 8–10 秒。生成结果视频带 poster 帧（录制后画一帧 JPEG）；作品墙/小窗视频用 `#t=0.1` 显示首帧。

## 周期 019（2026-12-21）：流畅度专项 APK（v1.1.0）

- **当前 APK**：`dist/双人小窝-Android-debug.apk`，**8,570,484 字节**，sha256 `b4809342754f5d6108ddb0af530d078f3fab4531e68dc2f7e12e655ee21e37b5`；Debug 签名；包名 `com.couplespace.app`，application-label「双人小窝」，versionCode 3 / versionName 1.1.0（minSdk 24 / targetSdk 36）。
- 构建：`cd web && npm run build && npx cap sync android` → `cd android && JAVA_HOME=/opt/jdk21 ANDROID_HOME=/opt/android-sdk LANG=C.UTF-8 LC_ALL=C.UTF-8 ./gradlew assembleDebug --no-daemon`（JDK 17 会因 Capacitor Camera 插件 `jvmToolchain(21)` 失败，必须用 `/opt/jdk21`）。APK 内嵌 `assets/public/LICENSE`（34,523 B）、`assets/public/assets/index-CVzlTHIK.js`（295,039 B，入口）与全部懒加载分块、`index-Dlvd5ncl.css`。
- 校验：`verify-release.mjs` 本地/线上校验通过；`verify-native-login.mjs`（先 `seed-demo`）通过（服务器地址默认值/非法拦截/保存恢复/HTTPS 登录/AGPL 链接/pageerror 0）。**真机离线**（`adb devices` 仅 `emulator-5576 offline`，且本机无 emulator 可执行文件），本轮未做真机安装复测。
- 发布：tag `v1.1.0` + Release（`couple-space-v1.1.0-android.apk`、`LICENSE`、`SHA256SUMS.txt`）。

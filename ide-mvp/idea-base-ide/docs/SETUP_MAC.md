# IdeaBase IDE - Mac 环境搭建指南

本文档指导你在 macOS 上搭建 IdeaBase IDE 的开发环境。

---

## 1. 前置要求

### 1.1 硬件要求

| 项目 | 最低要求 | 推荐配置 |
|------|----------|----------|
| 内存 | 8 GB | 16 GB+ |
| 磁盘空间 | 10 GB | 20 GB+ |
| 处理器 | Intel/Apple Silicon | Apple Silicon M1+ |

### 1.2 软件要求

| 软件 | 版本 | 用途 |
|------|------|------|
| macOS | 12.0+ (Monterey) | 操作系统 |
| JDK | 21 (JetBrains Runtime) | Java 编译运行 |
| IntelliJ IDEA | 2024.1+ | 开发 IDE |
| Git | 2.30+ | 版本控制 |
| Rust | 1.75+ | Zenoh Sidecar (可选) |

---

## 2. 环境安装

### 2.1 安装 Homebrew（如果没有）

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2.2 安装 JDK 21 (JetBrains Runtime)

**方式一：通过 SDKMAN（推荐）**

```bash
# 安装 SDKMAN
curl -s "https://get.sdkman.io" | bash
source "$HOME/.sdkman/bin/sdkman-init.sh"

# 安装 JetBrains Runtime 21
sdk install java 21.0.4-jbr

# 设置为默认
sdk default java 21.0.4-jbr

# 验证
java -version
# 应显示: OpenJDK Runtime Environment JBR-21...
```

**方式二：通过 Homebrew**

```bash
# 安装 JetBrains Runtime (带 JCEF，用于 WebView)
brew install --cask jetbrains-runtime

# 或者安装标准 JDK 21
brew install openjdk@21

# 配置环境变量
echo 'export JAVA_HOME=$(/usr/libexec/java_home -v 21)' >> ~/.zshrc
source ~/.zshrc
```

**方式三：在 IntelliJ IDEA 中自动下载**

首次运行项目时，IDEA 会提示下载 JetBrains Runtime，选择 **JBR 21 with JCEF** 即可。

> **重要**: 必须使用 **带 JCEF** 的版本，否则 WebView 功能无法使用！

### 2.3 安装 IntelliJ IDEA

```bash
# 通过 Homebrew 安装（推荐 Ultimate，但 Community 也可以）
brew install --cask intellij-idea

# 或者手动下载
# https://www.jetbrains.com/idea/download/
```

### 2.4 安装 Git

```bash
# macOS 通常自带 Git，检查版本
git --version

# 如果需要更新
brew install git
```

### 2.5 安装 Rust（用于 Zenoh Sidecar，MVP P1 需要）

```bash
# 安装 Rustup
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# 重新加载环境
source "$HOME/.cargo/env"

# 验证
rustc --version
cargo --version
```

---

## 3. 项目配置

### 3.1 克隆项目

```bash
cd ~/code  # 或你的工作目录
git clone <your-repo-url> idea-base-ide
cd idea-base-ide
```

### 3.2 配置 Gradle

项目使用 Gradle Wrapper，无需单独安装 Gradle。

```bash
# 验证 Gradle Wrapper
./gradlew --version

# 如果提示权限问题
chmod +x gradlew
```

### 3.3 配置 Gradle 镜像（加速下载）

编辑或创建 `~/.gradle/init.gradle`：

```groovy
allprojects {
    repositories {
        maven { url 'https://maven.aliyun.com/repository/public' }
        maven { url 'https://maven.aliyun.com/repository/gradle-plugin' }
        mavenCentral()
    }
}
```

### 3.4 首次构建

```bash
# 下载依赖并构建（首次可能需要 10-20 分钟）
./gradlew build

# 如果网络较慢，可以只下载依赖
./gradlew dependencies
```

---

## 4. 在 IntelliJ IDEA 中打开项目

### 4.1 打开项目

1. 启动 IntelliJ IDEA
2. 选择 **File → Open**
3. 选择 `idea-base-ide` 目录
4. 等待 Gradle 同步完成

### 4.2 配置 JDK

如果 IDEA 提示配置 JDK：

1. 打开 **File → Project Structure → Project**
2. 设置 **SDK** 为 JBR 21 (with JCEF)
3. 如果列表中没有，点击 **Add SDK → Download JDK**
4. 选择 **Version: 21**, **Vendor: JetBrains Runtime**
5. **重要**: 确保选择的是带 JCEF 的版本

### 4.3 验证 JCEF 可用

```kotlin
// 在 Kotlin REPL 或 Scratch 文件中运行
import com.intellij.ui.jcef.JBCefApp
println("JCEF supported: ${JBCefApp.isSupported()}")
// 应该输出: JCEF supported: true
```

---

## 5. 运行和调试

### 5.1 运行 IDE（开发模式）

```bash
# 运行 Device Hub 插件（启动一个 IntelliJ 实例用于测试）
./gradlew :plugins:device-hub:runIde
```

或者在 IDEA 中：

1. 打开 Gradle 面板（右侧）
2. 导航到 **plugins → device-hub → Tasks → intellij → runIde**
3. 双击运行

### 5.2 调试插件

1. 在 IDEA 中打开要调试的源文件
2. 设置断点
3. 点击 **Debug** 按钮运行 `runIde` 任务
4. 在弹出的新 IDE 实例中触发断点

### 5.3 运行测试

```bash
# 运行所有测试
./gradlew test

# 运行特定模块测试
./gradlew :platform:core:test
```

---

## 6. 常见问题

### 6.1 JCEF 不可用

**症状**: `JBCefApp.isSupported()` 返回 `false`

**解决方案**:
1. 确保使用的是 JetBrains Runtime (JBR) 而不是标准 JDK
2. 确保使用的是 **带 JCEF** 的版本
3. 在 IDEA 中：**Help → Find Action → Choose Boot Java Runtime for the IDE**
4. 选择 **JetBrains Runtime with JCEF**
5. 重启 IDEA

### 6.2 Gradle 同步失败

**症状**: Gradle 同步时下载依赖超时

**解决方案**:
1. 检查网络连接
2. 配置 Gradle 镜像（见 3.3）
3. 设置代理：
   ```bash
   # ~/.gradle/gradle.properties
   systemProp.http.proxyHost=127.0.0.1
   systemProp.http.proxyPort=7890
   systemProp.https.proxyHost=127.0.0.1
   systemProp.https.proxyPort=7890
   ```

### 6.3 内存不足

**症状**: 构建时出现 OutOfMemoryError

**解决方案**:
```bash
# 增加 Gradle 内存（在 gradle.properties 中已配置）
org.gradle.jvmargs=-Xmx4g -XX:+UseParallelGC
```

### 6.4 Apple Silicon 兼容性

M1/M2/M3 芯片完全支持，但需注意：

1. 使用 **aarch64** 版本的 JDK
2. 某些 native 库可能需要 Rosetta 2：
   ```bash
   softwareupdate --install-rosetta
   ```

---

## 7. 开发工作流

### 7.1 日常开发

```bash
# 1. 拉取最新代码
git pull

# 2. 同步 Gradle（IDEA 中自动完成）
./gradlew build

# 3. 运行 IDE 测试
./gradlew :plugins:device-hub:runIde

# 4. 运行单元测试
./gradlew test
```

### 7.2 添加新模块

1. 在 `settings.gradle.kts` 中添加模块
2. 创建模块目录和 `build.gradle.kts`
3. 同步 Gradle

### 7.3 构建分发包

```bash
# 构建所有插件
./gradlew buildPlugin

# 插件 ZIP 包位于：
# plugins/<module>/build/distributions/<module>-<version>.zip
```

---

## 8. 推荐的 IDEA 插件

在开发 IdeaBase IDE 时，建议安装以下 IDEA 插件：

| 插件 | 用途 |
|------|------|
| **Plugin DevKit** | IntelliJ 插件开发（通常自带） |
| **Kotlin** | Kotlin 语言支持（通常自带） |
| **Protocol Buffers** | .proto 文件支持 |
| **Rust** | Zenoh Sidecar 开发 |
| **Markdown** | 文档编辑 |

---

## 9. 目录结构说明

```
idea-base-ide/
├── build.gradle.kts          # 根构建脚本
├── settings.gradle.kts       # 模块配置
├── gradle.properties         # Gradle 属性
├── gradlew                   # Gradle Wrapper（Unix）
├── gradlew.bat               # Gradle Wrapper（Windows）
│
├── docs/                     # 文档
│   ├── DESIGN.md             # 技术设计文档
│   └── SETUP_MAC.md          # 本文档
│
├── platform/                 # 平台核心层
│   ├── core/                 # 核心服务
│   ├── zenoh/                # Zenoh 通信（将改为 gRPC）
│   └── protobuf/             # Protobuf 编解码
│
├── plugins/                  # 插件模块
│   ├── coze-webview/         # Coze Agent WebView [MVP P0]
│   ├── custom-layout/        # 自定义布局 [MVP P0]
│   ├── ue-bridge/            # UE 集成 [MVP P0]
│   ├── device-hub/           # 设备管理 [MVP P1]
│   └── ...
│
├── protocols/                # Protobuf 协议定义
│   └── proto/
│
└── zenoh-sidecar/            # Zenoh Sidecar (Rust) [MVP P1]
```

---

## 10. 下一步

环境搭建完成后，可以开始开发：

1. **运行现有代码**: `./gradlew :plugins:device-hub:runIde`
2. **阅读设计文档**: [DESIGN.md](./DESIGN.md)
3. **查看计划**: `.cursor/plans/` 目录

如有问题，请查看本文档的常见问题部分或提交 Issue。

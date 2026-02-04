rootProject.name = "idea-base-ide"

pluginManagement {
    repositories {
        maven("https://maven.aliyun.com/repository/gradle-plugin")
        gradlePluginPortal()
        mavenCentral()
    }
    
    plugins {
        kotlin("jvm") version "1.9.22"
        kotlin("plugin.serialization") version "1.9.22"
        id("org.jetbrains.intellij") version "1.17.2"
        id("com.google.protobuf") version "0.9.4"
    }
}

// 注意：移除 dependencyResolutionManagement，因为它与 IntelliJ 插件不兼容
// 仓库配置移到 build.gradle.kts 的 allprojects 块中

// Platform 核心模块
include(":platform:core")
include(":platform:zenoh")
include(":platform:protobuf")
include(":platform:grpc-client")

// 插件模块 - MVP P0
include(":plugins:coze-webview")
include(":plugins:custom-layout")
include(":plugins:ue-bridge")

// 插件模块 - MVP P1/P2
include(":plugins:device-hub")
include(":plugins:topology-view")
include(":plugins:orchestration")

// 协议定义
include(":protocols")

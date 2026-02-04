plugins {
    kotlin("jvm")
    id("org.jetbrains.intellij")
}

// 确保其他插件项目先被评估
evaluationDependsOn(":plugins:coze-webview")
evaluationDependsOn(":plugins:custom-layout")
evaluationDependsOn(":plugins:ue-bridge")
evaluationDependsOn(":plugins:orchestration")
evaluationDependsOn(":plugins:topology-view")

dependencies {
    // 使用 compileOnly 避免与 IntelliJ 平台冲突
    compileOnly(project(":platform:core"))
    compileOnly(project(":platform:grpc-client"))
    
    compileOnly(libs.bundles.coroutines)
    
    // gRPC 需要 implementation 因为 IntelliJ 不提供
    implementation(libs.bundles.grpc)
}

intellij {
    version.set(providers.gradleProperty("platformVersion"))
    type.set(providers.gradleProperty("platformType"))
    
    plugins.set(listOf())
}

tasks {
    patchPluginXml {
        sinceBuild.set("241")
        untilBuild.set("251.*")
    }
    
    buildSearchableOptions {
        enabled = false
    }
    
    // 将所有 IdeaBase 插件复制到 device-hub 的沙盒目录
    prepareSandbox {
        // 依赖其他插件的 prepareSandbox 任务（使用任务路径字符串）
        dependsOn(":plugins:coze-webview:prepareSandbox")
        dependsOn(":plugins:custom-layout:prepareSandbox")
        dependsOn(":plugins:ue-bridge:prepareSandbox")
        dependsOn(":plugins:orchestration:prepareSandbox")
        dependsOn(":plugins:topology-view:prepareSandbox")
        
        // 从其他插件的沙盒目录复制
        from(project(":plugins:coze-webview").layout.buildDirectory.dir("idea-sandbox/plugins")) {
            into(".")
        }
        from(project(":plugins:custom-layout").layout.buildDirectory.dir("idea-sandbox/plugins")) {
            into(".")
        }
        from(project(":plugins:ue-bridge").layout.buildDirectory.dir("idea-sandbox/plugins")) {
            into(".")
        }
        from(project(":plugins:orchestration").layout.buildDirectory.dir("idea-sandbox/plugins")) {
            into(".")
        }
        from(project(":plugins:topology-view").layout.buildDirectory.dir("idea-sandbox/plugins")) {
            into(".")
        }
    }
    
    runIde {
        jvmArgs("-Xmx2g")
    }
}

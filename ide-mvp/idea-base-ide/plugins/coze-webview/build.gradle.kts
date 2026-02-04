plugins {
    kotlin("jvm")
    id("org.jetbrains.intellij")
}

dependencies {
    // 使用 compileOnly 来避免与 IntelliJ 平台提供的库冲突
    compileOnly(project(":platform:core"))
    
    // IntelliJ 平台已经提供了 Kotlin 和 Coroutines，使用 compileOnly
    compileOnly(libs.bundles.coroutines)
}

intellij {
    version.set(providers.gradleProperty("platformVersion"))
    type.set(providers.gradleProperty("platformType"))
}

tasks {
    patchPluginXml {
        sinceBuild.set("241")
        untilBuild.set("251.*")
    }
    
    buildSearchableOptions {
        enabled = false
    }
    
    runIde {
        jvmArgs("-Xmx2g")
        // 确保使用带 JCEF 的 JBR
        jvmArgs("--add-opens=java.base/java.lang=ALL-UNNAMED")
    }
}

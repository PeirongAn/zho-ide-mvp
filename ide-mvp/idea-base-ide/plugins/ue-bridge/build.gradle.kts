plugins {
    kotlin("jvm")
    id("org.jetbrains.intellij")
    kotlin("plugin.serialization")
}

dependencies {
    compileOnly(project(":platform:core"))
    compileOnly(libs.bundles.coroutines)
    
    // Ktor HTTP 客户端（用于 UE Remote Control API）
    implementation(libs.bundles.ktor)
    
    // JSON 序列化
    implementation(libs.kotlinx.serialization.json)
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
    }
}

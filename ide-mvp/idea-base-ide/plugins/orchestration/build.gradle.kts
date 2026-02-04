plugins {
    kotlin("jvm")
    id("org.jetbrains.intellij")
    kotlin("plugin.serialization")
}

dependencies {
    compileOnly(project(":platform:core"))
    compileOnly(project(":platform:grpc-client"))
    compileOnly(project(":plugins:device-hub"))
    
    compileOnly(libs.bundles.coroutines)
    implementation(libs.kotlinx.serialization.json)
}

intellij {
    version.set(providers.gradleProperty("platformVersion"))
    type.set("IC")
    
    // 插件依赖在 plugin.xml 中声明，这里不需要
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
}

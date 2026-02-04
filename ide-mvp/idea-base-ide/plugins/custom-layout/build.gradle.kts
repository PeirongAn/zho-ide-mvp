plugins {
    kotlin("jvm")
    id("org.jetbrains.intellij")
}

dependencies {
    compileOnly(project(":platform:core"))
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
}

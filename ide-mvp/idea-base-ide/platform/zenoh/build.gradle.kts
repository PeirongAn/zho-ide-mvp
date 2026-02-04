plugins {
    kotlin("jvm")
}

dependencies {
    implementation(project(":platform:core"))
    
    implementation(libs.kotlin.stdlib)
    implementation(libs.bundles.coroutines)
    
    // Zenoh Java 绑定 (需要从 zenoh-java 项目获取)
    // implementation("io.zenoh:zenoh-java:0.11.0")
    
    testImplementation(libs.bundles.testing)
}

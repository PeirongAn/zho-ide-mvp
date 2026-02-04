plugins {
    kotlin("jvm")
}

dependencies {
    api(project(":protocols"))
    implementation(project(":platform:core"))
    
    implementation(libs.kotlin.stdlib)
    implementation(libs.bundles.coroutines)
    implementation(libs.bundles.protobuf)
    
    testImplementation(libs.bundles.testing)
}

import com.google.protobuf.gradle.*

plugins {
    kotlin("jvm")
    id("com.google.protobuf")
}

dependencies {
    implementation(project(":platform:core"))
    
    implementation(libs.kotlin.stdlib)
    implementation(libs.bundles.coroutines)
    
    // gRPC
    implementation(libs.bundles.grpc)
    
    // Protobuf
    implementation(libs.bundles.protobuf)
    
    testImplementation(libs.bundles.testing)
}

protobuf {
    protoc {
        artifact = "com.google.protobuf:protoc:3.25.3"
    }
    
    plugins {
        id("grpc") {
            artifact = "io.grpc:protoc-gen-grpc-java:1.62.2"
        }
        id("grpckt") {
            artifact = "io.grpc:protoc-gen-grpc-kotlin:1.4.1:jdk8@jar"
        }
    }
    
    generateProtoTasks {
        all().forEach { task ->
            task.plugins {
                id("grpc")
                id("grpckt")
            }
        }
    }
}

sourceSets {
    main {
        proto {
            srcDir("proto")
        }
    }
}

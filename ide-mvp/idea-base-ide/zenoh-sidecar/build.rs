fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Compile protobuf files
    tonic_build::configure()
        .build_server(true)
        .build_client(false)
        .compile(
            &[
                "proto/sidecar.proto",
                "proto/device.proto",
            ],
            &["proto"],
        )?;
    
    Ok(())
}

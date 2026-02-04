use clap::Parser;
use tracing::{info, Level};
use tracing_subscriber::FmtSubscriber;

mod server;
mod zenoh_bridge;
mod device_manager;

pub mod proto {
    pub mod sidecar {
        tonic::include_proto!("ideabase.sidecar");
    }
    pub mod device {
        tonic::include_proto!("ideabase.device");
    }
}

#[derive(Parser, Debug)]
#[command(name = "zenoh-sidecar")]
#[command(about = "Zenoh Sidecar service for IdeaBase IDE")]
struct Args {
    /// gRPC server port
    #[arg(short, long, default_value = "50051")]
    port: u16,

    /// Zenoh mode: peer, client, or router
    #[arg(short, long, default_value = "peer")]
    mode: String,

    /// Zenoh router endpoint (for client mode)
    #[arg(short, long)]
    router: Option<String>,

    /// Enable verbose logging
    #[arg(short, long)]
    verbose: bool,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = Args::parse();

    // Initialize logging
    let log_level = if args.verbose { Level::DEBUG } else { Level::INFO };
    let subscriber = FmtSubscriber::builder()
        .with_max_level(log_level)
        .with_target(false)
        .with_thread_ids(true)
        .finish();
    tracing::subscriber::set_global_default(subscriber)?;

    info!("Starting Zenoh Sidecar...");
    info!("gRPC port: {}", args.port);
    info!("Zenoh mode: {}", args.mode);

    // Start the gRPC server
    server::run_server(args.port, args.mode, args.router).await?;

    Ok(())
}

mod address;
mod protocol;
mod relay;

use std::net::SocketAddr;
use std::process::ExitCode;
use std::sync::Arc;

use axum::Router;
use axum::http::HeaderName;
use axum::serve::ListenerExt;
use clap::{Parser, Subcommand};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::time::{Instant, MissedTickBehavior, interval_at};

use relay::{Config, Limits, Relay};

const VERSION: &str = match option_env!("CAISSA_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};

/// caissa's server.
#[derive(Parser)]
#[command(name = "caissa", version = VERSION)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run the relay that pairs two players' browsers for games over the network
    Serve(Serve),
}

#[derive(clap::Args)]
struct Serve {
    /// Port to listen on; 0 picks a free one
    #[arg(long, value_name = "N", default_value_t = 8790)]
    port: u16,
    /// Address to listen on
    #[arg(long, value_name = "ADDRESS", default_value = "127.0.0.1")]
    host: String,
    /// An origin whose pages may connect, such as https://caissa.example.com; repeat for more,
    /// or pass * to allow any
    #[arg(long = "origin", value_name = "ORIGIN", required = true)]
    origins: Vec<String>,
    #[command(flatten)]
    limits: Limits,
    /// The header a proxy in front writes the client's address into, such as X-Real-IP; trust
    /// it only when nothing but that proxy reaches the relay. Without it, the client is the
    /// socket's peer address
    #[arg(long, value_name = "NAME")]
    client_ip_header: Option<HeaderName>,
    /// Serve the counts of rooms, sockets and dropped frames as JSON at /relay/stats, for
    /// tests; without it that path answers 404
    #[arg(long)]
    stats: bool,
}

// One thread: the relay's state sits behind one lock, and its work is moving small frames.
#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let Command::Serve(serve) = Cli::parse().command;
    match run(serve).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("caissa: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(serve: Serve) -> std::io::Result<()> {
    let listener = TcpListener::bind((serve.host.as_str(), serve.port)).await?;
    let relay = Arc::new(Relay::new(Config {
        limits: serve.limits,
        origins: serve.origins,
        client_ip_header: serve.client_ip_header,
        serve_stats: serve.stats,
    }));

    let sweeping = relay.clone();
    tokio::spawn(async move {
        let every = sweeping.ping_interval();
        let mut ticks = interval_at(Instant::now() + every, every);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            ticks.tick().await;
            sweeping.sweep();
        }
    });

    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let app = Router::new()
        .fallback(relay::handle)
        .with_state(relay.clone());
    println!(
        "caissa relay listening on http://{}",
        listener.local_addr()?
    );
    // A relayed frame is small and wanted at once: never hold it back to batch it with the next.
    let listener = listener.tap_io(|tcp| {
        let _ = tcp.set_nodelay(true);
    });
    let serving = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    );
    tokio::select! {
        served = serving => served?,
        _ = terminate.recv() => {}
        _ = interrupt.recv() => {}
    }
    relay.stop().await;
    Ok(())
}

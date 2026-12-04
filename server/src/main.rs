mod address;
mod admin;
mod held;
mod protocol;
mod relay;
mod store;
mod sync;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::http::HeaderName;
use axum::serve::ListenerExt;
use clap::{Parser, Subcommand};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::time::{Instant, MissedTickBehavior, interval_at};

use relay::{Config, Limits, Relay};
use sync::Signup;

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
    /// Run the relay that pairs two players' browsers for games over the network, and sync
    /// when --signup is not off
    Serve(Box<Serve>),
    /// Create, list and revoke the invite codes that create accounts with --signup invite
    #[command(subcommand)]
    Invite(admin::Invite),
    /// Put a backup of the database in place and give every account a new epoch, so every
    /// device merges its whole copy into it; refuses while caissa serve holds the database
    Restore(admin::Restore),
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
    /// it only when nothing but that proxy reaches the server. Without it, the client is the
    /// socket's peer address
    #[arg(long, value_name = "NAME")]
    client_ip_header: Option<HeaderName>,
    /// Serve the counts of rooms, sockets and dropped frames as JSON at /relay/stats, for
    /// tests; without it that path answers 404
    #[arg(long)]
    stats: bool,
    /// Who may create a sync account; with off, every /sync/v1 path answers 404 and the
    /// database is never opened
    #[arg(long, value_enum, default_value_t = Signup::Off)]
    signup: Signup,
    #[command(flatten)]
    db: admin::Db,
    /// The file of server keys that seal the sync keys of server-held passkeys, one per line,
    /// the first sealing; defaults to passkey-keys beside the database, created with one new key
    /// when missing
    #[arg(long, value_name = "PATH")]
    passkey_keys: Option<PathBuf>,
    #[command(flatten)]
    sync_limits: sync::Limits,
}

fn main() -> ExitCode {
    let result = match Cli::parse().command {
        Command::Serve(serve) => tokio::runtime::Builder::new_current_thread()
            .enable_all()
            // The store runs one request at a time, so more threads would only wait for it.
            .max_blocking_threads(4)
            .build()
            .map_err(|e| e.to_string())
            .and_then(|runtime| runtime.block_on(run(*serve)).map_err(|e| e.to_string())),
        Command::Invite(invite) => invite.run().map_err(|e| e.to_string()),
        Command::Restore(restore) => restore.run().map_err(|e| e.to_string()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("caissa: {error}");
            ExitCode::FAILURE
        }
    }
}

// One thread: the relay's state sits behind one lock, and its work is moving small frames. The
// store's work runs on the blocking pool.
async fn run(serve: Serve) -> Result<(), Box<dyn std::error::Error>> {
    let sync = match serve.signup {
        Signup::Off => None,
        signup => {
            let min = serve.sync_limits.max_blob_bytes * 4 / 3 + 256;
            if serve.sync_limits.max_request_bytes < min {
                return Err(format!("--max-request-bytes must be at least {min}, to hold one write of --max-blob-bytes").into());
            }
            let path: PathBuf = serve.db.path()?;
            let lock = store::lock(&path)?;
            let mut store = store::Store::open(&path)?;
            let keys =
                (serve.passkey_keys.clone()).unwrap_or_else(|| path.with_file_name("passkey-keys"));
            let held = held::Held::new(&serve.origins, held::ServerKeys::load(&keys)?);
            let (resealed, lost) = held.reseal(&mut store)?;
            if resealed > 0 {
                println!(
                    "caissa: sealed {resealed} server-held passkeys under the first server key"
                );
            }
            if lost > 0 {
                eprintln!(
                    "caissa: no server key opens {lost} server-held passkeys; they no longer sign in"
                );
            }
            Some(Arc::new(sync::Sync::new(
                sync::Config {
                    signup,
                    limits: serve.sync_limits,
                    client_ip_header: serve.client_ip_header.clone(),
                    held,
                },
                store,
                Some(lock),
            )))
        }
    };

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
    if let Some(sync) = sync.clone() {
        tokio::spawn(async move {
            let every = Duration::from_secs(60);
            let mut ticks = interval_at(Instant::now() + every, every);
            loop {
                ticks.tick().await;
                sync.sweep();
            }
        });
    }

    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let app = sync::router(sync).fallback_service(
        Router::new()
            .fallback(relay::handle)
            .with_state(relay.clone()),
    );
    println!("caissa listening on http://{}", listener.local_addr()?);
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

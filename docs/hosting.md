# hosting

the build is a folder of static files, and any static host will do. the `caissa` server is optional: games against a friend and sync between devices need it, and nothing else does.

## on nixos

```nix
inputs.caissa.url = "github:GustavoWidman/caissa/stable";

# in the modules of the host, next to upstreamer's own module
caissa.nixosModules.default
```

```nix
services.caissa = {
  enable = true;
  virtualHost = "caissa.example.com";

  # games against a friend, and sync
  server.enable = true;
  server.sync.signup = "invite";  # "off" (the default), "invite" or "open"
};
```

that adds a virtual host to [upstreamer](https://github.com/GustavoWidman/upstreamer), which serves the files and passes `/relay/*` and `/sync/v1/*` on to the server. the server runs as a hardened systemd service, `caissa-server`, listening on `127.0.0.1:8790`. tls is up to the host, in `services.upstreamer.virtualHosts."caissa.example.com".tls`.

`signup` says who may create an account. with `off` there is no sync, and the app shows no account screens. with `invite` a new account needs a code:

```bash
sudo caissa-admin invite create
```

with `open` anyone can create one, within a limit per address.

the `stable` branch always sits on the newest release, whose builds are in the cache:

```nix
nix.settings = {
  substituters = [ "https://cache.r3dlust.com" ];
  trusted-public-keys = [
    "cache.r3dlust.com-1:Wdkf9mes2ued0P7C7CL3Jax1b4KPuJwQpM3h4G/Z+yI="
  ];
};
```

## behind cloudflare

the server counts sockets and requests by the visitor's address, which it reads from the `X-Real-IP` that upstreamer writes. behind cloudflare, upstreamer has to be told to trust it, or every visitor looks like a handful of cloudflare's edges and shares one limit with everyone else:

```nix
services.upstreamer.trustedProxies = {
  from = [ "cloudflare" ];
  header = "CF-Connecting-IP";
};
```

## on any other host

`bun run build` writes the site to `build/`, with a `.br`, a `.gz` and an `.etag` beside each file for servers that can use them. the host needs one rule: a path that isn't a file answers with `index.html`, so that a link to `/review/<id>` or `/p/<room>` reaches the app.

for friends and sync, run the server and proxy `/relay/*` (with websocket upgrades) and `/sync/v1/*` to it on the same host name:

```bash
caissa serve --origin https://caissa.example.com \
  --client-ip-header X-Real-IP --signup invite
```

it's the rust crate in [`server/`](../server), and `nix build .#caissa-server` builds it. `caissa serve --help` lists the limits and their defaults.

## the database

sync keeps one sqlite file, `/var/lib/caissa/caissa.db` on nixos. it holds what the devices encrypted, so a copy of it says how many records an account has, how big they are and when they changed, and not much more.

```bash
# a backup, while the server runs
sudo -u caissa sqlite3 /var/lib/caissa/caissa.db ".backup /var/lib/caissa/backup.db"

# and back, with the server stopped. the file must be readable by the caissa user
sudo caissa-admin restore <file>
```

if you back up the whole folder instead, leave `/var/lib/caissa/passkey-keys` out of it. it unlocks the sync keys that some players left with the server for a passkey, and whoever holds both files can read those accounts. `server.sync.passkeyKeysFile` moves the keys to a secret of your own.

[sync.md](sync.md) has the protocol, the keys and what the server can see.

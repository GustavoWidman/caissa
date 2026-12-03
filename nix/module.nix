{ self, ... }:
{
  flake.nixosModules.default =
    {
      config,
      lib,
      options,
      pkgs,
      ...
    }:
    let
      cfg = config.services.caissa;
      site = cfg.package;

      # Each limit `caissa serve` takes, by the name of its flag in camel case.
      limits = {
        maxRooms = "Rooms open at once.";
        maxFrameBytes = "The largest frame a client may send.";
        maxSocketsPerClient = "Sockets one client may hold at once.";
        maxRoomsPerClient = "Rooms one client may open at once.";
        ratePerSecond = "Messages a socket may send per second on average; the rest are dropped.";
        rateBurst = "Messages a socket may send in one burst.";
        floodMessages = ''
          Dropped messages a socket may run up, less the rate for each second, before it is
          closed as a flood.
        '';
        pingMs = "Milliseconds between pings.";
        idleSocketMs = "Milliseconds a socket may stay silent before it is closed.";
        staleSocketMs = ''
          Milliseconds a socket may stay silent before a newcomer may take its place in a full
          room; never less than two pings.
        '';
        idleRoomMs = "Milliseconds a room may forward nothing before it expires.";
        loneRoomMs = "Milliseconds a room may hold one socket before it expires.";
        backpressureBytes = ''
          Bytes queued for a socket that reads too slowly past which frames for it are dropped.
        '';
      };
      kebab =
        name:
        lib.concatMapStrings (c: if lib.toLower c != c then "-${lib.toLower c}" else c) (
          lib.stringToCharacters name
        );
    in
    {
      imports =
        map
          (
            name:
            lib.mkRenamedOptionModule [ "services" "caissa" "relay" name ] [ "services" "caissa" "server" name ]
          )
          [
            "enable"
            "port"
            "allowedOrigins"
          ]
        ++ [
          (lib.mkRemovedOptionModule [ "services" "caissa" "relay" "package" ] ''
            The relay is `caissa serve`; set services.caissa.server.package to a caissa build.
          '')
        ];

      options.services.caissa = {
        enable = lib.mkEnableOption "caissa, the chess site, served as static files";

        package = lib.mkOption {
          type = lib.types.package;
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          defaultText = lib.literalExpression "caissa.packages.\${system}.default";
          description = ''
            The built site: index.html, the app, the Stockfish workers under engine/ and the
            piece sets under pieces/, with a .br, a .gz and an .etag file beside each file.
          '';
        };

        virtualHost = lib.mkOption {
          type = lib.types.str;
          example = "caissa.example.com";
          description = ''
            Host name of the upstreamer virtual host that serves the site. Hashed assets are
            cached for a year; everything else, index.html and the service worker first of
            all, is revalidated on every load so a deploy reaches clients. The host's TLS is
            set on `services.upstreamer.virtualHosts.<host>.tls`, which is merged with this.
          '';
        };

        server = {
          enable = lib.mkEnableOption ''
            caissa's server, which runs the relay that pairs two players' browsers for games
            over the network. With `services.caissa.enable`, the site's virtual host proxies
            `/relay/*` to it, which needs upstreamer with WebSocket upgrade support
          '';

          package = lib.mkOption {
            type = lib.types.package;
            default = self.packages.${pkgs.stdenv.hostPlatform.system}.caissa-server;
            defaultText = lib.literalExpression "caissa.packages.\${system}.caissa-server";
            description = "The `caissa` binary, which the service runs as `caissa serve`.";
          };

          port = lib.mkOption {
            type = lib.types.port;
            default = 8790;
            description = ''
              The port the server listens on, on 127.0.0.1 only. Browsers reach it through the
              virtual host at `/relay/<room>`.
            '';
          };

          clientIpHeader = lib.mkOption {
            type = lib.types.nullOr lib.types.str;
            default = "X-Real-IP";
            description = ''
              The request header the server takes a client's address from, or null for the
              socket's peer address. The relay caps the sockets and rooms each client holds, an
              IPv6 client counted by its /56.

              The default is the header the virtual host's proxy step writes from upstreamer's
              `{remote_host}`, overwriting any the client sent. The server trusts it only
              because nothing but that proxy can reach a port on 127.0.0.1. `{remote_host}` is
              the visitor only when upstreamer is reached directly or trusts the proxy in front
              of it. Behind Cloudflare, set `services.upstreamer.trustedProxies = { from = [
              "cloudflare" ]; header = "CF-Connecting-IP"; }` on the host, which covers every
              virtual host there. Otherwise every visitor arrives from a handful of edge
              addresses, and the cap counts them all as a few clients.
            '';
          };

          limits = lib.mkOption {
            type = lib.types.submodule {
              options = lib.mapAttrs (
                name: description:
                lib.mkOption {
                  type = lib.types.nullOr lib.types.ints.unsigned;
                  default = null;
                  description = "${description} Null keeps `caissa serve`'s default, which `--help` shows.";
                }
              ) limits;
            };
            default = { };
            example = {
              maxRooms = 5000;
              pingMs = 20000;
            };
            description = ''
              The relay's limits. Each one is the `caissa serve` flag of its name in kebab case,
              such as `--max-rooms`.
            '';
          };

          allowedOrigins = lib.mkOption {
            type = lib.types.listOf lib.types.str;
            default = lib.optional cfg.enable "https://${cfg.virtualHost}";
            defaultText = lib.literalExpression ''lib.optional config.services.caissa.enable "https://''${config.services.caissa.virtualHost}"'';
            example = [ "https://caissa.example.com" ];
            description = ''
              The origins whose pages may open a relay socket, such as
              `https://caissa.example.com`. Any other origin, and a request with none, is
              refused. `*` allows every origin. The relay forwards only end-to-end encrypted
              frames, so the list keeps other sites from using it, not anyone from reading it.
            '';
          };
        };
      };

      config = lib.mkMerge [
        (lib.mkIf cfg.server.enable {
          assertions = [
            {
              assertion = cfg.server.allowedOrigins != [ ];
              message = "services.caissa.server.allowedOrigins needs at least one origin.";
            }
          ];

          systemd.services.caissa-server = {
            description = "caissa server";
            wantedBy = [ "multi-user.target" ];
            wants = [ "network-online.target" ];
            after = [ "network-online.target" ];

            serviceConfig = {
              ExecStart = lib.escapeShellArgs (
                [
                  (lib.getExe cfg.server.package)
                  "serve"
                  "--host"
                  "127.0.0.1"
                  "--port"
                  (toString cfg.server.port)
                ]
                ++ lib.optionals (cfg.server.clientIpHeader != null) [
                  "--client-ip-header"
                  cfg.server.clientIpHeader
                ]
                ++ lib.concatMap (origin: [
                  "--origin"
                  origin
                ]) cfg.server.allowedOrigins
                ++ lib.concatLists (
                  lib.mapAttrsToList (name: value: [
                    "--${kebab name}"
                    (toString value)
                  ]) (lib.filterAttrs (_: value: value != null) cfg.server.limits)
                )
              );
              Restart = "on-failure";
              RestartSec = "5s";

              # Each socket's queue is capped at 128 KB, and 3000 full rooms hold 6000 sockets:
              # 768 MB of queues at most, plus an 8 KB incoming frame per socket, which leaves a
              # gigabyte too tight.
              MemoryMax = "1536M";
              TasksMax = 256;
              LimitNOFILE = 8192;

              DynamicUser = true;
              UMask = "0077";

              # The server listens on 127.0.0.1 and talks to nothing else.
              IPAddressDeny = "any";
              IPAddressAllow = "localhost";

              CapabilityBoundingSet = "";
              DevicePolicy = "closed";
              LockPersonality = true;
              MemoryDenyWriteExecute = true;
              NoNewPrivileges = true;
              PrivateDevices = true;
              PrivateTmp = true;
              PrivateUsers = true;
              ProcSubset = "pid";
              ProtectClock = true;
              ProtectControlGroups = true;
              ProtectHome = true;
              ProtectHostname = true;
              ProtectKernelLogs = true;
              ProtectKernelModules = true;
              ProtectKernelTunables = true;
              ProtectProc = "invisible";
              ProtectSystem = "strict";
              RemoveIPC = true;
              RestrictAddressFamilies = [
                "AF_INET"
                "AF_INET6"
                "AF_UNIX"
              ];
              RestrictNamespaces = true;
              RestrictRealtime = true;
              RestrictSUIDSGID = true;
              SystemCallArchitectures = "native";
              SystemCallFilter = [
                "@system-service"
                "~@privileged"
                "~@resources"
              ];
            };
          };
        })
        (lib.mkIf cfg.enable (
          {
            assertions = [
              {
                assertion = options ? services.upstreamer;
                message = "services.caissa needs upstreamer's NixOS module (services.upstreamer).";
              }
            ];
          }
          # Without upstreamer's module, services.upstreamer is not an option, and even a
          # disabled definition of it would fail evaluation.
          // lib.optionalAttrs (options ? services.upstreamer) {
            services.upstreamer = {
              enable = lib.mkDefault true;
              virtualHosts.${cfg.virtualHost} = {
                headers = {
                  Server = null;
                  X-Content-Type-Options = "nosniff";
                  X-Frame-Options = "DENY";
                  Referrer-Policy = "no-referrer";
                  Permissions-Policy = "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()";
                  Cross-Origin-Opener-Policy = "same-origin";
                };

                routes =
                  lib.optional cfg.server.enable {
                    # Before every file route: the relay's sockets and its health check.
                    name = "relay";
                    when.path = "/relay/*";
                    proxy = {
                      to = "http://127.0.0.1:${toString cfg.server.port}";
                      # Replaces whatever the client sent: the relay caps sockets per client.
                      # {remote_host} is the visitor once upstreamer trusts the proxy in front.
                      headers.X-Real-IP = "{remote_host}";
                    };
                  }
                  ++ [
                    {
                      name = "immutable";
                      when.path = "/_app/immutable/*";
                      routes = [
                        { headers.Cache-Control = "public, max-age=31536000, immutable"; }
                        {
                          files = {
                            root = "${site}";
                            precompressed = [
                              "br"
                              "gzip"
                            ];
                          };
                        }
                      ];
                    }
                    {
                      headers = {
                        Cache-Control = "no-cache";
                        Last-Modified = null;
                      };
                    }
                    { requestHeaders.If-Modified-Since = null; }
                    {
                      name = "sidecar";
                      when.path = [
                        "*.etag"
                        "*.br"
                        "*.gz"
                      ];
                      error = 404;
                    }
                    {
                      # Client routes such as /review/<id> load the app; a missing asset stays a 404.
                      name = "client-route";
                      when.none = [
                        { path = "/_app/*"; }
                        { path = "/engine/*"; }
                        { path = "/pieces/*"; }
                        { path = "/lichess-puzzles/*"; }
                        {
                          file = {
                            root = "${site}";
                            paths = [ "{path}" ];
                          };
                        }
                      ];
                      rewrite = "/index.html";
                    }
                    {
                      files = {
                        root = "${site}";
                        precompressed = [
                          "br"
                          "gzip"
                        ];
                        etagSidecar = ".etag";
                      };
                    }
                  ];
              };
            };
          }
        ))
      ];
    };
}

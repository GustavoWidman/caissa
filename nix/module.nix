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
    in
    {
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

        behindCloudflare = lib.mkEnableOption ''
          serving the site through Cloudflare's proxy. upstreamer then trusts Cloudflare's
          published ranges and takes the visitor's address from the `CF-Connecting-IP` header
          that Cloudflare writes, so `{remote_host}`, and the relay's per-client cap with it,
          is the visitor rather than a Cloudflare edge. A request that reaches the host
          directly keeps its own address. This sets `services.upstreamer.trustedProxies`,
          which applies to every virtual host on the machine
        '';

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

        relay = {
          enable = lib.mkEnableOption ''
            the relay that pairs two players' browsers for games over the network. With
            `services.caissa.enable`, the site's virtual host proxies `/relay/*` to it, which
            needs upstreamer with WebSocket upgrade support
          '';

          package = lib.mkOption {
            type = lib.types.package;
            default = self.packages.${pkgs.stdenv.hostPlatform.system}.caissa-relay;
            defaultText = lib.literalExpression "caissa.packages.\${system}.caissa-relay";
            description = "The relay: bun and the relay's sources, behind a `caissa-relay` wrapper.";
          };

          port = lib.mkOption {
            type = lib.types.port;
            default = 8790;
            description = ''
              The port the relay listens on, on 127.0.0.1 only. Browsers reach it through the
              virtual host at `/relay/<room>`.

              The relay caps the sockets each client holds, an IPv6 client counted by its /64.
              It reads the client's address from the `X-Real-IP` header that the virtual host's
              proxy step writes from upstreamer's `{remote_host}`, overwriting any the client
              sent, and trusts it only because nothing but that proxy can reach a port on
              127.0.0.1. `{remote_host}` is the visitor only when upstreamer is reached directly
              or trusts the proxy in front of it: behind Cloudflare, set
              `services.caissa.behindCloudflare`, or `services.upstreamer.trustedProxies`
              yourself for another CDN. Otherwise every visitor arrives from a handful of edge
              addresses, and the cap counts them all as a few clients.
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
        (lib.mkIf cfg.relay.enable {
          assertions = [
            {
              assertion = cfg.relay.allowedOrigins != [ ];
              message = "services.caissa.relay.allowedOrigins needs at least one origin.";
            }
          ];

          systemd.services.caissa-relay = {
            description = "caissa relay";
            wantedBy = [ "multi-user.target" ];
            wants = [ "network-online.target" ];
            after = [ "network-online.target" ];

            serviceConfig = {
              ExecStart = lib.escapeShellArgs (
                [
                  (lib.getExe cfg.relay.package)
                  "--host"
                  "127.0.0.1"
                  "--port"
                  (toString cfg.relay.port)
                  # Only the virtual host's proxy reaches the relay on 127.0.0.1, and it writes
                  # this header itself, so the relay may take it as the client's address.
                  "--client-ip-header"
                  "X-Real-IP"
                ]
                ++ lib.concatMap (origin: [
                  "--origin"
                  origin
                ]) cfg.relay.allowedOrigins
              );
              Restart = "on-failure";
              RestartSec = "5s";

              # Each socket's queue is capped at 128 KB: 2000 full rooms queue at most 512 MB.
              MemoryMax = "1G";
              TasksMax = 256;
              LimitNOFILE = 8192;

              DynamicUser = true;
              UMask = "0077";

              # The relay listens on 127.0.0.1 and talks to nothing else.
              IPAddressDeny = "any";
              IPAddressAllow = "localhost";

              CapabilityBoundingSet = "";
              DevicePolicy = "closed";
              LockPersonality = true;
              # bun's JavaScript engine compiles to machine code, which needs writable and
              # executable memory, so MemoryDenyWriteExecute stays off.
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
              trustedProxies = lib.mkIf cfg.behindCloudflare (
                lib.mkDefault {
                  from = [ "cloudflare" ];
                  header = "CF-Connecting-IP";
                }
              );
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
                  lib.optional cfg.relay.enable {
                    # Before every file route: the relay's sockets and its health check.
                    name = "relay";
                    when.path = "/relay/*";
                    proxy = {
                      to = "http://127.0.0.1:${toString cfg.relay.port}";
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

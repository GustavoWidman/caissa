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
      };

      config = lib.mkIf cfg.enable (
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

              routes = [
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
      );
    };
}

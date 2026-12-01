{ bun2nix, ... }:
{
  perSystem =
    { pkgs, system, ... }:
    {
      devshells.default = {
        motd = "";
        packages = with pkgs; [
          bun
          nodejs
        ];
        commands = [
          {
            name = "lock";
            help = "regenerate .bun.nix from bun.lock";
            # bun2nix refuses lockfileVersion 2, although the package layout it reads is the
            # same as in version 1.
            command = ''
              set -eu
              cd "$PRJ_ROOT"
              lock=$(mktemp)
              trap 'rm -f "$lock"' EXIT
              sed 's/"lockfileVersion": 2,/"lockfileVersion": 1,/' bun.lock > "$lock"
              ${bun2nix.packages.${system}.default}/bin/bun2nix --lock-file "$lock" --output-file .bun.nix
            '';
          }
          {
            name = "e2e";
            help = "build the site, then run the end-to-end suite on a phone and a desktop";
            # Playwright downloads its own browsers on first use; the suite stays out of
            # `nix flake check`, whose sandbox has none.
            command = ''
              set -eu
              cd "$PRJ_ROOT"
              bun install --frozen-lockfile
              bun run build
              bunx playwright install chromium webkit
              bunx playwright test "$@"
            '';
          }
        ];
      };
    };
}

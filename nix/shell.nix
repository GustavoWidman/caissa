_: {
  perSystem =
    { pkgs, ... }:
    {
      devshells.default = {
        motd = "";
        packages = with pkgs; [
          bun
          nodejs
        ];
        commands = [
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

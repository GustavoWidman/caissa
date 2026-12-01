{ bun2nix, ... }:
{
  perSystem =
    { lib, system, ... }:
    let
      bunLib = bun2nix.packages.${system}.default;
      root = ../.;
      version = (lib.importJSON ../package.json).version;

      sources = lib.fileset.unions [
        ../package.json
        ../bun.lock
        ../tsconfig.json
        ../vite.config.ts
        ../prettier.config.js
        ../.prettierignore
        ../scripts
        ../src
        (lib.fileset.maybeMissing ../static)
      ];

      bunDeps = bunLib.fetchBunDeps { bunNix = ../.bun.nix; };

      # The static site: index.html, the app, and the Stockfish workers under engine/.
      caissa = bunLib.mkDerivation {
        pname = "caissa";
        inherit version bunDeps;
        src = lib.fileset.toSource {
          inherit root;
          fileset = sources;
        };
        # The only lifecycle script is `prepare` (svelte-kit sync), which `vite build` runs.
        dontRunLifecycleScripts = true;

        buildPhase = ''
          runHook preBuild
          bun --bun run build
          runHook postBuild
        '';

        installPhase = ''
          runHook preInstall
          mkdir -p $out
          cp -r build/. $out/
          runHook postInstall
        '';

        dontFixup = true;

        meta = {
          description = "A chess site that runs on your device";
          license = lib.licenses.gpl3Plus;
        };
      };
    in
    {
      packages = {
        inherit caissa;
        default = caissa;
      };

      checks = {
        inherit caissa;

        # Type check, format check and unit tests.
        caissa-test = bunLib.mkDerivation {
          pname = "caissa-test";
          inherit version bunDeps;
          src = lib.fileset.toSource {
            inherit root;
            fileset = sources;
          };
          dontRunLifecycleScripts = true;

          buildPhase = ''
            runHook preBuild
            bun --bun run check
            bun --bun run lint
            bun --bun run test
            runHook postBuild
          '';

          installPhase = "touch $out";
          dontFixup = true;
        };
      };
    };
}

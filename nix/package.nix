{
  self,
  bun2nix,
  crane,
  upstreamer,
  ...
}:
{
  perSystem =
    {
      lib,
      pkgs,
      system,
      ...
    }:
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
        ../relay
        (lib.fileset.maybeMissing ../static)
      ];

      bunDeps = bunLib.fetchBunDeps { bunNix = ./bun-deps.nix; };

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

      # The relay needs nothing beyond bun's runtime: its sources run as they are.
      caissa-relay = pkgs.stdenvNoCC.mkDerivation {
        pname = "caissa-relay";
        inherit version;
        src = lib.fileset.toSource {
          root = ../relay;
          fileset = lib.fileset.fileFilter (
            file: file.hasExt "ts" && !lib.hasSuffix ".test.ts" file.name
          ) ../relay;
        };
        nativeBuildInputs = [ pkgs.makeWrapper ];

        installPhase = ''
          runHook preInstall
          mkdir -p $out/share/caissa-relay
          cp *.ts $out/share/caissa-relay/
          # bun would otherwise try to keep a transpiler cache in a home it may not have
          makeWrapper ${lib.getExe pkgs.bun} $out/bin/caissa-relay \
            --set BUN_RUNTIME_TRANSPILER_CACHE_PATH 0 \
            --add-flags $out/share/caissa-relay/main.ts
          runHook postInstall
        '';

        meta = {
          description = "The relay that pairs two caissa players over the network";
          license = lib.licenses.gpl3Plus;
          mainProgram = "caissa-relay";
          platforms = pkgs.bun.meta.platforms;
        };
      };

      craneLib = crane.mkLib pkgs;

      serverArgs = {
        # Names the build and its checks apart from the site's, whose test check is caissa-test.
        pname = "caissa-server";
        src = lib.fileset.toSource {
          root = ../server;
          fileset = craneLib.fileset.commonCargoSources ../server;
        };
        strictDeps = true;
      };

      # The crate's own version is fixed at 0.0.0, so a release reuses the dependency build.
      serverDeps = craneLib.buildDepsOnly serverArgs;

      caissa-server = craneLib.buildPackage (
        serverArgs
        // {
          inherit version;
          cargoArtifacts = serverDeps;
          # what `caissa --version` reports
          env.CAISSA_VERSION = version;
          doCheck = false;

          passthru.checks = {
            server-test = craneLib.cargoTest (serverArgs // { cargoArtifacts = serverDeps; });
            server-clippy = craneLib.cargoClippy (
              serverArgs
              // {
                cargoArtifacts = serverDeps;
                cargoClippyExtraArgs = "--all-targets -- --deny warnings";
              }
            );
          };

          meta = {
            description = "caissa's server, which relays games between two players' browsers and syncs a player's devices";
            license = lib.licenses.gpl3Plus;
            mainProgram = "caissa";
          };
        }
      );
    in
    {
      packages = {
        inherit caissa caissa-relay caissa-server;
        default = caissa;
      }
      // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        # A benchmark rather than a check: it prints its measures and passes whatever they are.
        relay-bench = pkgs.callPackage ./bench.nix {
          inherit caissa-relay caissa-server;
          relay = lib.fileset.toSource {
            root = ../relay;
            fileset = ../relay;
          };
        };
      };

      checks = {
        inherit caissa caissa-relay caissa-server;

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

        # The relay's tests hold any relay program; this runs them against the caissa binary.
        relay-suite = pkgs.stdenvNoCC.mkDerivation {
          pname = "relay-suite";
          inherit version;
          src = lib.fileset.toSource {
            inherit root;
            fileset = ../relay;
          };
          nativeBuildInputs = [ pkgs.bun ];
          __darwinAllowLocalNetworking = true;

          buildPhase = ''
            runHook preBuild
            export HOME=$TMPDIR
            CAISSA_RELAY_CMD="${lib.getExe caissa-server} serve" bun test ./relay
            runHook postBuild
          '';

          installPhase = "touch $out";
          dontFixup = true;
        };
      }
      // caissa-server.passthru.checks
      // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        server-vm = pkgs.testers.runNixOSTest (import ./test.nix { inherit self upstreamer; });
      };
    };
}

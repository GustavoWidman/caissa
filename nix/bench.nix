# Runs relay/bench.ts against the Bun relay and `caissa serve` together, `runs` times, on a
# builder with the `benchmark` feature, and prints each run and each measure's median and range.
# It runs on the builder itself rather than in a VM: a VM without KVM emulates its CPU, and its
# latencies would measure the emulator. The runs land in $out/runs.jsonl.
# Usage: nix build .#packages.aarch64-linux.relay-bench -L
{
  lib,
  stdenvNoCC,
  bun,
  jq,
  procps,
  caissa-relay,
  caissa-server,
  relay,
  runs ? 10,
}:
let
  relays = {
    bun = lib.getExe caissa-relay;
    caissa = "${lib.getExe caissa-server} serve";
  };
in
stdenvNoCC.mkDerivation {
  name = "relay-bench";
  src = relay;
  nativeBuildInputs = [
    bun
    jq
    procps
  ];
  requiredSystemFeatures = [ "benchmark" ];

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    mkdir -p $out
    for run in $(seq ${toString runs}); do
      bun bench.ts ${lib.escapeShellArgs (lib.attrValues relays)} \
        | jq -c --argjson run "$run" '. + {run: $run}' | tee -a $out/runs.jsonl
    done

    # Times in microseconds. Each run's caissa time less its Bun time comes last: the two relays
    # share each run's load, so the difference varies less from run to run than either time.
    jq -rs --arg bun ${lib.escapeShellArg relays.bun} --arg caissa ${lib.escapeShellArg relays.caissa} '
      def median: sort | (.[(length - 1) / 2 | floor] + .[length / 2 | floor]) / 2;
      def us: . * 100000 | round / 100;
      def line($name; f): map(f) | "\($name) \(median | us) (\(min | us) to \(max | us))";
      (group_by(.run) | map(INDEX(.relay))) as $runs
      | ({Bun: $bun, caissa: $caissa} | to_entries[] | .value as $relay
        | "\(.key): " + ([$runs | line("p50"; .[$relay].p50Ms), line("p99"; .[$relay].p99Ms),
            line("mean"; .[$relay].meanMs), "rooms RSS \(map(.[$relay].roomsRssMb) | median * 10 | round / 10) MB"]
          | join(", "))),
        ("caissa less Bun: " + ([$runs | line("p50"; .[$caissa].p50Ms - .[$bun].p50Ms),
          line("p99"; .[$caissa].p99Ms - .[$bun].p99Ms), line("mean"; .[$caissa].meanMs - .[$bun].meanMs)]
          | join(", ")))
      | . + ", medians of ${toString runs} runs"
    ' $out/runs.jsonl
    runHook postBuild
  '';

  dontInstall = true;
  dontFixup = true;
}

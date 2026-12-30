{
  description = "caissa: a chess site that runs on your device";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";
    flake-parts.url = "github:hercules-ci/flake-parts";
    devshell.url = "github:numtide/devshell";
    crane.url = "github:ipetkov/crane";
    bun2nix = {
      url = "github:baileyluTCD/bun2nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # The proxy the NixOS module configures, for the VM test that serves the site through it. With
    # its own nixpkgs, which is what cache.r3dlust.com holds a build of.
    upstreamer.url = "github:GustavoWidman/upstreamer/stable";
  };

  outputs =
    inputs@{ flake-parts, devshell, ... }:
    flake-parts.lib.mkFlake { inherit inputs; } {
      systems = [
        "aarch64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      imports = [
        devshell.flakeModule
        (import ./nix/shell.nix inputs)
        (import ./nix/package.nix inputs)
        (flake-parts.lib.importApply ./nix/module.nix { inherit (inputs) self; })
      ];
    };
}

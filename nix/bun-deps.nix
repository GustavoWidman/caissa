# The packages of bun.lock, in the shape of the file that `bun2nix` generates from it. bun.lock
# has the name, the version and the hash of each package, and the npm registry's addresses follow
# from the first two, so nothing has to be regenerated when bun.lock changes.
{ lib, fetchurl, ... }:
let
  # bun puts a comma after the last entry of a list too, which JSON does not allow. No name,
  # version or hash holds a comma before a closing bracket.
  lock = lib.pipe ../bun.lock [
    builtins.readFile
    (builtins.split ",([[:space:]]*[]}])")
    (lib.concatMapStrings (part: if lib.isList part then lib.head part else part))
    builtins.fromJSON
  ];

  package =
    path: entry:
    let
      id = lib.head entry;
      hash = lib.last entry;
      # "@scope/name@1.2.3", whose file is name-1.2.3.tgz
      parts = builtins.match "((@[^/@]+/)?([^/@]+))@([^@/:]+)" id;
      name = lib.elemAt parts 0;
      file = lib.elemAt parts 2;
      version = lib.elemAt parts 3;
    in
    # a package of another registry has its address in the second place
    if parts == null || lib.elemAt entry 1 != "" || !lib.hasPrefix "sha512-" hash then
      throw "bun.lock: ${path} (${id}) does not come from the npm registry, the only source nix/bun-deps.nix reads"
    else
      lib.nameValuePair id (fetchurl {
        url = "https://registry.npmjs.org/${name}/-/${file}-${version}.tgz";
        inherit hash;
      });
in
lib.mapAttrs' package lock.packages

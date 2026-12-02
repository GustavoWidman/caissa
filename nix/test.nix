{ self }:
{
  name = "caissa-relay";

  nodes.machine =
    { pkgs, ... }:
    {
      imports = [ self.nixosModules.default ];
      services.caissa.relay = {
        enable = true;
        port = 8790;
        allowedOrigins = [ "https://caissa.test" ];
      };
      environment.systemPackages = [ pkgs.bun ];
    };

  testScript = ''
    machine.wait_for_unit("caissa-relay.service")
    machine.wait_for_open_port(8790)

    health = machine.succeed("curl -sf http://127.0.0.1:8790/relay/health")
    assert '"status":"ok"' in health, health

    # two sockets in one room exchange a frame; a foreign origin is turned away
    machine.succeed("bun ${./relay-check.ts} ws://127.0.0.1:8790 https://caissa.test")

    machine.systemctl("restart caissa-relay.service")
    machine.wait_for_unit("caissa-relay.service")
    machine.wait_for_open_port(8790)
    machine.succeed("bun ${./relay-check.ts} ws://127.0.0.1:8790 https://caissa.test")
  '';
}

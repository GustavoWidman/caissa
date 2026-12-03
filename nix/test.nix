{ self }:
{
  name = "caissa-server";

  nodes.machine =
    { pkgs, ... }:
    {
      imports = [ self.nixosModules.default ];
      services.caissa.server = {
        enable = true;
        port = 8790;
        allowedOrigins = [ "https://caissa.test" ];
        # a limit reaches `caissa serve` as its flag; one it did not know would stop it starting
        limits.maxRoomsPerClient = 4;
        sync = {
          signup = "invite";
          limits.maxAccountBytes = 1024 * 1024;
        };
      };
      environment.systemPackages = [
        pkgs.bun
        pkgs.sqlite
      ];
    };

  testScript = ''
    machine.wait_for_unit("caissa-server.service")
    machine.wait_for_open_port(8790)

    health = machine.succeed("curl -sf http://127.0.0.1:8790/relay/health")
    assert '"status":"ok"' in health, health

    # two sockets in one room exchange a frame; a foreign origin is turned away
    machine.succeed("bun ${./relay-check.ts} ws://127.0.0.1:8790 https://caissa.test")

    # the admin wrapper writes to the database the service holds, as the service's user
    invite = machine.succeed("caissa-admin invite create --uses 1 --expires 1h").strip()
    listed = machine.succeed("caissa-admin invite list")
    assert "        1  " in listed, listed
    machine.succeed("test $(stat -c %U /var/lib/caissa/caissa.db) = caissa")
    machine.succeed(f"bun ${./sync-check.ts} http://127.0.0.1:8790 setup {invite}")

    # a restore refuses while the service holds the database
    machine.succeed("runuser -u caissa -- sqlite3 /var/lib/caissa/caissa.db '.backup /var/lib/caissa/backup.db'")
    machine.fail("caissa-admin restore /var/lib/caissa/backup.db")

    machine.systemctl("restart caissa-server.service")
    machine.wait_for_unit("caissa-server.service")
    machine.wait_for_open_port(8790)
    machine.succeed("bun ${./relay-check.ts} ws://127.0.0.1:8790 https://caissa.test")
    machine.succeed("bun ${./sync-check.ts} http://127.0.0.1:8790 verify")

    # with the service stopped, the backup goes back in place, and it holds the same records
    machine.systemctl("stop caissa-server.service")
    machine.succeed("caissa-admin restore /var/lib/caissa/backup.db")
    machine.systemctl("start caissa-server.service")
    machine.wait_for_open_port(8790)
    machine.succeed("bun ${./sync-check.ts} http://127.0.0.1:8790 verify")
  '';
}

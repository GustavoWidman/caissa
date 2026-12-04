{ self, upstreamer }:
{
  name = "caissa-server";

  # The server keys of `secret` come from a file outside its state directory, which systemd
  # hands the service as a credential.
  nodes.secret = {
    imports = [ self.nixosModules.default ];
    services.caissa.server = {
      enable = true;
      port = 8790;
      allowedOrigins = [ "https://caissa.test" ];
      sync = {
        signup = "invite";
        passkeyKeysFile = "/etc/caissa-passkey-keys";
      };
    };
    environment.etc."caissa-passkey-keys" = {
      text = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n";
      mode = "0400";
    };
  };

  nodes.machine =
    { pkgs, ... }:
    {
      imports = [
        self.nixosModules.default
        upstreamer.nixosModules.default
      ];
      services.caissa = {
        enable = true;
        virtualHost = "caissa.test";
      };
      services.upstreamer.virtualHosts."caissa.test".tls.enable = false;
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

    # the site's pages may use the camera, and no other origin's may
    machine.wait_for_unit("upstreamer.service")
    machine.wait_for_open_port(80)
    headers = machine.succeed("curl -sfI -H 'Host: caissa.test' http://127.0.0.1/").lower()
    policy = next(line for line in headers.splitlines() if line.startswith("permissions-policy:"))
    assert "camera=(self)" in policy, policy

    health = machine.succeed("curl -sf http://127.0.0.1:8790/relay/health")
    assert '"status":"ok"' in health, health

    # two sockets in one room exchange a frame; a foreign origin is turned away
    machine.succeed("bun ${./relay-check.ts} ws://127.0.0.1:8790 https://caissa.test")

    # the admin wrapper writes to the database the service holds, as the service's user
    invite = machine.succeed("caissa-admin invite create --uses 1 --expires 1h").strip()
    listed = machine.succeed("caissa-admin invite list")
    assert "        1  " in listed, listed
    machine.succeed("test $(stat -c %U /var/lib/caissa/caissa.db) = caissa")
    # the server key for server-held passkeys sits beside the database, for the service alone
    machine.succeed("test $(stat -c %U:%a /var/lib/caissa/passkey-keys) = caissa:600")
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

    # a passkey keys file open to group or others keeps the service from starting
    machine.systemctl("stop caissa-server.service")
    machine.succeed("chmod 640 /var/lib/caissa/passkey-keys")
    machine.systemctl("start caissa-server.service")
    machine.wait_until_succeeds("journalctl -u caissa-server.service | grep -q 'chmod 600'", timeout=60)
    machine.fail("curl -sf http://127.0.0.1:8790/relay/health")
    machine.succeed("chmod 600 /var/lib/caissa/passkey-keys")
    machine.systemctl("restart caissa-server.service")
    machine.wait_for_open_port(8790, timeout=60)
    machine.succeed("bun ${./sync-check.ts} http://127.0.0.1:8790 verify")

    # a key file from outside the state directory serves, and nothing lands beside the database
    secret.wait_for_unit("caissa-server.service")
    secret.wait_for_open_port(8790, timeout=60)
    secret.succeed("curl -sf http://127.0.0.1:8790/sync/v1")
    secret.fail("test -e /var/lib/caissa/passkey-keys")
  '';
}

import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { about, expect, step, test, useServer } from "../harness/index.ts";

const app = useServer();

/**
 * A local HTTPS proxy that refuses every CONNECT and records it. Pointing
 * HTTPS_PROXY at it keeps `dopbase update` off the network while showing
 * whether it tried to reach GitHub.
 */
async function refusingProxy(): Promise<{
  url: string;
  requests: string[];
  close: () => Promise<void>;
}> {
  const requests: string[] = [];
  const server: Server = createServer((socket) => {
    socket.once("data", (data) => {
      requests.push(data.toString().split("\r\n")[0]!);
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    });
    socket.on("error", () => {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

test(
  "update fails with a clear message when GitHub can't be reached",
  {
    annotation: about(
      "`dopbase update` behind a proxy that refuses the connection exits 1 and says the release check failed; the run never leaves this machine.",
    ),
  },
  async () => {
    const proxy = await refusingProxy();
    try {
      const result = await step(
        "HTTPS_PROXY=<local refusing proxy> dopbase update",
        async () =>
          app
            .cliRaw(["update"], {
              env: {
                HOME: app.server.root,
                HTTPS_PROXY: proxy.url,
                https_proxy: proxy.url,
              },
            })
            .fails(1),
      );
      await step("It says it failed to query the latest release", async () => {
        expect(result.stderr).toContain(
          "failed to query the latest Dopbase release",
        );
      });
      await step(
        "The only request was a CONNECT to api.github.com, stopped locally",
        async () => {
          expect(proxy.requests).toEqual([
            "CONNECT api.github.com:443 HTTP/1.1",
          ]);
        },
      );
    } finally {
      await proxy.close();
    }
  },
);

test(
  "with DOPBASE_UPDATE_CHECK off, update says the check is disabled",
  {
    annotation: about(
      "Product bug: `dopbase update` ignores DOPBASE_UPDATE_CHECK=false (only the server's instance status reads it) and still calls GitHub. Expected: it says the check is disabled, exits 0 and makes no network call.",
    ),
  },
  async () => {
    test.fixme(true, "dopbase update ignores DOPBASE_UPDATE_CHECK=false");
    const proxy = await refusingProxy();
    try {
      const result = await step(
        "DOPBASE_UPDATE_CHECK=false dopbase update",
        async () =>
          app
            .cliRaw(["update"], {
              env: {
                HOME: app.server.root,
                DOPBASE_UPDATE_CHECK: "false",
                HTTPS_PROXY: proxy.url,
                https_proxy: proxy.url,
              },
            })
            .ok(),
      );
      await step("It says the update check is disabled", async () => {
        expect(result.stdout + result.stderr).toMatch(/disabled/i);
      });
      await step("No request left the CLI", async () => {
        expect(proxy.requests).toEqual([]);
      });
    } finally {
      await proxy.close();
    }
  },
);

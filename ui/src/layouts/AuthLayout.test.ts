import { createApp, h } from "vue";
import { afterEach, describe, expect, it } from "vitest";
import AuthLayout from "./AuthLayout.vue";

let app: ReturnType<typeof createApp> | null = null;
const start = window.location.href;

type Happy = { happyDOM?: { setURL(url: string): void } };

/** Serves the page from `url`, as the server would. */
function at(url: string): void {
  (window as unknown as Happy).happyDOM?.setURL(url);
}

function mount(
  props: { version?: string } = {},
  slots: Record<string, () => unknown> = {},
): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({ render: () => h(AuthLayout, props, slots) });
  app.mount(host);
  return host;
}

const byId = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  at(start);
});

describe("AuthLayout", () => {
  it("names a self-hosted server and this build's version", () => {
    at("http://vault.acme.com/login");
    const host = mount();

    const footer = byId(host, "auth-version")?.textContent?.replace(
      /\s+/g,
      " ",
    );
    expect(footer?.trim()).toBe(`Self-hosted, Dopbase ${__APP_VERSION__}`);
  });

  it("says Secure cloud on a dopbase.dev workspace", () => {
    at("https://acme.dopbase.dev/login");
    const host = mount();
    expect(byId(host, "auth-version")?.textContent).toContain("Secure cloud,");
  });

  it.each(["http://vault.acme.com/login", "https://acme.dopbase.dev/login"])(
    "shows the same headline wherever it runs (%s)",
    (url) => {
      at(url);
      const headline = byId(mount(), "auth-headline")?.textContent ?? "";
      expect(headline.replace(/\s+/g, " ")).toContain(
        "Your secrets, locked down for your apps and agents",
      );
      expect(headline).not.toMatch(/own servers|cloud/i);
    },
  );

  it("prefers the server's own version once it answers", () => {
    const host = mount({ version: "9.9.9" });
    expect(byId(host, "auth-version")?.textContent).toContain("Dopbase 9.9.9");
  });

  it("links Dopbase to dopbase.com without nofollow", () => {
    const link = byId(mount(), "auth-site-link") as HTMLAnchorElement;

    expect(link.textContent).toBe("Dopbase");
    expect(link.getAttribute("href")).toBe("https://dopbase.com");
    expect(link.getAttribute("rel")).not.toContain("nofollow");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("shows the dial at full strength behind the headline", () => {
    const host = mount();
    expect(byId(host, "auth-artwork-layer")?.className).not.toContain(
      "opacity-40",
    );
  });

  it("links to the documentation", () => {
    const docs = byId(mount(), "docs-link") as HTMLAnchorElement;
    expect(docs.getAttribute("href")).toBe("https://docs.dopbase.com");
  });

  it("puts a page's own note before the version", () => {
    const host = mount(
      {},
      { footer: () => h("span", { "data-testid": "note" }, "Need help?") },
    );
    const footer = byId(host, "auth-footer")!;

    expect(footer.firstElementChild?.getAttribute("data-testid")).toBe("note");
    expect(footer.lastElementChild?.getAttribute("data-testid")).toBe(
      "auth-version",
    );
  });

  it("lets a page replace the headline with its own aside", () => {
    const host = mount(
      {},
      { aside: () => h("div", { "data-testid": "own-aside" }, "Steps") },
    );

    expect(byId(host, "own-aside")).not.toBeNull();
    expect(byId(host, "auth-headline")).toBeNull();
    // The dial stays behind it, dimmed so the page's text reads clearly.
    expect(byId(host, "auth-artwork")).not.toBeNull();
    expect(byId(host, "auth-artwork-layer")?.className).toContain("opacity-40");
  });
});

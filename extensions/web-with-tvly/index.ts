import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import webWithTvly from "./src/index.ts";

export default function webWithTvlyPackage(pi: ExtensionAPI) {
  webWithTvly(pi);

  // Auto-discovered extension directories are loaded through index.ts.
  // Expose this package's companion skill directory as a runtime resource too.
  pi.on("resources_discover", () => ({
    skillPaths: [new URL("./skills", import.meta.url).pathname],
  }));
}

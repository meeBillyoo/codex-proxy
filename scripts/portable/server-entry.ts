/** Public surface bundled into the standalone Lite server. */

// Same side-effect import the CLI entry (src/index.ts) performs first.
import "../../src/observability/install-dev-logger.js";

export { setPaths } from "../../src/config/paths.js";
export { startServer } from "../../src/app/server.js";
export type { ServerHandle, StartOptions } from "../../src/app/server.js";
export { getConfig } from "../../src/config/config.js";
// The bundle smoke test calls this to verify bundled CommonJS interop.
export { loadWebSocketModule } from "../../src/upstream/ws/transport.js";

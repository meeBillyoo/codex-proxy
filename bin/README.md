# Runtime helper directory

This directory is reserved for runtime helper binaries. Resource path resolution
still exposes `bin/` through `src/config/paths.ts`, and Lite packages retain that resource
layout.

The current server initializes its TLS transport from the Rust N-API addon in
`native/`; an empty `bin/` does not replace a missing native addon. Root
`npm run build` does not compile Rust.

See [the maintenance guide](../docs/MAINTENANCE.md) for native build checks and
[the Lite guide](../scripts/portable/README.md) for packaged resource paths.
The presence of this directory does not imply an Electron release workflow.

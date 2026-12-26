// Mutable delegates for the original layered screens. Views call through these slots
// so callbacks always use the most recently installed handler, including admin read-only mode.
const legacyHooks = {};

export { legacyHooks };

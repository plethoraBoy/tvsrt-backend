import { resolveRuntimeConfig, type RuntimeConfig } from "../../config/runtime.js";

export interface AppConfiguration extends RuntimeConfig {}

export default (): AppConfiguration => resolveRuntimeConfig();

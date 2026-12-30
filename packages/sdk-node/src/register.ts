// Explicit opt-in preload. The ordinary package entry point has no side effects.
import { initialize } from "./index.js";
const endpoint = process.env.LOGDRISHTI_ENDPOINT;
const apiKey = process.env.LOGDRISHTI_API_KEY;
const service = process.env.LOGDRISHTI_SERVICE;
const environment = process.env.LOGDRISHTI_ENVIRONMENT;
if (
  process.env.LOGDRISHTI_ENABLED !== "false" &&
  endpoint &&
  apiKey &&
  service &&
  environment
) {
  initialize({ endpoint, apiKey, service, environment });
}

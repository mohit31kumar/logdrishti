import {
  SDK_READY,
  validateOptions,
} from "../../packages/sdk-node/dist/index.js";
validateOptions({
  endpoint: "https://logs.example.com",
  apiKey: "example-only",
  service: "api",
  environment: "development",
});
console.log("ESM import successful; SDK ready:", SDK_READY);

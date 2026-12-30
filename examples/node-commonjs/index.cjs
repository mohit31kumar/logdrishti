const {
  SDK_READY,
  validateOptions,
} = require("../../packages/sdk-node/dist/index.cjs");
validateOptions({
  endpoint: "https://logs.example.com",
  apiKey: "example-only",
  service: "api",
  environment: "development",
});
console.log("CommonJS import successful; SDK ready:", SDK_READY);

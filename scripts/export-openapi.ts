// Writes the OpenAPI document to openapi.json without starting the server:
//   npm run openapi:export
import { writeFileSync } from "node:fs";
import { createApp } from "../src/app.js";
import { openApiDocument } from "../src/openapi/document.js";

createApp();
writeFileSync("openapi.json", JSON.stringify(openApiDocument(), null, 2) + "\n");
console.log("openapi.json written");

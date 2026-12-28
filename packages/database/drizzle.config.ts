import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  // Compiled output: drizzle-kit cannot resolve the NodeNext ".js" specifiers in src.
  schema: "./dist/schema/index.js",
  out: "./migrations",
});

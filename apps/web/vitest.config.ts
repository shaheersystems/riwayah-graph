import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@\/(components\/ui|lib\/field-state|lib\/state-styles|theme|styles)(.*)$/,
        replacement: `${fileURLToPath(new URL("../../packages/ui/src", import.meta.url))}/$1$2`,
      },
      { find: "@", replacement: fileURLToPath(new URL(".", import.meta.url)) },
    ],
  },
});

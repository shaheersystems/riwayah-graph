const path = require("node:path");

const dev = process.env.NODE_ENV !== "production";
const monorepoRoot = path.resolve(__dirname, "../..");
const uiSrc = path.resolve(__dirname, "../../packages/ui/src");

module.exports = {
  presets: ["next/babel"],
  plugins: [
    [
      "@stylexjs/babel-plugin",
      {
        dev,
        runtimeInjection: false,
        enableInlinedConditionalMerge: true,
        treeshakeCompensation: true,
        aliases: {
          "@/*": [path.join(__dirname, "*"), path.join(uiSrc, "*")],
          "@riwayah/ui/*": [path.join(uiSrc, "*")],
        },
        unstable_moduleResolution: {
          type: "commonJS",
          rootDir: monorepoRoot,
        },
      },
    ],
  ],
};

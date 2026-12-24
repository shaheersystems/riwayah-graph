import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const uiSrcGlob = `${path
  .resolve(projectRoot, "../../packages/ui/src")
  .split(path.sep)
  .join("/")}/**/*.{js,jsx,ts,tsx}`;

/** @type {import("postcss-load-config").Config} */
const config = {
  plugins: {
    "@stylexjs/postcss-plugin": {
      cwd: projectRoot,
      include: [
        "app/**/*.{js,jsx,ts,tsx}",
        "components/**/*.{js,jsx,ts,tsx}",
        "features/**/*.{js,jsx,ts,tsx}",
        "hooks/**/*.{js,jsx,ts,tsx}",
        "lib/**/*.{js,jsx,ts,tsx}",
        uiSrcGlob,
      ],
      useCSSLayers: { before: ["arene.base"] },
    },
    autoprefixer: {},
  },
};

export default config;

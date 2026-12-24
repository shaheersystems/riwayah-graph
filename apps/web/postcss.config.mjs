import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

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
        "theme/**/*.{js,jsx,ts,tsx}",
      ],
      useCSSLayers: { before: ["arene.base"] },
    },
    autoprefixer: {},
  },
};

export default config;

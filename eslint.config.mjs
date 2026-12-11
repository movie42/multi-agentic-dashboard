import { defineConfig, globalIgnores } from "eslint/config";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const CLIENT_LAYERS = ["shared", "entities", "features", "widgets", "views"];
const SLICED = ["entities", "features", "widgets", "views"];

const deepSliceImport = {
  regex: "^@/client/(entities|features|widgets|views)/[^/]+/.+",
  message: "Import a slice through its public API (index.ts), not its internal files.",
};

function restrict(files, patterns) {
  return {
    files,
    rules: { "no-restricted-imports": ["error", { patterns }] },
  };
}

const clientBase = [
  { group: ["@/server", "@/server/*"], message: "Client code cannot import server code; share types through @/common." },
  { group: ["node:*"], message: "Client code runs in the browser." },
  deepSliceImport,
];

const layerRules = CLIENT_LAYERS.map((layer, index) => {
  const higher = CLIENT_LAYERS.slice(index + 1).map((above) => `@/client/${above}`);
  const sameLayer = SLICED.includes(layer) ? [`@/client/${layer}/*`] : [];
  const forbidden = [...higher.flatMap((path) => [path, `${path}/*`]), ...sameLayer];
  return restrict(
    [`src/client/${layer}/**`],
    [
      ...clientBase,
      ...(forbidden.length > 0
        ? [{ group: forbidden, message: `FSD: "${layer}" may import only lower layers, and other slices of its own layer never.` }]
        : []),
    ],
  );
});

const mutableCollection =
  "VariableDeclarator:not([id.typeAnnotation.typeAnnotation.typeName.name=/^Readonly(Set|Map)$/]) > NewExpression[callee.name=/^(Map|Set|WeakMap|WeakSet)$/]";

const strictness = {
  files: ["**/*.ts", "**/*.tsx", "**/*.mts"],
  rules: {
    "no-empty": ["error", { allowEmptyCatch: false }],
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "no-restricted-syntax": [
      "error",
      { selector: "VariableDeclaration[kind='let']", message: "Use const. A parser, stream buffer or position loop may keep let with a line-level disable and its reason." },
      ...["Program", "Program > ExportNamedDeclaration"].map((parent) => ({
        selector: `${parent} > VariableDeclaration > ${mutableCollection}`,
        message: "Module-level mutable collections are shared state; keep them in a class instance from services(), or type a lookup table as ReadonlySet/ReadonlyMap.",
      })),
    ],
  },
};

const testFiles = ["**/*.test.ts", "**/*.test.tsx", "test/**", "e2e/**"];

const routeServerMessage = "src/server/http/routes is the HTTP entry: call services() from @/server/container; move server internals behind a service method.";

// The React, hooks and accessibility rules eslint-config-next turned on, without its Next-only rules.
const reactRules = {
  files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
  plugins: { react, "react-hooks": reactHooks, "jsx-a11y": jsxA11y },
  languageOptions: { globals: { ...globals.browser, ...globals.node } },
  settings: { react: { version: "detect" } },
  rules: {
    ...react.configs.recommended.rules,
    ...reactHooks.configs.recommended.rules,
    "react/no-unknown-property": "off",
    "react/react-in-jsx-scope": "off",
    "react/prop-types": "off",
    "react/jsx-no-target-blank": "off",
    "jsx-a11y/alt-text": ["warn", { elements: ["img"] }],
    "jsx-a11y/aria-props": "warn",
    "jsx-a11y/aria-proptypes": "warn",
    "jsx-a11y/aria-unsupported-elements": "warn",
    "jsx-a11y/role-has-required-aria-props": "warn",
    "jsx-a11y/role-supports-aria-props": "warn",
  },
};

const eslintConfig = defineConfig([
  ...tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": "warn", "@typescript-eslint/no-unused-expressions": "warn" } },
  reactRules,
  strictness,
  { files: testFiles, rules: { "@typescript-eslint/consistent-type-assertions": "off", "no-restricted-syntax": "off" } },
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  restrict(["src/server/**"], [{ group: ["@/client", "@/client/*"], message: "Server code cannot import client code." }]),
  restrict(
    ["src/common/**"],
    [{ group: ["@/server", "@/server/*", "@/client", "@/client/*", "node:*"], message: "@/common is shared by server and client and imports neither." }],
  ),
  ...layerRules,
  restrict(
    ["src/client/app/**"],
    [
      ...clientBase,
      { group: ["@/client/*", "!@/client/views", "!@/client/views/*", "!@/client/shared", "!@/client/shared/ui", "!@/client/shared/ui/*"], message: "The app entry assembles @/client/views and app-wide pieces in @/client/shared/ui only." },
    ],
  ),
  restrict(
    ["src/server/http/routes/**"],
    [
      { group: ["@/server/*", "!@/server/container"], message: routeServerMessage },
      { group: ["@/client", "@/client/*"], message: "API routes never import browser code; it would land in the server bundle." },
    ],
  ),
  globalIgnores(["build/**", "dist/**", "e2e/.tmp/**"]),
]);

export default eslintConfig;

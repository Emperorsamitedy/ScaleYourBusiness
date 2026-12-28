import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  // mockups/ and public/ are browser design scratch, not app code.
  // .vercel/ holds `vercel build` output — thousands of generated files
  // that once turned a clean lint into 4,380 errors.
  {
    ignores: [
      "node_modules/",
      ".next/",
      ".vercel/",
      "productos/",
      "next-env.d.ts",
      "mockups/",
      // The scripts that drew the approved chart designs; nothing in the app runs them.
      "specs/chart-screens/",
      "public/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  prettier,
);

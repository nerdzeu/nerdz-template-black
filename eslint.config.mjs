import js from "@eslint/js";
import globals from "globals";

export default [
    // vendored third-party jQuery plugins are not linted
    { ignores: ["js/jquery.atwho.js", "js/jquery.caret.js", "js/jquery.unveil.js", "**/*.jsmin.js", "node_modules/**", ".ci-out/**", ".lighthouseci/**"] },
    js.configs.recommended,
    {
        files: ["js/**/*.js"],
        languageOptions: {
            ecmaVersion: 5,
            sourceType: "script",
            globals: { ...globals.browser, ...globals.jquery, N: "writable",  }
        },
        rules: {
            "no-unused-vars": ["error", { caughtErrorsIgnorePattern: "^ignore" }]
        }
    },
    {
        files: ["ci/**/*.{js,mjs,cjs}", "*.mjs"],
        // page.evaluate() callbacks run in the browser
        languageOptions: { ecmaVersion: "latest", globals: { ...globals.node, ...globals.browser } }
    },
    {
        files: ["ci/**/*.cjs"],
        languageOptions: { sourceType: "commonjs" }
    }
];

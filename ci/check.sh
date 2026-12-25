#!/usr/bin/env bash
# Every check the CI runs, in the same order. Exits non-zero on the first failure.
#
#   ci/check.sh            all checks
#   ci/check.sh lint       only the static ones (no Docker, no browser)
#   ci/check.sh site       only the ones about the site serving this template: stack, render,
#                          PHP log, HTML (no lint, no Lighthouse). nerdz.eu's CI runs this,
#                          with NERDZ_SRC set to the checkout under test.
#
# Needs: Docker, Node.js (npm ci done), Chrome or Chromium (CHROME_PATH to override).
# KEEP_STACK=1 leaves the containers running afterwards; see ci/stack.sh for the other settings.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

step() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

MODE=${1:-all}
case "$MODE" in all | lint | site) ;; *) echo "usage: $0 [lint|site]" >&2; exit 2 ;; esac

if [ "$MODE" != site ]; then
    step "CSS: stylelint"
    npx --no-install stylelint "css/**/*.css"

    step "JS: eslint"
    npx --no-install eslint .

    step "template.values: parses, and every CSS and JS file it names exists"
    node -e '
    const fs = require("fs");
    // the core strips comments before decoding it
    const src = fs.readFileSync("template.values", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const cfg = JSON.parse(src);
    const missing = [];
    const file = (f) => /^https?:/.test(f) || fs.existsSync(f) || missing.push(f);
    // entries are a path, or a list of paths plus { "lang": [...keys] }
    const walk = (v) => typeof v === "string" ? file(v) : Array.isArray(v) ? v.forEach(walk) :
        v && typeof v === "object" ? Object.entries(v).forEach(([k, x]) => k !== "lang" && walk(x)) : 0;
    walk(cfg.css);
    walk(cfg.js);
    // the language files are optional (the core merges them in only when they exist),
    // but one that exists must parse
    for (const lang of fs.readdirSync("langs")) {
        const f = cfg.langs.default.replace("%lang%", lang);
        if (fs.existsSync(f)) {
            JSON.parse(fs.readFileSync(f, "utf8"));
        }
    }
    if (missing.length) {
        console.error("missing files:", missing.join(", "));
        process.exit(1);
    }
    // the strings the JS reads (N.getLangData().KEY) are the ones listed in "lang": any
    // other is undefined on the page
    const listed = new Set();
    const keys = (v) => Array.isArray(v) ? v.forEach(keys) : v && typeof v === "object" ?
        Object.entries(v).forEach(([k, x]) => k === "lang" && Array.isArray(x) ? x.forEach((s) => listed.add(s)) : keys(x)) : 0;
    keys(cfg.js);
    const unlisted = new Set();
    for (const f of fs.readdirSync("js").filter((f) => f.endsWith(".js") && !f.endsWith(".min.js"))) {
        for (const m of fs.readFileSync("js/" + f, "utf8").matchAll(/getLangData\(\)\.([A-Z_]+)/g)) {
            listed.has(m[1]) || unlisted.add(m[1]);
        }
    }
    if (unlisted.size) {
        console.error("strings the JS reads but template.values does not list:", [...unlisted].join(", "));
        process.exit(1);
    }
    console.log("ok");'
fi

if [ "$MODE" = lint ]; then
    exit 0
fi

if [ -z "${KEEP_STACK:-}" ]; then
    trap 'ci/stack.sh down' EXIT
fi

step "stack: nerdz.eu + postgres + php + TLS"
ci/stack.sh up

step "render: every page, guest and logged in, 1440px and 1024px"
node ci/render.mjs

php_log_empty() {
    step "PHP: the error logs (PHP's and the site's data/error.log) must be empty"
    for f in $(ci/stack.sh logpath); do
        if [ -s "$f" ]; then
            ci/stack.sh logs
            echo "PHP or the site logged errors, warnings or deprecations (above)" >&2
            exit 1
        fi
    done
    echo "ok"
}
php_log_empty

step "HTML: html-validate on the served pages and AJAX fragments"
npx --no-install html-validate ".ci-out/html/**/*.html"
echo "ok ($(find .ci-out/html -name '*.html' | wc -l) documents)"

if [ "$MODE" = site ]; then
    step "all site checks passed"
    exit 0
fi

step "Lighthouse"
rm -rf .lighthouseci .ci-out/lighthouse
if ! npx --no-install lhci autorun --config=ci/lighthouserc.cjs; then
    # which elements: the assertions print only the scores
    node ci/lh-failures.cjs
    exit 1
fi
php_log_empty

step "all checks passed"

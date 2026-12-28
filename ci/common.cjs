// Settings shared by the render check (render.mjs) and Lighthouse (lighthouserc.cjs).
// Defaults match ci/stack.sh.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const WORK = process.env.NERDZ_CI_DIR ||
    path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "nerdz-template-ci");
const TLS_PORT = process.env.NERDZ_CI_TLS_PORT || "58443";

function chromePath() {
    const candidates = [
        process.env.CHROME_PATH,
        "/usr/bin/google-chrome-stable",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    ];
    const found = candidates.find((p) => p && fs.existsSync(p));
    if (!found) {
        throw new Error("Chrome not found: set CHROME_PATH");
    }
    return found;
}

function spki() {
    return fs.readFileSync(path.join(WORK, "tls", "spki"), "utf8").trim();
}

// *.local.nerdz.eu -> the local Caddy; trust only the stack's own certificate.
function chromeFlags() {
    const flags = [
        `--host-resolver-rules=MAP *.local.nerdz.eu 127.0.0.1:${TLS_PORT}`,
        `--ignore-certificate-errors-spki-list=${spki()}`,
        "--no-first-run"
    ];
    if (process.env.CI) {
        // GitHub's Ubuntu runners block the user namespaces Chrome's sandbox needs
        flags.push("--no-sandbox");
    }
    return flags;
}

const BASE = "https://www.local.nerdz.eu";
const USER = { username: "tester", password: "tester123" };

// Pages checked for both roles. "guest" pages are rendered without a session.
const PAGES = {
    guest: [
        "/index.php",
        "/reset.php",
        "/information.php",
        "/faq.php",
        "/terms.php",
        "/stats.php",
        "/applications.php",
        "/rank.php",
        "/formatting.php",
        "/tester.",
        "/tester.media",
        "/compilers:"
    ],
    user: [
        "/home.php",
        "/tester.",
        "/ada.",
        "/tester.followers",
        "/tester.interactions",
        "/tester.2",
        "/compilers:",
        "/compilers:members",
        "/NERDZilla:",
        "/pm.php",
        "/preferences.php",
        "/application.php",
        "/oauth2/authorize.php",
        "/oauth2/authorize.php?client_id=3&response_type=code&scope=profile:read&redirect_uri=https%3A%2F%2Fexample.com%2Fcb3",
        "/bookmarks.php",
        "/bookmarks.php?project=1",
        "/tester.media",
        "/ada.media",
        "/search.php?q=css",
        "/search.php?q=%23css",
        "/search.php?q=compile",
        "/userslist.php",
        "/userslist.php?show=online&sort=active",
        "/projectslist.php",
        "/stats.php",
        "/applications.php",
        "/rank.php",
        // the last: its check writes a post
        "/issue:"
    ]
};

// Pages audited by Lighthouse (a representative subset: it is slow).
const LIGHTHOUSE = {
    guest: ["/index.php", "/information.php"],
    user: ["/home.php", "/tester.", "/compilers:", "/pm.php", "/preferences.php"]
};

module.exports = { WORK, TLS_PORT, BASE, USER, PAGES, LIGHTHOUSE, chromePath, chromeFlags };

// LHCI runs this before auditing each URL: guest pages are audited without a session,
// the others logged in as the test user.
const { BASE, USER, LIGHTHOUSE } = require("./common.cjs");

module.exports = async (browser, { url }) => {
    const page = await browser.newPage();
    try {
        if (LIGHTHOUSE.guest.some((p) => url === BASE + p)) {
            const cdp = await page.createCDPSession();
            await cdp.send("Network.clearBrowserCookies");
            return;
        }
        await page.goto(BASE + "/index.php", { waitUntil: "networkidle0" });
        if (await page.$("#logout")) {
            return;
        }
        await page.type("#loginfrm input[name=username]", USER.username);
        await page.type("#loginfrm input[name=password]", USER.password);
        await Promise.all([
            page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
            page.click("#loginfrm input[type=submit]")
        ]);
        if (!(await page.$("#logout"))) {
            throw new Error("Lighthouse login failed");
        }
    } finally {
        await page.close();
    }
};

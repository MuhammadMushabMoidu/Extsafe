# Extsafe

Extsafe reviews the permissions, site access, and JavaScript of browser extension packages selected by the user. The web app processes files in a local worker. The browser companion lists installed extensions after the user grants inventory access.

## Run the web scanner

From the project directory, use Node.js 26 LTS and run:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Paste a Firefox Add-ons listing to fetch and scan its public package from Mozilla. Chrome and Edge links show how to get a developer-supplied package or review an extension already installed. Use **How do I get an extension file?** for step-by-step guidance, or **Try a sample** for a preview. Saved reports stay in the browser that saved them.

## Run the desktop tool

Open **Desktop tool** on the website. On Windows, double-click the downloaded `.exe` or run it from PowerShell in your download folder. On macOS or Linux, extract `Extsafe-macOS-Linux.zip`, open a terminal in its `Extsafe` folder, and run `sh ./start.sh`. That command picks the build for your system and processor. The tool opens the scanner in your default browser, and the scan begins when the page opens. If the browser stays closed, open the private address printed by the tool.

The tool reads browser profiles for the signed-in OS user. It checks standard Chromium profile locations, supported Snap and Flatpak paths, and Firefox profiles registered in `profiles.ini`. It checks the latest local Chromium folder and Firefox extension packages and folders found on disk. Disabled or retained copies may appear. Expand **Browsers detected** after a scan to see the profile counts, how many extension files were queued, and where access was limited. Safari and system-wide packages can use the web scanner when you have a file. Select **Finish and close tool** to end the private local session after exporting any reports you need.

For a custom browser profile, append `--chromium-profile "path to profile"` or `--firefox-profile "path to profile"` to the terminal command. Extsafe checks that folder in addition to the automatically detected profiles.

The desktop results open on the group that needs attention first. Use **All** to see the full list, or **Not fully checked** to find skipped or partly checked entries. Each report explains why the access matters and suggests what to check. Expand **Show evidence** or **Technical details** for file names, permission identifiers, and scan coverage.

Build website assets and desktop downloads with Go 1.25 or newer installed.

```sh
npm run build:desktop
```

The command creates Windows, macOS, and Linux downloads for x64 and ARM64 under `apps/web/dist/downloads`. It also creates the combined Mac/Linux ZIP with an automatic launcher. The desktop builds are unsigned development builds. Public distribution needs platform signing and smoke tests on the target operating systems.

## Build the browser companion

```sh
npm run build:extensions
```

| Browser | Build folder | Local installation |
| --- | --- | --- |
| Chrome | `apps/extension/.output/chrome-mv3` | Open `chrome://extensions`, enable developer mode, and select **Load unpacked**. |
| Edge | `apps/extension/.output/edge-mv3` | Open `edge://extensions`, enable developer mode, and select **Load unpacked**. |
| Firefox 140 or newer | `apps/extension/.output/firefox-mv3` | Open `about:debugging#/runtime/this-firefox` and select **Load Temporary Add-on**. Choose the generated `manifest.json`. |

Open the Extsafe popup and select **Review installed extensions** to request inventory access. The popup displays the data the browser provides for that profile. For source-level evidence, scan a matching package in the web app. Safari users can use the web scanner.

## Build and verify

```sh
npm run check
npm run check:extension
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
npm run test:desktop
```

The deployable web files are under `apps/web/dist`. `npm run preview` serves the production build locally with its security headers. The GitHub Pages workflow builds and tests the site and desktop downloads before publishing from `main`. Set the publishing source to **GitHub Actions** under **Settings → Pages**. The `wrangler.jsonc` file also supports Cloudflare Workers Static Assets deployments.

## Scan scope

The current rules inspect declared Manifest V2 and V3 access and selected static JavaScript patterns. A low-priority result does not guarantee safety. Publisher signature verification, live behavior, additional store support, and AI explanations are tracked in the [rebuild plan](docs/rebuild-plan.md).

Developed by [Muhammad Mushab Moidu](https://github.com/MuhammadMushab).

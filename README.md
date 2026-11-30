# Extsafe

Extsafe helps you decide whether a browser extension’s permissions make sense for what it does. It checks the extension’s files and explains which permissions or findings to look at first.

[Open the web scanner](https://muhammadmushabmoidu.github.io/Extsafe/) · [Download the desktop tool](https://muhammadmushabmoidu.github.io/Extsafe/#tool) · [How scans work](https://muhammadmushabmoidu.github.io/Extsafe/#methodology)

## Choose how to scan

| What you have | What to do |
| --- | --- |
| A Firefox Add-ons link | Select **Store link**, paste the public listing, and choose **Check link**. Extsafe attempts to retrieve the package from Mozilla and scans it in your browser. If the download is unavailable, save the XPI from the listing and choose it under **Extension file**. |
| A Chrome Web Store or Microsoft Edge Add-ons link | Select **Store link** for instructions. Use a package supplied by the developer, or use the desktop tool if the extension is already installed. |
| An extension file | Select **Extension file** and choose a CRX3, XPI, ZIP, or `manifest.json` file. Packages can be up to 20 MiB. A manifest on its own shows declared access and gives a limited report. |
| Extensions already installed on a computer | Use the **Desktop tool**. It looks for browser profiles and starts scanning after the local report opens. |
| No file or link yet | Select **Try a sample** to explore an example report. |

**How do I get an extension file?** on the scanner page walks you through the options. You can use the web scanner on a phone if you have a supported file or a Firefox Add-ons link. A web page needs you to select a file and cannot read the installed extensions on your computer by itself.

## Scan installed extensions with the desktop tool

Open the [Desktop tool page](https://muhammadmushabmoidu.github.io/Extsafe/#tool), choose your computer, and select **Download Extsafe**.

### Linux and macOS

1. Choose **Linux · Recommended** or **macOS · Recommended**. The download works on x64 and ARM64. The platform-specific ZIPs use the same steps.
2. Extract the ZIP. In the newly extracted folder, look for a file named `start.sh`.
3. Open Terminal in that folder. On Linux, if your file manager has **Open in Terminal**, use it inside the folder. You can also open Terminal and use `cd` with the folder’s full path in quotes.
4. Use **Copy command** on the desktop tool page, or type the command below. In Terminal, press **Enter** to run it.

   ```sh
   sh start.sh
   ```

`sh` runs `start.sh`, the file that starts Extsafe.

In WSL, run the command in your Linux terminal. The tool checks browser profiles inside Linux. Use the Windows download for extensions installed in Windows browsers.

### Windows

Double-click the downloaded `.exe` in Downloads. Choose **Intel or AMD** or **ARM** based on **Settings → System → About → System type**.

### Open the scan results

Keep the tool open while the report loads. If your browser stays closed, copy the full private report address from the tool and paste it into your browser. The scan starts when the page loads.

Start with **Review first**. Open **Browsers detected** for coverage and **All** for the full extension list. Select **Export results** to save a JSON copy before choosing **Finish and close tool**.

The tool looks for Chrome, Edge, Firefox, Chromium, Brave, Vivaldi, and Opera in standard locations for the signed-in OS user. It also checks supported Snap and Flatpak locations. The tool reads local files, so a retained copy of a disabled extension can appear. Safari is outside automatic desktop discovery.

For a profile in a custom location, append `--chromium-profile "path to profile"` or `--firefox-profile "path to profile"` to the launch command. To find the correct folder, check **Profile Path** at `chrome://version` or **Root Directory** at `about:profiles`.

Desktop downloads are unsigned previews. The Windows x64 and Linux launch flows have been tested. macOS and Windows ARM builds are available, with native launch testing still pending.

## Read and save a report

| Result | What it tells you |
| --- | --- |
| **Review first** | Start here. The report found access that can substantially affect the browser, or multiple findings worth checking together. |
| **Check access** | Compare what the extension can access with what you use it for. For example, a dark-mode extension may need access across many websites. |
| **Not fully checked** | Open the report to see which files were missing or skipped. Scan the full package if you only checked a manifest. |
| **No major concerns** | The checks found no major concerns in the files Extsafe could read. |

Each report explains the main concern and suggests what to check. Expand **Show evidence** for the file or permission behind a finding, or **Technical details** for scan coverage. In the web scanner, use **Save to history** to keep a report in the current browser, **Compare permissions** to review changes against an earlier report for the same extension, or **Export JSON** to keep a copy. You can remove saved reports from **History**.

## Scan coverage and privacy

- Extsafe reads Manifest V2 and V3 permissions, requested site access, and selected JavaScript patterns. It reads extension files as data without running them.
- Files selected in the website are processed in a local browser worker. The desktop tool serves its reports on a private address on your computer. The Firefox link option contacts Mozilla to retrieve the public listing and package.
- Reports describe what the scan could inspect. They cannot certify that an extension is safe or verify its publisher. Behavior that only occurs while an extension is running, including code fetched later, is outside the scan.

## Run from source

Use Node.js 26 as in GitHub Actions. Go 1.25 or newer is needed for desktop builds.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The [test and publish workflow](.github/workflows/pages.yml) lists the checks run before updates go live.

| Command | What it does |
| --- | --- |
| `npm run check` and `npm test` | Run web type checks and scanner unit tests. |
| `npx playwright install chromium firefox webkit` and `npm run test:e2e` | Install browser test engines and run the end-to-end suite. Run `npm run build` first. |
| `npm run build` | Build the static website in `apps/web/dist`. |
| `npm run build:desktop` | Build the website and stage Windows, macOS, and Linux downloads in `apps/web/dist/downloads`. |
| `npm run test:desktop` | Check the native desktop scan using the build for the current machine. Run after building the desktop downloads and installing Chromium for Playwright. On macOS, Linux, or Windows ARM, set `EXTSAFE_DESKTOP_BINARY` to the extracted executable for your system. |
| `npm run check:extension` and `npm run build:extensions` | Check and build the optional browser companion for Chrome, Edge, and Firefox. |

Run `go test ./...` from `apps/desktop` for the Go tests. Run `npm run preview` from the repository root to open the production web build locally.

### Optional browser companion

Build it with `npm run build:extensions`, then load the build for your browser.

| Browser | Install the local build |
| --- | --- |
| Chrome | Open `chrome://extensions`, enable **Developer mode**, and use **Load unpacked** with `apps/extension/.output/chrome-mv3`. |
| Edge | Open `edge://extensions`, enable **Developer mode**, and use **Load unpacked** with `apps/extension/.output/edge-mv3`. |
| Firefox 140 or newer | Open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose `apps/extension/.output/firefox-mv3/manifest.json`. |

Open the Extsafe popup and select **Review installed extensions** to grant inventory access. The popup shows what the browser reports for that profile. Use the website or desktop tool when you want to check extension files.

Developed by [Muhammad Mushab Moidu](https://github.com/MuhammadMushabMoidu).

# Calque

**Compare two web pages side by side, scrolled together.** A mockup and its build, a site before and after a redesign, staging and production.

[Français](README.fr.md)

![Calque showing a mockup and its build side by side](docs/screenshot.jpg)

## Features

- **Synchronized scrolling** — scroll one page, the other follows. By pixels, or by percentage when the pages differ in height.
- **Overlay** — lay Screen 1 over Screen 2 at any opacity, like tracing paper. Gaps show up twice.
- **Simulated screen sizes** — 1920, 1440, 1280, 1024, 768 or 375 px, applied to both pages, even in a narrow pane.
- **Opens what you work with** — local files (path, `file://` or drag and drop), `localhost`, self-signed certificates on localhost only, live sites.
- **Linked pages** — open a page in one screen, the other opens the matching page: `contact.html` in the mockup, `/contact/` on the site.
- **Auto-reload for local files** — edit your mockup's HTML or CSS, the screen reloads by itself and keeps its scroll position.
- **Projects** — save a pair of URLs under a name and switch between projects in one click.
- **Browser-style navigation** — back, forward and reload buttons on each screen.
- **Adjustable split**, reload both pages at once, remembers your last URLs and settings.
- **English and French**, following your system language.

![Overlay mode: the build's headline is 6 px too big](docs/overlay.jpg)

## Download

Get the latest version from the [Releases page](https://github.com/julien-budin/calque/releases/latest):

| System | File |
|---|---|
| macOS 12+ (Apple silicon and Intel) | `Calque-mac.dmg` |
| Windows 10 and 11 (x64 and ARM) | `Calque-windows-setup.exe` |
| Linux x64 | `Calque-linux-x86_64.AppImage` |
| Linux ARM64 | `Calque-linux-arm64.AppImage` |

Calque is free and isn't signed by Apple or Microsoft, so your system asks for confirmation the first time:

- **macOS** — open the app once, then System Settings › Privacy & Security › *Open Anyway*. Or run `xattr -dr com.apple.quarantine /Applications/Calque.app`.
- **Windows** — on the SmartScreen warning, click *More info*, then *Run anyway*.
- **Linux** — `chmod +x Calque-linux-*.AppImage`, then run it. If nothing happens, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04).

Checksums are in `SHA256SUMS.txt` on each release.

## Shortcuts

| Action | macOS | Windows / Linux |
|---|---|---|
| Back / Forward (active screen) | ⌘[ / ⌘] | Alt+← / Alt+→ |
| Reload both pages | ⌘R | Ctrl+R |
| Turn sync on or off | ⌘S | Ctrl+S |
| Toggle overlay | ⌘O | Ctrl+O |
| Developer tools, Screen 1 / 2 | ⌥⌘1 / ⌥⌘2 | Alt+Ctrl+1 / 2 |

## Build from source

Requires Node.js 20 or later.

```bash
git clone https://github.com/julien-budin/calque.git
cd calque
npm install
npm start
```

Package the app:

```bash
npm run pack        # macOS .app for your machine → dist/
npm run dist        # macOS universal .dmg
npm run dist:win    # Windows installer (x64 + ARM), builds from macOS too
npm run dist:linux  # Linux AppImages (x64 + ARM64)
npm run release     # all of the above, collected in release/ with checksums
```

Settings are stored in `settings.json` in the app's user data folder (`~/Library/Application Support/Calque` on macOS).

## How it works

Electron app, plain JavaScript, no front-end framework. Each page runs in its own `WebContentsView` with context isolation; a small preload script reports scroll positions to the main process, which forwards them to the other page. Positions received from the other page aren't sent back, which prevents feedback loops.

## Privacy

Calque never sends the pages you compare, their URLs or their content. It makes two small requests of its own, both of which can be turned off in the View menu:

- **Update check** — at launch, asks GitHub for the latest release to show a discreet “Version x.y available” badge.
- **Anonymous usage statistics** — three events sent to [Umami](https://umami.is) (no cookies, no personal data): first launch, each launch, and once per session when two pages are compared. Each carries only the OS, processor type, app version and language.

## License

[MIT](LICENSE) © Julien Budin

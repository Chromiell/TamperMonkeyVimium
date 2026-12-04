# Vimium Scroll

A small Tampermonkey userscript that makes `h`/`j`/`k`/`l` scroll the container you are looking at — horizontally and vertically — instead of only the page.

**Repository:** [github.com/Chromiell/TamperMonkeyVimiumScroll](https://github.com/Chromiell/TamperMonkeyVimiumScroll)

Vimium's scroll commands target Vimium's *activated element* — the last element it saw a real click on — and fall back to the document. They never consult `document.activeElement`, so on pages whose scrolling lives in an inner `overflow` container (data grids, tables, code panes, modals, carousels) they scroll the wrong thing or do nothing. Native arrow keys work because browser scrolling follows focus.

This script restores the expected behaviour on both axes: it finds the nearest scrollable ancestor of the focused element, the element under the pointer, or the last clicked element, and scrolls that. If none exists, it scrolls the page. There are no per-site selectors.

## 🚀 Key Features

- **Two axes:** `h`/`l` for horizontal, `j`/`k` for vertical, and `d`/`u` for half-page vertical jumps.
- **Vimium-Style Smoothing:** Animated with `requestAnimationFrame`. A tap settles in about 100 ms and holding scrolls continuously, without waiting for the OS key-repeat delay. The defaults mirror Vimium's 60 px scroll step.
- **Three target sources:** The focused element, the element under the pointer, and the last clicked element, in that order.
- **Shadow DOM Aware:** Walks through `composedParent` and descends `shadowRoot.activeElement`, so grids inside web components are covered.
- **Focus Friendly:** Focusing a checkbox, radio, or button and pressing a scroll key still works. Typing in text inputs, textareas, selects, and contenteditables is left untouched.
- **Vimium Safe:** `Alt+h`/`Alt+j`/`Alt+k`/`Alt+l` are conflict-free bindings, and the script pauses while Vimium's hint overlay is on screen, so hint labels keep working.
- **Page Fallback:** With no scrollable container nearby, it scrolls the page exactly like the native arrow keys would.
- **No Dependencies:** Plain DOM APIs, `@grant none`, safe to use alongside other userscripts.

## 🛠️ Installation Guide

### 1. Install a Userscript Manager

Install **Tampermonkey** or **Violentmonkey**:

- [Tampermonkey for Chrome / Brave / Edge](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- [Tampermonkey for Firefox](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/)

### 2. One-Click Installation

Once the extension is installed, click the link below to let Tampermonkey parse and install the script automatically:

👉 **[Click here to Install/Update the Script](https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumScroll/refs/heads/main/vimium-scroll.user.js)**

Tampermonkey opens its installation screen and shows the script header. Click **Install**.

### Manual Installation

1. Open the Tampermonkey dashboard.
2. Go to **Utilities → Import from file**.
3. Select `vimium-scroll.user.js`.

Alternatively, create a new script and paste the contents of `vimium-scroll.user.js`.

## 💡 How to Use

### Zero configuration: `Alt+h` / `Alt+j` / `Alt+k` / `Alt+l`

Vimium does not bind these combinations, so they always reach the script. Hover the table, pane, or modal you want to move (or focus something inside it) and press:

- **Alt+h / Alt+l** — scroll left / right
- **Alt+j / Alt+k** — scroll down / up

### Plain `h` / `j` / `k` / `l`

Vimium consumes the plain keys before the script can see them. To let the script handle them everywhere, open Vimium's options, go to **Custom key mappings**, and add:

```vim
unmap h
unmap l
unmap j
unmap k
unmap d
unmap u
```

Then reload the page. `h`/`j`/`k`/`l` scroll the nearest scrollable container on the matching axis, and `d`/`u` do half-page vertical jumps. When there is no inner container, they scroll the page, so they effectively replace Vimium's own scrolling. Remove any `unmap` line for a key you want to leave with Vimium.

### Hover and focus hints

If you also use the companion [Vimium Hover Bridge](https://github.com/Chromiell/TamperMonkeyVimiumHoverBridge), add these to Vimium's custom key mappings so menus that open on hover or focus work with hints:

```vim
map e LinkHints.activateMode action=hover
map E LinkHints.activateMode action=focus
```

### Target resolution

The script resolves the scroll target in this order:

1. The focused element (`document.activeElement`, including open shadow roots).
2. The element currently under the pointer.
3. The last element clicked.
4. The page itself.

That means it works whether you Tab into the grid, click a cell, or just leave the mouse over the table.

## ⚙️ Configuration

Three values control the feel. The defaults are tuned to match Vimium with **Scroll step size 60 px** and **Use smooth scrolling** enabled:

```js
const STEP = 60;         // Pixels added to the target on each step key press.
const HOLD_SPEED = 960;  // Pixels per second while a key is held.
const SMOOTH_TAU = 33;   // Easing time constant in ms. Smaller is snappier.
```

- `STEP` is the distance a single `h`/`j`/`k`/`l` press travels. Raise it if 60 px feels too short on a very wide table.
- `HOLD_SPEED` is the continuous speed while a key is down. Vimium's calibrated hold speed with a 60 px step works out to roughly 960 px/s.
- `SMOOTH_TAU` controls the ease-out. At the default, a step is ~95% complete after roughly 100 ms, matching Vimium's single-step animation. Set it very small (for example `1`) for near-instant jumps.

`d`/`u` move by half of the target container's visible height. Debug logging is available at runtime; see below.

## 🔍 How It Works

```text
h / l / j / k / d / u / Alt+…
    └── keydown (window capture)
            └── pick a target: focused element → hovered element → last click
                    └── walk up the composed tree on the requested axis
                            └── first scrollable overflow container
                                    └── add STEP (or half the view) to the target
                                            └── requestAnimationFrame eases
                                                scrollLeft / scrollTop towards it
```

Each axis has its own animator, so a horizontal and a vertical animation can run at the same time without interfering. A key press never jumps the container: it moves a target ahead and the animation loop eases the scroll position towards it. Releasing the key stops adding distance and lets the animation settle. Holding the key keeps extending the target at `HOLD_SPEED`, so scrolling stays continuous instead of pausing for the operating system's key-repeat delay.

OS auto-repeat events are swallowed while a key is held: they neither add extra steps nor leak to the page, so the scroll speed stays constant when the system's repeat delay ends.

If the whole walk finds no scrollable element on that axis, the script scrolls `document.scrollingElement`, matching what the arrow keys do on a normal page.

The `overflow` check is intentionally narrow: `auto`, `scroll`, and `overlay` are treated as real scrollers. `overflow: hidden` is used only as a fallback, because some grids hide the native scrollbar but still drive `scrollTop`/`scrollLeft` themselves.

## 🐞 Debugging

Enable console logging from the page console:

```js
localStorage.setItem("vimiumScrollDebug", "1");
```

Then reload the page and look for `[Vimium Scroll]` messages, which report the axis, the element being scrolled, and the resulting target. Disable it with:

```js
localStorage.removeItem("vimiumScrollDebug");
```

## 🔄 Automatic Updates

The script's `@updateURL` and `@downloadURL` point to the `main` branch of this repository, so Tampermonkey fetches a new version automatically whenever one is pushed.

To check manually, open **Tampermonkey → Utilities → Check for userscript updates**.

## ⚠️ Limitations

- **Vimium owns `h`/`j`/`k`/`l` by default.** Either use the `Alt` bindings, or `unmap` the plain keys in Vimium. The script cannot intercept a key that Vimium has already consumed.
- **`Alt+d` / `Alt+u` are not bound** because browsers use those combinations (for example, `Alt+D` focuses the address bar). Use plain `d`/`u` after unmapping them in Vimium.
- **`gg` / `G` are not bridged.** They are still handled by Vimium and target the page.
- **Native scrolling only.** Elements that fake scrolling with `transform` and never change `scrollTop`/`scrollLeft` are not covered. The same applies to canvases and fully virtualized panes that do not expose a scrollable element.
- **Shadow roots must be open.** `document.activeElement` and the parent walk cannot see into closed shadow trees.
- **The page is the final fallback.** If no container is found, the script scrolls the document on that axis, exactly as the arrow keys would.
- **Not a Vimium replacement.** It only adds scrolling; every other Vimium binding is untouched.

## 📄 License

MIT License. See [LICENSE](LICENSE).

# Vimium Horizontal Scroll

A small Tampermonkey userscript that makes `h`/`l` scroll the horizontal container you are looking at — not just the page.

**Repository:** [github.com/Chromiell/TamperMonkeyVimiumHorizontalScroll](https://github.com/Chromiell/TamperMonkeyVimiumHorizontalScroll)

Vimium's `h`/`l` are bound to `scrollLeft`/`scrollRight`. Those commands scroll Vimium's *activated element* — the last element it saw a real click on — and fall back to the document. They never consult `document.activeElement`, so on pages whose horizontal scrolling lives in an inner `overflow-x` container (data grids, tables, code panes, carousels) they do nothing. Native arrow keys work because browser scrolling follows focus.

This script restores the expected behaviour generically: it finds the nearest horizontally scrollable ancestor of the focused element, the element under the pointer, or the last clicked element, and scrolls it. If none exists, it scrolls the page. There are no per-site selectors.

## 🚀 Key Features

- **Generic:** Works with any native horizontal scroller on any site. No selector list, no per-site configuration.
- **Vimium-Style Smoothing:** Animated with `requestAnimationFrame`. A tap settles in about 100 ms and holding scrolls continuously, without waiting for the OS key-repeat delay. The defaults mirror Vimium's 60 px scroll step.
- **Three target sources:** The focused element, the element under the pointer, and the last clicked element, in that order.
- **Shadow DOM Aware:** Walks through `composedParent` and descends `shadowRoot.activeElement`, so grids inside web components are covered.
- **Focus Friendly:** Focusing a checkbox, radio, or button and pressing `h`/`l` still scrolls. Typing in text inputs, textareas, selects, and contenteditables is left untouched.
- **Vimium Safe:** Uses `Alt+h`/`Alt+l` as a conflict-free binding and pauses while Vimium's hint overlay is on screen, so hint labels keep working.
- **Page Fallback:** With no horizontal container nearby, it scrolls the page exactly like the native arrow keys would.
- **No Dependencies:** Plain DOM APIs, `@grant none`, safe to use alongside other userscripts.

## 🛠️ Installation Guide

### 1. Install a Userscript Manager

Install **Tampermonkey** or **Violentmonkey**:

- [Tampermonkey for Chrome / Brave / Edge](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- [Tampermonkey for Firefox](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/)

### 2. One-Click Installation

Once the extension is installed, click the link below to let Tampermonkey parse and install the script automatically:

👉 **[Click here to Install/Update the Script](https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumHorizontalScroll/refs/heads/main/vimium-horizontal-scroll.user.js)**

Tampermonkey opens its installation screen and shows the script header. Click **Install**.

### Manual Installation

1. Open the Tampermonkey dashboard.
2. Go to **Utilities → Import from file**.
3. Select `vimium-horizontal-scroll.user.js`.

Alternatively, create a new script and paste the contents of `vimium-horizontal-scroll.user.js`.

## 💡 How to Use

### Zero configuration: `Alt+h` / `Alt+l`

Vimium does not bind `Alt+h` or `Alt+l`, so these keys always reach the script. Hover the table, pane, or carousel you want to move (or focus something inside it) and press **Alt+h** / **Alt+l**.

### Plain `h` / `l`

Vimium consumes `h`/`l` before the script can see them. To let the script handle them everywhere, open Vimium's options, go to **Custom key mappings**, and add:

```vim
unmap h
unmap l
```

Then reload the page. `h` and `l` will scroll the nearest horizontal container (or the page when there is none). This is a one-time, global change — no site-specific rules.

The script resolves the scroll target in this order:

1. The focused element (`document.activeElement`, including open shadow roots).
2. The element currently under the pointer.
3. The last element clicked.
4. The page itself.

That means it works whether you Tab into the grid, click a cell, or just leave the mouse over the table.

## ⚙️ Configuration

Three values control the feel. The defaults are tuned to match Vimium with **Scroll step size 60 px** and **Use smooth scrolling** enabled:

```js
const STEP = 60;         // Pixels added to the target on each key press.
const HOLD_SPEED = 960;  // Pixels per second while the key is held.
const SMOOTH_TAU = 33;   // Easing time constant in ms. Smaller is snappier.
```

- `STEP` is the distance a single tap travels. Raise it if 60 px feels too short on a very wide table.
- `HOLD_SPEED` is the continuous speed while the key is down. Vimium's calibrated hold speed with a 60 px step works out to roughly 960 px/s.
- `SMOOTH_TAU` controls the ease-out. At the default, a step is ~95% complete after roughly 100 ms, matching Vimium's single-step animation. Set it very small (for example `1`) for near-instant jumps.

Debug logging is available at runtime; see below.

## 🔍 How It Works

```text
h / l / Alt+h / Alt+l
    └── keydown (window capture)
            └── pick a target: focused element → hovered element → last click
                    └── walk up the composed tree
                            └── first overflow-x: auto | scroll container
                                    └── add STEP to the target
                                            └── requestAnimationFrame eases scrollLeft towards it
```

A key press never jumps the container. It moves a target `STEP` pixels ahead and an animation loop eases `scrollLeft` towards that target. Releasing the key stops adding distance and lets the animation settle. Holding the key keeps extending the target at `HOLD_SPEED`, so scrolling stays continuous instead of pausing for the operating system's key-repeat delay.

If the whole walk finds no horizontal scroller, the script scrolls `document.scrollingElement`, matching what the arrow keys do on a normal page.

The `overflow-x` check is intentionally narrow: `auto`, `scroll`, and `overlay` are treated as real scrollers. `overflow-x: hidden` is used only as a fallback, because some grids hide the native scrollbar but still drive `scrollLeft` themselves.

## 🐞 Debugging

Enable console logging from the page console:

```js
localStorage.setItem("vimiumHorizontalScrollDebug", "1");
```

Then reload the page and look for `[Vimium Horizontal Scroll]` messages, which report the element being scrolled and its resulting position. Disable it with:

```js
localStorage.removeItem("vimiumHorizontalScrollDebug");
```

## 🔄 Automatic Updates

The script's `@updateURL` and `@downloadURL` point to the `main` branch of this repository, so Tampermonkey fetches a new version automatically whenever one is pushed.

To check manually, open **Tampermonkey → Utilities → Check for userscript updates**.

## ⚠️ Limitations

- **Vimium owns `h`/`l` by default.** Either use `Alt+h`/`Alt+l`, or `unmap h` and `unmap l` in Vimium. The script cannot intercept a key that Vimium has already consumed.
- **Native scrolling only.** Elements that fake horizontal scrolling with `transform` and never change `scrollLeft` are not covered. The same applies to canvases and fully virtualized panes that do not expose a scrollable element.
- **Shadow roots must be open.** `document.activeElement` and the parent walk cannot see into closed shadow trees.
- **The page is the final fallback.** If a horizontal scroller cannot be found, the script scrolls the document horizontally, exactly as the arrow keys would.
- **Not a Vimium replacement.** It only adds horizontal scrolling; every other Vimium binding is untouched.

## 📄 License

MIT License. See [LICENSE](LICENSE).

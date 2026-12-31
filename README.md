# Vimium Scroll + Hover Bridge

A single Tampermonkey userscript that makes Vimium work on pages whose scrolling and hover menus live inside inner elements.

**Repository:** [github.com/Chromiell/TamperMonkeyVimium](https://github.com/Chromiell/TamperMonkeyVimium)

The script combines two independent halves — scrolling and the hover bridge — and you can use either feature without the other. It requires the [Vimium](https://vimium.github.io/) extension for Chrome or Firefox.

## 🚀 Key Features

### Scrolling

- **Two axes:** `h`/`l` for horizontal, `j`/`k` for vertical, and `d`/`u` for half-page vertical jumps.
- **Vimium-style smoothing:** Animated with `requestAnimationFrame`. A tap settles in about 100 ms and holding scrolls continuously, without waiting for the OS key-repeat delay. The defaults mirror Vimium's 60 px scroll step.
- **Three target sources:** The focused element, the element under the pointer, and the last clicked element, in that order.
- **Shadow DOM aware:** Walks through `composedParent` and descends `shadowRoot.activeElement`, so grids inside web components are covered.
- **Focus friendly:** Focusing a checkbox, radio, or button and pressing a scroll key still works. Typing in text inputs, textareas, selects, and contenteditables is left untouched.
- **Vimium safe:** `Alt+h`/`Alt+j`/`Alt+k`/`Alt+l` are conflict-free bindings, and the script pauses while Vimium's hint overlay is on screen, so hint labels keep working.
- **Page fallback:** With no scrollable container nearby, it scrolls the page exactly like the native arrow keys would.

### Hover bridge

- **Vimium hover bridge:** Turns Vimium's synthetic `mouseover` into the `mouseenter` events that native JS menus expect.
- **Works on any site:** No selector list. The full DOM path is bridged, so a handler on the hinted element or on any of its ancestors is reached.
- **Shadow DOM aware:** Uses `composedPath()` so triggers inside open shadow roots are included.
- **Synthetic-only:** Ignores trusted (real mouse) events, so normal hover behavior is unchanged.
- **Paired exit events:** Sends `mouseleave` when Vimium's hover mode exits, so menus close again.
- **Focus bridge:** Opens the same menus when Vimium's `action=focus` hint (or normal Tab navigation) focuses an element.
- **Duplicate protection:** Tracks active elements so moving between child elements does not repeatedly fire `mouseenter`, and shared ancestors are not left and re-entered when moving between hints.

### Both

- **No extra dependencies:** Apart from Vimium itself, it uses plain DOM APIs with `@grant none`, and is safe to use alongside other userscripts.

## 🛠️ Installation Guide

### 1. Install Vimium

This userscript extends Vimium and depends on it, so install it first:

- [Vimium for Chrome / Brave / Edge](https://chromewebstore.google.com/detail/vimium/dbepggeogbaibhgnhhndojpepiihcmeb)
- [Vimium for Firefox](https://addons.mozilla.org/en-US/firefox/addon/vimium-ff/)

### 2. Install a Userscript Manager

Install **Tampermonkey** or **Violentmonkey**:

- [Tampermonkey for Chrome / Brave / Edge](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- [Tampermonkey for Firefox](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/)

### 3. One-Click Installation

Once Vimium and the userscript manager are installed, click the link below to let Tampermonkey parse and install the script automatically:

👉 **[Click here to Install/Update the Script](https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimium/refs/heads/main/vimium-scroll-hover.user.js)**

Tampermonkey opens its installation screen and shows the script header. Click **Install**.

### Manual Installation

1. Open the Tampermonkey dashboard.
2. Go to **Utilities → Import from file**.
3. Select `vimium-scroll-hover.user.js`.

Alternatively, create a new script and paste the contents of `vimium-scroll-hover.user.js`.

## 💡 How to Use

### Scrolling with `Alt+h` / `Alt+j` / `Alt+k` / `Alt+l`

Vimium does not bind these combinations, so they always reach the script. Hover the table, pane, or modal you want to move (or focus something inside it) and press:

- **Alt+h / Alt+l** — scroll left / right
- **Alt+j / Alt+k** — scroll down / up

### Scrolling with plain `h` / `j` / `k` / `l`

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

Add these to Vimium's custom key mappings so menus that open on hover or focus work with hints:

```vim
map e LinkHints.activateMode action=hover
map E LinkHints.activateMode action=focus
```

Then:

1. Press `e` and select the button, link, or child element that opens the menu.
2. The menu opens through the bridged `mouseenter` events.
3. Press `f` to hint the menu entries, or click one normally.
4. Press `E` and select the same element to open the menu via focus.

The hover bridge is independent of the scrolling feature and works alone. If the site already listens for `mouseover` or `focus`, the bridge is still safe: the extra events are idempotent.

### Target resolution

The scroll target is resolved in this order:

1. The focused element (`document.activeElement`, including open shadow roots).
2. The element currently under the pointer.
3. The last element clicked.
4. The page itself.

That means scrolling works whether you Tab into the grid, click a cell, or just leave the mouse over the table.

## ⚙️ Configuration

### Scrolling

Three values control the feel. The defaults are tuned to match Vimium with **Scroll step size 60 px** and **Use smooth scrolling** enabled:

```js
const STEP = 60;         // Pixels added to the target on each step key press.
const HOLD_SPEED = 960;  // Pixels per second while a key is held.
const SMOOTH_TAU = 33;   // Easing time constant in ms. Smaller is snappier.
```

- `STEP` is the distance a single `h`/`j`/`k`/`l` press travels. Raise it if 60 px feels too short on a very wide table.
- `HOLD_SPEED` is the continuous speed while a key is down. Vimium's calibrated hold speed with a 60 px step works out to roughly 960 px/s.
- `SMOOTH_TAU` controls the ease-out. At the default, a step is ~95% complete after roughly 100 ms, matching Vimium's single-step animation. Set it very small (for example `1`) for near-instant jumps.

`d`/`u` move by half of the target container's visible height.

### Hover bridge

**None.** The bridge runs on all URLs (`@match *://*/*`) and handles every synthetic hover. There are no selectors to maintain, so new sites work without editing the script.

If you want to reduce its scope, restrict `@match` to the sites where you use Vimium.

## 🔍 How It Works

### Scrolling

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

Other scroll sources always win. If the scroller's position changes outside the animator -- for example Vimium's `gg`/`G`/page commands, the native Home/End keys, the mouse wheel, or a page script -- the animation is abandoned instead of pulling the page back towards its old target. That keeps the two smooth-scroll implementations from fighting each other.

If the whole walk finds no scrollable element on that axis, the script scrolls `document.scrollingElement`, matching what the arrow keys do on a normal page.

The `overflow` check is intentionally narrow: `auto`, `scroll`, and `overlay` are treated as real scrollers. `overflow: hidden` is used only as a fallback, because some grids hide the native scrollbar but still drive `scrollTop`/`scrollLeft` themselves.

### Hover bridge

```text
Vimium hover hint
    └── synthetic mouseover (isTrusted === false)
            └── this script
                    ├── synthetic mouseenter on the hinted element
                    ├── synthetic mouseenter on its parent
                    ├── … every ancestor on the event path …
                    └── site's mouseenter handler
                            └── menu opens
```

On exit, the same flow runs in reverse:

```text
Vimium leaves hover mode
    └── synthetic mouseout
            └── this script
                    ├── synthetic mouseleave on the innermost element
                    ├── … outward through the former event path …
                    └── site's mouseleave handler
                            └── menu closes
```

When Vimium moves from one hint to another it dispatches `mouseout` and `mouseover` back to back. The script compares the old and new paths and only leaves the elements that are no longer under the pointer, so shared ancestors do not flicker and menus that contain the new hint stay open.

The `isTrusted` check is important: real pointer events are trusted, so the script never interferes with a normal mouse hover. Only programmatic events (Vimium, other userscripts, automation) are bridged.

## 🐞 Debugging

Both halves have independent console logging. Enable either or both from the page console:

```js
localStorage.setItem("vimiumScrollDebug", "1");
localStorage.setItem("vimiumHoverBridgeDebug", "1");
```

Then reload the page:

- `[Vimium Scroll]` messages report the axis, the element being scrolled, and the resulting target.
- `[Vimium Hover Bridge]` messages report each bridged `mouseenter`/`mouseleave`.

Disable them with:

```js
localStorage.removeItem("vimiumScrollDebug");
localStorage.removeItem("vimiumHoverBridgeDebug");
```

## 🔄 Automatic Updates

The script's `@updateURL` and `@downloadURL` point to the `main` branch of this repository, so Tampermonkey fetches a new version automatically whenever one is pushed.

To check manually, open **Tampermonkey → Utilities → Check for userscript updates**.

## ⚠️ Limitations

### Scrolling

- **Vimium owns `h`/`j`/`k`/`l` by default.** Either use the `Alt` bindings, or `unmap` the plain keys in Vimium. The script cannot intercept a key that Vimium has already consumed.
- **`Alt+d` / `Alt+u` are not bound** because browsers use those combinations (for example, `Alt+D` focuses the address bar). Use plain `d`/`u` after unmapping them in Vimium.
- **`gg` / `G` are not bridged.** They are still handled by Vimium and target the page.
- **Native scrolling only.** Elements that fake scrolling with `transform` and never change `scrollTop`/`scrollLeft` are not covered. The same applies to canvases and fully virtualized panes that do not expose a scrollable element.
- **Shadow roots must be open.** `document.activeElement` and the parent walk cannot see into closed shadow trees.
- **The page is the final fallback.** If no container is found, the script scrolls the document on that axis, exactly as the arrow keys would.

### Hover bridge

- **CSS `:hover` cannot be bridged.** Synthetic events never activate the browser's native `:hover` state. The bridge only helps menus driven by JavaScript `mouseenter`/`mouseleave` handlers.
- **Sites that check `event.isTrusted` may ignore it.** Such sites deliberately reject synthetic events.
- **Focus bridging follows the focused element's ancestors.** Tabbing to an element can open a menu whose trigger is one of its ancestors, which is intentional for keyboard accessibility. Focus events before the page has been interacted with are ignored, so an autofocus on page load does not open menus.
- **The bridge handles mouse events only.** Sites that listen exclusively for `pointerenter`/`pointerleave` are not covered.
- **Mobile menus may behave differently.** Many mobile implementations open on click instead of hover; the bridge does not change that behavior.

### Both

- **Not a Vimium replacement.** It only adds scrolling and the hover/focus bridge; every other Vimium binding is untouched.

## 📄 License

MIT License. See [LICENSE](LICENSE).

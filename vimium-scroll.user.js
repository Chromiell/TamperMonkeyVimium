// ==UserScript==
// @name         Vimium Scroll
// @namespace    https://github.com/Chromiell/TamperMonkeyVimiumScroll
// @version      2.0.1
// @description  Makes h/j/k/l smoothly scroll the focused, hovered, or last-clicked container on both axes, instead of only the page
// @author       Chromiell
// @match        *://*/*
// @grant        none
// @run-at       document-start
// @homepageURL  https://github.com/Chromiell/TamperMonkeyVimiumScroll
// @supportURL   https://github.com/Chromiell/TamperMonkeyVimiumScroll/issues
// @updateURL    https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumScroll/refs/heads/main/vimium-scroll.user.js
// @downloadURL  https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumScroll/refs/heads/main/vimium-scroll.user.js
// ==/UserScript==

(function () {
    "use strict";

    /**
     * Vimium's scroll commands target Vimium's "activated element" -- the last
     * element it saw a real click on -- and fall back to the document. They
     * never look at document.activeElement, so on pages whose scrolling lives
     * in an inner overflow container (data grids, tables, code panes, modals)
     * they scroll the wrong thing or do nothing. The native arrow keys work
     * because browser scrolling follows focus.
     *
     * This script gives both axes the behavior users expect: find the nearest
     * scrollable element reachable from the focused element, the element under
     * the pointer, or the last clicked element, and scroll that. If there is
     * none, scroll the page.
     *
     * Scrolling is animated with requestAnimationFrame and eased towards a
     * target, and the target keeps growing while the key is held. That mirrors
     * Vimium's smooth scrolling without depending on the OS key-repeat delay.
     *
     * Nothing is hard-coded per site. Any native scroller is handled, including
     * ones inside open shadow roots.
     *
     * Plain h/j/k/l only reach this script when Vimium is not consuming them
     * (unmap them in Vimium). Alt+h/j/k/l are not bound by Vimium and always
     * reach this script, even with Vimium's default mappings.
     */

    // Defaults mirror Vimium's 60 px scroll step and its smooth-scroll feel:
    // a single step settles in roughly 100 ms, and holding scrolls at about
    // 960 px/s (Vimium's calibrated hold speed) until the key is released.
    const STEP = 60; // Pixels added to the target on each step key press.
    const HOLD_SPEED = 960; // Pixels per second while a key is held.
    const SMOOTH_TAU = 33; // Easing time constant in ms. Smaller is snappier.
    const REPEAT_GRACE = 80; // ms to merge an auto-repeat delivered as keyup+keydown.

    const DEBUG = (() => {
        try {
            return localStorage.getItem("vimiumScrollDebug") === "1";
        } catch (error) {
            return false;
        }
    })();

    function log(...args) {
        if (DEBUG) console.log("[Vimium Scroll]", ...args);
    }

    function isElement(node) {
        return !!node && node.nodeType === 1;
    }

    function composedParent(node) {
        if (node.parentNode) return node.parentNode;
        return node.host || null;
    }

    /**
     * document.activeElement stops at a shadow host. Descend into open shadow
     * roots so grids built inside a web component still resolve to their
     * actual focused element.
     */
    function deepActiveElement() {
        let element = document.activeElement;
        while (element && element.shadowRoot && element.shadowRoot.activeElement) {
            element = element.shadowRoot.activeElement;
        }
        return element;
    }

    /**
     * Inputs where letter keys are text, not navigation. Checkboxes, radios
     * and buttons are deliberately excluded: focusing a checkbox and pressing
     * j/k/h/l should still scroll.
     */
    const TEXT_INPUT_TYPES = new Set([
        "text",
        "search",
        "email",
        "url",
        "password",
        "number",
        "date",
        "datetime-local",
        "month",
        "week",
        "time",
        "tel",
    ]);

    function isTextEntry(element) {
        if (!isElement(element)) return false;
        if (element.isContentEditable) return true;
        if (element.tagName === "TEXTAREA" || element.tagName === "SELECT") return true;
        if (element.tagName === "INPUT") {
            const type = (element.getAttribute("type") || "text").toLowerCase();
            return TEXT_INPUT_TYPES.has(type);
        }
        return false;
    }

    function overflowValue(element, axis) {
        return getComputedStyle(element)[axis === "y" ? "overflowY" : "overflowX"];
    }

    function maxScroll(element, axis) {
        return Math.max(
            0,
            axis === "y"
                ? element.scrollHeight - element.clientHeight
                : element.scrollWidth - element.clientWidth,
        );
    }

    function getScroll(element, axis) {
        return axis === "y" ? element.scrollTop : element.scrollLeft;
    }

    /**
     * Set one axis without touching the other and without starting a native
     * smooth animation. Page CSS can set scroll-behavior: smooth, which would
     * otherwise fight the animation below.
     */
    function setScroll(element, axis, value) {
        const options = { behavior: "instant" };
        if (axis === "y") {
            options.left = element.scrollLeft;
            options.top = value;
        } else {
            options.left = value;
            options.top = element.scrollTop;
        }

        try {
            element.scrollTo(options);
        } catch (error) {
            if (axis === "y") element.scrollTop = value;
            else element.scrollLeft = value;
        }
    }

    /**
     * Return the nearest ancestor (or the element itself) that genuinely
     * scrolls along `axis`. Prefer real overflow containers. A clipped
     * overflow: hidden element is used only as a fallback because some grids
     * hide the native scrollbar but still drive scrollTop/scrollLeft.
     */
    function scrollableAncestor(element, axis) {
        let hiddenCandidate = null;

        for (let node = element; isElement(node); node = composedParent(node)) {
            if (maxScroll(node, axis) <= 0) continue;

            const overflow = overflowValue(node, axis);
            if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") {
                return node;
            }
            if (overflow === "hidden" && !hiddenCandidate) {
                hiddenCandidate = node;
            }
        }

        return hiddenCandidate;
    }

    let hoveredElement = null;
    let lastClickedElement = null;

    window.addEventListener(
        "pointerover",
        (event) => {
            if (isElement(event.target)) hoveredElement = event.target;
        },
        true,
    );

    window.addEventListener(
        "pointerout",
        (event) => {
            // relatedTarget is null when the pointer leaves the window.
            if (!event.relatedTarget) hoveredElement = null;
        },
        true,
    );

    window.addEventListener(
        "pointerdown",
        (event) => {
            if (isElement(event.target)) lastClickedElement = event.target;
        },
        true,
    );

    /**
     * Normally Vimium's hint mode consumes hint letters before this script
     * sees them. If this script's listener happens to run first, pause while
     * hints are on screen so the letters remain usable as hint labels.
     */
    function vimiumIsHinting() {
        return !!document.querySelector(".vimiumHintMarker");
    }

    /*
     * One animator per axis. Each eases its scroller towards its own target, so
     * a vertical and a horizontal animation can run at the same time without
     * interfering with each other. While a direction key is held, the target
     * keeps advancing at HOLD_SPEED, making scrolling continuous instead of
     * waiting for the OS key-repeat delay.
     */
    function createAnimator(axis) {
        return {
            axis,
            scroller: null,
            target: 0,
            frame: 0,
            lastTime: 0,
            held: null,
        };
    }

    const animators = {
        x: createAnimator("x"),
        y: createAnimator("y"),
    };

    // Keys this script has taken over and whose keyup has not arrived yet.
    // Used to swallow auto-repeat even after the scroll animation has settled
    // at an edge and no `held` state remains.
    const downKeys = new Set();

    function animate(animator, timestamp) {
        if (!animator.scroller) return;

        const scroller = animator.scroller;
        const elapsed = Math.max(0, Math.min(64, timestamp - animator.lastTime));
        animator.lastTime = timestamp;

        if (animator.held && !animator.held.paused && animator.held.scroller === scroller) {
            animator.target = Math.max(
                0,
                Math.min(
                    maxScroll(scroller, animator.axis),
                    animator.target + (animator.held.direction * HOLD_SPEED * elapsed) / 1000,
                ),
            );
        }

        const current = getScroll(scroller, animator.axis);
        const remaining = animator.target - current;

        if (Math.abs(remaining) < 0.5) {
            setScroll(scroller, animator.axis, animator.target);
            if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
            animator.scroller = null;
            animator.held = null;
            return;
        }

        // Exponential ease-out. Time-based, so it feels the same at any
        // refresh rate.
        const factor = 1 - Math.exp(-elapsed / SMOOTH_TAU);
        setScroll(scroller, animator.axis, current + remaining * factor);

        animator.frame = requestAnimationFrame((time) => animate(animator, time));
    }

    function stepFor(scroller, axis, kind) {
        if (kind === "page") {
            return (axis === "y" ? scroller.clientHeight : scroller.clientWidth) / 2;
        }
        return STEP;
    }

    function beginScroll(animator, scroller, direction, key, kind) {
        if (animator.scroller && animator.scroller !== scroller) {
            cancelAnimationFrame(animator.frame);
            animator.scroller = null;
            if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
            animator.held = null;
        }

        if (!animator.scroller) {
            animator.scroller = scroller;
            animator.target = getScroll(scroller, animator.axis);
            animator.frame = 0;
        }

        const step = stepFor(scroller, animator.axis, kind);
        animator.target = Math.max(
            0,
            Math.min(maxScroll(scroller, animator.axis), animator.target + direction * step),
        );

        if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
        animator.held = { scroller, direction, key, paused: false, timer: null };

        if (!animator.frame) {
            animator.lastTime = performance.now();
            animator.frame = requestAnimationFrame((time) => animate(animator, time));
        }

        log("scrolling", animator.axis, scroller, "towards", animator.target);
    }

    /**
     * Scroll the best candidate and report whether the key was handled. Once a
     * scroller is found the key is considered handled even at an edge, so the
     * keys never leak through to scroll something else.
     */
    function scrollFor(binding) {
        const candidates = [deepActiveElement(), hoveredElement, lastClickedElement];

        for (const candidate of candidates) {
            const scroller = scrollableAncestor(candidate, binding.axis);
            if (!scroller) continue;

            beginScroll(
                animators[binding.axis],
                scroller,
                binding.direction,
                binding.key,
                binding.kind,
            );
            return true;
        }

        // Nothing scrollable nearby: fall back to the page on this axis.
        const page = document.scrollingElement || document.documentElement;
        if (!page || maxScroll(page, binding.axis) <= 0) return false;

        beginScroll(
            animators[binding.axis],
            page,
            binding.direction,
            binding.key,
            binding.kind,
        );
        return true;
    }

    const KEY_BINDINGS = {
        KeyH: { axis: "x", direction: -1, kind: "step" },
        KeyL: { axis: "x", direction: 1, kind: "step" },
        KeyJ: { axis: "y", direction: 1, kind: "step" },
        KeyK: { axis: "y", direction: -1, kind: "step" },
        KeyD: { axis: "y", direction: 1, kind: "page" },
        KeyU: { axis: "y", direction: -1, kind: "page" },
    };

    function animatorHolding(code) {
        for (const animator of Object.values(animators)) {
            if (animator.held && animator.held.key === code) return animator;
        }
        return null;
    }

    function resumeHold(animator) {
        const hold = animator.held;
        if (!hold) return;

        hold.paused = false;
        if (hold.timer) {
            clearTimeout(hold.timer);
            hold.timer = null;
        }
    }

    function releaseKey(code) {
        for (const animator of Object.values(animators)) {
            const hold = animator.held;
            if (!hold || hold.key !== code) continue;

            // Stop accelerating immediately, but keep the hold briefly. Some
            // platforms deliver auto-repeat as a keyup followed by a keydown a
            // few milliseconds later; without this grace the repeat would be
            // mistaken for a fresh press and add a large extra step.
            hold.paused = true;
            if (hold.timer) clearTimeout(hold.timer);
            hold.timer = setTimeout(() => {
                if (animator.held === hold) animator.held = null;
            }, REPEAT_GRACE);
        }
    }

    window.addEventListener(
        "keydown",
        (event) => {
            // Leave Ctrl/Meta shortcuts and Shift (Vimium's H/L history) alone.
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;

            const binding = KEY_BINDINGS[event.code];
            if (!binding) return;
            if (isTextEntry(deepActiveElement())) return;
            if (vimiumIsHinting()) return;

            // Auto-repeat must not add another step -- that is what caused the
            // jump once the OS repeat delay ended -- and it must not reach the
            // page either, since this key is already driving a scroll.
            const holding = animatorHolding(event.code);
            const owned = downKeys.has(event.code);
            if (event.repeat || owned || holding) {
                if (holding) resumeHold(holding);
                if (owned || holding) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
                return;
            }

            if (scrollFor({ ...binding, key: event.code })) {
                downKeys.add(event.code);
                event.preventDefault();
            }
        },
        true,
    );

    window.addEventListener(
        "keyup",
        (event) => {
            downKeys.delete(event.code);
            releaseKey(event.code);
        },
        true,
    );

    // If a keyup is missed (window blur, tab switch), stop accelerating.
    function releaseAll() {
        downKeys.clear();
        for (const animator of Object.values(animators)) {
            if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
            animator.held = null;
        }
    }

    window.addEventListener(
        "blur",
        (event) => {
            if (event.target === window) releaseAll();
        },
        true,
    );

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) releaseAll();
    });
})();

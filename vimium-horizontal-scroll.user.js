// ==UserScript==
// @name         Vimium Horizontal Scroll
// @namespace    https://github.com/Chromiell/TamperMonkeyVimiumHorizontalScroll
// @version      1.0.0
// @description  Makes h/l and Alt+h/l scroll the nearest horizontal container under focus, the pointer, or the last click, instead of only the page
// @author       Chromiell
// @match        *://*/*
// @grant        none
// @run-at       document-start
// @homepageURL  https://github.com/Chromiell/TamperMonkeyVimiumHorizontalScroll
// @supportURL   https://github.com/Chromiell/TamperMonkeyVimiumHorizontalScroll/issues
// @updateURL    https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumHorizontalScroll/refs/heads/main/vimium-horizontal-scroll.user.js
// @downloadURL  https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumHorizontalScroll/refs/heads/main/vimium-horizontal-scroll.user.js
// ==/UserScript==

(function () {
    "use strict";

    /**
     * Vimium's h/l are bound to scrollLeft/scrollRight. Those commands scroll
     * Vimium's "activated element" -- the last element it saw a real click on
     * -- and fall back to the document. They never look at
     * document.activeElement, so on pages whose horizontal scrolling lives in
     * an inner overflow container (data grids, tables, code panes, carousels)
     * they do nothing. Native arrow keys work because browser scrolling
     * follows focus.
     *
     * This script gives h/l the behavior users expect: find the nearest
     * horizontally scrollable element reachable from the focused element, the
     * element under the pointer, or the last clicked element, and scroll that.
     * If there is none, scroll the page.
     *
     * Nothing is hard-coded per site. Any native horizontal scroller is
     * handled, including ones inside open shadow roots.
     *
     * Plain h/l only reach this script when Vimium is not consuming them
     * (unmap h and unmap l in Vimium). Alt+h/Alt+l are not bound by Vimium and
     * always reach this script, even with Vimium's default mappings.
     */

    const STEP = 250; // Pixels per key press. Adjust to taste.

    const DEBUG = (() => {
        try {
            return localStorage.getItem("vimiumHorizontalScrollDebug") === "1";
        } catch (error) {
            return false;
        }
    })();

    function log(...args) {
        if (DEBUG) console.log("[Vimium Horizontal Scroll]", ...args);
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
     * Inputs where the letter keys are text, not navigation. Checkboxes,
     * radios and buttons are deliberately excluded: focusing a checkbox and
     * pressing h/l should still scroll.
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

    /**
     * Return the nearest horizontally scrollable ancestor (or the element
     * itself). Prefer real overflow containers. A clipped overflow: hidden
     * element is used only as a fallback because some grids hide the native
     * scrollbar but still drive scrollLeft.
     */
    function horizontalScroller(element) {
        let hiddenCandidate = null;

        for (let node = element; isElement(node); node = composedParent(node)) {
            if (node.scrollWidth <= node.clientWidth + 1) continue;

            const overflowX = getComputedStyle(node).overflowX;
            if (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay") {
                return node;
            }
            if (overflowX === "hidden" && !hiddenCandidate) {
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
     * hints are on screen so h/l remain usable as hint labels.
     */
    function vimiumIsHinting() {
        return !!document.querySelector(".vimiumHintMarker");
    }

    /**
     * Scroll the best candidate and report whether the key was handled. Once a
     * scroller is found the key is considered handled even at an edge, so
     * h/l never leak through to scroll something else.
     */
    function scrollFor(direction) {
        const candidates = [deepActiveElement(), hoveredElement, lastClickedElement];

        for (const candidate of candidates) {
            const scroller = horizontalScroller(candidate);
            if (!scroller) continue;

            scroller.scrollLeft += direction * STEP;
            log("scrolled", scroller, "to", scroller.scrollLeft);
            return true;
        }

        // Nothing horizontally scrollable nearby: fall back to the page.
        const page = document.scrollingElement || document.documentElement;
        const before = page.scrollLeft;
        page.scrollLeft += direction * STEP;
        log("scrolled page to", page.scrollLeft);
        return page.scrollLeft !== before;
    }

    window.addEventListener(
        "keydown",
        (event) => {
            // Leave Ctrl/Meta shortcuts and Shift (Vimium's H/L history) alone.
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.code !== "KeyH" && event.code !== "KeyL") return;
            if (isTextEntry(deepActiveElement())) return;
            if (vimiumIsHinting()) return;

            const direction = event.code === "KeyL" ? 1 : -1;
            if (scrollFor(direction)) {
                event.preventDefault();
            }
        },
        true,
    );
})();

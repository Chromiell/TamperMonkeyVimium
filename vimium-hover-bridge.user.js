// ==UserScript==
// @name         Vimium Mouseenter Hover Bridge
// @namespace    https://github.com/Chromiell/TamperMonkeyVimiumHoverBridge
// @version      1.1.1
// @description  Bridges Vimium's synthetic mouseover/mouseout to mouseenter/mouseleave so hover menus open on sites that listen only for mouseenter
// @author       Chromiell
// @match        *://*/*
// @grant        none
// @run-at       document-start
// @homepageURL  https://github.com/Chromiell/TamperMonkeyVimiumHoverBridge
// @supportURL   https://github.com/Chromiell/TamperMonkeyVimiumHoverBridge/issues
// @updateURL    https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumHoverBridge/refs/heads/main/vimium-hover-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimiumHoverBridge/refs/heads/main/vimium-hover-bridge.user.js
// ==/UserScript==

(function () {
    "use strict";

    /**
     * Elements whose native mouseenter/mouseleave handlers should receive
     * Vimium's synthetic hover. Add selectors here for other sites.
     *
     * Preconfigured for the Vega Formazione Area Riservata header menus.
     */
    const TARGET_SELECTORS = [
        "#ambassadorLoginA",
        "#ambassadorLoginAMobile",
        "#startLoadingLink",
        "#startLoadingLinkMobile",
    ];

    const TARGET_SELECTOR = TARGET_SELECTORS.join(",");
    const DEBUG = (() => {
        try {
            return localStorage.getItem("vimiumHoverBridgeDebug") === "1";
        } catch (error) {
            return false;
        }
    })();

    const activeTargets = new Set();

    function log(...args) {
        if (DEBUG) console.log("[Vimium Hover Bridge]", ...args);
    }

    function findTarget(node) {
        if (!TARGET_SELECTOR || !(node instanceof Element)) return null;
        return node.closest(TARGET_SELECTOR);
    }

    function fire(type, target, sourceEvent) {
        const event = new MouseEvent(type, {
            bubbles: false,
            cancelable: false,
            composed: true,
            view: window,
            detail: 0,
            screenX: sourceEvent.screenX || 0,
            screenY: sourceEvent.screenY || 0,
            clientX: sourceEvent.clientX || 0,
            clientY: sourceEvent.clientY || 0,
            ctrlKey: sourceEvent.ctrlKey || false,
            shiftKey: sourceEvent.shiftKey || false,
            altKey: sourceEvent.altKey || false,
            metaKey: sourceEvent.metaKey || false,
        });

        target.dispatchEvent(event);
    }

    function enter(target, sourceEvent) {
        if (!target || activeTargets.has(target)) return;
        activeTargets.add(target);
        log("mouseenter", target);
        fire("mouseenter", target, sourceEvent);
    }

    function leave(target, sourceEvent) {
        if (!target || !activeTargets.has(target)) return;
        activeTargets.delete(target);
        log("mouseleave", target);
        fire("mouseleave", target, sourceEvent);
    }

    /*
     * Vimium's LinkHints "hover" action dispatches mouseover/mouseout, not
     * mouseenter/mouseleave. Synthetic events have isTrusted === false, so
     * real pointer movement is left completely untouched.
     */
    document.addEventListener(
        "mouseover",
        (event) => {
            if (event.isTrusted) return;
            enter(findTarget(event.target), event);
        },
        true,
    );

    document.addEventListener(
        "mouseout",
        (event) => {
            if (event.isTrusted) return;

            const related = event.relatedTarget;
            for (const target of activeTargets) {
                if (related instanceof Node && target.contains(related)) continue;
                leave(target, event);
            }
        },
        true,
    );

    /*
     * Vimium's "focus" hint calls element.focus(). Opening the same menu on
     * focus also makes the page usable with normal Tab navigation.
     */
    document.addEventListener(
        "focusin",
        (event) => {
            enter(findTarget(event.target), event);
        },
        true,
    );

    document.addEventListener(
        "focusout",
        (event) => {
            const target = findTarget(event.target);
            if (!target) return;

            const related = event.relatedTarget;
            if (related instanceof Node && target.contains(related)) return;
            leave(target, event);
        },
        true,
    );
})();

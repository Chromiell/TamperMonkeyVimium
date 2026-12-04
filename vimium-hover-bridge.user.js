// ==UserScript==
// @name         Vimium Mouseenter Hover Bridge
// @namespace    https://github.com/Chromiell/TamperMonkeyVimiumHoverBridge
// @version      1.2.0
// @description  Bridges Vimium's synthetic mouseover/mouseout to mouseenter/mouseleave on the whole event path, so hover menus open on any site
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
     * Real mouseenter/mouseleave is non-bubbling and fires on every element
     * the pointer crosses, not just the element Vimium hints. We reproduce
     * that here for synthetic events: on mouseover we walk the event path and
     * enter every ancestor, and on mouseout we leave the ones the pointer is
     * no longer inside.
     *
     * Nothing is hard-coded per site: any element listening for mouseenter
     * anywhere on the path receives the bridged event.
     */

    const DEBUG = (() => {
        try {
            return localStorage.getItem("vimiumHoverBridgeDebug") === "1";
        } catch (error) {
            return false;
        }
    })();

    /*
     * Elements are tracked per interaction source. An element gets
     * mouseenter when it becomes active through either hover or focus, and
     * mouseleave only after it is no longer active through either one.
     */
    const hoverActive = new Set();
    const focusActive = new Set();
    let hoverPath = [];
    let focusPath = [];
    let hoverLeavePending = false;

    function log(...args) {
        if (DEBUG) console.log("[Vimium Hover Bridge]", ...args);
    }

    function isElement(node) {
        return !!node && node.nodeType === 1;
    }

    function composedParent(node) {
        if (node.parentNode) return node.parentNode;
        return node.host || null;
    }

    function elementPath(element) {
        const path = [];
        for (let node = element; node; node = composedParent(node)) {
            if (isElement(node)) path.push(node);
        }

        // Return outermost-first so entering mirrors a real pointer.
        path.reverse();
        return path;
    }

    function eventPath(event) {
        if (typeof event.composedPath === "function") {
            const path = [];
            for (const node of event.composedPath()) {
                if (isElement(node)) path.push(node);
            }
            path.reverse();
            return path;
        }

        return elementPath(event.target);
    }

    function coordinates(event) {
        let clientX = event.clientX || 0;
        let clientY = event.clientY || 0;

        // Vimium does not provide coordinates, so use the hinted element's
        // center instead of a meaningless 0,0.
        if (clientX === 0 && clientY === 0 && isElement(event.target)) {
            const rect = event.target.getBoundingClientRect();
            clientX = rect.left + rect.width / 2;
            clientY = rect.top + rect.height / 2;
        }

        return {
            clientX,
            clientY,
            screenX: event.screenX || clientX,
            screenY: event.screenY || clientY,
        };
    }

    function fire(type, target, sourceEvent, relatedTarget, coords) {
        const init = {
            bubbles: false,
            cancelable: false,
            // mouseenter/mouseleave are non-composed; making them composed
            // would deliver the events fired inside a shadow root to the
            // host again, duplicating the host's own bridged event.
            composed: false,
            view: window,
            detail: 0,
            screenX: coords.screenX,
            screenY: coords.screenY,
            clientX: coords.clientX,
            clientY: coords.clientY,
            ctrlKey: sourceEvent.ctrlKey || false,
            shiftKey: sourceEvent.shiftKey || false,
            altKey: sourceEvent.altKey || false,
            metaKey: sourceEvent.metaKey || false,
        };

        if (relatedTarget) init.relatedTarget = relatedTarget;

        target.dispatchEvent(new MouseEvent(type, init));
    }

    function isActive(element) {
        return hoverActive.has(element) || focusActive.has(element);
    }

    function enter(element, activeSet, sourceEvent, relatedTarget, coords) {
        const wasActive = isActive(element);
        activeSet.add(element);

        if (wasActive) return;
        log("mouseenter", element);
        fire("mouseenter", element, sourceEvent, relatedTarget, coords);
    }

    function leave(element, activeSet, sourceEvent, relatedTarget, coords) {
        if (!activeSet.delete(element)) return;
        if (isActive(element)) return;

        log("mouseleave", element);
        fire("mouseleave", element, sourceEvent, relatedTarget, coords);
    }

    function applyPath(
        nextPath,
        activeSet,
        previousPath,
        sourceEvent,
        leaveRelatedTarget,
        enterRelatedTarget,
        coords,
    ) {
        const nextSet = new Set(nextPath);
        const previousSet = new Set(previousPath);

        // Leave from the inside out, matching how a real pointer exits.
        for (let i = previousPath.length - 1; i >= 0; i--) {
            const element = previousPath[i];
            if (!nextSet.has(element)) {
                leave(
                    element,
                    activeSet,
                    sourceEvent,
                    leaveRelatedTarget,
                    coords,
                );
            }
        }

        // Enter from the outside in, matching how a real pointer enters.
        for (const element of nextPath) {
            if (!previousSet.has(element)) {
                enter(
                    element,
                    activeSet,
                    sourceEvent,
                    enterRelatedTarget,
                    coords,
                );
            }
        }

        return nextPath;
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

            // A following mouseover means this is a move, not an exit.
            hoverLeavePending = false;

            const coords = coordinates(event);
            hoverPath = applyPath(
                eventPath(event),
                hoverActive,
                hoverPath,
                event,
                event.target,
                null,
                coords,
            );
        },
        true,
    );

    document.addEventListener(
        "mouseout",
        (event) => {
            if (event.isTrusted) return;
            if (hoverLeavePending) return;

            /*
             * Vimium dispatches mouseout immediately before the next
             * mouseover when moving between hints. Defer the leave until the
             * current task ends so shared ancestors stay entered and menus do
             * not flicker closed and open again.
             */
            hoverLeavePending = true;
            const coords = coordinates(event);
            const relatedTarget = event.relatedTarget;
            const flush = () => {
                if (!hoverLeavePending) return;
                hoverLeavePending = false;

                // Vimium reports no relatedTarget, so this normally clears
                // the whole path. Other synthetic sources may point at the
                // element that gained the pointer; keep its ancestors.
                const nextPath = isElement(relatedTarget)
                    ? elementPath(relatedTarget)
                    : [];
                hoverPath = applyPath(
                    nextPath,
                    hoverActive,
                    hoverPath,
                    event,
                    relatedTarget,
                    relatedTarget,
                    coords,
                );
            };

            if (typeof queueMicrotask === "function") {
                queueMicrotask(flush);
            } else {
                Promise.resolve().then(flush);
            }
        },
        true,
    );

    /*
     * Vimium's "focus" hint calls element.focus(). Opening the same menus on
     * focus also makes the page usable with normal Tab navigation.
     *
     * Skip focus events before the user has interacted with the page, so an
     * autofocus on load cannot open hover menus by itself.
     */
    function userHasActivatedPage() {
        try {
            return (
                !navigator.userActivation ||
                navigator.userActivation.hasBeenActive
            );
        } catch (error) {
            return true;
        }
    }

    document.addEventListener(
        "focusin",
        (event) => {
            if (!userHasActivatedPage()) return;

            const coords = coordinates(event);
            focusPath = applyPath(
                eventPath(event),
                focusActive,
                focusPath,
                event,
                null,
                event.relatedTarget,
                coords,
            );
        },
        true,
    );

    document.addEventListener(
        "focusout",
        (event) => {
            if (!userHasActivatedPage()) return;

            const next = event.relatedTarget;
            const coords = coordinates(event);

            // focusout reports the element gaining focus, so the next path is
            // known immediately and no deferral is needed.
            focusPath = applyPath(
                isElement(next) ? elementPath(next) : [],
                focusActive,
                focusPath,
                event,
                next,
                null,
                coords,
            );
        },
        true,
    );
})();

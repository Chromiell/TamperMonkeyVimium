// ==UserScript==
// @name         Vimium Scroll + Hover Bridge
// @namespace    https://github.com/Chromiell/TamperMonkeyVimium
// @version      1.0.1
// @description  Smooth h/j/k/l scrolling for inner containers, plus a Vimium hover/focus hint bridge that fires mouseenter/mouseleave on any site
// @author       Chromiell
// @match        *://*/*
// @grant        none
// @run-at       document-start
// @homepageURL  https://github.com/Chromiell/TamperMonkeyVimium
// @supportURL   https://github.com/Chromiell/TamperMonkeyVimium/issues
// @updateURL    https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimium/refs/heads/main/vimium-scroll-hover.user.js
// @downloadURL  https://raw.githubusercontent.com/Chromiell/TamperMonkeyVimium/refs/heads/main/vimium-scroll-hover.user.js
// ==/UserScript==

(function () {
    "use strict";

    /**
     * This script combines two Vimium helpers that used to live in separate
     * projects:
     *
     *   1. Vimium Scroll -- h/j/k/l scroll the focused, hovered, or
     *      last-clicked container on both axes.
     *   2. Vimium Hover Bridge -- Vimium's synthetic mouseover/mouseout are
     *      bridged to mouseenter/mouseleave on the whole event path, so hover
     *      menus open on sites that listen for those events.
     *
     * The two halves are independent and share only a few DOM helpers. Each
     * keeps its own debug flag.
     */

    function isElement(node) {
        return !!node && node.nodeType === 1;
    }

    function composedParent(node) {
        if (node.parentNode) return node.parentNode;
        return node.host || null;
    }

    function readDebugFlag(key) {
        try {
            return localStorage.getItem(key) === "1";
        } catch (error) {
            return false;
        }
    }

    // ------------------------------------------------------------------
    // Vimium Scroll
    // ------------------------------------------------------------------

    /**
     * Vimium's scroll commands target Vimium's "activated element" -- the last
     * element it saw a real click on -- and fall back to the document. They
     * never look at document.activeElement, so on pages whose scrolling lives
     * in an inner overflow container (data grids, tables, code panes, modals)
     * they scroll the wrong thing or do nothing. The native arrow keys work
     * because browser scrolling follows focus.
     *
     * This section gives both axes the behavior users expect: find the nearest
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
    function installScrollBehavior() {
        // Defaults mirror Vimium's 60 px scroll step and its smooth-scroll feel:
        // a single step settles in roughly 100 ms, and holding scrolls at about
        // 960 px/s (Vimium's calibrated hold speed) until the key is released.
        const STEP = 60; // Pixels added to the target on each step key press.
        const HOLD_SPEED = 960; // Pixels per second while a key is held.
        const SMOOTH_TAU = 33; // Easing time constant in ms. Smaller is snappier.
        const REPEAT_GRACE = 80; // ms to merge an auto-repeat delivered as keyup+keydown.

        const DEBUG = readDebugFlag("vimiumScrollDebug");

        function log(...args) {
            if (DEBUG) console.log("[Vimium Scroll]", ...args);
        }

        /**
         * document.activeElement stops at a shadow host. Descend into open
         * shadow roots so grids built inside a web component still resolve to
         * their actual focused element.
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
         * and buttons are deliberately excluded: focusing a checkbox and
         * pressing j/k/h/l should still scroll.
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
         * smooth animation. Page CSS can set scroll-behavior: smooth, which
         * would otherwise fight the animation below.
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
         * overflow: hidden element is used only as a fallback because some
         * grids hide the native scrollbar but still drive scrollTop/scrollLeft.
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
         * sees them. If this script's listener happens to run first, pause
         * while hints are on screen so the letters remain usable as hint
         * labels.
         */
        function vimiumIsHinting() {
            return !!document.querySelector(".vimiumHintMarker");
        }

        /*
         * One animator per axis. Each eases its scroller towards its own
         * target, so a vertical and a horizontal animation can run at the same
         * time without interfering with each other. While a direction key is
         * held, the target keeps advancing at HOLD_SPEED, making scrolling
         * continuous instead of waiting for the OS key-repeat delay.
         */
        function createAnimator(axis) {
            return {
                axis,
                scroller: null,
                target: 0,
                // Position this animator last wrote. If the scroller is
                // somewhere else on the next frame, another scroll source
                // moved it and we must yield instead of dragging it back.
                applied: null,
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
        // Used to swallow auto-repeat even after the scroll animation has
        // settled at an edge and no `held` state remains.
        const downKeys = new Set();

        function animate(animator, timestamp) {
            if (!animator.scroller) return;

            const scroller = animator.scroller;
            const elapsed = Math.max(0, Math.min(64, timestamp - animator.lastTime));
            animator.lastTime = timestamp;

            /*
             * Vimium's gg/G/page commands, the browser's native Home/End, the
             * wheel, and page scripts all move the scroller without going
             * through this animator. If the position is no longer the one we
             * wrote, they have taken over: abandon the animation so it cannot
             * pull the page back towards our now stale target. The small
             * tolerance absorbs sub-pixel rounding of scrollTop/scrollLeft.
             */
            const current = getScroll(scroller, animator.axis);
            if (
                animator.applied !== null &&
                Math.abs(current - animator.applied) > 2
            ) {
                log("external scroll, yielding", animator.axis, scroller);
                animator.scroller = null;
                animator.applied = null;
                if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
                animator.held = null;
                return;
            }

            if (animator.held && !animator.held.paused && animator.held.scroller === scroller) {
                animator.target = Math.max(
                    0,
                    Math.min(
                        maxScroll(scroller, animator.axis),
                        animator.target + (animator.held.direction * HOLD_SPEED * elapsed) / 1000,
                    ),
                );
            }

            const remaining = animator.target - current;

            if (Math.abs(remaining) < 0.5) {
                setScroll(scroller, animator.axis, animator.target);
                if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
                animator.scroller = null;
                animator.applied = null;
                animator.held = null;
                return;
            }

            // Exponential ease-out. Time-based, so it feels the same at any
            // refresh rate.
            const factor = 1 - Math.exp(-elapsed / SMOOTH_TAU);
            const next = current + remaining * factor;
            setScroll(scroller, animator.axis, next);
            animator.applied = next;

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
                animator.applied = null;
                if (animator.held && animator.held.timer) clearTimeout(animator.held.timer);
                animator.held = null;
            }

            if (!animator.scroller) {
                animator.scroller = scroller;
                animator.target = getScroll(scroller, animator.axis);
                // Compare the first frame against the position we started
                // from, so a scroll that lands between keydown and the first
                // animation frame is detected too.
                animator.applied = animator.target;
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
         * Scroll the best candidate and report whether the key was handled.
         * Once a scroller is found the key is considered handled even at an
         * edge, so the keys never leak through to scroll something else.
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

                // Stop accelerating immediately, but keep the hold briefly.
                // Some platforms deliver auto-repeat as a keyup followed by a
                // keydown a few milliseconds later; without this grace the
                // repeat would be mistaken for a fresh press and add a large
                // extra step.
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

                // Auto-repeat must not add another step -- that is what caused
                // the jump once the OS repeat delay ended -- and it must not
                // reach the page either, since this key is already driving a
                // scroll.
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
    }

    installScrollBehavior();

    // ------------------------------------------------------------------
    // Vimium Hover Bridge
    // ------------------------------------------------------------------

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
    function installHoverBridge() {
        const DEBUG = readDebugFlag("vimiumHoverBridgeDebug");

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
                 * mouseover when moving between hints. Defer the leave until
                 * the current task ends so shared ancestors stay entered and
                 * menus do not flicker closed and open again.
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
         * Vimium's "focus" hint calls element.focus(). Opening the same menus
         * on focus also makes the page usable with normal Tab navigation.
         *
         * Skip focus events before the user has interacted with the page, so
         * an autofocus on load cannot open hover menus by itself.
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

                // focusout reports the element gaining focus, so the next path
                // is known immediately and no deferral is needed.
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
    }

    installHoverBridge();
})();

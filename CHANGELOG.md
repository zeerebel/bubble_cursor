# Changelog

## Unreleased
- Settings page: every field heading is now a `<label for>` tied to its control, so screen readers name each field (axe `label` / `select-name`, critical). Test: the hub probe `tests/family-wp/admin.js` ("every form control has an accessible name") fails on the old page and passes now.
- Selector settings no longer go through `sanitize_text_field()` (outside review FF-08): WordPress deletes every `%xx` sequence there, so `a[href*="my%20work"]` was saved as `a[href*="mywork"]` and matched nothing. Tags, `<`, invalid UTF-8 and line breaks are still removed. The test stub now behaves like WordPress, and the new test fails on the old code.
- Test: "hidden before first move" no longer depends on headless Chromium's own startup mousemove (moves are held until the test moves the mouse).
- Top-layer check corrected (outside review FF-02): any modal `<dialog>` above the element now counts, not only the nearest open dialog, so content of a non-modal dialog nested inside a modal one also gets the native cursor back (nested-dialog test).
- Uninstall guard corrected (outside review FF-01): this copy is now recognised by its own folder, not by `WP_UNINSTALL_PLUGIN`. A bulk delete uninstalls several plugins in one request and that constant keeps the first plugin's name, so the guard could skip cleanup for every other plugin in the batch; and a copy whose files were already deleted in the same bulk delete (the plugin list is cached) no longer blocks cleanup. `flux-family/tests/test-uninstall-guards.php` now covers both (68 checks).
- `uninstall.php` keeps the settings while another copy of the plugin is still installed (deleting a leftover duplicate no longer resets the live copy); checked by `flux-family/tests/test-uninstall-guards.php`.
- Fixed: over a modal `<dialog>` or an open popover (painted above the follower) the native cursor stayed hidden when "Hide native cursor" was on and the follower was invisible, so there was no cursor at all. The follower now steps aside there and returns when the dialog closes or the popover toggles, without a mouse move (test `BC-13`; fullscreen was already handled).
- Kit 1.0.2 (admin only).
- Optimizer opt-outs now also carry `data-noptimize="1"` (Autoptimize's documented script attribute; confirmed in its source) so every Flux plugin sends the same set.

## v1.3.2 - Cursor safety hardening

Found by a second-opinion audit; each item was reproduced first and has a test that fails on 1.3.1.

- Fix: if a page script removes the dot, ring or smoke canvas (PJAX / AJAX page swap), they are re-attached on the next mouse move, and `bc-hide-native` is only set while a follower is in the page.
- Fix: native-cursor zones. Over an iframe, `#wpadminbar` or `[data-no-custom-cursor="true"]` the follower is hidden and the native cursor shows (same family rule as Super Duper Cursor Pro). During fullscreen the follower is hidden too (a fullscreen element sits above it).
- Fix: `pagehide` resets visibility, hover and pressed state, so a back/forward cache restore starts with the native cursor until the first mouse move.
- Fix: touch pointer events (tap on a hybrid laptop) hide the follower and the mouse events they replay (1 s) are ignored.
- Fix: moving onto a target with an empty `data-bubble-cursor-text` (or any non-hover target) clears the previous hover word instead of leaving it stuck.
- Fix: while the native cursor is hidden the dot and ring get a faint dark outline (`box-shadow: 0 0 0 1px rgba(0,0,0,.35)`), so the default white cursor does not vanish on a white page. Nothing changes when the native cursor stays.
- Fix: smoke trail. A shader that fails to compile or a program that fails to link now throws inside the constructor, which releases everything and reports "unsupported" (the canvas is removed); `createFBO` checks `checkFramebufferStatus` on the real sizes; a resize that cannot rebuild stops the sim and clears the canvas; an acquired but unusable WebGL context is released with `WEBGL_lose_context`; the 4x4 probe texture and framebuffer are deleted. `mountFluid` also catches a throw from `start`.
- Fix: Bricks (`?bricks=`) is an editor surface in both PHP and JS; embeds and feeds do not load the assets.
- Fix: a second copy now leaves an admin notice that says Deactivate (deleting a copy runs `uninstall.php` and resets the shared settings).
- Checked, not changed: native cursor stays hidden over text inputs, selects and `cursor:` styles by design (hide-native is an owner choice; opt-out zones above); default colours stay white because the native cursor is kept by default.
- Docs: corrected two CSS/JS comments; the old "no test removes the elements" limit in DEBUGGING.md is replaced by the tests.

## v1.3.1 - Hover label, ring blend, live reduced motion, one-cursor stand-down

- **"View" is real.** New `hover_label` option (settings page: "Default hover label", default
  "View", sanitised, max 40 characters, blank = no word) and `hover_text` is now the on/off switch
  ("Hover word"). Links and buttons that match the hover selector show the label when they have no
  own text. Per-element `data-bubble-cursor-text` still wins; `data-bubble-cursor-no-text` (or an
  empty `data-bubble-cursor-text`) opts an element out. JS settings: `hoverText` (bool) and
  `hoverLabel`; an older settings object where `hoverText` is the word itself still works.
  Pre-1.3.1 saved options are migrated on read (the old word becomes the label).
- **Ring blend mode.** New `ring_blend` option (whitelist: normal, screen, lighten, overlay,
  difference, exclusion, color-dodge, hard-light, soft-light) sent as `mixBlend`.
- **Dead code removed.** The unused `textSelector` read is gone.
- **Reduced motion is live.** The `prefers-reduced-motion` change event now removes the dot, ring
  and smoke (stopping their loops) and restores the native cursor, and rebuilds them when it turns
  off. The CSS rule that hides the native cursor now sits inside
  `@media (prefers-reduced-motion: no-preference)`.
- **One cursor only.** At boot (and again when a dormant touch-laptop wakes) the script checks
  `window.__fluxJellyActive`, `__superCursorActive`, `__sdcpJellyActive`, `__sdcpDualActive`; if
  any is truthy it mounts nothing, does not hide the native cursor and logs one `console.warn`.
  `window.__bubbleCursorBooted` is still set when it starts, for siblings to check.
- **Docs.** README install now gives the exact `git archive --prefix=flux-bubble-cursor/` command.
- Tests: PHP harness and Chromium suite extended (see `tests/README.md`). Chromium only; Firefox,
  Safari and Safari WebGL2 not run.

## v1.3.0 - Flux Family Kit

Joins the Flux family. Admin only; the front end is unchanged.

- Ships the shared kit in `bubble-cursor/includes/flux-family/` (`loader.php`, `core.php`, kit 1.0.0)
  and registers as `flux-bubble-cursor` (group `cursor`). The kit adds a top-level
  **Flux** admin menu and a support card (Stripe, Buy Me a Coffee, PayPal; plain
  links, no scripts) at the foot of Settings > Bubble Cursor.
- `FAMILY.md` added at the repo root; `tests/test-family-kit.php` added and run by
  `tests/run.sh`; new checks in `tests/php-harness.php` for registration, the
  settings-page card and a silent front end.
- Added a root `LICENSE` file (GPL-2.0), copied from the sibling Flux repos. The repo
  had none before.
- Verified with PHP stubs and Chromium only; not run on real WordPress.

## v1.2.0

Cross-browser and host-theme audit fixes; see `CROSS-BROWSER-AUDIT.md` ("Resolved in 1.2.0")
and the changelog in `bubble-cursor/readme.txt`.

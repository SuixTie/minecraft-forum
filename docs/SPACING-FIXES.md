# Spacing and overflow corrections

## Fixed

- Header search: added internal text insets, kept icons and the submit arrow from shrinking, and moved keyboard focus to the complete composite field. A focused input no longer draws an inner rectangle against its text. Unfocused long text uses ellipsis.
- Profile tabs: removed the fixed height and forced equal mobile widths. Labels and icons keep their own space; tabs wrap to a second row on narrow screens.
- Topic-card authors and player-search names: constrained flex children and enabled wrapping, including unbroken 50-character usernames.
- Section rhythm: removed compounded heading/panel spacing and the double bio/tab gap. Existing editor text padding and overall page composition are preserved.

## Validation

- Production build succeeds.
- All 28 backend integration tests pass.
- Checked 16 authenticated routes at 320, 768, 1024 and 1440 px, plus login/registration at all four widths.
- Checked input padding, control geometry, action overlaps, tab-text containment and document overflow. No issues reported in these checks.
- Rechecked the five routes affected by the final vertical-spacing adjustments at all four widths.
- Stress-tested five routes at all four widths using a valid 50-character username, a 255-character topic title, long unbroken text and a long search query. No horizontal document overflow remained.
- Inspected rendered mobile/desktop screenshots of the affected elements; checked profile dialogs, reports and expanded nested replies.
- Header-search submission and limited axe label/color-contrast checks are recorded separately when available. This is not a complete accessibility certification or a new pixel-perfect Figma audit.

Changes are CSS-only. Upload persistence, API behavior, data models and existing forum content are unchanged.

Machine-readable evidence: `docs/test-results/spacing-audit.json`.

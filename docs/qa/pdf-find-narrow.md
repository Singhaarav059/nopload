# PDF Editor Find at 320 px

WebKit (Playwright touch viewport, 320 × 844) passed on the [immutable a81ec39 preview](https://7deaeba6.nopload.pages.dev), associated with [this Pages check](https://github.com/Singhaarav059/nopload/runs/155069783249). Find opened by native tap; the input ran from x=13 to x=307 and no horizontal page overflow was present. Keyboard wrapping, off-screen match, case/whole-word filters, no-match state, Escape focus return and disabled Undo passed. The downloaded PDF retained all three pages’ text and order.

The focused hosted probe used navigation commit followed by application readiness. This adds the 320 px case to the existing CI test without changing its shared navigation or timing. Exact a81ec39 CI previously covered WebKit at 390 and 1280 px.

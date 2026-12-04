// The hidden frame src/lib/offline.ts loads a page in, on a first visit, so the page works
// offline: a second copy of the page the visitor is using. It must not write what the
// visitor's copy keeps (the Document Editor's draft), so it carries this name.
export const WARM_FRAME = "allkit:warm";
export const inWarmFrame = () => typeof window !== "undefined" && window.name === WARM_FRAME && window.parent !== window;

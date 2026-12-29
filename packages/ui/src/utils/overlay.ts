// Anything open over the channel that an Esc would close first.
export const OVERLAY_SELECTOR = [
  ".modal-overlay", ".context-menu-overlay", ".reaction-picker-overlay", ".settings-modal-overlay",
  ".screen-share-picker-overlay", ".hub-drawer-overlay", ".hub-folder-backdrop", ".game-modal-overlay",
  ".camera-preview-overlay", ".hub-dropdown", '[role="dialog"]', '[role="menu"]', '[role="listbox"]',
].join(", ");

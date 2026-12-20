import { escapeHtml } from "../ui-escape";
import { createUiLiveMessage } from "../ui-primitives";
import type { SnackbarMessage } from "../snackbar";

/** A transient, non-modal confirmation with a polite live announcement. */
export function renderSnackbar(snackbar: SnackbarMessage | undefined): string {
  if (!snackbar) return "";
  return `<div class="snackbar snackbar--${snackbar.tone}" role="status" aria-live="polite" aria-atomic="true" tabindex="0" data-snackbar-id="${snackbar.id}">${escapeHtml(snackbar.message)}</div>`;
}

/** Builds the same accessible snackbar as a DOM component for focused updates. */
export function createUiSnackbar(document: Document, snackbar: SnackbarMessage): HTMLDivElement {
  const element = createUiLiveMessage(document, snackbar.message, {
    className: `snackbar snackbar--${snackbar.tone}`,
    role: "status",
    live: "polite",
    atomic: true,
    tabIndex: 0,
  });
  element.dataset.snackbarId = String(snackbar.id);
  return element;
}

export interface SnackbarRegion {
  update(snackbar: SnackbarMessage | undefined): void;
}

/** Keeps transient notifications in sync without touching the puzzle subtree. */
export function createSnackbarRegion(root: HTMLElement): SnackbarRegion {
  return {
    update(snackbar) {
      const current = root.querySelector<HTMLElement>(".snackbar");
      if (!snackbar) {
        current?.remove();
        return;
      }
      if (current?.dataset.snackbarId === String(snackbar.id)) return;

      const shell = current ? undefined : root.querySelector<HTMLElement>(".page-shell");
      if (!current && !shell) return;
      const next = createUiSnackbar(root.ownerDocument, snackbar);
      if (current) current.replaceWith(next);
      else {
        const header = shell!.querySelector("header");
        if (header) header.after(next);
        else shell!.prepend(next);
      }
    },
  };
}

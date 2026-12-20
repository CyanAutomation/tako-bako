import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { createSnackbarRegion, createUiSnackbar } from "./snackbar";

test("creates a polite, focusable snackbar from the shared live-message primitive", () => {
  const document = parseHTML("<html><body></body></html>").document;
  const snackbar = createUiSnackbar(document, { id: 1, message: "Board restored.", tone: "success" });

  assert.equal(snackbar.className, "snackbar snackbar--success");
  assert.equal(snackbar.getAttribute("role"), "status");
  assert.equal(snackbar.getAttribute("aria-live"), "polite");
  assert.equal(snackbar.getAttribute("aria-atomic"), "true");
  assert.equal(snackbar.getAttribute("tabindex"), "0");
  assert.equal(snackbar.dataset.snackbarId, "1");
  assert.equal(snackbar.textContent, "Board restored.");
});

test("updates only the snackbar node and preserves the puzzle DOM on dismissal", () => {
  const document = parseHTML("<html><body><main id='app'><div class='page-shell'><header></header><button data-square='club|Aki|Lions'>Cell</button></div></main></body></html>").document;
  const root = document.querySelector<HTMLElement>("#app")!;
  const cell = root.querySelector<HTMLButtonElement>("[data-square]")!;
  const region = createSnackbarRegion(root);

  region.update({ id: 1, message: "Board restored.", tone: "success" });
  const snackbar = root.querySelector<HTMLElement>(".snackbar")!;
  assert.equal(snackbar.textContent, "Board restored.");
  assert.strictEqual(root.querySelector("[data-square]"), cell);

  cell.before(snackbar);
  region.update(undefined);

  assert.equal(root.querySelector(".snackbar"), null);
  assert.strictEqual(root.querySelector("[data-square]"), cell);
});

/** Turns the long-press shortcuts on the app icon into screens. A fresh stamp lets the same one work twice. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.includes("shortcut/new-note")) return `/(notes)/editor?draftKey=text:new-${Date.now()}`;
  if (path.includes("shortcut/new-checklist")) return `/(notes)/checklist?draftKey=checklist:new-${Date.now()}`;
  return path;
}

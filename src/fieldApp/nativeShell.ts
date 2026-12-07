import { hasNativePrint, printHtmlNatively, printableSnapshot } from '../utils/nativePrint';

/**
 * What the Taxpayer Lookup Android app needs from the page around the shared
 * web app screens:
 *
 * - Printing. The receipts print through `window.print()` (printOnePage), which
 *   does nothing in Android's WebView. Inside the app it sends the page, as it
 *   would print at that moment, to the app's print screen instead, then tells
 *   the page that printing is over (`afterprint`) so it tidies up as usual.
 * - The phone's Back button. The app asks `__dprnkBack()` first: it closes the
 *   open document or receipt and answers true, or answers false when nothing
 *   is open, and the app then goes to the background.
 *
 * In a browser (no app around the page) nothing is changed.
 */
export function installNativeShell(): void {
  if (hasNativePrint()) {
    window.print = () => {
      printHtmlNatively(printableSnapshot(document), document.title);
      window.setTimeout(() => window.dispatchEvent(new Event('afterprint')), 0);
    };
  }

  (window as unknown as { __dprnkBack?: () => boolean }).__dprnkBack = () => {
    // The open viewers close on Escape (documents, bank receipts)…
    const dialogs = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
    if (dialogs.length) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return true;
    }
    // …or on a tap outside the sheet (counter receipts).
    const overlays = Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0'));
    const top = overlays[overlays.length - 1];
    if (top) {
      top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      top.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    return false;
  };
}

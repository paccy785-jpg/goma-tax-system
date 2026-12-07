/**
 * Printing inside the DPRNK Taxpayer Lookup Android app (field-lookup-app).
 *
 * Android's WebView has no print dialog of its own: `window.print()` does
 * nothing there. The app exposes `DprnkNative.printHtml(html, title)`, which
 * lays the given page out in a hidden WebView and opens Android's print screen
 * (a printer, or "Save as PDF"). In a browser there is no such bridge: these
 * helpers return false and the web app prints exactly as before.
 */

interface DprnkNativeBridge {
  printHtml(html: string, title: string): void;
}

function bridge(): DprnkNativeBridge | null {
  try {
    const b = (window as unknown as { DprnkNative?: Partial<DprnkNativeBridge> }).DprnkNative;
    return b && typeof b.printHtml === 'function' ? (b as DprnkNativeBridge) : null;
  } catch {
    return null;
  }
}

/** True inside the Android app, where printing goes through the app. */
export function hasNativePrint(): boolean {
  return bridge() !== null;
}

/**
 * Prints a complete HTML page through the Android app. Returns false when there
 * is no app to print through (a browser), so the caller prints its usual way.
 */
export function printHtmlNatively(html: string, title: string): boolean {
  const b = bridge();
  if (!b) return false;
  try {
    b.printHtml(html, title || document.title || 'DPRNK');
    return true;
  } catch (err) {
    console.warn('[Print] The app could not print this page:', err);
    return false;
  }
}

/**
 * The page as it would print right now: its markup and stylesheets, without
 * its scripts — the printed copy must not start the app a second time.
 */
export function printableSnapshot(doc: Document = document): string {
  const root = doc.documentElement.cloneNode(true) as HTMLElement;
  root.querySelectorAll('script, noscript').forEach((n) => n.remove());
  return `<!doctype html>${root.outerHTML}`;
}

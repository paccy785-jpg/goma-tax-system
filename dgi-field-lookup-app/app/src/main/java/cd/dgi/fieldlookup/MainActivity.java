package cd.dgi.fieldlookup;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

/**
 * DGI Taxpayer Lookup — the DGI portal's Field Agents → Taxpayer lookup
 * subtab, as an Android app for field agents. The DGI counterpart of the
 * DPRNK Taxpayer Lookup, built the same way.
 *
 * The screens are the web app's own code (src/dgiFieldApp, built into
 * assets/www by GitHub Actions), served from
 * https://appassets.androidplatform.net so they open even without internet.
 * The data is read live from the DGI database by Firebase's own web SDK,
 * exactly as in the DGI portal: whatever is registered, declared, filled in
 * or confirmed there shows here as it happens, and the last data seen stays
 * readable offline.
 *
 * This class only hosts the page: it adds printing (Android's WebView has
 * no print dialog of its own), the Back button, and opens outside links in
 * the phone's browser.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    /** Always the DGI portal: the page is loaded with ?portal=dgi, so it reads the DGI database. */
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html?portal=dgi";

    private WebView web;
    private WebViewAssetLoader assets;
    /** The hidden page being printed (kept alive until the print job is done). */
    private WebView printView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        assets = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(249, 247, 242));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // sign-in session, language choice
        s.setDatabaseEnabled(true);            // Firestore's offline cache (IndexedDB)
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.addJavascriptInterface(new NativeBridge(), "DprnkNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return false;
                // A receipt's public page, a phone number, an e-mail…: the phone opens it.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    // Nothing on the phone opens this kind of link.
                }
                return true;
            }
        });

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(START_URL);
        }
    }

    /** The Back button closes the open document or receipt first. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
                "(function(){try{return window.__dprnkBack?String(window.__dprnkBack()):'false'}catch(e){return 'false'}})()",
                value -> {
                    if (!"\"true\"".equals(value)) moveTaskToBack(true);
                });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (printView != null) printView.destroy();
        web.destroy();
        super.onDestroy();
    }

    /** What the page can ask of the app (see src/utils/nativePrint.ts). */
    private final class NativeBridge {
        @JavascriptInterface
        public void printHtml(final String html, final String title) {
            runOnUiThread(() -> print(html, title));
        }
    }

    /**
     * Prints a page: lays it out in a hidden WebView (same address as the
     * app, so its stylesheet loads), then opens Android's print screen — a
     * printer, or "Save as PDF".
     */
    private void print(String html, String title) {
        if (printView != null) printView.destroy();
        final String jobName = (title == null || title.trim().isEmpty()) ? "DGI" : title.trim();
        final WebView view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(false);   // the copy is only to be printed
        view.getSettings().setAllowFileAccess(false);
        view.setWebViewClient(new WebViewClient() {
            private boolean started;

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (started) return;
                started = true;
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                if (pm == null) return;
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .build();
                pm.print(jobName, new ReleasingAdapter(v.createPrintDocumentAdapter(jobName), v), attrs);
            }
        });
        printView = view;
        view.loadDataWithBaseURL(START_URL, html, "text/html", "UTF-8", null);
    }

    /** Hands the hidden page back once Android has finished with the print job. */
    private final class ReleasingAdapter extends PrintDocumentAdapter {
        private final PrintDocumentAdapter inner;
        private final WebView view;

        ReleasingAdapter(PrintDocumentAdapter inner, WebView view) {
            this.inner = inner;
            this.view = view;
        }

        @Override
        public void onStart() {
            inner.onStart();
        }

        @Override
        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                             CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
            inner.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras);
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                            CancellationSignal cancellationSignal, WriteResultCallback callback) {
            inner.onWrite(pages, destination, cancellationSignal, callback);
        }

        @Override
        public void onFinish() {
            inner.onFinish();
            if (printView == view) {
                printView = null;
                view.destroy();
            }
        }
    }
}

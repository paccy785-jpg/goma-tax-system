package cd.dprnk.t6print;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.util.EnumMap;
import java.util.Map;

/**
 * The QR code printed at the foot of a receipt: the link to the receipt's
 * public page (https://goma-recus.vercel.app/r/…), which a phone opens to
 * check the receipt. Drawn as whole printer dots per module, with sharp edges,
 * so it scans reliably at thermal-printer resolution.
 */
public final class QrDrawer {
    /** White border around the code, in modules (the standard quiet zone). */
    private static final int QUIET_ZONE = 4;

    private QrDrawer() {}

    /** The code of `text` (quiet zone included), or null when it cannot be encoded. */
    public static BitMatrix encode(String text) {
        if (text == null || text.isEmpty()) return null;
        try {
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.MARGIN, QUIET_ZONE);
            hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
            return new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints);
        } catch (WriterException | IllegalArgumentException e) {
            return null;
        }
    }

    /** Side of the drawn code, in dots, when it is fitted into `size` dots. */
    public static int drawnSize(BitMatrix m, int size) {
        int n = m.getWidth();
        return Math.max(1, size / n) * n;
    }

    /** Draws the code centred in the size × size square at (left, top). */
    public static void draw(Canvas c, BitMatrix m, int left, int top, int size) {
        int n = m.getWidth();
        int dot = Math.max(1, size / n);
        int drawn = dot * n;
        int x0 = left + (size - drawn) / 2;
        int y0 = top + (size - drawn) / 2;
        Paint p = new Paint();
        p.setColor(Color.BLACK);
        p.setStyle(Paint.Style.FILL);
        p.setAntiAlias(false);
        for (int y = 0; y < n; y++) {
            for (int x = 0; x < n; x++) {
                if (m.get(x, y)) {
                    c.drawRect(x0 + x * dot, y0 + y * dot, x0 + (x + 1) * dot, y0 + (y + 1) * dot, p);
                }
            }
        }
    }
}

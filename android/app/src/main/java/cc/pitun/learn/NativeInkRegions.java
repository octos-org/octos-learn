package cc.pitun.learn;

import java.util.regex.Pattern;

/**
 * Decides at touch-down whether native ink takes a touch. No Android classes, so it is tested on its own.
 *
 * <p>Rectangles are CSS px, flattened as left, top, right, bottom; right and bottom are outside.
 */
final class NativeInkRegions {
    private static final Pattern NUMBER = Pattern.compile("-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?");
    /** What JSON allows around a value. String.trim() also drops control characters. */
    private static final Pattern AROUND = Pattern.compile("^[ \\t\\r\\n]+|[ \\t\\r\\n]+$");

    /** Board controls: a touch that starts on one is the WebView's. */
    private float[] exclusions = new float[0];
    /** Where a stroke may start; null for anywhere. */
    private float[] zones = null;

    /** A list that cannot be read excludes nothing: the page checks every stroke itself as well. */
    void setExclusions(float[] rects) {
        exclusions = rects == null ? new float[0] : rects;
    }

    /** Null for anywhere, an empty list for nowhere. */
    void setZones(float[] rects) {
        zones = rects;
    }

    boolean mayStartAt(float x, float y) {
        return !insideAny(exclusions, x, y) && (zones == null || insideAny(zones, x, y));
    }

    /**
     * A JSON array of finite numbers, four for each rectangle. Null for {@code null}, and an empty list for anything
     * else, of which no part is used: for zones that is "nowhere", so a message that cannot be read never leaves a
     * stray line.
     */
    static float[] parse(String json) {
        final String text = json == null ? "" : strip(json);
        if (text.equals("null")) return null;
        if (!text.startsWith("[") || !text.endsWith("]")) return new float[0];
        final String body = strip(text.substring(1, text.length() - 1));
        if (body.isEmpty()) return new float[0];
        final String[] parts = body.split(",", -1);
        if (parts.length % 4 != 0) return new float[0];
        final float[] rects = new float[parts.length];
        for (int i = 0; i < rects.length; i++) {
            final String number = strip(parts[i]);
            // Float.parseFloat alone also takes "NaN", "Infinity" and "1f", and makes infinity of 1e99.
            if (!NUMBER.matcher(number).matches()) return new float[0];
            rects[i] = Float.parseFloat(number);
            if (Float.isInfinite(rects[i])) return new float[0];
        }
        return rects;
    }

    private static String strip(String text) {
        return AROUND.matcher(text).replaceAll("");
    }

    private static boolean insideAny(float[] rects, float x, float y) {
        for (int i = 0; i + 3 < rects.length; i += 4) {
            if (x >= rects[i] && x < rects[i + 2] && y >= rects[i + 1] && y < rects[i + 3]) {
                return true;
            }
        }
        return false;
    }
}

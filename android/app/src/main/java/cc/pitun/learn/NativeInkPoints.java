package cc.pitun.learn;

import java.util.Arrays;
import java.util.function.Consumer;

/** Reused for the down sample and then the ordered history through pen-up. */
final class NativeInkPoints {
    private long[] times = new long[64];
    private float[] samples = new float[3 * times.length];
    private int size;

    void clear() {
        size = 0;
    }

    void add(float x, float y, float pressure, long time) {
        if (size == times.length) {
            times = Arrays.copyOf(times, size * 2);
            samples = Arrays.copyOf(samples, times.length * 3);
        }
        int offset = size * 3;
        samples[offset] = x;
        samples[offset + 1] = y;
        samples[offset + 2] = Float.isFinite(pressure) ? pressure : 0.5f;
        times[size++] = time;
    }

    void dispatch(String action, int pointerId, String pointerType, Consumer<String> send) {
        try {
            send.accept(encode(action, pointerId, pointerType));
        } finally {
            clear();
        }
    }

    /** Both strings are bridge constants. Widen coordinates as JSONObject.put(double) did. */
    String encode(String action, int pointerId, String pointerType) {
        StringBuilder json = new StringBuilder(80 + size * 72);
        json.append("{\"action\":\"").append(action)
                .append("\",\"pointerId\":").append(pointerId)
                .append(",\"pointerType\":\"").append(pointerType).append("\",\"points\":[");
        for (int i = 0; i < size; i++) {
            if (i > 0) json.append(',');
            int offset = i * 3;
            json.append("{\"x\":").append((double) samples[offset])
                    .append(",\"y\":").append((double) samples[offset + 1])
                    .append(",\"pressure\":").append((double) samples[offset + 2])
                    .append(",\"time\":").append(times[i]).append('}');
        }
        return json.append("]}").toString();
    }
}

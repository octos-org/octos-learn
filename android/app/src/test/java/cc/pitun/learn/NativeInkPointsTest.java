package cc.pitun.learn;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class NativeInkPointsTest {
    @Test public void preservesHistoryAcrossGrowthAndReusesBuffer() {
        NativeInkPoints points = new NativeInkPoints();
        points.add(1.25f, -2f, Float.NaN, 42);
        assertEquals("{\"action\":\"down\",\"pointerId\":9,\"pointerType\":\"pen\",\"points\":["
                + "{\"x\":1.25,\"y\":-2.0,\"pressure\":0.5,\"time\":42}]}", points.encode("down", 9, "pen"));
        points.clear();
        StringBuilder expected = new StringBuilder("{\"action\":\"up\",\"pointerId\":9,\"pointerType\":\"pen\",\"points\":[");
        for (int i = 0; i < 1024; i++) {
            long time = 5000000000L + i / 2;
            points.add(i, i + 0.5f, 0.25f, time);
            if (i > 0) expected.append(',');
            expected.append("{\"x\":").append(i).append(".0,\"y\":").append(i)
                    .append(".5,\"pressure\":0.25,\"time\":").append(time).append('}');
        }
        assertEquals(expected.append("]}").toString(), points.encode("up", 9, "pen"));
        points.clear();
        assertEquals("{\"action\":\"cancel\",\"pointerId\":10,\"pointerType\":\"touch\",\"points\":[]}",
                points.encode("cancel", 10, "touch"));
    }
}

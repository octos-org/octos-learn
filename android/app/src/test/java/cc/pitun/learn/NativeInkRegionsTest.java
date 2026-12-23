package cc.pitun.learn;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class NativeInkRegionsTest {
    private static NativeInkRegions regions(String zones, String exclusions) {
        final NativeInkRegions regions = new NativeInkRegions();
        if (zones != null) regions.setZones(NativeInkRegions.parse(zones));
        if (exclusions != null) regions.setExclusions(NativeInkRegions.parse(exclusions));
        return regions;
    }

    @Test
    public void withoutZonesAStrokeStartsAnywhereButOnAControl() {
        final NativeInkRegions regions = regions(null, "[10,10,60,40]");
        assertTrue(regions.mayStartAt(5, 5));
        assertFalse(regions.mayStartAt(10, 10));
        assertTrue(regions.mayStartAt(60, 40));
    }

    @Test
    public void withZonesAStrokeStartsOnlyInABox() {
        final NativeInkRegions regions = regions("[100,200,300,280,350,200,700,380]", null);
        assertTrue(regions.mayStartAt(100, 200));
        assertTrue(regions.mayStartAt(699.9f, 379.9f));
        // The gap between the two boxes, and the edges that are already outside.
        assertFalse(regions.mayStartAt(320, 240));
        assertFalse(regions.mayStartAt(300, 240));
        assertFalse(regions.mayStartAt(150, 280));
        assertFalse(regions.mayStartAt(0, 0));
    }

    @Test
    public void aControlOverABoxKeepsItsTouch() {
        final NativeInkRegions regions = regions("[100,200,300,280]", "[250,200,300,240]");
        assertTrue(regions.mayStartAt(240, 220));
        assertFalse(regions.mayStartAt(260, 220));
        assertTrue(regions.mayStartAt(260, 250));
    }

    @Test
    public void anEmptyListIsNowhereAndNullIsAnywhereAgain() {
        final NativeInkRegions regions = regions("[]", null);
        assertFalse(regions.mayStartAt(150, 240));
        regions.setZones(NativeInkRegions.parse("null"));
        assertTrue(regions.mayStartAt(150, 240));
    }

    @Test
    public void aMessageThatCannotBeReadIsNowhereForZonesAndNoControlForExclusions() {
        for (String broken : new String[] {
                "", "{}", "[1,2,x,4]", "[1,2,3,4", "[1,,3,4]", "[1,2,3,4,]",
                // One rectangle that is whole does not save the rest.
                "[1,1,9,9,5]", "[1,1,9,9,5,6,7]", "[1,1,9,9,5,6,7,x]",
                "[1,1,9,Infinity]", "[-Infinity,1,9,9]", "[1,1,9,9,NaN,1,2,3]", "[1,1,9,1e99]",
                "[1,1,9f,9]", "[1,1,9,0x1p9]", "[[1,1,9,9]]",
                "[01,1,9,9]", "[1,1,09.0,9]", "[-01,1,9,9]", "[1,1,9,.9e1]", "[1,1,9.,9]", "[1,1,+9,9]",
                // Only a blank, a tab and line ends may stand around a value.
                "\0[1,1,9,9]", "[1,1,9,9]\0", "[1,\0001,9,9]", "[1,1,9\f,9]", "[1,1,9,9\u000b]", "[1,1,9,\u00a09]"}) {
            assertFalse(broken, regions(broken, null).mayStartAt(2, 3));
            assertTrue(broken, regions(null, broken).mayStartAt(2, 3));
        }
        assertArrayEquals(new float[0], NativeInkRegions.parse(null), 0f);
        assertNull(NativeInkRegions.parse(" null "));
        assertArrayEquals(new float[0], NativeInkRegions.parse("\0null"), 0f);
    }

    @Test
    public void numbersAreReadAsThePageWritesThem() {
        assertArrayEquals(new float[] {-12, 0.5f, 3e2f, 40}, NativeInkRegions.parse("[-12, 0.5,3e2,40]"), 0f);
        assertArrayEquals(new float[] {1, 2, 3, 4, 5, 6, 7, 8}, NativeInkRegions.parse("[1,2,3,4,5,6,7,8]"), 0f);
        assertArrayEquals(new float[] {0, -0.5f, 10, 0.09f}, NativeInkRegions.parse("\t[ 0 ,\r\n-0.5,\t10, 9E-2 ]\n"), 0f);
    }
}

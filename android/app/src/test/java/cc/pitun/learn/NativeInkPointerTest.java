package cc.pitun.learn;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Test;

public final class NativeInkPointerTest {
    private NativeInkPointer pointer;

    @Before
    public void aBoxToWriteIn() {
        final NativeInkRegions regions = new NativeInkRegions();
        regions.setZones(NativeInkRegions.parse("[100,100,300,200]"));
        pointer = new NativeInkPointer(regions);
    }

    @Test
    public void aPalmBesideTheBoxDoesNotKeepThePenFromWriting() {
        assertFalse(pointer.down(0, 500, 400));
        assertFalse(pointer.drawing());
        assertTrue(pointer.down(1, 150, 150));
        assertEquals(1, pointer.id());
    }

    @Test
    public void theNextStrokeBeginsWhileThePalmIsStillDown() {
        assertFalse(pointer.down(0, 500, 400));
        for (int stroke = 0; stroke < 3; stroke++) {
            assertTrue(pointer.down(1, 150, 150));
            pointer.release();
        }
        // Also when the palm came down after the first stroke had begun.
        assertTrue(pointer.down(1, 150, 150));
        assertFalse(pointer.down(2, 500, 400));
        pointer.release();
        assertTrue(pointer.down(1, 200, 150));
    }

    @Test
    public void aStrokeGoesOnWhateverElseComesDown() {
        assertTrue(pointer.down(0, 150, 150));
        assertFalse(pointer.down(1, 250, 150));
        assertFalse(pointer.down(2, 500, 400));
        assertEquals(0, pointer.id());
    }

    @Test
    public void aSecondContactOutsideTheBoxDrawsNothing() {
        assertFalse(pointer.down(0, 500, 400));
        assertFalse(pointer.down(1, 300, 150));
        assertFalse(pointer.drawing());
    }
}

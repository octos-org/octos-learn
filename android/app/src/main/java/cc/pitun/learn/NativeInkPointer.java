package cc.pitun.learn;

/**
 * Which of the contacts on the screen draws. No Android classes, so it is tested on its own.
 *
 * <p>One contact draws at a time and goes on until it lifts, whatever else comes down meanwhile. As long as none does,
 * every new contact may begin a stroke, not only the first one: a palm often lands before the pen, and stays down
 * between strokes.
 */
final class NativeInkPointer {
    private static final int NONE = -1;

    private final NativeInkRegions regions;
    private int pointerId = NONE;

    NativeInkPointer(NativeInkRegions regions) {
        this.regions = regions;
    }

    /** A contact came down here (CSS px). Whether it draws from now on. */
    boolean down(int id, float x, float y) {
        if (drawing() || !regions.mayStartAt(x, y)) return false;
        pointerId = id;
        return true;
    }

    boolean drawing() {
        return pointerId != NONE;
    }

    /** The contact that draws, or -1. */
    int id() {
        return pointerId;
    }

    void release() {
        pointerId = NONE;
    }
}

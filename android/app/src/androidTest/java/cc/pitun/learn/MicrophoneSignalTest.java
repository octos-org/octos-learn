package cc.pitun.learn;

import junit.framework.TestCase;

public class MicrophoneSignalTest extends TestCase {
    private static final int FRAME_MS = 20;

    /** Feeds frames of one level; the time after which the input counts as silent, or -1. */
    private static int silentAfter(MicrophoneSignal signal, double rms, int forMs) {
        for (int ms = FRAME_MS; ms <= forMs; ms += FRAME_MS) {
            if (signal.silentTooLong(rms, FRAME_MS)) return ms;
        }
        return -1;
    }

    public void testOnlyZerosIsNoMicrophone() {
        assertEquals(6_000, silentAfter(new MicrophoneSignal(), 0, 120_000));
    }

    public void testOneClickDoesNotSwitchTheCheckOff() {
        MicrophoneSignal signal = new MicrophoneSignal();
        assertEquals(-1, silentAfter(signal, 0, 3_000));
        assertFalse(signal.silentTooLong(12, FRAME_MS));
        assertEquals(6_000, silentAfter(signal, 0, 120_000));
    }

    public void testAWorkingMicrophoneMayPauseButNotForGood() {
        MicrophoneSignal signal = new MicrophoneSignal();
        assertEquals(-1, silentAfter(signal, 40, 2_000));
        assertEquals(-1, silentAfter(signal, 0, 59_000));
        assertFalse(signal.silentTooLong(40, FRAME_MS));
        assertEquals(60_000, silentAfter(signal, 0, 120_000));
    }

    public void testAQuietRoomIsNotSilence() {
        assertEquals(-1, silentAfter(new MicrophoneSignal(), 0.4, 600_000));
    }
}

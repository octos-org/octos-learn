package cc.pitun.learn;

/**
 * Tells a missing or dead microphone from a quiet room. A real microphone has
 * some noise; digital zeros alone mean that nothing is connected or it is muted.
 */
final class MicrophoneSignal {
    /** Zeros in a row before an input that never delivered sound is given up. */
    static final int SILENT_FROM_START_MS = 6_000;
    /** Some microphones mute themselves between sentences, so one that works gets longer. */
    static final int SILENT_AFTER_SOUND_MS = 60_000;
    /** This much sound proves that it works. A click from a stub input does not. */
    static final int WORKING_SOUND_MS = 500;

    private int zeroMs;
    private int soundMs;

    /** Takes one frame; true once the input has been silent for too long. */
    boolean silentTooLong(double rms, int frameMs) {
        if (rms > 0) {
            zeroMs = 0;
            soundMs = Math.min(WORKING_SOUND_MS, soundMs + frameMs);
            return false;
        }
        zeroMs += frameMs;
        return zeroMs >= (soundMs >= WORKING_SOUND_MS ? SILENT_AFTER_SOUND_MS : SILENT_FROM_START_MS);
    }
}

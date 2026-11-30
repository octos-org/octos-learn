package cc.pitun.learn;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Process;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * The Arcade's sound, played outside the WebView (plan §5.9).
 *
 * On the TV, Chromium's Web Audio output underruns on every mixer cycle: it
 * opens a low-latency AAudio stream, Android refuses the fast path, and
 * Chromium then sizes the buffer at two 960-frame bursts, below the mixer's
 * 2048-frame period. 6% of every second is silence, heard as a buzz.
 *
 * The page renders each sound effect, and each streak layer of the music, with
 * the same synth code offline (OfflineAudioContext) and hands the samples over
 * once: mono 16-bit PCM at 32 kHz, base64 in chunks. Clips are kept per theme
 * in memory and, for a committed build, on disk, so a theme renders once per
 * build. This class mixes them into its own AudioTrack, whose buffer covers the
 * mixer's period. Commands are JSON (see {@link #command}).
 */
final class NativeSoundBridge {
    private static final String TAG = "OctosNativeSound";
    private static final String EVENT = "octos-native-sound";
    static final int RATE = 32000;
    private static final int BLOCK = 256;
    private static final int MAX_CLIP_BYTES = 32 * 1024 * 1024;
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9._-]{1,96}");

    private final WebView webView;
    private final File root;
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    /** theme → clip id → samples. Two themes at most are kept in memory. */
    private final Map<String, Map<String, short[]>> banks = new ConcurrentHashMap<>();
    private final List<String> bankOrder = new ArrayList<>();
    private final Map<String, ByteArrayOutputStream> uploads = new HashMap<>();
    private final Mixer mixer = new Mixer();

    NativeSoundBridge(Context context, WebView webView) {
        this.webView = webView;
        this.root = new File(context.getFilesDir(), "arcade-sound");
    }

    @JavascriptInterface
    public String describe() {
        return "{\"available\":true,\"sampleRate\":" + RATE + "}";
    }

    /**
     * Loads a theme's clips for a round (from disk when `version` is set; two
     * themes stay in memory) and answers {type:"bank", theme, version,
     * loaded:true, clips:[ids]}. Disk banks of other versions are removed.
     */
    @JavascriptInterface
    public void open(String version, String theme) {
        if (!validBank(version, theme)) return;
        // In memory at once, so clips uploaded from now on land here too.
        Map<String, short[]> bank = bankFor(theme);
        disk.execute(() -> {
            for (File file : storedClips(version, theme)) {
                String id = clipId(file);
                if (!bank.containsKey(id)) {
                    short[] samples = readClip(file);
                    if (samples != null) bank.put(id, samples);
                }
            }
            emitBank(version, theme, bank.keySet(), true);
        });
    }

    /**
     * Answers like {@link #open} (loaded:false) with the clips kept for a theme,
     * without loading them: the page renders the rest ahead of the theme's first round.
     */
    @JavascriptInterface
    public void list(String version, String theme) {
        if (!validBank(version, theme)) return;
        disk.execute(() -> {
            java.util.Set<String> ids = new java.util.HashSet<>();
            Map<String, short[]> bank = banks.get(theme);
            if (bank != null) ids.addAll(bank.keySet());
            for (File file : storedClips(version, theme)) ids.add(clipId(file));
            emitBank(version, theme, ids, false);
        });
    }

    private static boolean validBank(String version, String theme) {
        return NAME.matcher(theme).matches() && (version.isEmpty() || NAME.matcher(version).matches());
    }

    /** A version's clip files for a theme; other versions' banks are deleted on the way. */
    private List<File> storedClips(String version, String theme) {
        List<File> clips = new ArrayList<>();
        if (version.isEmpty()) return clips;
        File[] versions = root.listFiles();
        if (versions != null) {
            for (File other : versions) if (!other.getName().equals(version)) deleteTree(other);
        }
        File[] files = new File(new File(root, version), theme).listFiles();
        if (files != null) {
            for (File file : files) if (file.getName().endsWith(".pcm")) clips.add(file);
        }
        return clips;
    }

    private static String clipId(File file) {
        String name = file.getName();
        return name.substring(0, name.length() - 4);
    }

    private void emitBank(String version, String theme, java.util.Collection<String> clips, boolean loaded) {
        JSONArray ids = new JSONArray();
        for (String id : clips) ids.put(id);
        emit("{\"type\":\"bank\",\"theme\":" + JSONObject.quote(theme)
                + ",\"version\":" + JSONObject.quote(version) + ",\"loaded\":" + loaded
                + ",\"clips\":" + ids + "}");
    }

    /**
     * One base64 chunk of a clip's little-endian 16-bit samples; the clip is
     * ready when the last chunk returns true. It goes to memory when its theme
     * is open for a round, and to disk when `version` is set.
     */
    @JavascriptInterface
    public boolean putClip(String version, String theme, String id, String base64, int index, int count) {
        if (!NAME.matcher(theme).matches() || !NAME.matcher(id).matches()) return false;
        String key = theme + "/" + id;
        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            synchronized (uploads) {
                uploads.remove(key);
            }
            return false;
        }
        ByteArrayOutputStream upload;
        synchronized (uploads) {
            if (index == 0) uploads.put(key, new ByteArrayOutputStream(bytes.length * Math.max(1, count)));
            upload = uploads.get(key);
            if (upload == null || upload.size() + bytes.length > MAX_CLIP_BYTES) {
                uploads.remove(key);
                return false;
            }
            upload.write(bytes, 0, bytes.length);
            if (index < count - 1) return true;
            uploads.remove(key);
        }
        byte[] all = upload.toByteArray();
        short[] samples = new short[all.length / 2];
        ByteBuffer.wrap(all).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples);
        Map<String, short[]> bank = banks.get(theme);
        if (bank != null) bank.put(id, samples);
        if (!version.isEmpty() && NAME.matcher(version).matches()) {
            disk.execute(() -> writeClip(new File(new File(new File(root, version), theme), id + ".pcm"), all));
        }
        return true;
    }

    /**
     * {op:"play", theme, id, gain, delay} — an effect, `delay` seconds from now.
     * {op:"music", theme, stems:[id|null per layer], stepSeconds, steps, layer} — start the tune.
     * {op:"stem", theme, layer, id} — a layer that finished rendering joins the tune.
     * {op:"layer", layer} — the streak layer, from the next eighth note.
     * {op:"stopMusic", fade} · {op:"gains", music, effects} · {op:"pause"} · {op:"resume"} · {op:"stopAll"}.
     */
    @JavascriptInterface
    public void command(String json) {
        try {
            JSONObject message = new JSONObject(json);
            String op = message.getString("op");
            switch (op) {
                case "play": {
                    short[] clip = clip(message.optString("theme"), message.optString("id"));
                    if (clip != null) {
                        mixer.post(new Command(op, clip, null, (float) message.optDouble("gain", 1),
                                message.optDouble("delay", 0), 0, 0));
                    }
                    return;
                }
                case "music": {
                    String theme = message.optString("theme");
                    JSONArray ids = message.getJSONArray("stems");
                    short[][] stems = new short[ids.length()][];
                    for (int i = 0; i < ids.length(); i++) {
                        stems[i] = ids.isNull(i) ? null : clip(theme, ids.getString(i));
                    }
                    double stepFrames = message.getDouble("stepSeconds") * RATE;
                    mixer.post(new Command(op, null, stems, 0, stepFrames,
                            message.getInt("steps"), message.optInt("layer", 0)));
                    return;
                }
                case "stem": {
                    short[] stem = clip(message.optString("theme"), message.optString("id"));
                    if (stem != null) mixer.post(new Command(op, stem, null, 0, 0, 0, message.getInt("layer")));
                    return;
                }
                case "layer":
                    mixer.post(new Command(op, null, null, 0, 0, 0, message.getInt("layer")));
                    return;
                case "stopMusic":
                    mixer.post(new Command(op, null, null, 0, message.optDouble("fade", 1), 0, 0));
                    return;
                case "gains":
                    mixer.post(new Command(op, null, null, (float) message.optDouble("music", 1),
                            message.optDouble("effects", 1), 0, 0));
                    return;
                case "pause":
                case "resume":
                case "stopAll":
                    mixer.post(new Command(op, null, null, 0, 0, 0, 0));
                    return;
                default:
            }
        } catch (Exception error) {
            Log.w(TAG, "bad command", error);
        }
    }

    void onHostPause() {
        mixer.post(new Command("pause", null, null, 0, 0, 0, 0));
    }

    void release() {
        mixer.shutdown();
        disk.shutdown();
    }

    private short[] clip(String theme, String id) {
        Map<String, short[]> bank = banks.get(theme);
        return bank == null ? null : bank.get(id);
    }

    private Map<String, short[]> bankFor(String theme) {
        synchronized (bankOrder) {
            Map<String, short[]> bank = banks.get(theme);
            if (bank == null) {
                bank = new ConcurrentHashMap<>();
                banks.put(theme, bank);
            }
            bankOrder.remove(theme);
            bankOrder.add(theme);
            while (bankOrder.size() > 2) banks.remove(bankOrder.remove(0));
            return bank;
        }
    }

    private void emit(String json) {
        webView.post(() -> webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + EVENT + "',{detail:" + json + "}))", null));
    }

    private static short[] readClip(File file) {
        long length = file.length();
        if (length <= 0 || length > MAX_CLIP_BYTES || length % 2 != 0) return null;
        byte[] bytes = new byte[(int) length];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = 0;
            while (read < bytes.length) {
                int n = in.read(bytes, read, bytes.length - read);
                if (n < 0) return null;
                read += n;
            }
        } catch (IOException error) {
            return null;
        }
        short[] samples = new short[bytes.length / 2];
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples);
        return samples;
    }

    private static void writeClip(File file, byte[] bytes) {
        File dir = file.getParentFile();
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) return;
        File partial = new File(file.getPath() + ".part");
        try (FileOutputStream out = new FileOutputStream(partial)) {
            out.write(bytes);
        } catch (IOException error) {
            Log.w(TAG, "cache write failed", error);
            return;
        }
        if (!partial.renameTo(file)) partial.delete();
    }

    private static void deleteTree(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        file.delete();
    }

    // ---- Mixer --------------------------------------------------------------

    private static final class Command {
        final String op;
        final short[] clip;
        final short[][] stems;
        final float gain;
        final double value;
        final int steps;
        final int layer;

        Command(String op, short[] clip, short[][] stems, float gain, double value, int steps, int layer) {
            this.op = op;
            this.clip = clip;
            this.stems = stems;
            this.gain = gain;
            this.value = value;
            this.steps = steps;
            this.layer = layer;
        }
    }

    private static final class Voice {
        final short[] clip;
        final long start;
        final float gain;

        Voice(short[] clip, long start, float gain) {
            this.clip = clip;
            this.start = start;
            this.gain = gain;
        }
    }

    /** A gain that moves linearly to a target over a set number of frames. */
    private static final class Ramp {
        float value;
        float target;
        float step;

        Ramp(float value) {
            this.value = value;
            this.target = value;
        }

        void to(float next, double frames) {
            target = next;
            step = frames <= 1 ? Float.MAX_VALUE : (float) (Math.abs(next - value) / frames);
        }

        float next() {
            if (value < target) value = Math.min(target, value + step);
            else if (value > target) value = Math.max(target, value - step);
            return value;
        }
    }

    /**
     * The tune: one stem per streak layer, each 16 bars plus its ringing tail,
     * restarted every `loopFrames` so the tail of one pass overlaps the next.
     */
    private static final class Music {
        final short[][] stems;
        final Ramp[] stemGains;
        final double stepFrames;
        final double loopFrames;
        final long start;
        final Ramp fade = new Ramp(0);
        int pendingLayer = -1;
        long layerAt;
        long stopAt = -1;

        Music(short[][] stems, double stepFrames, int steps, long start, int layer) {
            this.stems = stems;
            this.stepFrames = stepFrames;
            this.loopFrames = stepFrames * steps;
            this.start = start;
            stemGains = new Ramp[stems.length];
            for (int i = 0; i < stems.length; i++) stemGains[i] = new Ramp(i <= layer ? 1 : 0);
            fade.to(1, RATE * 0.05);
        }

        /** The first eighth-note boundary at or after `frame`. */
        long nextStep(long frame) {
            double steps = Math.ceil((frame - start) / stepFrames);
            return start + Math.round(Math.max(0, steps) * stepFrames);
        }

        float sample(long frame) {
            long t = frame - start;
            if (t < 0) return 0;
            long pass = (long) Math.floor(t / loopFrames);
            float sum = 0;
            for (int s = 0; s < stems.length; s++) {
                float gain = stemGains[s].next();
                short[] stem = stems[s];
                if (stem == null || gain <= 0) continue;
                for (long k = pass; k >= Math.max(0, pass - 1); k--) {
                    long offset = t - Math.round(k * loopFrames);
                    if (offset >= 0 && offset < stem.length) sum += stem[(int) offset] * gain;
                }
            }
            return sum / 32768f;
        }
    }

    private final class Mixer implements Runnable {
        private final ConcurrentLinkedQueue<Command> commands = new ConcurrentLinkedQueue<>();
        private final Object wake = new Object();
        private final List<Voice> voices = new ArrayList<>();
        private final Ramp musicGain = new Ramp(1);
        private final Ramp effectsGain = new Ramp(1);
        private final float[] mono = new float[BLOCK];
        private final float[] out = new float[BLOCK * 2];
        private Thread thread;
        private AudioTrack track;
        private Music music;
        private long frame;
        private boolean paused;
        private long idleFrames;
        private volatile boolean alive = true;

        void post(Command command) {
            commands.add(command);
            synchronized (wake) {
                if (thread == null && alive) {
                    thread = new Thread(this, "octos-sound");
                    thread.start();
                }
                wake.notifyAll();
            }
        }

        void shutdown() {
            alive = false;
            synchronized (wake) {
                wake.notifyAll();
            }
        }

        @Override
        public void run() {
            Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
            try {
                while (alive) {
                    apply();
                    boolean silent = voices.isEmpty() && music == null;
                    idleFrames = silent ? idleFrames + BLOCK : 0;
                    // Paused, or nothing has played for 3 s: the track stops
                    // until the next command, so an idle round costs nothing.
                    if (paused || idleFrames > RATE * 3L) {
                        if (track != null && track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) track.pause();
                        synchronized (wake) {
                            if (commands.isEmpty() && alive) wake.wait();
                        }
                        idleFrames = 0;
                        continue;
                    }
                    if (track == null) track = openTrack();
                    if (track == null) {
                        voices.clear();
                        music = null;
                        synchronized (wake) {
                            if (commands.isEmpty() && alive) wake.wait();
                        }
                        continue;
                    }
                    if (track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) track.play();
                    mix();
                    track.write(out, 0, out.length, AudioTrack.WRITE_BLOCKING);
                    frame += BLOCK;
                }
            } catch (InterruptedException ignored) {
                // Shutting down.
            } finally {
                if (track != null) {
                    track.release();
                    track = null;
                }
            }
        }

        private AudioTrack openTrack() {
            try {
                int minBytes = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_STEREO,
                        AudioFormat.ENCODING_PCM_FLOAT);
                // At least Android's minimum for this output and 100 ms: the
                // TV's mixer takes 2048 frames at 48 kHz (43 ms) a cycle.
                int frames = Math.max(Math.max(minBytes, 0) / 8, RATE / 10);
                AudioTrack created = new AudioTrack.Builder()
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_GAME)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build())
                        .setAudioFormat(new AudioFormat.Builder()
                                .setSampleRate(RATE)
                                .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                                .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                                .build())
                        .setBufferSizeInBytes(frames * 8)
                        .setTransferMode(AudioTrack.MODE_STREAM)
                        .build();
                Log.i(TAG, "track: " + RATE + " Hz, buffer " + created.getBufferSizeInFrames()
                        + " frames (min " + minBytes / 8 + ")");
                return created;
            } catch (RuntimeException error) {
                Log.w(TAG, "no audio track", error);
                return null;
            }
        }

        private void apply() {
            Command command;
            while ((command = commands.poll()) != null) {
                switch (command.op) {
                    case "play":
                        voices.add(new Voice(command.clip, frame + Math.round(Math.max(0, command.value) * RATE),
                                command.gain));
                        break;
                    case "music":
                        music = new Music(command.stems, command.value, command.steps,
                                frame + Math.round(0.06 * RATE), command.layer);
                        break;
                    case "stem":
                        if (music != null && command.layer >= 0 && command.layer < music.stems.length) {
                            music.stems[command.layer] = command.clip;
                        }
                        break;
                    case "layer":
                        if (music != null) {
                            music.pendingLayer = command.layer;
                            music.layerAt = music.nextStep(frame);
                        }
                        break;
                    case "stopMusic":
                        if (music != null) {
                            music.fade.to(0, Math.max(1, command.value * RATE));
                            music.stopAt = frame + Math.round(command.value * RATE) + BLOCK;
                        }
                        break;
                    case "gains":
                        musicGain.to(command.gain, RATE * 0.08);
                        effectsGain.to((float) command.value, RATE * 0.03);
                        break;
                    case "pause":
                        paused = true;
                        break;
                    case "resume":
                        paused = false;
                        break;
                    case "stopAll":
                        voices.clear();
                        music = null;
                        break;
                    default:
                }
            }
        }

        private void mix() {
            java.util.Arrays.fill(mono, 0);
            long end = frame + BLOCK;
            for (int v = voices.size() - 1; v >= 0; v--) {
                Voice voice = voices.get(v);
                if (voice.start >= end) continue;
                int from = (int) Math.max(0, voice.start - frame);
                long offset = frame + from - voice.start;
                for (int i = from; i < BLOCK && offset < voice.clip.length; i++, offset++) {
                    mono[i] += voice.clip[(int) offset] * voice.gain / 32768f;
                }
                if (offset >= voice.clip.length) voices.remove(v);
            }
            Music tune = music;
            for (int i = 0; i < BLOCK; i++) {
                long f = frame + i;
                float sample = mono[i] * effectsGain.next();
                if (tune != null) {
                    if (tune.pendingLayer >= 0 && f >= tune.layerAt) {
                        for (int s = 0; s < tune.stemGains.length; s++) {
                            // New layers come in quickly; dropped ones fade so ringing notes are not cut.
                            boolean on = s <= tune.pendingLayer;
                            tune.stemGains[s].to(on ? 1 : 0, RATE * (on ? 0.02 : 0.3));
                        }
                        tune.pendingLayer = -1;
                    }
                    sample += tune.sample(f) * tune.fade.next() * musicGain.next();
                } else {
                    musicGain.next();
                }
                // A soft ceiling: the page renders each clip through the web
                // mix's compressor, but clips and the tune can still add up.
                float magnitude = Math.abs(sample);
                if (magnitude > 0.8f) {
                    float over = (magnitude - 0.8f) / 0.2f;
                    sample = Math.copySign(0.8f + 0.2f * (float) Math.tanh(over), sample);
                }
                out[2 * i] = sample;
                out[2 * i + 1] = sample;
            }
            if (tune != null && tune.stopAt >= 0 && end >= tune.stopAt) music = null;
        }
    }
}

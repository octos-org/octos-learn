package cc.pitun.learn;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import android.util.Range;
import android.util.Size;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.google.mediapipe.framework.image.BitmapImageBuilder;
import com.google.mediapipe.framework.image.MPImage;
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark;
import com.google.mediapipe.tasks.core.BaseOptions;
import com.google.mediapipe.tasks.core.Delegate;
import com.google.mediapipe.tasks.vision.core.ImageProcessingOptions;
import com.google.mediapipe.tasks.vision.core.RunningMode;
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker;
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

/**
 * Body controls' camera and pose model, outside the WebView (plan §7.6).
 *
 * On the TV the web path ran MediaPipe's pose model on the WebView's GPU next
 * to the game: each slowed the other (game 29 → 11 fps, pose 155 → 330 ms a
 * frame), because both queued on the WebView's one GPU thread. Here the camera
 * is read through Camera2 and the model runs on MediaPipe's own GPU context.
 * On the TV beside a round at 1080p (2026-12-01, a photo standing in for the
 * child), each frame took 128–148 ms on the GPU against 226–242 ms on the CPU,
 * where MediaPipe uses one core and waits for it behind the game's threads.
 * Started at most every 1.5 frame times, the GPU path also left the game as
 * fast or faster (Margin Run 22.6 fps against 19.0). Where the GPU delegate
 * does not start, the CPU runs the same model in half precision
 * (pose_landmarker_lite_fp16.task). The page gets the landmarks only; no frame
 * leaves this class, and nothing is stored.
 *
 * Events reach the page as window 'octos-native-pose' CustomEvents:
 * {type:"state", session, state:"starting"|"permission"|"loading"|"running", model, delegate, coldMs?},
 * {type:"frame", session, ageMs, width, height, processingMs, poses:[[x,y,z,visibility,…]]},
 * {type:"error", session, code:"permission_denied"|"camera_unavailable"|"model_failed"}.
 */
final class NativePoseBridge {
    private static final String TAG = "OctosNativePose";
    private static final String MODEL_ASSET = "native/pose_landmarker_lite_fp16.task";
    /** MediaPipe's own model (full precision), the one the web build ships. */
    private static final String MODEL_ASSET_FP32 = "avatar-runtime/pose_landmarker_lite.task";
    private static final String EVENT = "octos-native-pose";
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9._-]{1,96}");
    private static final int WANT_WIDTH = 640;
    private static final int WANT_HEIGHT = 480;
    /** A warm model is kept this long after a round, so the next round starts at once (as the web worker is). */
    private static final long KEEP_MODEL_MS = 120_000;
    /**
     * Below the game's threads (nice 10): with a tap round on the TV, Margin Run ran
     * at 19.3 fps beside the pose model at nice 0 and 21.8 at nice 10, while the
     * model kept its 3 frames a second. Memory and caches are still shared.
     */
    private static final int DEFAULT_NICE = 10;
    /**
     * On the GPU, a frame starts at least this many frame times after the last
     * one started, so the game keeps the GPU a third of the time. Unlimited, the
     * model took 6.8 frames a second and cost Star Sketch and Up the Page 3 fps;
     * at about 1.5 it took 4.5 and cost none.
     */
    private static final double GPU_FRAME_SPACING = 1.5;

    private final MainActivity activity;
    private final WebView webView;
    private final CameraManager cameraManager;
    private final HandlerThread thread = new HandlerThread("octos-pose");
    private final Handler handler;
    /** Only the newest frame waits for the UI thread; an older one is dropped. */
    private final AtomicReference<PendingEvent> pendingFrame = new AtomicReference<>();

    // Everything below is used on the pose thread only.
    private int session;
    private int numPoses = 1;
    private long minFrameGapMs = 66;
    /** The gap before the next frame starts: minFrameGapMs, or longer on the GPU (see GPU_FRAME_SPACING). */
    private long frameGapMs = 66;
    private boolean fresh;
    private String model = "fp16";
    /** Nice value of the pose thread, and so of MediaPipe's threads, which inherit it when the model loads. */
    private int nice = DEFAULT_NICE;
    private int landmarkerNice;
    /** The GPU delegate is wanted (the page can ask for "cpu"); landmarkerGpu is what the model got. */
    private boolean gpu = true;
    private boolean landmarkerGpu;
    /** The GPU delegate failed to start once: later sessions go straight to the CPU. */
    private boolean gpuFailed;
    private boolean permissionWanted;
    private PoseLandmarker landmarker;
    private int landmarkerPoses;
    private String landmarkerModel;
    private long lastTimestampMs;
    private final Runnable closeModel = this::closeModel;
    private CameraDevice camera;
    private CameraCaptureSession capture;
    private ImageReader reader;
    private int rotation;
    private long lastProcessedMs;
    private boolean running;
    /** One frame job at most waits on the pose thread (see onImage). */
    private boolean processScheduled;
    private long lastArrivalNs;
    private final Runnable processLatest = this::processLatest;
    private int[] pixels;
    private Bitmap bitmap;
    private byte[] yBytes;
    private byte[] uBytes;
    private byte[] vBytes;
    /**
     * Debug builds: a photo in the app's external files folder that replaces
     * each camera frame after its conversion, so the model's cost while it
     * follows a person can be measured with nobody in front of the TV.
     */
    private Bitmap still;
    /** Debug builds: the camera size and frame-rate floor to ask for, and frames the camera delivered. */
    private int wantWidth = WANT_WIDTH;
    private int wantHeight = WANT_HEIGHT;
    private int fpsFloor = 30;
    private long cameraFrames;

    NativePoseBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.cameraManager = (CameraManager) activity.getSystemService(Context.CAMERA_SERVICE);
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    /** {"available": true while a camera is listed, "cameras": n}. */
    @JavascriptInterface
    public String describe() {
        int cameras = 0;
        try {
            cameras = cameraManager.getCameraIdList().length;
        } catch (CameraAccessException | RuntimeException ignored) {
            // No camera service: body controls are not offered.
        }
        return "{\"available\":" + (cameras > 0) + ",\"cameras\":" + cameras
                + ",\"model\":\"pose_landmarker_lite_fp16\"}";
    }

    /**
     * {"session": n, "numPoses": 1, "fps": 15, "fresh": false, "model": "fp16"}.
     * "model" is "fp16" or "fp32"; debug builds also take a .task file name in
     * the app's external files folder, for measuring other model builds, and
     * "image": a photo there that stands in for each camera frame (see still),
     * and "delegate": "gpu" (the default) or "cpu".
     */
    @JavascriptInterface
    public void start(String optionsJson) {
        JSONObject options;
        try {
            options = new JSONObject(optionsJson);
        } catch (Exception error) {
            return;
        }
        int next = options.optInt("session", 0);
        int poses = Math.max(1, Math.min(4, options.optInt("numPoses", 1)));
        int fps = Math.max(1, Math.min(30, options.optInt("fps", 15)));
        boolean wantsFresh = options.optBoolean("fresh", false);
        String wantsModel = options.optString("model", "fp16");
        int wantsNice = Math.max(-2, Math.min(19, options.optInt("nice", DEFAULT_NICE)));
        String wantsImage = BuildConfig.DEBUG ? options.optString("image", "") : "";
        boolean wantsGpu = !"cpu".equals(options.optString("delegate", "gpu"));
        boolean small = BuildConfig.DEBUG && "320x240".equals(options.optString("cameraSize", ""));
        int floor = BuildConfig.DEBUG ? Math.max(1, Math.min(30, options.optInt("fpsFloor", 30))) : 30;
        handler.post(() -> {
            closeCamera();
            session = next;
            numPoses = poses;
            minFrameGapMs = 1000 / fps;
            frameGapMs = minFrameGapMs;
            fresh = wantsFresh;
            model = wantsModel;
            nice = wantsNice;
            gpu = wantsGpu;
            wantWidth = small ? 320 : WANT_WIDTH;
            wantHeight = small ? 240 : WANT_HEIGHT;
            fpsFloor = floor;
            still = NAME.matcher(wantsImage).matches()
                    ? BitmapFactory.decodeFile(new File(activity.getExternalFilesDir(null), wantsImage).getPath())
                    : null;
            handler.removeCallbacks(closeModel);
            if (fresh) closeModel();
            emitState("starting", -1);
            if (activity.checkSelfPermission(Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED) {
                openCamera(next);
            } else {
                permissionWanted = true;
                emitState("permission", -1);
                activity.runOnUiThread(activity::requestCameraPermission);
            }
        });
    }

    @JavascriptInterface
    public void stop(int stopped) {
        handler.post(() -> {
            if (stopped != session) return;
            endSession();
        });
    }

    /** MainActivity forwards the camera permission dialog's answer. */
    void onCameraPermissionResult(boolean granted) {
        handler.post(() -> {
            if (!permissionWanted || session == 0) return;
            permissionWanted = false;
            if (granted) {
                emitState("starting", -1);
                openCamera(session);
            }
            else fail("permission_denied");
        });
    }

    /**
     * The app left the screen: the camera closes, and the page is told it
     * stopped. Android's own camera dialog pauses the app too; that session
     * waits for the answer (onCameraPermissionResult) instead of failing.
     */
    void onHostPause() {
        handler.post(() -> {
            if (session != 0 && !permissionWanted) fail("camera_unavailable");
        });
    }

    void release() {
        handler.post(() -> {
            endSession();
            closeModel();
            thread.quitSafely();
        });
    }

    private void endSession() {
        closeCamera();
        session = 0;
        permissionWanted = false;
        handler.removeCallbacks(closeModel);
        if (fresh) closeModel();
        else handler.postDelayed(closeModel, KEEP_MODEL_MS);
    }

    private void fail(String code) {
        int failed = session;
        endSession();
        emit(failed, "{\"type\":\"error\",\"session\":" + failed + ",\"code\":\"" + code + "\"}");
    }

    // ---- Camera -------------------------------------------------------------

    private void openCamera(int forSession) {
        if (forSession != session) return;
        String id;
        Size size;
        Range<Integer> fpsRange;
        try {
            id = chooseCamera();
            if (id == null) {
                fail("camera_unavailable");
                return;
            }
            CameraCharacteristics info = cameraManager.getCameraCharacteristics(id);
            Integer orientation = info.get(CameraCharacteristics.SENSOR_ORIENTATION);
            rotation = orientation == null ? 0 : orientation;
            StreamConfigurationMap map = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            size = chooseSize(map == null ? null : map.getOutputSizes(ImageFormat.YUV_420_888), wantWidth, wantHeight);
            fpsRange = chooseFpsRange(info.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES), fpsFloor);
        } catch (CameraAccessException | RuntimeException error) {
            Log.w(TAG, "camera query failed", error);
            fail("camera_unavailable");
            return;
        }
        reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.YUV_420_888, 3);
        reader.setOnImageAvailableListener(this::onImage, handler);
        try {
            cameraManager.openCamera(id, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(@NonNull CameraDevice device) {
                    if (forSession != session) {
                        device.close();
                        return;
                    }
                    camera = device;
                    startCapture(forSession, fpsRange);
                }

                @Override
                public void onDisconnected(@NonNull CameraDevice device) {
                    device.close();
                    if (device == camera && forSession == session) {
                        camera = null;
                        fail("camera_unavailable");
                    }
                }

                @Override
                public void onError(@NonNull CameraDevice device, int error) {
                    Log.w(TAG, "camera error " + error);
                    device.close();
                    if (forSession == session) {
                        if (device == camera) camera = null;
                        fail("camera_unavailable");
                    }
                }
            }, handler);
        } catch (CameraAccessException | SecurityException | IllegalArgumentException error) {
            Log.w(TAG, "camera open failed", error);
            fail(error instanceof SecurityException ? "permission_denied" : "camera_unavailable");
        }
    }

    @SuppressWarnings("deprecation") // createCaptureSession(List, …): minSdk 26 has no SessionConfiguration.
    private void startCapture(int forSession, Range<Integer> fpsRange) {
        try {
            camera.createCaptureSession(Collections.singletonList(reader.getSurface()),
                    new CameraCaptureSession.StateCallback() {
                        @Override
                        public void onConfigured(@NonNull CameraCaptureSession configured) {
                            if (forSession != session || camera == null) {
                                configured.close();
                                return;
                            }
                            capture = configured;
                            try {
                                CaptureRequest.Builder request =
                                        camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                request.addTarget(reader.getSurface());
                                if (fpsRange != null) {
                                    request.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fpsRange);
                                }
                                configured.setRepeatingRequest(request.build(), null, handler);
                            } catch (CameraAccessException | RuntimeException error) {
                                Log.w(TAG, "capture failed", error);
                                fail("camera_unavailable");
                                return;
                            }
                            loadModel(forSession);
                        }

                        @Override
                        public void onConfigureFailed(@NonNull CameraCaptureSession failed) {
                            if (forSession == session) fail("camera_unavailable");
                        }
                    }, handler);
        } catch (CameraAccessException | RuntimeException error) {
            Log.w(TAG, "session failed", error);
            fail("camera_unavailable");
        }
    }

    private void closeCamera() {
        running = false;
        handler.removeCallbacks(processLatest);
        processScheduled = false;
        if (capture != null) {
            try {
                capture.close();
            } catch (RuntimeException ignored) {
                // Already closed with its device.
            }
        }
        capture = null;
        if (camera != null) camera.close();
        camera = null;
        if (reader != null) reader.close();
        reader = null;
    }

    /** A front-facing camera, else an external (USB) one, else any. */
    private String chooseCamera() throws CameraAccessException {
        String best = null;
        int bestRank = Integer.MAX_VALUE;
        for (String id : cameraManager.getCameraIdList()) {
            Integer facing = cameraManager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.LENS_FACING);
            int rank = facing == null ? 3
                    : facing == CameraCharacteristics.LENS_FACING_FRONT ? 0
                    : facing == CameraCharacteristics.LENS_FACING_EXTERNAL ? 1 : 2;
            if (rank < bestRank) {
                best = id;
                bestRank = rank;
            }
        }
        return best;
    }

    /** The size nearest 640×480, as the web path asks getUserMedia for. */
    private static Size chooseSize(Size[] sizes, int wantWidth, int wantHeight) {
        Size best = new Size(wantWidth, wantHeight);
        if (sizes == null || sizes.length == 0) return best;
        long want = (long) wantWidth * wantHeight;
        long bestScore = Long.MAX_VALUE;
        for (Size size : sizes) {
            if (size.getWidth() < size.getHeight()) continue;
            long score = Math.abs((long) size.getWidth() * size.getHeight() - want);
            if (score < bestScore) {
                best = size;
                bestScore = score;
            }
        }
        return best;
    }

    /** Up to 30 fps at most, with the lowest frame rate nearest `floor` (30: the steadiest range). */
    private static Range<Integer> chooseFpsRange(Range<Integer>[] ranges, int floor) {
        if (ranges == null) return null;
        Range<Integer> best = null;
        for (Range<Integer> range : ranges) {
            if (range.getUpper() > 30) continue;
            if (best == null || range.getUpper() > best.getUpper()
                    || (range.getUpper().equals(best.getUpper())
                        && Math.abs(range.getLower() - floor) < Math.abs(best.getLower() - floor))) {
                best = range;
            }
        }
        return best;
    }

    // ---- Model --------------------------------------------------------------

    private void loadModel(int forSession) {
        boolean useGpu = gpu && !gpuFailed;
        if (landmarker != null && landmarkerPoses == numPoses && model.equals(landmarkerModel) && nice == landmarkerNice
                && useGpu == landmarkerGpu) {
            running = true;
            emitState("running", 0);
            return;
        }
        closeModel();
        emitState("loading", -1);
        long started = SystemClock.elapsedRealtime();
        try {
            Process.setThreadPriority(nice);
        } catch (RuntimeException ignored) {
            // Keep the current priority.
        }
        try {
            if (useGpu) {
                try {
                    createLandmarker(true);
                } catch (RuntimeException error) {
                    Log.w(TAG, "GPU delegate failed; using the CPU", error);
                    closeModel();
                    gpuFailed = true;
                    createLandmarker(false);
                }
            } else {
                createLandmarker(false);
            }
        } catch (RuntimeException | IOException error) {
            Log.w(TAG, "model failed", error);
            closeModel();
            if (forSession == session) fail("model_failed");
            return;
        }
        if (forSession != session) return;
        running = true;
        emitState("running", SystemClock.elapsedRealtime() - started);
    }

    /** Loads the model on the GPU or CPU and runs its first frame. */
    private void createLandmarker(boolean onGpu) throws IOException {
        BaseOptions.Builder base = BaseOptions.builder().setDelegate(onGpu ? Delegate.GPU : Delegate.CPU);
        if (model.equals("fp32")) {
            base.setModelAssetPath(MODEL_ASSET_FP32);
        } else if (BuildConfig.DEBUG && model.endsWith(".task") && NAME.matcher(model).matches()) {
            base.setModelAssetBuffer(readFile(new File(activity.getExternalFilesDir(null), model)));
        } else {
            model = "fp16";
            base.setModelAssetPath(MODEL_ASSET);
        }
        PoseLandmarker.PoseLandmarkerOptions options = PoseLandmarker.PoseLandmarkerOptions.builder()
                .setBaseOptions(base.build())
                .setRunningMode(RunningMode.VIDEO)
                .setNumPoses(numPoses)
                .setOutputSegmentationMasks(false)
                .build();
        landmarker = PoseLandmarker.createFromOptions(activity, options);
        landmarkerPoses = numPoses;
        landmarkerModel = model;
        landmarkerNice = nice;
        landmarkerGpu = onGpu;
        // The first frame sets the model up (on the GPU, its shaders); it
        // happens now, while the child is told to get ready, not on the first
        // real frame.
        Bitmap blank = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888);
        lastTimestampMs = 1;
        landmarker.detectForVideo(new BitmapImageBuilder(blank).build(), lastTimestampMs);
        blank.recycle();
    }

    private static ByteBuffer readFile(File file) throws IOException {
        try (FileInputStream in = new FileInputStream(file)) {
            ByteBuffer buffer = ByteBuffer.allocateDirect((int) file.length());
            byte[] chunk = new byte[1 << 16];
            for (int n = in.read(chunk); n > 0; n = in.read(chunk)) buffer.put(chunk, 0, n);
            buffer.flip();
            return buffer;
        }
    }

    private void closeModel() {
        if (landmarker != null) {
            try {
                landmarker.close();
            } catch (RuntimeException ignored) {
                // Closing a failed task can throw; it is dropped either way.
            }
        }
        landmarker = null;
    }

    // ---- Frames -------------------------------------------------------------

    /**
     * A new camera frame (about 25 a second). The model takes longer than a
     * frame, so the work is one job at a time that takes the newest frame:
     * a job per frame queued faster than the model could run them, and a
     * round's stop and the next round's start waited behind minutes of them
     * (owner, 2026-11-30: the second game stuck on "opening camera").
     */
    private void onImage(ImageReader source) {
        if (source != reader) return;
        lastArrivalNs = SystemClock.elapsedRealtimeNanos();
        cameraFrames++;
        if (processScheduled) return;
        processScheduled = true;
        handler.post(processLatest);
    }

    private void processLatest() {
        processScheduled = false;
        ImageReader source = reader;
        if (source == null) return;
        Image image;
        try {
            image = source.acquireLatestImage();
        } catch (IllegalStateException error) {
            return;
        }
        if (image == null) return;
        long arrivedNs = lastArrivalNs;
        try {
            long now = SystemClock.elapsedRealtime();
            if (!running || landmarker == null || now - lastProcessedMs < frameGapMs) return;
            lastProcessedMs = now;
            long started = SystemClock.elapsedRealtimeNanos();
            MPImage frame = toImage(image);
            double convertMs = (SystemClock.elapsedRealtimeNanos() - started) / 1e6;
            int width = image.getWidth();
            int height = image.getHeight();
            int degrees = rotation;
            image.close();
            image = null;
            if (still != null) {
                frame = new BitmapImageBuilder(still).build();
                width = still.getWidth();
                height = still.getHeight();
                degrees = 0;
            }
            lastTimestampMs = Math.max(now, lastTimestampMs + 1);
            ImageProcessingOptions processing = ImageProcessingOptions.builder()
                    .setRotationDegrees(degrees)
                    .build();
            PoseLandmarkerResult result = landmarker.detectForVideo(frame, processing, lastTimestampMs);
            double processingMs = (SystemClock.elapsedRealtimeNanos() - started) / 1e6;
            frameGapMs = landmarkerGpu ? Math.max(minFrameGapMs, Math.round(processingMs * GPU_FRAME_SPACING)) : minFrameGapMs;
            boolean sideways = degrees == 90 || degrees == 270;
            emitFrame(result, sideways ? height : width, sideways ? width : height, processingMs, convertMs, arrivedNs);
        } catch (RuntimeException error) {
            Log.w(TAG, "frame failed", error);
        } finally {
            if (image != null) image.close();
        }
    }

    /** YUV_420_888 to ARGB (BT.601, full range), into one reused bitmap. */
    private MPImage toImage(Image image) {
        int width = image.getWidth();
        int height = image.getHeight();
        Image.Plane[] planes = image.getPlanes();
        yBytes = copy(planes[0].getBuffer(), yBytes);
        uBytes = copy(planes[1].getBuffer(), uBytes);
        vBytes = copy(planes[2].getBuffer(), vBytes);
        int yRow = planes[0].getRowStride();
        int yStep = planes[0].getPixelStride();
        int uvRow = planes[1].getRowStride();
        int uvStep = planes[1].getPixelStride();
        if (pixels == null || pixels.length != width * height) pixels = new int[width * height];
        if (bitmap == null || bitmap.getWidth() != width || bitmap.getHeight() != height) {
            bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        }
        byte[] ys = yBytes;
        byte[] us = uBytes;
        byte[] vs = vBytes;
        int[] out = pixels;
        for (int row = 0; row < height; row++) {
            int yBase = row * yRow;
            int uvBase = (row >> 1) * uvRow;
            int o = row * width;
            for (int col = 0; col < width; col++) {
                int y = ys[yBase + col * yStep] & 0xff;
                int uv = uvBase + (col >> 1) * uvStep;
                int u = (us[uv] & 0xff) - 128;
                int v = (vs[uv] & 0xff) - 128;
                int r = y + ((91881 * v) >> 16);
                int g = y - ((22554 * u + 46802 * v) >> 16);
                int b = y + ((116130 * u) >> 16);
                r = r < 0 ? 0 : (r > 255 ? 255 : r);
                g = g < 0 ? 0 : (g > 255 ? 255 : g);
                b = b < 0 ? 0 : (b > 255 ? 255 : b);
                out[o + col] = 0xff000000 | (r << 16) | (g << 8) | b;
            }
        }
        bitmap.setPixels(out, 0, width, 0, 0, width, height);
        return new BitmapImageBuilder(bitmap).build();
    }

    private static byte[] copy(ByteBuffer buffer, byte[] into) {
        buffer.rewind();
        int length = buffer.remaining();
        if (into == null || into.length < length) into = new byte[length];
        buffer.get(into, 0, length);
        return into;
    }

    // ---- Events -------------------------------------------------------------

    private static final class PendingEvent {
        final String body;
        final long arrivedNs;

        PendingEvent(String body, long arrivedNs) {
            this.body = body;
            this.arrivedNs = arrivedNs;
        }
    }

    private void emitFrame(PoseLandmarkerResult result, int width, int height, double processingMs, double convertMs,
                           long arrivedNs) {
        StringBuilder body = new StringBuilder(2600);
        body.append("{\"type\":\"frame\",\"session\":").append(session)
                .append(",\"width\":").append(width)
                .append(",\"height\":").append(height)
                .append(",\"processingMs\":").append(Math.round(processingMs * 10) / 10.0)
                .append(",\"convertMs\":").append(Math.round(convertMs * 10) / 10.0)
                .append(BuildConfig.DEBUG ? ",\"cameraFrames\":" + cameraFrames : "")
                .append(",\"poses\":[");
        List<List<NormalizedLandmark>> poses = result.landmarks();
        for (int p = 0; p < poses.size(); p++) {
            if (p > 0) body.append(',');
            body.append('[');
            List<NormalizedLandmark> points = poses.get(p);
            for (int i = 0; i < points.size(); i++) {
                NormalizedLandmark point = points.get(i);
                if (i > 0) body.append(',');
                body.append(round4(point.x())).append(',')
                        .append(round4(point.y())).append(',')
                        .append(round4(point.z())).append(',')
                        .append(round4(point.visibility().orElse(0f)));
            }
            body.append(']');
        }
        body.append("],\"ageMs\":");
        // The age is added on the UI thread, just before the page gets it.
        if (pendingFrame.getAndSet(new PendingEvent(body.toString(), arrivedNs)) == null) {
            webView.post(() -> {
                PendingEvent next = pendingFrame.getAndSet(null);
                if (next == null) return;
                long ageMs = (SystemClock.elapsedRealtimeNanos() - next.arrivedNs) / 1_000_000;
                dispatch(next.body + ageMs + "}");
            });
        }
    }

    private static double round4(float value) {
        return Math.round(value * 10000.0) / 10000.0;
    }

    private void emitState(String state, long coldMs) {
        emit(session, "{\"type\":\"state\",\"session\":" + session + ",\"state\":\"" + state + "\""
                + ",\"model\":" + JSONObject.quote(model)
                + ",\"delegate\":\"" + ((landmarker != null ? landmarkerGpu : gpu && !gpuFailed) ? "gpu" : "cpu") + "\""
                + (coldMs >= 0 ? ",\"coldMs\":" + coldMs : "") + "}");
    }

    private void emit(int forSession, String json) {
        if (forSession == 0) return;
        webView.post(() -> dispatch(json));
    }

    private void dispatch(String json) {
        webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + EVENT + "',{detail:" + json + "}))", null);
    }
}

package cc.pitun.learn;

import android.webkit.JavascriptInterface;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * The only Java interface registered on WebViews with document-start injection.
 * Typed forwards preserve WebView's argument conversions, synchronous results and
 * void callbacks without serializing audio or ink through another JSON layer.
 */
final class NativeBridgeHost {
    static final String NAME = "__octosNativeHost";
    private final byte[] capability;
    private final NativeInkBridge ink;
    private final NativeAudioBridge audio;
    private final NativeByokBridge byok;
    private final NativeTtsBridge tts;
    private final NativeAsrBridge asr;
    private final NativePoseBridge pose;
    private final NativeSoundBridge sound;

    NativeBridgeHost(NativeInkBridge ink, NativeAudioBridge audio, NativeByokBridge byok,
                     NativeTtsBridge tts, NativeAsrBridge asr, NativePoseBridge pose, NativeSoundBridge sound) {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        capability = Base64.getUrlEncoder().withoutPadding().encode(bytes);
        this.ink = ink;
        this.audio = audio;
        this.byok = byok;
        this.tts = tts;
        this.asr = asr;
        this.pose = pose;
        this.sound = sound;
    }

    private NativeBridgeHost checked(String key) {
        if (key == null || key.length() != capability.length
                || !MessageDigest.isEqual(capability, key.getBytes(StandardCharsets.UTF_8))) {
            throw new SecurityException("Invalid native capability");
        }
        return this;
    }

    @JavascriptInterface
    public boolean isIsolated(String token) {
        try {
            checked(token);
            return true;
        } catch (SecurityException invalidToken) {
            return false;
        }
    }

    String bootstrap(String origin) {
        return String.format(java.util.Locale.ROOT, """
                (() => {
                  "use strict";
                  if (window !== window.top || window.origin !== "%1$s") return;
                  const host = window.%2$s;
                  if (!host) return;
                  const token = "%3$s";
                  if (Object.getOwnPropertyDescriptor(window, "%2$s")?.configurable) delete window.%2$s;
                  const expose = (domain, signatures) => {
                    const api = {};
                    for (const [name, length] of Object.entries(signatures)) {
                      const method = host[domain + "_" + name].bind(host, token);
                      Object.defineProperty(method, "length", { value: length });
                      api[name] = method;
                    }
                    Object.defineProperty(window, domain, { value: Object.freeze(api) });
                  };
                  expose("OctosNativeInk", {
                    configure: 8, setExclusionRects: 1, setInkZones: 1, acknowledge: 1, cancel: 1,
                  });
                  expose("OctosNativeAudio", {
                    hasMicrophonePermission: 0, requestMicrophonePermission: 0,
                    prepareForVoiceCapture: 0, startVoiceCapture: 0, stopVoiceCapture: 0,
                    startPrivateAsr: 4, setPrivateAsrListening: 1, stopPrivateAsr: 0,
                    describePrivateAsr: 0, describeInputDevices: 0,
                  });
                  expose("OctosNativeByok", {
                    bindScope: 2, reconcile: 1, saveCredential: 2, removeCredential: 1,
                    clearCredentials: 0, request: 4, cancel: 1,
                  });
                  expose("OctosNativeTts", {
                    isConfigured: 0, configure: 1, prefetch: 2, play: 2, playAudio: 3, cancel: 1,
                    stop: 0,
                  });
                  expose("OctosNativeAsr", {
                    isConfigured: 0, transcribe: 2, cancel: 1,
                  });
                  expose("OctosNativePose", {
                    describe: 0, start: 1, stop: 1,
                  });
                  expose("OctosNativeSound", {
                    describe: 0, open: 2, list: 2, putClip: 6, command: 1,
                  });
                  if ("%2$s" in window) return;
                  Object.defineProperty(window, "__octosNativeBridgesIsolated", {
                    value: Object.freeze(() => host.isIsolated(token) === true),
                    writable: false,
                    configurable: false,
                  });
                })();
                """, origin, NAME, new String(capability, StandardCharsets.US_ASCII));
    }

    @JavascriptInterface
    public void OctosNativeInk_configure(String key,
            boolean captureEnabled, double leftCss, double topCss, double rightCss,
            double bottomCss, double devicePixelRatio, String color, double widthCss) {
        checked(key).ink.configure(captureEnabled, leftCss, topCss, rightCss,
                bottomCss, devicePixelRatio, color, widthCss);
    }

    @JavascriptInterface
    public void OctosNativeInk_setExclusionRects(String key, String rectsJson) {
        checked(key).ink.setExclusionRects(rectsJson);
    }

    @JavascriptInterface
    public void OctosNativeInk_setInkZones(String key, String zonesJson) {
        checked(key).ink.setInkZones(zonesJson);
    }

    @JavascriptInterface
    public void OctosNativeInk_acknowledge(String key, int pointerId) {
        checked(key).ink.acknowledge(pointerId);
    }

    @JavascriptInterface
    public void OctosNativeInk_cancel(String key, int pointerId) {
        checked(key).ink.cancel(pointerId);
    }

    @JavascriptInterface
    public boolean OctosNativeAudio_hasMicrophonePermission(String key) {
        return checked(key).audio.hasMicrophonePermission();
    }

    @JavascriptInterface
    public void OctosNativeAudio_requestMicrophonePermission(String key) {
        checked(key).audio.requestMicrophonePermission();
    }

    @JavascriptInterface
    public String OctosNativeAudio_prepareForVoiceCapture(String key) {
        return checked(key).audio.prepareForVoiceCapture();
    }

    @JavascriptInterface
    public String OctosNativeAudio_startVoiceCapture(String key) {
        return checked(key).audio.startVoiceCapture();
    }

    @JavascriptInterface
    public void OctosNativeAudio_stopVoiceCapture(String key) {
        checked(key).audio.stopVoiceCapture();
    }

    @JavascriptInterface
    public String OctosNativeAudio_startPrivateAsr(String key,
            String appId, String channel, String token, int uid) {
        return checked(key).audio.startPrivateAsr(appId, channel, token, uid);
    }

    @JavascriptInterface
    public String OctosNativeAudio_setPrivateAsrListening(String key, boolean listening) {
        return checked(key).audio.setPrivateAsrListening(listening);
    }

    @JavascriptInterface
    public void OctosNativeAudio_stopPrivateAsr(String key) {
        checked(key).audio.stopPrivateAsr();
    }

    @JavascriptInterface
    public String OctosNativeAudio_describePrivateAsr(String key) {
        return checked(key).audio.describePrivateAsr();
    }

    @JavascriptInterface
    public String OctosNativeAudio_describeInputDevices(String key) {
        return checked(key).audio.describeInputDevices();
    }

    @JavascriptInterface
    public String OctosNativeByok_bindScope(String key, String origin, String profile) {
        return checked(key).byok.bindScope(origin, profile);
    }

    @JavascriptInterface
    public String OctosNativeByok_reconcile(String key, String metadata) {
        return checked(key).byok.reconcile(metadata);
    }

    @JavascriptInterface
    public String OctosNativeByok_saveCredential(String key, String capability, String config) {
        return checked(key).byok.saveCredential(capability, config);
    }

    @JavascriptInterface
    public String OctosNativeByok_removeCredential(String key, String capability) {
        return checked(key).byok.removeCredential(capability);
    }

    @JavascriptInterface
    public String OctosNativeByok_clearCredentials(String key) {
        return checked(key).byok.clearCredentials();
    }

    @JavascriptInterface
    public String OctosNativeByok_request(String key,
            String id, String capability, String rawConfig, String body) {
        return checked(key).byok.request(id, capability, rawConfig, body);
    }

    @JavascriptInterface
    public void OctosNativeByok_cancel(String key, String id) {
        checked(key).byok.cancel(id);
    }

    @JavascriptInterface
    public boolean OctosNativeTts_isConfigured(String key) {
        return checked(key).tts.isConfigured();
    }

    @JavascriptInterface
    public String OctosNativeTts_configure(String key, String rawConfig) {
        return checked(key).tts.configure(rawConfig);
    }

    @JavascriptInterface
    public String OctosNativeTts_prefetch(String key, String requestId, String text) {
        return checked(key).tts.prefetch(requestId, text);
    }

    @JavascriptInterface
    public String OctosNativeTts_play(String key, String requestId, String text) {
        return checked(key).tts.play(requestId, text);
    }

    @JavascriptInterface
    public String OctosNativeTts_playAudio(String key,
            String requestId, String encodedAudio, String mediaType) {
        return checked(key).tts.playAudio(requestId, encodedAudio, mediaType);
    }

    @JavascriptInterface
    public void OctosNativeTts_cancel(String key, String requestId) {
        checked(key).tts.cancel(requestId);
    }

    @JavascriptInterface
    public void OctosNativeTts_stop(String key) {
        checked(key).tts.stop();
    }

    @JavascriptInterface
    public boolean OctosNativeAsr_isConfigured(String key) {
        return checked(key).asr.isConfigured();
    }

    @JavascriptInterface
    public String OctosNativeAsr_transcribe(String key, String requestId, String encodedWav) {
        return checked(key).asr.transcribe(requestId, encodedWav);
    }

    @JavascriptInterface
    public void OctosNativeAsr_cancel(String key, String requestId) {
        checked(key).asr.cancel(requestId);
    }

    @JavascriptInterface
    public String OctosNativePose_describe(String key) {
        return checked(key).pose.describe();
    }

    @JavascriptInterface
    public void OctosNativePose_start(String key, String optionsJson) {
        checked(key).pose.start(optionsJson);
    }

    @JavascriptInterface
    public void OctosNativePose_stop(String key, int stopped) {
        checked(key).pose.stop(stopped);
    }

    @JavascriptInterface
    public String OctosNativeSound_describe(String key) {
        return checked(key).sound.describe();
    }

    @JavascriptInterface
    public void OctosNativeSound_open(String key, String version, String theme) {
        checked(key).sound.open(version, theme);
    }

    @JavascriptInterface
    public void OctosNativeSound_list(String key, String version, String theme) {
        checked(key).sound.list(version, theme);
    }

    @JavascriptInterface
    public boolean OctosNativeSound_putClip(String key,
            String version, String theme, String id, String base64, int index, int count) {
        return checked(key).sound.putClip(version, theme, id, base64, index, count);
    }

    @JavascriptInterface
    public void OctosNativeSound_command(String key, String json) {
        checked(key).sound.command(json);
    }
}

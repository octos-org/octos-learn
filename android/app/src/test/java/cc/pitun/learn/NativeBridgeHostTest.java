package cc.pitun.learn;

import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

import android.webkit.JavascriptInterface;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.Test;

public final class NativeBridgeHostTest {
    private static final String ORIGIN = "https://learn.pitun.cc";
    private final NativeInkBridge ink = mock(NativeInkBridge.class);
    private final NativeAudioBridge audio = mock(NativeAudioBridge.class);
    private final NativeByokBridge byok = mock(NativeByokBridge.class);
    private final NativeTtsBridge tts = mock(NativeTtsBridge.class);
    private final NativeAsrBridge asr = mock(NativeAsrBridge.class);
    private final NativePoseBridge pose = mock(NativePoseBridge.class);
    private final NativeSoundBridge sound = mock(NativeSoundBridge.class);
    private final Object[] bridges = { ink, audio, byok, tts, asr, pose, sound };

    private NativeBridgeHost newHost() {
        return new NativeBridgeHost(ink, audio, byok, tts, asr, pose, sound);
    }

    private static String token(String script) {
        Matcher match = Pattern.compile("const token = \"([A-Za-z0-9_-]+)\";").matcher(script);
        assertTrue(match.find());
        return match.group(1);
    }

    @Test public void bootstrapKeepsCapabilityLocalToTrustedTopDocument() {
        String script = newHost().bootstrap(ORIGIN);
        assertTrue(script.startsWith("(() => {"));
        assertTrue(script.contains("if (window !== window.top || window.origin !== \"" + ORIGIN + "\") return;"));
        assertTrue(script.contains("delete window.__octosNativeHost"));
        assertTrue(script.contains("Object.freeze(api)"));
        int hidden = script.indexOf("if (\"__octosNativeHost\" in window) return;");
        assertTrue(hidden > script.indexOf("delete window.__octosNativeHost"));
        assertTrue(script.indexOf("Object.defineProperty(window, \"__octosNativeBridgesIsolated\"") > hidden);
        assertTrue(script.contains("value: Object.freeze(() => host.isIsolated(token) === true)"));
        assertTrue(script.contains("writable: false"));
        assertTrue(script.contains("configurable: false"));
        String key = token(script);
        assertEquals(32, Base64.getUrlDecoder().decode(key).length);
        assertNotEquals(key, token(newHost().bootstrap(ORIGIN)));
        assertEquals(script.indexOf(key), script.lastIndexOf(key));
        for (String line : script.split("\n")) {
            if (line.contains("token")) assertFalse(line.contains("window"));
        }
    }

    private static Object argument(Class<?> type, int i) {
        if (type == int.class) return i;
        if (type == double.class) return i + 0.5;
        if (type == boolean.class) return true;
        return "arg" + i;
    }

    @Test public void isolationVerifierAcceptsOnlyThisWebViewsToken() throws Exception {
        NativeBridgeHost host = newHost();
        assertTrue(NativeBridgeHost.class.getMethod("isIsolated", String.class)
                .isAnnotationPresent(JavascriptInterface.class));
        assertFalse(host.isIsolated(null));
        assertFalse(host.isIsolated(""));
        assertFalse(host.isIsolated("wrong"));
        assertFalse(host.isIsolated(token(newHost().bootstrap(ORIGIN))));
        assertTrue(host.isIsolated(token(host.bootstrap(ORIGIN))));
        verifyNoInteractions(bridges);
    }

    @Test public void everyForwardRejectsMissingEmptyAndOtherWebViewTokensBeforeDelegation() {
        NativeBridgeHost host = newHost();
        String other = token(newHost().bootstrap(ORIGIN));
        int count = 0;
        for (Method entry : NativeBridgeHost.class.getDeclaredMethods()) {
            if (!entry.isAnnotationPresent(JavascriptInterface.class) || entry.getName().equals("isIsolated")) continue;
            count++;
            Object[] args = new Object[entry.getParameterCount()];
            for (int i = 1; i < args.length; i++) args[i] = argument(entry.getParameterTypes()[i], i);
            for (String invalid : new String[]{null, "", "wrong", other}) {
                args[0] = invalid;
                InvocationTargetException failure = assertThrows(InvocationTargetException.class,
                        () -> entry.invoke(host, args));
                assertTrue(entry.getName(), failure.getCause() instanceof SecurityException);
            }
        }
        assertEquals(40, count);
        verifyNoInteractions(bridges);
    }

    @Test public void matchingTokenForwardsEveryLegacySignatureArgumentAndResult() throws Exception {
        NativeBridgeHost host = newHost();
        String script = host.bootstrap(ORIGIN);
        String key = token(script);
        int count = 0;
        for (Object bridge : bridges) {
            Class<?> type = mockingDetails(bridge).getMockCreationSettings().getTypeToMock();
            String domain = "Octos" + type.getSimpleName().replace("Bridge", "");
            int start = script.indexOf("expose(\"" + domain + "\", {");
            assertTrue(domain, start >= 0);
            String api = script.substring(start, script.indexOf("});", start));
            for (Method method : type.getDeclaredMethods()) {
                if (!method.isAnnotationPresent(JavascriptInterface.class)) continue;
                count++;
                assertTrue(api.contains(method.getName() + ": " + method.getParameterCount() + ","));
                Class<?>[] signature = new Class<?>[method.getParameterCount() + 1];
                signature[0] = String.class;
                System.arraycopy(method.getParameterTypes(), 0, signature, 1, signature.length - 1);
                Method entry = NativeBridgeHost.class.getMethod(domain + "_" + method.getName(), signature);
                assertTrue(entry.isAnnotationPresent(JavascriptInterface.class));
                assertEquals(method.getReturnType(), entry.getReturnType());
                Object[] args = new Object[signature.length];
                args[0] = key;
                for (int i = 1; i < args.length; i++) args[i] = argument(signature[i], i);
                Object[] original = Arrays.copyOfRange(args, 1, args.length);
                Object result = null;
                if (method.getReturnType() != void.class) {
                    result = method.getReturnType() == boolean.class ? true : "response";
                    when(method.invoke(bridge, original)).thenReturn(result);
                }
                assertEquals(result, entry.invoke(host, args));
                method.invoke(verify(bridge), original);
            }
        }
        assertEquals(40, count);
        verifyNoMoreInteractions(bridges);
    }
}

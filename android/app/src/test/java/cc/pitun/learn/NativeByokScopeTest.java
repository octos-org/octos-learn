package cc.pitun.learn;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertThrows;

import org.junit.Test;

public final class NativeByokScopeTest {
    private static final String ORIGIN = "https://learn.pitun.cc";

    @Test public void equivalentOriginsUseTheExistingStoragePrefix() throws Exception {
        String prefix = NativeByokStore.digest(ORIGIN + "\0student") + ":";
        for (String origin : new String[] { ORIGIN, ORIGIN + "/", "HTTPS://LEARN.PITUN.CC:443/" }) {
            assertEquals(prefix, NativeByokStore.scopePrefix(origin, "student"));
        }
        assertNotEquals(prefix, NativeByokStore.scopePrefix(ORIGIN, "Student"));
        assertNotEquals(prefix, NativeByokStore.scopePrefix(ORIGIN + ":8443", "student"));
    }

    @Test public void invalidScopesAreRejectedBeforeBinding() {
        for (String origin : new String[] { "http://learn.pitun.cc", "https://example.org", "https://user@learn.pitun.cc",
                ORIGIN + "/path", ORIGIN + "?query", ORIGIN + "#fragment" }) {
            assertThrows(IllegalArgumentException.class, () -> NativeByokStore.scopePrefix(origin, "student"));
        }
        assertThrows(IllegalArgumentException.class, () -> NativeByokStore.scopePrefix(ORIGIN, ""));
    }

    @Test public void onlyFixedCapabilityNamesCanReachDiagnostics() {
        for (String name : new String[] { "tts", "asr", "admission" }) {
            assertEquals(name, NativeByokStore.capabilityLabel(name));
        }
        for (String input : new String[] { null, "tts\nextra", "unexpected" }) {
            assertEquals("unknown", NativeByokStore.capabilityLabel(input));
            assertThrows(IllegalArgumentException.class, () -> NativeByokStore.requireCapability(input));
        }
    }
}

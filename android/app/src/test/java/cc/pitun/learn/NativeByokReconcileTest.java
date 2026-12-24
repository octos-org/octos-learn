package cc.pitun.learn;

import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

import android.content.SharedPreferences;
import android.util.Log;
import java.util.HashMap;
import java.util.Map;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.mockito.MockedStatic;

/** Exercise real encrypted records, substituting only the device key and Android preferences. */
public final class NativeByokReconcileTest {
    private final Map<String, Object> disk = new HashMap<>();
    private final SharedPreferences preferences = mock(SharedPreferences.class);
    private final NativeByokStore.KeySource keys = mock(NativeByokStore.KeySource.class);
    private MockedStatic<Log> log;
    private NativeByokStore store;

    @Before public void setup() throws Exception {
        log = mockStatic(Log.class);
        SecretKey key = KeyGenerator.getInstance("AES").generateKey();
        when(keys.get()).thenReturn(key);
        when(preferences.getAll()).thenAnswer(call -> new HashMap<>(disk));
        when(preferences.getString(anyString(), nullable(String.class))).thenAnswer(call ->
                disk.getOrDefault(call.getArgument(0), call.getArgument(1)));
        when(preferences.contains(anyString())).thenAnswer(call -> disk.containsKey(call.getArgument(0)));
        when(preferences.edit()).thenAnswer(call -> {
            Map<String, Object> next = new HashMap<>(disk);
            SharedPreferences.Editor editor = mock(SharedPreferences.Editor.class);
            when(editor.putString(anyString(), anyString())).thenAnswer(put -> { next.put(put.getArgument(0), put.getArgument(1)); return editor; });
            when(editor.remove(anyString())).thenAnswer(remove -> { next.remove(remove.getArgument(0)); return editor; });
            when(editor.commit()).thenAnswer(commit -> { disk.clear(); disk.putAll(next); return true; });
            return editor;
        });
        restart();
    }

    @After public void close() { log.close(); }

    private void restart() throws Exception {
        store = new NativeByokStore(preferences, keys);
        store.bind("https://learn.pitun.cc", "student");
    }

    private JSONObject draft(String value) throws Exception {
        return new JSONObject().put("provider", "volcano").put("key", value).put("params", new JSONObject());
    }

    private JSONObject metadata(String value) throws Exception {
        return new JSONObject().put("provider", "volcano").put("params", new JSONObject())
                .put("has_credential", true).put("credential_revision", NativeByokStore.digest(value))
                .put("enabled", true).put("execution_target", "client").put("revision", "r1");
    }

    private JSONObject reconcile(JSONObject services) throws Exception {
        return store.reconcile(new JSONObject().put("profile_id", "student").put("services", services)).getJSONObject("services");
    }

    private JSONObject confirmWithoutRewrite() throws Exception {
        // 1. Save locally. 2. An unsuccessful account save leaves a usable pending key.
        store.save("tts", draft("first"));
        assertFalse(reconcile(new JSONObject()).getJSONObject("tts").getBoolean("account_synced"));
        // 3. The account confirms that exact record. Decryption works but the metadata rewrite fails.
        String field = NativeByokStore.scopePrefix("https://learn.pitun.cc", "student") + "tts";
        Object ciphertext = disk.get(field);
        SecretKey key = keys.get();
        when(keys.get()).thenReturn(key).thenThrow(new IllegalStateException("write unavailable")).thenReturn(key);
        JSONObject synced = reconcile(new JSONObject().put("tts", metadata("first"))).getJSONObject("tts");
        assertEquals(ciphertext, disk.get(field));
        assertTrue(synced.getBoolean("account_synced"));
        assertEquals("first", store.key("tts", synced));
        assertEquals(synced.getString("credential_revision"), disk.get(field + ":confirmed"));
        restart();
        return synced;
    }

    private void failedConfirmation(boolean rotate) throws Exception {
        JSONObject synced = confirmWithoutRewrite();
        // 4. Another device replaces or removes the confirmed key before the next metadata retry.
        JSONObject remote = new JSONObject();
        if (rotate) remote.put("tts", metadata("second"));
        JSONObject result = reconcile(remote);
        if (rotate) assertFalse(result.getJSONObject("tts").getBoolean("local_credential"));
        else assertFalse(result.has("tts"));
        // 5. Even a cached request for the old revision must fail, including after restart.
        restart();
        assertThrows(IllegalStateException.class, () -> store.key("tts", synced));
        assertFalse(reconcile(new JSONObject()).has("tts"));
        store.save("tts", draft("third"));
        assertFalse(reconcile(remote).getJSONObject("tts").getBoolean("account_synced"));
    }

    @Test public void rotationWinsAfterFailedConfirmationWrite() throws Exception { failedConfirmation(true); }
    @Test public void deletionWinsAfterFailedConfirmationWrite() throws Exception { failedConfirmation(false); }

    private void unavailableDuringRevocation(JSONObject remote) throws Exception {
        JSONObject synced = confirmWithoutRewrite();
        SecretKey key = keys.get();
        when(keys.get()).thenThrow(new IllegalStateException("temporarily unavailable")).thenReturn(key);
        JSONObject result = reconcile(remote);
        if (remote.has("tts")) assertFalse(result.getJSONObject("tts").getBoolean("local_credential"));
        else assertFalse(result.has("tts"));
        assertEquals(java.util.Collections.singleton("scope"), disk.keySet());
        restart();
        assertThrows(IllegalStateException.class, () -> store.key("tts", synced));
        assertFalse(reconcile(new JSONObject().put("tts", synced)).getJSONObject("tts").getBoolean("local_credential"));
    }

    @Test public void deletionWhileUnreadableSurvivesRestart() throws Exception {
        unavailableDuringRevocation(new JSONObject());
    }

    @Test public void removalWhileUnreadableSurvivesRestart() throws Exception {
        unavailableDuringRevocation(new JSONObject().put("tts", metadata("first")
                .put("enabled", false).put("has_credential", false).put("credential_revision", "")));
    }

    @Test public void rotationWhileUnreadableSurvivesRestart() throws Exception {
        unavailableDuringRevocation(new JSONObject().put("tts", metadata("second")));
    }

    @Test public void anUnconfirmedReplacementSurvivesTemporaryFailure() throws Exception {
        confirmWithoutRewrite();
        store.save("tts", draft("replacement"));
        SecretKey key = keys.get();
        when(keys.get()).thenThrow(new IllegalStateException("temporarily unavailable")).thenReturn(key);
        reconcile(new JSONObject());
        restart();
        JSONObject pending = reconcile(new JSONObject()).getJSONObject("tts");
        assertFalse(pending.getBoolean("account_synced"));
        assertEquals("replacement", store.key("tts", pending));
    }

    @Test public void matchingRevisionSurvivesTemporaryFailureButRotationRemovesRewrittenKey() throws Exception {
        store.save("tts", draft("first"));
        JSONObject remote = new JSONObject().put("tts", metadata("first"));
        reconcile(remote);
        SecretKey key = keys.get();
        when(keys.get()).thenThrow(new IllegalStateException("temporarily unavailable")).thenReturn(key);
        assertTrue(reconcile(remote).getJSONObject("tts").getBoolean("local_storage_error"));
        restart();
        assertEquals("first", store.key("tts", metadata("first")));
        when(keys.get()).thenThrow(new IllegalStateException("temporarily unavailable")).thenReturn(key);
        reconcile(new JSONObject().put("tts", metadata("second")));
        restart();
        assertThrows(IllegalStateException.class, () -> store.key("tts", metadata("first")));
    }

    @Test public void aParameterChangeDoesNotMakeAConfirmedCredentialPending() throws Exception {
        store.save("tts", draft("first"));
        JSONObject changed = metadata("first").put("params", new JSONObject().put("voice", "other"));
        assertTrue(reconcile(new JSONObject().put("tts", changed)).getJSONObject("tts").getBoolean("account_synced"));
        assertFalse(reconcile(new JSONObject()).has("tts"));
        assertThrows(IllegalStateException.class, () -> store.key("tts", changed));
    }

    @Test public void malformedSiblingPreventsBothDeletionAndMetadataUpdates() throws Exception {
        store.save("tts", draft("first"));
        JSONObject original = metadata("first");
        reconcile(new JSONObject().put("tts", original));
        Map<String, Object> before = new HashMap<>(disk);
        JSONObject changed = metadata("first").put("params", new JSONObject().put("voice", "other"));
        assertThrows(IllegalArgumentException.class, () -> reconcile(new JSONObject().put("unknown", original)));
        for (Object bad : new Object[] { JSONObject.NULL, "invalid", new JSONObject(), metadata("other").put("has_credential", "false"),
                metadata("other").put("provider", 1), metadata("other").put("credential_revision", ""),
                metadata("other").put("enabled", false).put("has_credential", false).put("credential_revision", "bad"),
                metadata("other").put("enabled", false).put("has_credential", false),
                metadata("other").put("enabled", "false"), metadata("other").put("revision", ""),
                metadata("other").put("execution_target", "other"), metadata("other").put("key", "unexpected"),
                metadata("other").put("params", new JSONObject().put("voice", 42)) }) {
            JSONObject services = new JSONObject().put("asr", bad);
            assertThrows(JSONException.class, () -> reconcile(services));
            assertThrows(JSONException.class, () -> reconcile(services.put("tts", changed)));
            assertEquals(before, disk);
        }
        assertThrows(JSONException.class, () -> reconcile(new JSONObject().put("admission", new JSONObject())));
        assertEquals(before, disk);
        assertEquals("first", store.key("tts", original));
    }
}

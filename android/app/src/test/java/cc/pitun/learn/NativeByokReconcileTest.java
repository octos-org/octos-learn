package cc.pitun.learn;

import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

import android.content.SharedPreferences;
import android.util.Log;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import javax.crypto.Cipher;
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
        // 3. The account confirms that exact record. Only decryption is available.
        String field = NativeByokStore.scopePrefix("https://learn.pitun.cc", "student") + "tts";
        Object ciphertext = disk.get(field);
        SecretKey key = keys.get();
        when(keys.get()).thenReturn(key).thenThrow(new IllegalStateException("write unavailable")).thenReturn(key);
        JSONObject synced = reconcile(new JSONObject().put("tts", metadata("first"))).getJSONObject("tts");
        doReturn(key).when(keys).get();
        assertEquals(ciphertext, disk.get(field));
        assertTrue(synced.getBoolean("account_synced"));
        assertEquals("first", store.key("tts", synced));
        assertEquals(synced.getString("credential_revision"), disk.get(field + ":confirmed"));
        restart();
        return synced;
    }

    private void revokeWithoutRewrite(boolean rotate) throws Exception {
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

    @Test public void rotationWinsWithoutConfirmationRewrite() throws Exception { revokeWithoutRewrite(true); }
    @Test public void deletionWinsWithoutConfirmationRewrite() throws Exception { revokeWithoutRewrite(false); }

    private void unreadableFirstConfirmation(boolean rotate, boolean recoverBeforeRevocation) throws Exception {
        store.save("tts", draft("first"));
        String field = disk.get("scope") + "tts";
        JSONObject first = metadata("first");
        String revision = first.getString("credential_revision");
        assertEquals(revision, disk.get(field + ":pending"));
        assertFalse(disk.containsKey(field + ":confirmed"));
        assertFalse(disk.containsValue("first"));
        SecretKey key = keys.get();
        when(keys.get()).thenThrow(new IllegalStateException("temporarily unavailable"));
        JSONObject result = reconcile(new JSONObject().put("tts", first)).getJSONObject("tts");
        assertTrue(result.getBoolean("local_storage_error"));
        assertFalse(result.getBoolean("local_credential"));
        assertFalse(disk.containsKey(field + ":pending"));
        assertEquals(revision, disk.get(field + ":confirmed"));
        restart();
        if (recoverBeforeRevocation) doReturn(key).when(keys).get();
        reconcile(rotate ? new JSONObject().put("tts", metadata("second")) : new JSONObject());
        assertEquals(java.util.Collections.singleton("scope"), disk.keySet());
        doReturn(key).when(keys).get();
        restart();
        assertThrows(IllegalStateException.class, () -> store.key("tts", first));
        assertFalse(reconcile(new JSONObject()).has("tts"));
    }

    @Test public void deletionAfterUnreadableFirstConfirmation() throws Exception { unreadableFirstConfirmation(false, false); }
    @Test public void rotationAfterUnreadableFirstConfirmation() throws Exception { unreadableFirstConfirmation(true, false); }

    @Test public void deletionAfterDecryptionRecovers() throws Exception { unreadableFirstConfirmation(false, true); }
    @Test public void rotationAfterDecryptionRecovers() throws Exception { unreadableFirstConfirmation(true, true); }

    @Test public void replacementRemovalAndLogoutClearObsoleteMarkers() throws Exception {
        String field = disk.get("scope") + "tts";
        store.save("tts", draft("first"));
        reconcile(new JSONObject().put("tts", metadata("first")));
        store.save("tts", draft("second"));
        assertFalse(disk.containsKey(field + ":confirmed"));
        assertEquals(NativeByokStore.digest("second"), disk.get(field + ":pending"));
        store.remove("tts");
        assertEquals(java.util.Collections.singleton("scope"), disk.keySet());
        store.save("tts", draft("third"));
        store.save("asr", draft("sibling"));
        reconcile(new JSONObject().put("asr", metadata("sibling")));
        store.clear();
        assertTrue(disk.isEmpty());
    }

    @Test public void legacyPendingMigratesAndCannotReactivateAfterConfirmation() throws Exception {
        String prefix = (String) disk.get("scope");
        JSONObject record = draft("legacy").put("pending", true).put("credential_revision", NativeByokStore.digest("legacy"));
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, keys.get());
        cipher.updateAAD(prefix.getBytes(StandardCharsets.UTF_8));
        disk.put(prefix + "tts", Base64.getEncoder().encodeToString(cipher.getIV()) + "."
                + Base64.getEncoder().encodeToString(cipher.doFinal(record.toString().getBytes(StandardCharsets.UTF_8))));
        assertFalse(reconcile(new JSONObject()).getJSONObject("tts").getBoolean("account_synced"));
        assertEquals(record.getString("credential_revision"), disk.get(prefix + "tts:pending"));
        reconcile(new JSONObject().put("tts", metadata("legacy")));
        restart();
        assertFalse(reconcile(new JSONObject()).has("tts"));
        assertThrows(IllegalStateException.class, () -> store.key("tts", record));
    }

    @Test public void delayedPutConfirmsOnlyItsOwnPendingRevision() throws Exception {
        store.save("asr", draft("sibling"));
        JSONObject current = new JSONObject().put("asr", metadata("sibling")).put("tts", metadata("second"));
        reconcile(current);
        store.save("tts", draft("first"));
        assertFalse(reconcile(current).getJSONObject("tts").getBoolean("account_synced"));
        JSONObject delayed = new JSONObject().put("profile_id", "student").put("confirm_only", "tts")
                .put("services", new JSONObject().put("tts", metadata("first")));
        store.reconcile(delayed);
        restart();
        assertFalse(reconcile(current).getJSONObject("tts").getBoolean("local_credential"));
        assertThrows(IllegalStateException.class, () -> store.key("tts", metadata("first")));
        assertEquals("sibling", store.key("asr", metadata("sibling")));
        store.save("tts", draft("second"));
        reconcile(current);
        store.reconcile(delayed);
        assertEquals("second", store.key("tts", metadata("second")));
    }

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

    @Test public void matchingRevisionSurvivesTemporaryFailureButRotationRemovesConfirmedKey() throws Exception {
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
                metadata("other").put("params", new JSONObject().put("key", "unexpected")),
                metadata("other").put("params", new JSONObject().put("region", "eastus")),
                metadata("other").put("provider", "azure").put("params", new JSONObject().put("resource_id", "unexpected")),
                metadata("other").put("params", new JSONObject().put("voice", 42)) }) {
            JSONObject services = new JSONObject().put("asr", bad);
            assertThrows(JSONException.class, () -> reconcile(services));
            assertThrows(JSONException.class, () -> reconcile(services.put("tts", changed)));
            assertEquals(before, disk);
        }
        assertThrows(JSONException.class, () -> reconcile(new JSONObject().put("admission", new JSONObject())));
        assertThrows(JSONException.class, () -> reconcile(new JSONObject().put("admission",
                metadata("other").put("provider", "typesafe").put("params", new JSONObject().put("key", "unexpected")))));
        store.save("asr", draft("sibling"));
        reconcile(new JSONObject().put("tts", original).put("asr", metadata("sibling")));
        assertThrows(JSONException.class, () -> reconcile(new JSONObject().put("tts",
                metadata("other").put("params", new JSONObject().put("key", "unexpected")))));
        assertEquals("sibling", store.key("asr", metadata("sibling")));
        store.remove("asr");
        assertEquals(before, disk);
        assertEquals("first", store.key("tts", original));
    }
}

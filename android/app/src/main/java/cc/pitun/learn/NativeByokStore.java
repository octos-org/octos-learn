package cc.pitun.learn;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Log;
import org.json.JSONObject;
import org.json.JSONException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HashSet;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** API 26-compatible, owner-scoped storage for keys entered on THIS device.
 * No migration from the legacy shared TTS preferences and no plaintext fallback. */
final class NativeByokStore {
    private static final String TAG = "OctosByok";
    private static final String ALIAS = "octos.learn.byok.local.v1";
    private static final String[] SPEECH = { "tts", "asr" };
    private final SharedPreferences preferences;
    interface KeySource { SecretKey get() throws Exception; }
    private final KeySource keys;
    private final Set<String> confirmed = new HashSet<>();
    private String owner = "";
    private String prefix = "";

    NativeByokStore(Context context) { this(context, "octos-byok-local-v1"); }
    NativeByokStore(Context context, String preferencesName) {
        this(context.getApplicationContext().getSharedPreferences(preferencesName, Context.MODE_PRIVATE), NativeByokStore::encryptionKey);
    }
    NativeByokStore(SharedPreferences preferences, KeySource keys) {
        this.preferences = preferences;
        this.keys = keys;
    }
    // Bridge arguments are untrusted. Only these fixed labels may reach logcat.
    static String capabilityLabel(String capability) {
        return "tts".equals(capability) || "asr".equals(capability) || "admission".equals(capability) ? capability : "unknown";
    }
    static void requireCapability(String capability) {
        if ("unknown".equals(capabilityLabel(capability))) throw new IllegalArgumentException("Unknown capability");
    }
    static String scopePrefix(String origin, String profile) throws Exception {
        URI uri = URI.create(origin);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || !"learn.pitun.cc".equalsIgnoreCase(uri.getHost())
                || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
                || !("".equals(uri.getRawPath()) || "/".equals(uri.getRawPath()))) throw new IllegalArgumentException("Invalid origin");
        if (profile == null || !profile.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,127}")) throw new IllegalArgumentException("Invalid account");
        int port = uri.getPort();
        String canonical = "https://learn.pitun.cc" + (port == -1 || port == 443 ? "" : ":" + port);
        return digest(canonical + "\0" + profile) + ":";
    }
    synchronized boolean bind(String origin, String profile) throws Exception {
        String next = scopePrefix(origin, profile);
        String previous = preferences.getString("scope", "");
        if (!previous.isEmpty() && !previous.equals(next)) clear();
        if (!next.equals(previous) && !preferences.edit().putString("scope", next).commit()) throw new IllegalStateException("Cannot bind local keys");
        boolean changed = !next.equals(prefix);
        owner = profile; prefix = next;
        return changed;
    }
    synchronized void clear() {
        String previous = preferences.getString("scope", prefix);
        Log.i(TAG, "clear hadScope=" + !previous.isEmpty());
        if (!previous.isEmpty()) {
            SharedPreferences.Editor edit = preferences.edit().remove("scope");
            for (String key : preferences.getAll().keySet()) if (key.startsWith(previous)) edit.remove(key);
            if (!edit.commit()) throw new IllegalStateException("Cannot remove local keys");
        }
        confirmed.clear();
        owner = ""; prefix = "";
    }
    synchronized void remove(String capability) {
        requireCapability(capability); requireOwner();
        String field = prefix + capability;
        if (!preferences.edit().remove(field).remove(field + ":confirmed").commit()) throw new IllegalStateException("Cannot remove local key");
        confirmed.remove(field);
        Log.i(TAG, "remove capability=" + capability);
    }
    synchronized void save(String capability, JSONObject config) throws Exception {
        requireCapability(capability); requireOwner();
        String key = config.getString("key").trim();
        if (key.isEmpty()) { remove(capability); return; }
        if (key.length() > 8192 || key.contains("\r") || key.contains("\n")) throw new IllegalArgumentException("Invalid key");
        String provider = config.getString("provider");
        if (!("admission".equals(capability) ? "typesafe" : "volcano").equals(provider)) throw new IllegalArgumentException("Unsupported provider");
        JSONObject record = new JSONObject().put("key", key).put("provider", provider)
                .put("params", config.getJSONObject("params")).put("credential_revision", digest(key)).put("pending", true);
        write(capability, record);
    }
    private static void logReconcile(String capability, boolean hasRemote, boolean hasLocal,
            boolean pending, boolean ready, Exception error) {
        Log.i(TAG, "reconcile capability=" + capability + " hasRemote=" + hasRemote + " hasLocal=" + hasLocal
                + " pending=" + pending + " ready=" + ready
                + " decryptErrorClass=" + (error == null ? "none" : error.getClass().getSimpleName()));
    }
    // Validate the whole response before interpreting an absent service as a deletion.
    // Android's getBoolean/getString also accept coerced values.
    private static void validateRemote(String capability, JSONObject remote) throws JSONException {
        Object provider = remote.get("provider");
        boolean supported = "admission".equals(capability) ? "typesafe".equals(provider)
                : "volcano".equals(provider) || "azure".equals(provider);
        if (remote.has("key") || !supported
                || !(remote.get("has_credential") instanceof Boolean)
                || !(remote.get("enabled") instanceof Boolean)
                || !"client".equals(remote.get("execution_target"))
                || !(remote.get("revision") instanceof String) || remote.getString("revision").trim().isEmpty()
                || !(remote.get("credential_revision") instanceof String)) {
            throw new JSONException("Invalid service metadata");
        }
        String revision = remote.getString("credential_revision");
        if (remote.getBoolean("has_credential") ? !revision.matches("[0-9a-f]{64}") : !revision.isEmpty()) {
            throw new JSONException("Invalid credential revision");
        }
        JSONObject params = remote.getJSONObject("params");
        for (java.util.Iterator<String> it = params.keys(); it.hasNext();) {
            if (!(params.get(it.next()) instanceof String)) throw new JSONException("Invalid service parameters");
        }
    }
    synchronized JSONObject reconcile(JSONObject envelope) throws Exception {
        requireOwner();
        if (!owner.equals(envelope.get("profile_id"))) throw new IllegalArgumentException("Account changed");
        JSONObject server = envelope.getJSONObject("services");
        for (java.util.Iterator<String> names = server.keys(); names.hasNext();) {
            String capability = names.next();
            requireCapability(capability);
            validateRemote(capability, server.getJSONObject(capability));
        }
        JSONObject output = new JSONObject();
        // Speech only. Jev uses the account's key through the server relay; the page
        // removes an old Jev copy on its own, so that failure cannot fail speech here.
        for (String capability : SPEECH) {
            JSONObject remote = server.has(capability) ? server.getJSONObject(capability) : null;
            boolean hasRemote = remote != null && remote.getBoolean("has_credential");
            String field = prefix + capability;
            String marker = field + ":confirmed";
            JSONObject local;
            try { local = read(capability); }
            catch (Exception unavailable) {
                logReconcile(capability, hasRemote, preferences.contains(field), false, false, unavailable);
                // A legacy boolean marker cannot prove a match while the key is unreadable.
                Object revision = preferences.getAll().get(marker);
                boolean stale = (revision != null || confirmed.contains(field))
                        && (!hasRemote || !remote.getString("credential_revision").equals(revision)
                                || !"volcano".equals(remote.get("provider")));
                if (stale) remove(capability);
                if (remote != null) output.put(capability, new JSONObject(remote.toString())
                        .put("local_credential", false).put("local_storage_error", !stale).put("account_synced", true));
                continue;
            }
            boolean storedPending = local != null && local.optBoolean("pending");
            boolean pending = storedPending && !confirmed.contains(field) && !preferences.contains(marker);
            boolean matches = hasRemote && local != null && local.getString("credential_revision").equals(remote.optString("credential_revision"))
                    && local.getString("provider").equals(remote.optString("provider"));
            boolean sameParams = matches && sameParameters(local.getJSONObject("params"), remote.getJSONObject("params"));
            logReconcile(capability, hasRemote, local != null, pending, pending || matches, null);
            // A matching key revision confirms the credential even when the
            // account has since changed the voice or other settings.
            if (pending && !matches) {
                output.put(capability, new JSONObject().put("provider", local.getString("provider")).put("params", local.getJSONObject("params"))
                        .put("has_credential", true).put("local_credential", true).put("account_synced", false).put("enabled", true)
                        .put("credential_revision", local.getString("credential_revision")).put("revision", "local:" + local.getString("credential_revision"))
                        .put("execution_target", "client").put("account_revision", remote == null ? JSONObject.NULL : remote.opt("revision")));
                continue;
            }
            if (!matches) {
                if (local != null) remove(capability);
                if (remote != null) output.put(capability, new JSONObject(remote.toString()).put("local_credential", false).put("account_synced", true));
                continue;
            }
            if (storedPending || !sameParams || !preferences.contains(marker)) {
                local.put("pending", false).put("params", remote.getJSONObject("params"));
                try { write(capability, local); }
                catch (Exception error) {
                    // Account confirmation survives a failed re-encryption, including a restart.
                    // The marker contains no key material and is removed atomically with any replacement.
                    if (storedPending || !preferences.contains(marker)) {
                        confirmed.add(field);
                        if (!preferences.edit().putString(marker, local.getString("credential_revision")).commit()) {
                            throw new IllegalStateException("Cannot record account confirmation", error);
                        }
                    }
                    Log.w(TAG, "sync capability=" + capability + " errorClass=" + error.getClass().getSimpleName());
                }
            }
            output.put(capability, new JSONObject(remote.toString()).put("local_credential", true).put("account_synced", true));
        }
        return new JSONObject().put("profile_id", owner).put("services", output);
    }
    synchronized String key(String capability, JSONObject config) throws Exception {
        requireCapability(capability); requireOwner();
        JSONObject stored = read(capability);
        if (stored == null || !stored.getString("provider").equals(config.getString("provider"))) throw new IllegalStateException("Enter your key on this TV");
        if (!stored.getString("credential_revision").equals(config.optString("credential_revision"))) throw new IllegalStateException("Local key changed");
        return stored.getString("key");
    }
    private static boolean sameParameters(JSONObject left, JSONObject right) throws Exception {
        if (left.length() != right.length()) return false;
        for (java.util.Iterator<String> it = left.keys(); it.hasNext();) {
            String name = it.next();
            if (!left.get(name).equals(right.opt(name))) return false;
        }
        return true;
    }
    private void requireOwner() { if (prefix.isEmpty()) throw new IllegalStateException("No active account"); }
    private JSONObject read(String capability) throws Exception {
        String encrypted = preferences.getString(prefix + capability, null);
        if (encrypted == null) return null;
        String[] parts = encrypted.split("\\.", 2);
        if (parts.length != 2) throw new IllegalStateException("Invalid encrypted key");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, keys.get(), new GCMParameterSpec(128, Base64.getDecoder().decode(parts[0])));
        cipher.updateAAD(prefix.getBytes(StandardCharsets.UTF_8));
        return new JSONObject(new String(cipher.doFinal(Base64.getDecoder().decode(parts[1])), StandardCharsets.UTF_8));
    }
    private void write(String capability, JSONObject record) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, keys.get()); cipher.updateAAD(prefix.getBytes(StandardCharsets.UTF_8));
        String encrypted = Base64.getEncoder().encodeToString(cipher.getIV()) + "."
                + Base64.getEncoder().encodeToString(cipher.doFinal(record.toString().getBytes(StandardCharsets.UTF_8)));
        String field = prefix + capability;
        SharedPreferences.Editor edit = preferences.edit().putString(field, encrypted);
        if (record.getBoolean("pending")) edit.remove(field + ":confirmed");
        else edit.putString(field + ":confirmed", record.getString("credential_revision"));
        if (!edit.commit()) throw new IllegalStateException("Cannot save encrypted key");
        confirmed.remove(field);
    }
    private static SecretKey encryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        SecretKey key = (SecretKey) store.getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    static String digest(String value) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder text = new StringBuilder();
        for (byte item : bytes) text.append(String.format(java.util.Locale.ROOT, "%02x", item & 0xff));
        return text.toString();
    }
}

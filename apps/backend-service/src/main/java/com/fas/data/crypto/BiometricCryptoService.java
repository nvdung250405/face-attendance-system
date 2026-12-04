package com.fas.data.crypto;

import com.fas.data.enums.PoseType;
import org.bouncycastle.crypto.digests.SHA256Digest;
import org.bouncycastle.crypto.generators.Argon2BytesGenerator;
import org.bouncycastle.crypto.generators.HKDFBytesGenerator;
import org.bouncycastle.crypto.params.Argon2Parameters;
import org.bouncycastle.crypto.params.HKDFParameters;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Objects;

/**
 * Cryptographic core for ArcFace 512D templates, HKDF-SHA256 subkey derivation,
 * AES-256-GCM authenticated encryption with AAD, and Argon2id PIN KDF.
 */
@Component
public class BiometricCryptoService {

    /** Number of dimensions in an ArcFace 512D embedding vector. */
    public static final int VECTOR_DIMENSION = 512;

    /** HKDF info label for biometric template encryption subkey. */
    public static final String INFO_BIOMETRIC_V1 = "fas-biometric-v1";

    /** HKDF info label for PIN KDF encryption subkey. */
    public static final String INFO_PIN_KDF_V1 = "fas-pin-kdf-v1";

    /** HKDF info label for device-bound offline PIN verifier derivation. */
    public static final String INFO_OFFLINE_PIN_V1 = "fas-offline-pin-v1";

    /** Current symmetric key version persisted on encrypted records. */
    public static final short CURRENT_KEY_VERSION = 1;

    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String HMAC_SHA256 = "HmacSHA256";
    private static final int IV_LENGTH_BYTES = 12;
    private static final int TAG_LENGTH_BITS = 128;
    private static final int TAG_LENGTH_BYTES = TAG_LENGTH_BITS / 8;
    private static final int KEY_LENGTH_BYTES = 32;
    private static final int VECTOR_LENGTH_BYTES = VECTOR_DIMENSION * Float.BYTES;

    private static final int ARGON2_MEMORY_KIB = 19 * 1024;
    private static final int ARGON2_ITERATIONS = 2;
    private static final int ARGON2_PARALLELISM = 1;
    private static final int ARGON2_HASH_LENGTH_BYTES = 32;

    private final SecretKeySpec biometricKey;
    private final SecretKeySpec pinKdfKey;
    private final SecureRandom secureRandom = new SecureRandom();

    public BiometricCryptoService(@Value("${fas.security.encryption-master-key}") String masterKeyHex) {
        byte[] masterKeyBytes = parseMasterKey(masterKeyHex);
        this.biometricKey = new SecretKeySpec(
                deriveHkdfSha256(masterKeyBytes, null, INFO_BIOMETRIC_V1.getBytes(StandardCharsets.UTF_8),
                        KEY_LENGTH_BYTES),
                "AES");
        this.pinKdfKey = new SecretKeySpec(
                deriveHkdfSha256(masterKeyBytes, null, INFO_PIN_KDF_V1.getBytes(StandardCharsets.UTF_8),
                        KEY_LENGTH_BYTES),
                "AES");
    }

    /**
     * Encrypts a 512D vector with AAD bound to {@code userId + ":" + poseType}.
     */
    public EncryptedVector encryptVector(float[] vector, long userId, PoseType poseType) {
        Objects.requireNonNull(poseType, "poseType must not be null");
        return encryptVector(vector, userId, poseType.name());
    }

    /**
     * Encrypts a 512D vector with AAD bound to {@code userId + ":" + poseType}.
     */
    public EncryptedVector encryptVector(float[] vector, long userId, String poseType) {
        if (poseType == null || poseType.isBlank()) {
            throw new IllegalArgumentException("poseType must not be blank");
        }
        requireValidVector(vector);
        byte[] aad = biometricAad(userId, poseType);
        EncryptedPayload payload = encryptWithKey(biometricKey, toBytes(vector), aad, CURRENT_KEY_VERSION);
        return new EncryptedVector(payload.cipherText(), payload.nonce(), payload.keyVersion());
    }

    /**
     * Legacy 1-arg encryption without AAD (kept for backwards compatibility until Wave 2).
     */
    public EncryptedVector encryptVector(float[] vector) {
        requireValidVector(vector);
        EncryptedPayload payload = encryptWithKey(biometricKey, toBytes(vector), null, CURRENT_KEY_VERSION);
        return new EncryptedVector(payload.cipherText(), payload.nonce(), payload.keyVersion());
    }

    /**
     * Decrypts a 512D vector verifying AAD bound to {@code userId + ":" + poseType}.
     */
    public float[] decryptVector(byte[] cipherTextWithTag, byte[] iv, long userId, PoseType poseType) {
        Objects.requireNonNull(poseType, "poseType must not be null");
        return decryptVector(cipherTextWithTag, iv, userId, poseType.name(), CURRENT_KEY_VERSION);
    }

    /**
     * Decrypts a 512D vector verifying AAD bound to {@code userId + ":" + poseType} and key version.
     */
    public float[] decryptVector(
            byte[] cipherTextWithTag,
            byte[] iv,
            long userId,
            PoseType poseType,
            short keyVersion) {
        Objects.requireNonNull(poseType, "poseType must not be null");
        return decryptVector(cipherTextWithTag, iv, userId, poseType.name(), keyVersion);
    }

    /**
     * Decrypts a 512D vector verifying AAD bound to {@code userId + ":" + poseType} and key version.
     */
    public float[] decryptVector(
            byte[] cipherTextWithTag,
            byte[] iv,
            long userId,
            String poseType,
            short keyVersion) {
        if (poseType == null || poseType.isBlank()) {
            throw new IllegalArgumentException("poseType must not be blank");
        }
        requireSupportedKeyVersion(keyVersion);
        requireValidCipherText(cipherTextWithTag);
        requireValidIv(iv);
        byte[] plainBytes = decryptWithKey(biometricKey, cipherTextWithTag, iv, biometricAad(userId, poseType));
        return toFloats(plainBytes);
    }

    /**
     * Legacy 2-arg decryption without AAD (kept for backwards compatibility until Wave 2).
     */
    public float[] decryptVector(byte[] cipherTextWithTag, byte[] iv) {
        requireValidCipherText(cipherTextWithTag);
        requireValidIv(iv);
        byte[] plainBytes = decryptWithKey(biometricKey, cipherTextWithTag, iv, null);
        return toFloats(plainBytes);
    }

    /**
     * Encrypts a 32-byte PIN base KDF with AAD bound to {@code userId}.
     */
    public EncryptedPayload encryptPinKdf(byte[] baseKdf, long userId) {
        if (baseKdf == null || baseKdf.length == 0) {
            throw new IllegalArgumentException("PIN KDF plaintext must not be empty");
        }
        return encryptWithKey(pinKdfKey, baseKdf, pinKdfAad(userId), CURRENT_KEY_VERSION);
    }

    /**
     * Decrypts a stored PIN KDF verifying AAD bound to {@code userId} and key version.
     */
    public byte[] decryptPinKdf(byte[] cipherTextWithTag, byte[] nonce, long userId, short keyVersion) {
        requireSupportedKeyVersion(keyVersion);
        if (cipherTextWithTag == null || cipherTextWithTag.length <= TAG_LENGTH_BYTES) {
            throw new IllegalArgumentException("PIN KDF ciphertext is invalid");
        }
        requireValidIv(nonce);
        return decryptWithKey(pinKdfKey, cipherTextWithTag, nonce, pinKdfAad(userId));
    }

    /**
     * Derives the 32-byte device-bound offline PIN key for a kiosk via HKDF-SHA256.
     */
    public byte[] deriveOfflinePinDeviceKey(String kioskSecret, String kioskId) {
        if (kioskSecret == null || kioskSecret.isBlank()) {
            throw new IllegalArgumentException("kioskSecret must not be blank");
        }
        if (kioskId == null || kioskId.isBlank()) {
            throw new IllegalArgumentException("kioskId must not be blank");
        }
        return deriveHkdfSha256(
                kioskSecret.getBytes(StandardCharsets.UTF_8),
                kioskId.getBytes(StandardCharsets.UTF_8),
                INFO_OFFLINE_PIN_V1.getBytes(StandardCharsets.UTF_8),
                KEY_LENGTH_BYTES);
    }

    /**
     * Computes Argon2id base KDF (m=19 MiB, t=2, p=1, 32 bytes) for a 6-digit PIN.
     */
    public byte[] derivePinBaseKdf(char[] pin, byte[] salt) {
        if (pin == null || pin.length == 0) {
            throw new IllegalArgumentException("PIN must not be empty");
        }
        if (salt == null || salt.length < 16) {
            throw new IllegalArgumentException("PIN salt must be at least 16 bytes");
        }
        Argon2Parameters params = new Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
                .withSalt(salt)
                .withMemoryAsKB(ARGON2_MEMORY_KIB)
                .withIterations(ARGON2_ITERATIONS)
                .withParallelism(ARGON2_PARALLELISM)
                .build();
        Argon2BytesGenerator generator = new Argon2BytesGenerator();
        generator.init(params);
        byte[] output = new byte[ARGON2_HASH_LENGTH_BYTES];
        generator.generateBytes(pin, output);
        return output;
    }

    /**
     * Derives key material using RFC 5869 HKDF-SHA256.
     */
    public byte[] deriveHkdfSha256(byte[] ikm, byte[] salt, byte[] info, int outputLength) {
        if (ikm == null || ikm.length == 0) {
            throw new IllegalArgumentException("IKM must not be empty");
        }
        if (outputLength <= 0) {
            throw new IllegalArgumentException("outputLength must be positive");
        }
        HKDFBytesGenerator hkdf = new HKDFBytesGenerator(new SHA256Digest());
        hkdf.init(new HKDFParameters(ikm, salt, info));
        byte[] derived = new byte[outputLength];
        hkdf.generateBytes(derived, 0, outputLength);
        return derived;
    }

    /**
     * Computes HMAC-SHA256 over {@code data} using {@code key}.
     */
    public byte[] hmacSha256(byte[] key, byte[] data) {
        if (key == null || key.length == 0) {
            throw new IllegalArgumentException("HMAC key must not be empty");
        }
        if (data == null) {
            throw new IllegalArgumentException("HMAC data must not be null");
        }
        try {
            Mac mac = Mac.getInstance(HMAC_SHA256);
            mac.init(new SecretKeySpec(key, HMAC_SHA256));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256", ex);
        }
    }

    /**
     * Constant-time byte array comparison.
     */
    public boolean constantTimeEquals(byte[] expected, byte[] actual) {
        return expected != null && actual != null && MessageDigest.isEqual(expected, actual);
    }

    /**
     * Generates cryptographically secure random bytes.
     */
    public byte[] generateRandomBytes(int length) {
        if (length <= 0) {
            throw new IllegalArgumentException("length must be positive");
        }
        byte[] bytes = new byte[length];
        secureRandom.nextBytes(bytes);
        return bytes;
    }

    /** Encrypted biometric vector payload with nonce and key version. */
    public record EncryptedVector(byte[] cipherText, byte[] iv, short keyVersion) {
        public EncryptedVector(byte[] cipherText, byte[] iv) {
            this(cipherText, iv, CURRENT_KEY_VERSION);
        }
    }

    /** Generic AES-GCM encrypted payload with nonce and key version. */
    public record EncryptedPayload(byte[] cipherText, byte[] nonce, short keyVersion) {
    }

    private EncryptedPayload encryptWithKey(SecretKeySpec key, byte[] plaintext, byte[] aad, short keyVersion) {
        byte[] iv = new byte[IV_LENGTH_BYTES];
        secureRandom.nextBytes(iv);
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH_BITS, iv));
            if (aad != null && aad.length > 0) {
                cipher.updateAAD(aad);
            }
            return new EncryptedPayload(cipher.doFinal(plaintext), iv, keyVersion);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không mã hóa được dữ liệu AES-256-GCM", ex);
        }
    }

    private byte[] decryptWithKey(SecretKeySpec key, byte[] cipherTextWithTag, byte[] iv, byte[] aad) {
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH_BITS, iv));
            if (aad != null && aad.length > 0) {
                cipher.updateAAD(aad);
            }
            return cipher.doFinal(cipherTextWithTag);
        } catch (AEADBadTagException ex) {
            throw new IllegalStateException("Vector sinh trắc học không toàn vẹn hoặc sai khoá giải mã", ex);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không giải mã được dữ liệu AES-256-GCM", ex);
        }
    }

    private static byte[] biometricAad(long userId, String poseType) {
        return (userId + ":" + poseType).getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] pinKdfAad(long userId) {
        return Long.toString(userId).getBytes(StandardCharsets.UTF_8);
    }

    private static void requireSupportedKeyVersion(short keyVersion) {
        if (keyVersion != CURRENT_KEY_VERSION) {
            throw new IllegalStateException("Unsupported encryption key version: " + keyVersion);
        }
    }

    private static byte[] parseMasterKey(String masterKeyHex) {
        if (masterKeyHex == null || masterKeyHex.isBlank()) {
            throw new IllegalStateException("Thiếu cấu hình fas.security.encryption-master-key");
        }
        String normalized = masterKeyHex.trim();
        if (normalized.length() != KEY_LENGTH_BYTES * 2) {
            throw new IllegalStateException(
                    "ENCRYPTION_MASTER_KEY phải là 64 ký tự hex tương ứng 32 byte khoá AES-256");
        }
        try {
            return HexFormat.of().parseHex(normalized);
        } catch (IllegalArgumentException ex) {
            throw new IllegalStateException("ENCRYPTION_MASTER_KEY không phải chuỗi hex hợp lệ", ex);
        }
    }

    private static void requireValidVector(float[] vector) {
        if (vector == null) {
            throw new IllegalArgumentException("Vector sinh trắc học không được rỗng");
        }
        if (vector.length != VECTOR_DIMENSION) {
            throw new IllegalArgumentException(
                    "Vector ArcFace phải đúng " + VECTOR_DIMENSION + " chiều (DATA-SYS-010)");
        }
        for (float value : vector) {
            if (!Float.isFinite(value)) {
                throw new IllegalArgumentException("Vector sinh trắc học chứa giá trị không hợp lệ (NaN/Infinity)");
            }
        }
    }

    private static void requireValidCipherText(byte[] cipherTextWithTag) {
        if (cipherTextWithTag == null) {
            throw new IllegalArgumentException("Ciphertext sinh trắc học không được rỗng");
        }
        if (cipherTextWithTag.length != VECTOR_LENGTH_BYTES + TAG_LENGTH_BYTES) {
            throw new IllegalArgumentException("Ciphertext phải dài đúng "
                    + (VECTOR_LENGTH_BYTES + TAG_LENGTH_BYTES) + " byte (512 float32 + Auth Tag 16 byte)");
        }
    }

    private static void requireValidIv(byte[] iv) {
        if (iv == null || iv.length != IV_LENGTH_BYTES) {
            throw new IllegalArgumentException("IV phải đúng " + IV_LENGTH_BYTES + " byte (DD-BE-004)");
        }
    }

    private static byte[] toBytes(float[] vector) {
        ByteBuffer buffer = ByteBuffer.allocate(VECTOR_LENGTH_BYTES).order(ByteOrder.BIG_ENDIAN);
        for (float value : vector) {
            buffer.putFloat(value);
        }
        return buffer.array();
    }

    private static float[] toFloats(byte[] bytes) {
        ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN);
        float[] vector = new float[VECTOR_DIMENSION];
        for (int index = 0; index < VECTOR_DIMENSION; index++) {
            vector[index] = buffer.getFloat();
        }
        return vector;
    }
}

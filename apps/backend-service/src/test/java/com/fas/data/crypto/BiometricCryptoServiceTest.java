package com.fas.data.crypto;

import com.fas.data.enums.PoseType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * TST-BE-012: Kiểm thử Mã hóa & Giải mã Vector AES-256-GCM.
 * Covers: FR-BE-004, FR-BE-006, NFR-BE-003. Realizes: SOL-BE-004, DATA-BE-015, DTD-BE-005.
 */
class BiometricCryptoServiceTest {

    private static final String MASTER_KEY_HEX =
            "9f8e7d6c5b4a3a2b1c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b";
    private static final String OTHER_KEY_HEX =
            "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0";
    private static final int EXPECTED_CIPHER_TEXT_BYTES = 512 * Float.BYTES + 16;

    private final BiometricCryptoService service = new BiometricCryptoService(MASTER_KEY_HEX);

    @Test
    @DisplayName("TST-BE-012: Mã hóa rồi giải mã bảo toàn 100% giá trị vector 512D")
    void roundTripPreservesEveryComponent() {
        float[] original = normalizedVector();

        BiometricCryptoService.EncryptedVector payload = service.encryptVector(original, 1L, PoseType.FRONTAL);
        float[] restored = service.decryptVector(payload.cipherText(), payload.iv(), 1L, PoseType.FRONTAL);

        assertThat(restored).hasSize(BiometricCryptoService.VECTOR_DIMENSION);
        assertThat(restored).isEqualTo(original);
    }

    @Test
    @DisplayName("TST-BE-012: Mỗi lần mã hóa sinh IV 12 byte mới và ciphertext khác nhau")
    void everyEncryptionUsesFreshIv() {
        float[] vector = normalizedVector();

        BiometricCryptoService.EncryptedVector first = service.encryptVector(vector, 1L, PoseType.FRONTAL);
        BiometricCryptoService.EncryptedVector second = service.encryptVector(vector, 1L, PoseType.FRONTAL);

        assertThat(first.iv()).hasSize(12);
        assertThat(second.iv()).hasSize(12);
        assertThat(first.iv()).isNotEqualTo(second.iv());
        assertThat(first.cipherText()).isNotEqualTo(second.cipherText());
    }

    @Test
    @DisplayName("TST-BE-012: Ciphertext dài đúng 512 float32 kèm Auth Tag 16 byte và không chứa plaintext")
    void cipherTextCarriesTagAndNoPlainText() {
        float[] vector = normalizedVector();
        byte[] plainText = new byte[512 * Float.BYTES];
        java.nio.ByteBuffer.wrap(plainText).asFloatBuffer().put(vector);

        BiometricCryptoService.EncryptedVector payload = service.encryptVector(vector, 1L, PoseType.FRONTAL);

        assertThat(payload.cipherText()).hasSize(EXPECTED_CIPHER_TEXT_BYTES);
        assertThat(payload.cipherText()).isNotEqualTo(plainText);
        assertThat(indexOf(payload.cipherText(), Arrays.copyOf(plainText, 64))).isEqualTo(-1);
    }

    @Test
    @DisplayName("TST-BE-012: Dữ liệu bị sửa đổi bị từ chối (Auth Tag không khớp)")
    void tamperedCipherTextIsRejected() {
        BiometricCryptoService.EncryptedVector payload = service.encryptVector(normalizedVector(), 1L, PoseType.FRONTAL);
        byte[] tampered = payload.cipherText().clone();
        tampered[100] ^= 0x01;

        assertThatThrownBy(() -> service.decryptVector(tampered, payload.iv(), 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("không toàn vẹn");
    }

    @Test
    @DisplayName("TST-BE-012: IV bị sửa đổi bị từ chối")
    void tamperedIvIsRejected() {
        BiometricCryptoService.EncryptedVector payload = service.encryptVector(normalizedVector(), 1L, PoseType.FRONTAL);
        byte[] tamperedIv = payload.iv().clone();
        tamperedIv[0] ^= 0x01;

        assertThatThrownBy(() -> service.decryptVector(payload.cipherText(), tamperedIv, 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("TST-BE-012: Sai khoá chủ không giải mã được (NFR-BE-003)")
    void wrongMasterKeyCannotDecrypt() {
        BiometricCryptoService.EncryptedVector payload = service.encryptVector(normalizedVector(), 1L, PoseType.FRONTAL);
        BiometricCryptoService otherService = new BiometricCryptoService(OTHER_KEY_HEX);

        assertThatThrownBy(() -> otherService.decryptVector(payload.cipherText(), payload.iv(), 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("TST-BE-012: Từ chối vector sai số chiều hoặc chứa NaN")
    void rejectsInvalidVector() {
        assertThatThrownBy(() -> service.encryptVector(new float[256], 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("512 chiều");

        float[] withNaN = normalizedVector();
        withNaN[7] = Float.NaN;
        assertThatThrownBy(() -> service.encryptVector(withNaN, 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("không hợp lệ");
    }

    @Test
    @DisplayName("TST-BE-012: Từ chối khoá chủ sai định dạng (không phải 32 byte hex)")
    void rejectsInvalidMasterKey() {
        assertThatThrownBy(() -> new BiometricCryptoService("abc123"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("64 ký tự hex");

        assertThatThrownBy(() -> new BiometricCryptoService("z".repeat(64)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("hex hợp lệ");

        assertThatThrownBy(() -> new BiometricCryptoService("  "))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Thiếu cấu hình");
    }

    @Test
    @DisplayName("TST-BE-012: Từ chối ciphertext hoặc IV sai kích thước")
    void rejectsMalformedPayload() {
        BiometricCryptoService.EncryptedVector payload = service.encryptVector(normalizedVector(), 1L, PoseType.FRONTAL);

        assertThatThrownBy(() -> service.decryptVector(new byte[16], payload.iv(), 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Ciphertext");

        assertThatThrownBy(() -> service.decryptVector(payload.cipherText(), new byte[8], 1L, PoseType.FRONTAL))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("IV");
    }

    @Test
    @DisplayName("Wave1: Mã hóa/giải mã vector với AAD (userId:poseType) và keyVersion")
    void encryptAndDecryptVectorWithAad() {
        float[] original = normalizedVector();

        BiometricCryptoService.EncryptedVector payload = service.encryptVector(original, 42L, PoseType.LEFT_TILT);
        assertThat(payload.keyVersion()).isEqualTo(BiometricCryptoService.CURRENT_KEY_VERSION);

        float[] restored = service.decryptVector(
                payload.cipherText(), payload.iv(), 42L, PoseType.LEFT_TILT, payload.keyVersion());
        assertThat(restored).isEqualTo(original);

        assertThatThrownBy(() -> service.decryptVector(
                payload.cipherText(), payload.iv(), 43L, PoseType.LEFT_TILT))
                .isInstanceOf(IllegalStateException.class);

        assertThatThrownBy(() -> service.decryptVector(
                payload.cipherText(), payload.iv(), 42L, PoseType.RIGHT_TILT))
                .isInstanceOf(IllegalStateException.class);

        assertThatThrownBy(() -> service.decryptVector(
                payload.cipherText(), payload.iv(), 42L, PoseType.LEFT_TILT, (short) 99))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("key version");
    }

    @Test
    @DisplayName("Wave1: Argon2id PIN KDF, AES-GCM PIN KDF AAD và HKDF-SHA256 offline device key")
    void pinKdfAndHkdfSubkeysWork() {
        byte[] salt = service.generateRandomBytes(16);
        byte[] baseKdf = service.derivePinBaseKdf("123456".toCharArray(), salt);
        assertThat(baseKdf).hasSize(32);

        byte[] sameKdf = service.derivePinBaseKdf("123456".toCharArray(), salt);
        assertThat(sameKdf).isEqualTo(baseKdf);

        BiometricCryptoService.EncryptedPayload encrypted = service.encryptPinKdf(baseKdf, 7L);
        assertThat(encrypted.nonce()).hasSize(12);
        assertThat(encrypted.keyVersion()).isEqualTo((short) 1);

        byte[] decrypted = service.decryptPinKdf(
                encrypted.cipherText(), encrypted.nonce(), 7L, encrypted.keyVersion());
        assertThat(decrypted).isEqualTo(baseKdf);

        assertThatThrownBy(() -> service.decryptPinKdf(
                encrypted.cipherText(), encrypted.nonce(), 8L, encrypted.keyVersion()))
                .isInstanceOf(IllegalStateException.class);

        byte[] devKey1 = service.deriveOfflinePinDeviceKey("secret-kiosk-1", "KIOSK-HQ-01");
        byte[] devKey2 = service.deriveOfflinePinDeviceKey("secret-kiosk-1", "KIOSK-HQ-02");
        byte[] hmac = service.hmacSha256(devKey1, baseKdf);
        assertThat(devKey1).hasSize(32);
        assertThat(devKey1).isNotEqualTo(devKey2);
        assertThat(hmac).hasSize(32);
        assertThat(service.constantTimeEquals(hmac, service.hmacSha256(devKey1, baseKdf))).isTrue();
        assertThat(service.deriveHkdfSha256(
                "ikm".getBytes(StandardCharsets.UTF_8), null,
                BiometricCryptoService.INFO_BIOMETRIC_V1.getBytes(StandardCharsets.UTF_8), 32)).hasSize(32);
    }

    /** Vector 512D chuẩn hóa L2 = 1.0 giống dữ liệu ArcFace thực tế. */
    private static float[] normalizedVector() {
        float[] vector = new float[BiometricCryptoService.VECTOR_DIMENSION];
        double sumOfSquares = 0.0;
        for (int index = 0; index < vector.length; index++) {
            vector[index] = (float) Math.sin(index * 0.37);
            sumOfSquares += (double) vector[index] * vector[index];
        }
        double norm = Math.sqrt(sumOfSquares);
        for (int index = 0; index < vector.length; index++) {
            vector[index] = (float) (vector[index] / norm);
        }
        return vector;
    }

    private static int indexOf(byte[] haystack, byte[] needle) {
        outer:
        for (int start = 0; start <= haystack.length - needle.length; start++) {
            for (int offset = 0; offset < needle.length; offset++) {
                if (haystack[start + offset] != needle[offset]) {
                    continue outer;
                }
            }
            return start;
        }
        return -1;
    }
}

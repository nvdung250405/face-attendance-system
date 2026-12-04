package com.fas.security.kiosk;

import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Kiosk;
import com.fas.data.repository.KioskRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;

/**
 * Authenticates Edge Kiosk devices via {@code X-Kiosk-Id} and {@code X-Kiosk-Secret}.
 */
@Service
public class KioskAuthService {

    private final KioskRepository kioskRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    @Autowired
    public KioskAuthService(KioskRepository kioskRepository, PasswordEncoder passwordEncoder) {
        this(kioskRepository, passwordEncoder, Clock.systemDefaultZone());
    }

    public KioskAuthService(KioskRepository kioskRepository, PasswordEncoder passwordEncoder, Clock clock) {
        this.kioskRepository = kioskRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    /**
     * Authenticates an active kiosk and updates {@code last_ping_at}.
     */
    @Transactional
    public Kiosk authenticate(String kioskId, String secret) {
        if (!StringUtils.hasText(kioskId) || !StringUtils.hasText(secret)) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Thiếu thông tin xác thực trạm Kiosk (X-Kiosk-Id / X-Kiosk-Secret)");
        }

        String normalizedId = kioskId.trim();
        Kiosk kiosk = kioskRepository.findByIdAndIsActiveTrue(normalizedId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                        "Trạm Kiosk không tồn tại hoặc đã bị vô hiệu hóa: " + normalizedId));

        if (!StringUtils.hasText(kiosk.getSecretTokenHash())) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Trạm Kiosk chưa được cấp mã bí mật: " + normalizedId);
        }

        if (!passwordEncoder.matches(secret, kiosk.getSecretTokenHash())) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Mã bí mật của trạm Kiosk không chính xác: " + normalizedId);
        }

        kiosk.setLastPingAt(clock.instant());
        return kioskRepository.save(kiosk);
    }
}

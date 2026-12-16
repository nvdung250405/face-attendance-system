package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fas.api.dto.request.ConsentRequest;
import com.fas.api.dto.request.KioskEnrollFaceRequest;
import com.fas.api.dto.request.KioskVerifyOtpRequest;
import com.fas.api.dto.request.PoseTemplateDto;
import com.fas.api.dto.response.ConsentResult;
import com.fas.api.dto.response.EnrollmentResult;
import com.fas.api.dto.response.GalleryItem;
import com.fas.api.dto.response.GalleryResponse;
import com.fas.api.dto.response.OtpVerificationResult;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.enums.PoseType;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.UserRepository;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentMap;

/**
 * Dịch vụ Quản lý Đăng ký Khuôn mặt & Vòng đời OTP 48h (SOL-BE-005, ADR-0001, ADR-0003).
 */
@Service
public class EnrollmentService {

    private static final Logger logger = LoggerFactory.getLogger(EnrollmentService.class);

    private static final int OTP_VALIDITY_HOURS = 48;
    private static final int SESSION_TOKEN_TTL_MINUTES = 15;
    private static final int MAX_OTP_FAILED_ATTEMPTS = 20;
    private static final int OTP_LOCKOUT_MINUTES = 15;
    private static final String DEFAULT_PIN_PEPPER = "dev-pin-pepper-change-in-prod";

    private final UserRepository userRepository;
    private final EnrollmentSessionRepository enrollmentSessionRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final KioskRepository kioskRepository;
    private final BiometricCryptoService biometricCryptoService;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final PasswordEncoder passwordEncoder;
    private final byte[] pinPepperBytes;
    private final SecureRandom secureRandom = new SecureRandom();

    private final ConcurrentMap<String, VerifiedSession> verifiedSessions = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofMinutes(15))
            .maximumSize(5000)
            .<String, VerifiedSession>build()
            .asMap();

    private final ConcurrentMap<String, OtpFailedAttemptRecord> otpFailedAttempts = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofMinutes(15))
            .maximumSize(5000)
            .<String, OtpFailedAttemptRecord>build()
            .asMap();

    @Autowired
    public EnrollmentService(
            UserRepository userRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            KioskRepository kioskRepository,
            BiometricCryptoService biometricCryptoService,
            StompEventBroadcaster stompEventBroadcaster,
            PasswordEncoder passwordEncoder,
            @Value("${fas.security.pin-pepper:dev-pin-pepper-change-in-prod}") String pinPepper) {
        this.userRepository = userRepository;
        this.enrollmentSessionRepository = enrollmentSessionRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.kioskRepository = kioskRepository;
        this.biometricCryptoService = biometricCryptoService;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.passwordEncoder = passwordEncoder;
        String effectivePepper = (pinPepper != null && !pinPepper.isBlank()) ? pinPepper : DEFAULT_PIN_PEPPER;
        this.pinPepperBytes = effectivePepper.getBytes(StandardCharsets.UTF_8);
    }

    public EnrollmentService(
            UserRepository userRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            KioskRepository kioskRepository,
            BiometricCryptoService biometricCryptoService,
            StompEventBroadcaster stompEventBroadcaster,
            PasswordEncoder passwordEncoder) {
        this(userRepository, enrollmentSessionRepository, biometricTemplateRepository,
                kioskRepository, biometricCryptoService, stompEventBroadcaster,
                passwordEncoder, DEFAULT_PIN_PEPPER);
    }

    /**
     * Bước 1: Tiếp nhận cam kết Informed Consent và sinh mã OTP 6 số (O(1) lookup hash + BCrypt).
     */
    @Transactional
    public ConsentResult createConsentSession(Long userId, ConsentRequest request, String clientIp) {
        if (request == null || !request.isConsentConfirmed()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Cần đồng ý với thỏa thuận Informed Consent để tiếp tục");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên với ID: " + userId));

        if (user.getStatus() == EmployeeStatus.TERMINATED
                || user.getEmploymentStatus() == EmploymentStatus.TERMINATED) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên đã thôi việc, không thể đăng ký khuôn mặt");
        }
        if (user.getStatus() == EmployeeStatus.SUSPENDED
                || user.getEmploymentStatus() == EmploymentStatus.SUSPENDED) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên đang bị tạm khóa, không thể đăng ký khuôn mặt");
        }

        EnrollmentPurpose requestedPurpose = request.sessionPurpose();
        if (requestedPurpose == EnrollmentPurpose.INITIAL_ENROLL
                && user.getBiometricStatus() == BiometricStatus.ENROLLED) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Nhân viên đã đăng ký khuôn mặt, vui lòng chọn RE_ENROLL để đăng ký lại");
        }
        if (requestedPurpose == EnrollmentPurpose.RE_ENROLL
                && user.getBiometricStatus() != BiometricStatus.ENROLLED) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Nhân viên chưa có mẫu khuôn mặt hợp lệ để thực hiện đăng ký lại (RE_ENROLL)");
        }

        EnrollmentPurpose effectivePurpose = requestedPurpose != null
                ? requestedPurpose
                : EnrollmentPurpose.INITIAL_ENROLL;

        if (effectivePurpose == EnrollmentPurpose.INITIAL_ENROLL
                && user.getBiometricStatus() != BiometricStatus.ENROLLED) {
            user.setBiometricStatus(BiometricStatus.CONSENTED_PENDING_ENROLL);
            userRepository.save(user);
        }

        Instant now = Instant.now();
        Instant expiresAt = now.plus(OTP_VALIDITY_HOURS, ChronoUnit.HOURS);

        String otp = String.format("%06d", secureRandom.nextInt(1_000_000));
        String otpHash = passwordEncoder.encode(otp);
        String otpLookupHash = computeOtpLookupHash(otp);

        EnrollmentSession session = EnrollmentSession.builder()
                .user(user)
                .sessionPurpose(effectivePurpose)
                .otpHash(otpHash)
                .otpLookupHash(otpLookupHash)
                .consentVersion(request.consentVersion())
                .consentSignedAt(now)
                .clientIp(clientIp != null && !clientIp.isBlank() ? clientIp : "127.0.0.1")
                .expiresAt(expiresAt)
                .isUsed(false)
                .createdAt(now)
                .build();

        EnrollmentSession saved = enrollmentSessionRepository.save(session);
        logger.info("Khởi tạo phiên đăng ký OTP thành công: sessionId={}, userId={}, purpose={}, expiresAt={}",
                saved.getId(), userId, effectivePurpose, expiresAt);

        OffsetDateTime expiresAtOffset = OffsetDateTime.ofInstant(expiresAt, TimeConstants.VIETNAM_ZONE);
        OffsetDateTime consentSignedAtOffset = OffsetDateTime.ofInstant(now, TimeConstants.VIETNAM_ZONE);
        String qrCodeDataUrl = "otp:" + otp;
        String notice = "Mã OTP gồm 6 chữ số có hiệu lực trong 48 giờ. Vui lòng sử dụng mã này hoặc mã QR tại trạm Kiosk gần nhất để hoàn tất đăng ký nhận diện khuôn mặt.";

        return new ConsentResult(
                saved.getId(),
                otp,
                qrCodeDataUrl,
                expiresAtOffset,
                consentSignedAtOffset,
                effectivePurpose,
                request.consentVersion(),
                notice);
    }

    /**
     * Bước 2: Thẩm định mã OTP tại trạm Kiosk theo chỉ mục O(1) {@code otpLookupHash} và cấp sessionToken.
     */
    @Transactional(readOnly = true)
    public OtpVerificationResult verifyOtp(String kioskId, KioskVerifyOtpRequest request) {
        if (request == null || request.otp() == null || request.otp().isBlank()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mã OTP không được để trống");
        }

        validateKiosk(kioskId);
        checkOtpAttemptLockout(kioskId);

        Instant now = Instant.now();
        String otpLookupHash = computeOtpLookupHash(request.otp());
        EnrollmentSession matchedSession = null;

        if (otpLookupHash != null) {
            Optional<EnrollmentSession> lookupOpt = enrollmentSessionRepository
                    .findByOtpLookupHashAndIsUsedFalseAndExpiresAtAfter(otpLookupHash, now);
            if (lookupOpt.isPresent() && passwordEncoder.matches(request.otp(), lookupOpt.get().getOtpHash())) {
                matchedSession = lookupOpt.get();
            }
        } else {
            List<EnrollmentSession> activeSessions = enrollmentSessionRepository.findByIsUsedFalseAndExpiresAtAfter(now);
            for (EnrollmentSession session : activeSessions) {
                if (passwordEncoder.matches(request.otp(), session.getOtpHash())) {
                    matchedSession = session;
                    break;
                }
            }
        }

        if (matchedSession == null) {
            List<EnrollmentSession> recentlyUsedSessions = enrollmentSessionRepository
                    .findTop100ByIsUsedTrueOrderByCreatedAtDesc();
            for (EnrollmentSession session : recentlyUsedSessions) {
                if (passwordEncoder.matches(request.otp(), session.getOtpHash())) {
                    recordOtpFailure(kioskId);
                    throw new ApiException(ApiErrorCode.OTP_ALREADY_USED, "Mã OTP này đã được sử dụng");
                }
            }

            List<EnrollmentSession> recentlyExpiredSessions = enrollmentSessionRepository
                    .findTop100ByIsUsedFalseAndExpiresAtLessThanEqualOrderByCreatedAtDesc(now);
            for (EnrollmentSession session : recentlyExpiredSessions) {
                if (passwordEncoder.matches(request.otp(), session.getOtpHash())) {
                    recordOtpFailure(kioskId);
                    throw new ApiException(ApiErrorCode.OTP_EXPIRED, "Mã OTP đã hết hạn");
                }
            }

            recordOtpFailure(kioskId);
            throw new ApiException(ApiErrorCode.OTP_INVALID, "Mã OTP không đúng hoặc không tồn tại");
        }

        otpFailedAttempts.remove(kioskId);

        User user = matchedSession.getUser();
        if (user == null || user.getStatus() == EmployeeStatus.TERMINATED
                || user.getEmploymentStatus() == EmploymentStatus.TERMINATED) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Nhân sự không tồn tại hoặc đã thôi việc");
        }

        String sessionToken = UUID.randomUUID().toString().replace("-", "");
        verifiedSessions.put(sessionToken, new VerifiedSession(matchedSession.getId(), user.getId(), now, kioskId));
        logger.info("Thẩm định OTP thành công tại Kiosk {}: userId={}, employeeCode={}",
                kioskId, user.getId(), user.getEmployeeCode());

        OffsetDateTime tokenExpiresAt = OffsetDateTime.ofInstant(
                now.plus(SESSION_TOKEN_TTL_MINUTES, ChronoUnit.MINUTES), TimeConstants.VIETNAM_ZONE);
        EnrollmentPurpose effectivePurpose = matchedSession.getSessionPurpose() != null
                ? matchedSession.getSessionPurpose()
                : EnrollmentPurpose.INITIAL_ENROLL;

        return new OtpVerificationResult(
                sessionToken,
                user.getId(),
                user.getEmployeeCode(),
                user.getFullName(),
                user.getDepartment(),
                matchedSession.getId(),
                effectivePurpose,
                tokenExpiresAt
        );
    }

    /**
     * Bước 3: Nạp vector ArcFace 512D mới với AES-256-GCM + AAD, xóa cứng nguyên tử nếu RE_ENROLL.
     */
    @Transactional
    public EnrollmentResult enrollFace(String kioskId, KioskEnrollFaceRequest request) {
        if (request == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Yêu cầu đăng ký không được rỗng");
        }

        validateKiosk(kioskId);

        VerifiedSession tokenData = request.sessionToken() != null
                ? verifiedSessions.remove(request.sessionToken()) : null;
        if (tokenData == null) {
            throw new ApiException(ApiErrorCode.OTP_INVALID,
                    "Phiên xác minh OTP không tồn tại hoặc đã hết hiệu lực");
        }

        if (Duration.between(tokenData.verifiedAt(), Instant.now()).toMinutes() > SESSION_TOKEN_TTL_MINUTES) {
            throw new ApiException(ApiErrorCode.OTP_EXPIRED,
                    "Phiên xác minh OTP tại Kiosk đã quá hạn 15 phút");
        }

        EnrollmentSession session = enrollmentSessionRepository.findById(tokenData.sessionId())
                .orElseThrow(() -> new ApiException(ApiErrorCode.OTP_INVALID, "Không tìm thấy phiên đăng ký"));

        Instant now = Instant.now();
        if (Boolean.TRUE.equals(session.getIsUsed())) {
            throw new ApiException(ApiErrorCode.OTP_ALREADY_USED, "Mã OTP này đã được sử dụng");
        }
        if (session.getExpiresAt().isBefore(now)) {
            throw new ApiException(ApiErrorCode.OTP_EXPIRED, "Mã OTP đã hết hạn");
        }
        if (request.otp() != null
                && !request.otp().isBlank()
                && !passwordEncoder.matches(request.otp(), session.getOtpHash())) {
            throw new ApiException(ApiErrorCode.OTP_INVALID, "Mã OTP không khớp với phiên xác minh");
        }

        boolean hasTemplates = request.templates() != null && !request.templates().isEmpty();
        boolean hasLegacyVector = request.vector512() != null && !request.vector512().isEmpty();

        if (!hasTemplates && !hasLegacyVector) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Yêu cầu đăng ký phải chứa danh sách templates hoặc vector512 đơn");
        }

        Map<PoseType, List<Float>> vectorMap = new EnumMap<>(PoseType.class);

        if (hasTemplates) {
            if (request.templates().size() != 3) {
                throw new ApiException(ApiErrorCode.INVALID_TEMPLATE_SET,
                        "Bộ mẫu sinh trắc học bắt buộc phải gồm đúng 3 tư thế phân biệt: FRONTAL, LEFT_TILT, RIGHT_TILT");
            }

            Set<PoseType> poseTypes = EnumSet.noneOf(PoseType.class);
            for (PoseTemplateDto templateDto : request.templates()) {
                if (templateDto == null || templateDto.poseType() == null || templateDto.poseType().isBlank()) {
                    throw new ApiException(ApiErrorCode.INVALID_TEMPLATE_SET,
                            "Tư thế khuôn mặt không được để trống");
                }

                PoseType poseType;
                try {
                    poseType = PoseType.valueOf(templateDto.poseType().trim().toUpperCase(Locale.ROOT));
                } catch (IllegalArgumentException ex) {
                    throw new ApiException(ApiErrorCode.INVALID_TEMPLATE_SET,
                            "Tư thế khuôn mặt không hợp lệ: " + templateDto.poseType());
                }

                if (!poseTypes.add(poseType)) {
                    throw new ApiException(ApiErrorCode.INVALID_TEMPLATE_SET,
                            "Bộ mẫu sinh trắc học chứa tư thế trùng lặp: " + poseType);
                }

                List<Float> vector = templateDto.vector512();
                validateVectorDimensionAndNorm(vector, "tư thế " + poseType);
                vectorMap.put(poseType, vector);
            }

            if (poseTypes.size() != 3 || !poseTypes.contains(PoseType.FRONTAL)
                    || !poseTypes.contains(PoseType.LEFT_TILT)
                    || !poseTypes.contains(PoseType.RIGHT_TILT)) {
                throw new ApiException(ApiErrorCode.INVALID_TEMPLATE_SET,
                        "Bộ mẫu sinh trắc học bắt buộc phải gồm đúng 3 tư thế phân biệt: FRONTAL, LEFT_TILT, RIGHT_TILT");
            }
        } else {
            List<Float> legacyVector = request.vector512();
            validateVectorDimensionAndNorm(legacyVector, "đơn");
            vectorMap.put(PoseType.FRONTAL, legacyVector);
        }

        User user = session.getUser();
        if (user == null || user.getStatus() == EmployeeStatus.TERMINATED
                || user.getEmploymentStatus() == EmploymentStatus.TERMINATED) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Nhân sự không tồn tại hoặc đã thôi việc");
        }

        if (session.getSessionPurpose() == EnrollmentPurpose.RE_ENROLL) {
            biometricTemplateRepository.deleteByUserId(user.getId());
            logger.info("Xóa cứng nguyên tử toàn bộ mẫu cũ (RE_ENROLL) cho userId={}", user.getId());
        } else {
            int deactivatedCount = biometricTemplateRepository.deactivateAllByUserId(user.getId());
            logger.info("Vô hiệu hóa {} mẫu sinh trắc học cũ của userId={}", deactivatedCount, user.getId());
        }

        List<BiometricTemplate> savedTemplates = new ArrayList<>(vectorMap.size());
        for (Map.Entry<PoseType, List<Float>> entry : vectorMap.entrySet()) {
            PoseType pose = entry.getKey();
            List<Float> vecList = entry.getValue();

            float[] vectorArray = new float[BiometricCryptoService.VECTOR_DIMENSION];
            for (int i = 0; i < BiometricCryptoService.VECTOR_DIMENSION; i++) {
                vectorArray[i] = vecList.get(i);
            }

            BiometricCryptoService.EncryptedVector encrypted =
                    biometricCryptoService.encryptVector(vectorArray, user.getId(), pose);

            BiometricTemplate newTemplate = BiometricTemplate.builder()
                    .user(user)
                    .poseType(pose)
                    .encryptedVector(encrypted.cipherText())
                    .encryptionIv(encrypted.iv())
                    .encryptionNonce(encrypted.iv())
                    .keyVersion(encrypted.keyVersion())
                    .algorithm("ARCFACE_512D")
                    .version(1)
                    .isActive(true)
                    .build();
            savedTemplates.add(biometricTemplateRepository.save(newTemplate));
        }

        session.setIsUsed(true);
        enrollmentSessionRepository.save(session);

        user.setBiometricStatus(BiometricStatus.ENROLLED);
        user.setStatus(EmployeeStatus.ACTIVE);
        userRepository.save(user);

        OffsetDateTime nowVietnam = OffsetDateTime.now(TimeConstants.VIETNAM_ZONE);
        List<Float> frontalVector = vectorMap.get(PoseType.FRONTAL);
        List<GalleryUpdateEvent.TemplateItem> stompTemplates = vectorMap.entrySet().stream()
                .map(e -> new GalleryUpdateEvent.TemplateItem(e.getKey().name(), e.getValue()))
                .toList();

        stompEventBroadcaster.broadcastGalleryVectorAdded(
                user.getId(),
                user.getEmployeeCode(),
                user.getFullName(),
                frontalVector,
                stompTemplates,
                nowVietnam
        );

        List<String> poseNames = vectorMap.keySet().stream()
                .map(Enum::name)
                .toList();

        try {
            stompEventBroadcaster.broadcastEnrollmentSuccess(
                    request.otp(),
                    user.getId(),
                    user.getEmployeeCode(),
                    user.getFullName(),
                    savedTemplates.size(),
                    poseNames,
                    "Đăng ký khuôn mặt thành công! Tài khoản của bạn đã được kích hoạt.",
                    nowVietnam);
        } catch (Exception ex) {
            logger.warn("Không thể phát sóng sự kiện hoàn tất đăng ký qua STOMP cho userId={}: {}",
                    user.getId(), ex.getMessage());
        }

        Long primaryTemplateId = savedTemplates.stream()
                .filter(t -> t.getPoseType() == PoseType.FRONTAL)
                .findFirst()
                .map(BiometricTemplate::getId)
                .orElseGet(() -> savedTemplates.get(0).getId());

        logger.info("Đăng ký {} mẫu khuôn mặt thành công: userId={}, primaryTemplateId={}, employeeCode={}",
                savedTemplates.size(), user.getId(), primaryTemplateId, user.getEmployeeCode());

        return new EnrollmentResult(
                user.getId(),
                primaryTemplateId,
                EmployeeStatus.ACTIVE,
                nowVietnam,
                user.getEmployeeCode(),
                savedTemplates.size(),
                poseNames
        );
    }

    /**
     * Lấy toàn bộ danh mục vector ArcFace 512D đã giải mã của các nhân viên đang ACTIVE.
     */
    @Transactional(readOnly = true)
    public GalleryResponse getGallery() {
        List<BiometricTemplate> templates = biometricTemplateRepository.findByIsActiveTrue();
        List<GalleryItem> items = new ArrayList<>();
        int maxVersion = 1;

        for (BiometricTemplate template : templates) {
            User user = template.getUser();
            if (user == null || user.getStatus() != EmployeeStatus.ACTIVE) {
                continue;
            }

            if (template.getVersion() != null && template.getVersion() > maxVersion) {
                maxVersion = template.getVersion();
            }

            try {
                byte[] nonceOrIv = template.getEncryptionNonce() != null
                        ? template.getEncryptionNonce()
                        : template.getEncryptionIv();
                PoseType poseType = template.getPoseType() != null ? template.getPoseType() : PoseType.FRONTAL;
                short keyVersion = template.getKeyVersion() != null
                        ? template.getKeyVersion()
                        : BiometricCryptoService.CURRENT_KEY_VERSION;

                float[] decrypted = biometricCryptoService.decryptVector(
                        template.getEncryptedVector(),
                        nonceOrIv,
                        user.getId(),
                        poseType,
                        keyVersion);

                List<Float> vectorList = new ArrayList<>(decrypted.length);
                for (float v : decrypted) {
                    vectorList.add(v);
                }

                OffsetDateTime updatedAt = template.getCreatedAt() != null
                        ? OffsetDateTime.ofInstant(template.getCreatedAt(), TimeConstants.VIETNAM_ZONE)
                        : OffsetDateTime.now(TimeConstants.VIETNAM_ZONE);

                items.add(new GalleryItem(
                        user.getId(),
                        user.getEmployeeCode(),
                        user.getFullName(),
                        user.getDepartment(),
                        poseType.name(),
                        vectorList,
                        updatedAt
                ));
            } catch (Exception ex) {
                logger.error("Không thể giải mã vector sinh trắc học cho nhân sự ID={}: {}",
                        user.getId(), ex.getMessage());
            }
        }

        return new GalleryResponse(maxVersion, items.size(), items);
    }

    private String computeOtpLookupHash(String otp) {
        if (biometricCryptoService == null || otp == null) {
            return null;
        }
        byte[] digest = biometricCryptoService.hmacSha256(
                pinPepperBytes, otp.getBytes(StandardCharsets.UTF_8));
        if (digest == null || digest.length == 0) {
            return null;
        }
        return HexFormat.of().formatHex(digest);
    }

    private void validateVectorDimensionAndNorm(List<Float> vector, String context) {
        if (vector == null || vector.size() != BiometricCryptoService.VECTOR_DIMENSION) {
            throw new ApiException(ApiErrorCode.INVALID_VECTOR_DIMENSION,
                    "Vector " + context + " phải có đúng " + BiometricCryptoService.VECTOR_DIMENSION + " chiều");
        }

        double sumOfSquares = 0.0;
        for (int i = 0; i < BiometricCryptoService.VECTOR_DIMENSION; i++) {
            Float val = vector.get(i);
            if (val == null || Float.isNaN(val) || Float.isInfinite(val)) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Giá trị vector " + context + " tại chiều " + i + " không hợp lệ");
            }
            sumOfSquares += (double) val * val;
        }

        double norm = Math.sqrt(sumOfSquares);
        if (Math.abs(norm - 1.0) > 1e-4) {
            throw new ApiException(ApiErrorCode.INVALID_VECTOR_DIMENSION,
                    "Vector " + context + " chưa được chuẩn hóa L2 = 1.0 ± 1e-4 (norm=" + norm + ")");
        }
    }

    private void validateKiosk(String kioskId) {
        if (kioskId != null && !kioskId.isBlank()) {
            Optional<Kiosk> kioskOpt = kioskRepository.findById(kioskId);
            if (kioskOpt.isPresent() && Boolean.FALSE.equals(kioskOpt.get().getIsActive())) {
                throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED, "Trạm Kiosk đã bị vô hiệu hóa: " + kioskId);
            }
        }
    }

    private void checkOtpAttemptLockout(String kioskId) {
        OtpFailedAttemptRecord record = otpFailedAttempts.get(kioskId);
        if (record != null && record.isLocked(Instant.now())) {
            long remainingMinutes = Math.max(1, Duration.between(Instant.now(), record.lockedUntil()).toMinutes() + 1);
            logger.warn("Từ chối verify-otp: Kiosk {} đang bị khóa chống brute-force (còn ~{} phút)",
                    kioskId, remainingMinutes);
            throw new ApiException(ApiErrorCode.OTP_LOCKED,
                    "Xác thực OTP tạm khóa do thử sai quá nhiều lần. Vui lòng thử lại sau " + remainingMinutes + " phút.");
        }
    }

    private void recordOtpFailure(String kioskId) {
        Instant now = Instant.now();
        OtpFailedAttemptRecord record = otpFailedAttempts.compute(kioskId, (k, prev) -> {
            if (prev == null || prev.isExpired(now)) {
                return new OtpFailedAttemptRecord(1, now, null);
            }
            return new OtpFailedAttemptRecord(prev.count() + 1, now, prev.lockedUntil());
        });

        if (record.count() >= MAX_OTP_FAILED_ATTEMPTS
                && (record.lockedUntil() == null || !record.lockedUntil().isAfter(now))) {
            OtpFailedAttemptRecord locked = new OtpFailedAttemptRecord(
                    record.count(), record.lastFailedAt(), now.plus(OTP_LOCKOUT_MINUTES, ChronoUnit.MINUTES));
            otpFailedAttempts.put(kioskId, locked);
            logger.warn("Khóa verify-otp 15 phút cho Kiosk {} do thử sai quá {} lần",
                    kioskId, MAX_OTP_FAILED_ATTEMPTS);
            throw new ApiException(ApiErrorCode.OTP_LOCKED,
                    "Xác thực OTP tạm khóa do thử sai quá nhiều lần. Vui lòng thử lại sau " + OTP_LOCKOUT_MINUTES + " phút.");
        }
    }

    private record VerifiedSession(Long sessionId, Long userId, Instant verifiedAt, String kioskId) {}

    private record OtpFailedAttemptRecord(int count, Instant lastFailedAt, Instant lockedUntil) {
        boolean isExpired(Instant now) {
            return Duration.between(lastFailedAt, now).toMinutes() >= OTP_LOCKOUT_MINUTES;
        }

        boolean isLocked(Instant now) {
            return lockedUntil != null && lockedUntil.isAfter(now);
        }
    }
}

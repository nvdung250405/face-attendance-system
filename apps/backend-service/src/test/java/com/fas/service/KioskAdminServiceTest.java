package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.kiosk.KioskProvisionResponse;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.request.UpdateKioskRequest;
import com.fas.api.dto.response.GalleryItem;
import com.fas.api.dto.response.GalleryResponse;
import com.fas.api.dto.response.KioskHealthResponse;
import com.fas.api.dto.response.KioskItemResponse;
import com.fas.api.dto.response.RegisterKioskResponse;
import com.fas.api.dto.response.RotateKioskTokenResponse;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.KioskStatus;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.websocket.StompSessionRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Bộ kiểm thử đơn vị cho KioskAdminService (TASK-BE-031, BLD-BE-026, SOL-BE-020, FR-BE-017).
 */
@ExtendWith(MockitoExtension.class)
class KioskAdminServiceTest {

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private StompSessionRegistry stompSessionRegistry;

    @Mock
    private StompEventBroadcaster stompEventBroadcaster;

    private Clock fixedClock;
    private KioskAdminService kioskAdminService;
    private KioskAdminService fullKioskAdminService;

    private static final Instant NOW = Instant.parse("2026-10-10T14:00:00Z");
    private static final ZoneId ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @BeforeEach
    void setUp() {
        fixedClock = Clock.fixed(NOW, ZONE);
        kioskAdminService = new KioskAdminService(
                kioskRepository,
                passwordEncoder,
                fixedClock
        );
        fullKioskAdminService = new KioskAdminService(
                kioskRepository,
                siteRepository,
                biometricTemplateRepository,
                userRepository,
                passwordEncoder,
                fixedClock,
                new BusinessCodeGenerator(null, kioskRepository, null, fixedClock),
                stompSessionRegistry,
                stompEventBroadcaster
        );
    }

    @Nested
    @DisplayName("1. Đăng ký trạm Kiosk mới (registerKiosk)")
    class RegisterKioskTests {

        @Test
        @DisplayName("Đăng ký trạm thành công: sinh Secret Token, băm BCrypt, trạng thái isActive = true")
        void registerKiosk_Success() {
            RegisterKioskRequest request = new RegisterKioskRequest("KIOSK-HN-01", "Cửa chính Tòa nhà A");

            when(kioskRepository.existsById("KIOSK-HN-01")).thenReturn(false);
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$hashedSecretToken");
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            RegisterKioskResponse response = kioskAdminService.registerKiosk(request);

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo("KIOSK-HN-01");
            assertThat(response.locationName()).isEqualTo("Cửa chính Tòa nhà A");
            assertThat(response.secretToken()).isNotBlank().hasSize(36);
            assertThat(response.createdAt()).isEqualTo(NOW);

            ArgumentCaptor<Kiosk> captor = ArgumentCaptor.forClass(Kiosk.class);
            verify(kioskRepository).save(captor.capture());
            Kiosk saved = captor.getValue();
            assertThat(saved.getId()).isEqualTo("KIOSK-HN-01");
            assertThat(saved.getSecretTokenHash()).isEqualTo("$2a$12$hashedSecretToken");
            assertThat(saved.getIsActive()).isTrue();
            assertThat(saved.getLastPingAt()).isNull();
        }

        @Test
        @DisplayName("Đăng ký trạm thất bại khi mã trạm đã tồn tại -> 409 Conflict")
        void registerKiosk_AlreadyExists_ThrowsException() {
            RegisterKioskRequest request = new RegisterKioskRequest("KIOSK-HN-01", "Cửa chính Tòa nhà A");
            when(kioskRepository.existsById("KIOSK-HN-01")).thenReturn(true);

            assertThatThrownBy(() -> kioskAdminService.registerKiosk(request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.KIOSK_ALREADY_EXISTS);
                    });

            verify(kioskRepository, never()).save(any());
        }

        @Test
        @DisplayName("Đăng ký trạm thất bại khi request null hoặc thiếu thông tin -> 400 Bad Request")
        void registerKiosk_InvalidRequest_ThrowsException() {
            assertThatThrownBy(() -> kioskAdminService.registerKiosk(null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });

            RegisterKioskRequest blankRequest = new RegisterKioskRequest("", "");
            assertThatThrownBy(() -> kioskAdminService.registerKiosk(blankRequest))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });
        }

        @Test
        @DisplayName("Đăng ký trạm khi id null/trống: tự động sinh mã trạm KSK-xxxx")
        void registerKiosk_BlankId_AutoGeneratesId() {
            RegisterKioskRequest request = new RegisterKioskRequest(null, "Cửa chính Tòa nhà A");

            when(kioskRepository.findTopByIdStartingWithOrderByIdDesc("KSK-CCTN-")).thenReturn(Optional.empty());
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$hashedSecretToken");
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            RegisterKioskResponse response = kioskAdminService.registerKiosk(request);

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo("KSK-CCTN-01");
            assertThat(response.locationName()).isEqualTo("Cửa chính Tòa nhà A");
            assertThat(response.secretToken()).isNotBlank();
        }
    }

    @Nested
    @DisplayName("2. Đổi khóa bí mật Secret Token (rotateSecretToken)")
    class RotateSecretTokenTests {

        private Kiosk existingKiosk;

        @BeforeEach
        void initKiosk() {
            existingKiosk = Kiosk.builder()
                    .id("KIOSK-HCM-01")
                    .locationName("Sảnh 1")
                    .secretTokenHash("$2a$12$oldHashedToken")
                    .isActive(true)
                    .createdAt(NOW.minusSeconds(86400))
                    .build();
        }

        @Test
        @DisplayName("Đổi token thành công: sinh mã mới, băm BCrypt, token cũ bị thay thế")
        void rotateSecretToken_Success() {
            when(kioskRepository.findById("KIOSK-HCM-01")).thenReturn(Optional.of(existingKiosk));
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$newHashedToken");
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            RotateKioskTokenResponse response = kioskAdminService.rotateSecretToken("KIOSK-HCM-01");

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo("KIOSK-HCM-01");
            assertThat(response.newSecretToken()).isNotBlank().hasSize(36);
            assertThat(response.rotatedAt()).isEqualTo(NOW);

            assertThat(existingKiosk.getSecretTokenHash()).isEqualTo("$2a$12$newHashedToken");
            verify(kioskRepository).save(existingKiosk);
        }

        @Test
        @DisplayName("Đổi token thất bại khi không tìm thấy trạm -> 404 Not Found")
        void rotateSecretToken_NotFound_ThrowsException() {
            when(kioskRepository.findById("KIOSK-UNKNOWN")).thenReturn(Optional.empty());

            assertThatThrownBy(() -> kioskAdminService.rotateSecretToken("KIOSK-UNKNOWN"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.KIOSK_NOT_FOUND);
                    });
        }
    }

    @Nested
    @DisplayName("3. Cập nhật và vô hiệu hóa trạm (updateKiosk)")
    class UpdateKioskTests {

        private Kiosk existingKiosk;

        @BeforeEach
        void initKiosk() {
            existingKiosk = Kiosk.builder()
                    .id("KIOSK-DN-01")
                    .locationName("Khu công nghệ cao")
                    .secretTokenHash("hash")
                    .isActive(true)
                    .createdAt(NOW)
                    .build();
        }

        @Test
        @DisplayName("Cập nhật vị trí và vô hiệu hóa trạm thành công")
        void updateKiosk_Deactivate_Success() {
            when(kioskRepository.findById("KIOSK-DN-01")).thenReturn(Optional.of(existingKiosk));
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            UpdateKioskRequest request = new UpdateKioskRequest("Khu văn phòng 2", false);

            KioskItemResponse response = kioskAdminService.updateKiosk("KIOSK-DN-01", request);

            assertThat(response.locationName()).isEqualTo("Khu văn phòng 2");
            assertThat(response.isActive()).isFalse();
            assertThat(existingKiosk.getIsActive()).isFalse();
        }

        @Test
        @DisplayName("Cập nhật thất bại khi không tìm thấy trạm -> 404 Not Found")
        void updateKiosk_NotFound_ThrowsException() {
            when(kioskRepository.findById("UNKNOWN")).thenReturn(Optional.empty());

            UpdateKioskRequest request = new UpdateKioskRequest("Vị trí mới", true);

            assertThatThrownBy(() -> kioskAdminService.updateKiosk("UNKNOWN", request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.KIOSK_NOT_FOUND);
                    });
        }
    }

    @Nested
    @DisplayName("4. Kiểm tra sức khỏe và kết nối (getKioskHealth)")
    class GetKioskHealthTests {

        @Test
        @DisplayName("Trạm trực tuyến bình thường khi ping cách 2 phút (<= 5 phút)")
        void getKioskHealth_Online_Healthy() {
            Kiosk onlineKiosk = Kiosk.builder()
                    .id("KIOSK-ONLINE")
                    .locationName("Sảnh A")
                    .isActive(true)
                    .lastPingAt(NOW.minus(Duration.ofMinutes(2)))
                    .build();

            when(kioskRepository.findById("KIOSK-ONLINE")).thenReturn(Optional.of(onlineKiosk));

            KioskHealthResponse health = kioskAdminService.getKioskHealth("KIOSK-ONLINE");

            assertThat(health.isHealthy()).isTrue();
            assertThat(health.warningMessage()).isNull();
            assertThat(health.isActive()).isTrue();
        }

        @Test
        @DisplayName("Cảnh báo khi trạm mất kết nối quá 5 phút (ping cách 10 phút)")
        void getKioskHealth_Offline_Warning() {
            Kiosk offlineKiosk = Kiosk.builder()
                    .id("KIOSK-OFFLINE")
                    .locationName("Kho B")
                    .isActive(true)
                    .lastPingAt(NOW.minus(Duration.ofMinutes(10)))
                    .build();

            when(kioskRepository.findById("KIOSK-OFFLINE")).thenReturn(Optional.of(offlineKiosk));

            KioskHealthResponse health = kioskAdminService.getKioskHealth("KIOSK-OFFLINE");

            assertThat(health.isHealthy()).isFalse();
            assertThat(health.warningMessage()).contains("mất kết nối quá 5 phút");
        }

        @Test
        @DisplayName("Cảnh báo khi trạm chưa từng gửi tín hiệu ping")
        void getKioskHealth_NeverPinged_Warning() {
            Kiosk neverPinged = Kiosk.builder()
                    .id("KIOSK-NEW")
                    .locationName("Phòng lab")
                    .isActive(true)
                    .lastPingAt(null)
                    .build();

            when(kioskRepository.findById("KIOSK-NEW")).thenReturn(Optional.of(neverPinged));

            KioskHealthResponse health = kioskAdminService.getKioskHealth("KIOSK-NEW");

            assertThat(health.isHealthy()).isFalse();
            assertThat(health.warningMessage()).contains("chưa từng gửi tín hiệu");
        }

        @Test
        @DisplayName("Cảnh báo khi trạm đang bị vô hiệu hóa")
        void getKioskHealth_Disabled_Warning() {
            Kiosk disabled = Kiosk.builder()
                    .id("KIOSK-DISABLED")
                    .locationName("Cổng phụ")
                    .isActive(false)
                    .lastPingAt(NOW)
                    .build();

            when(kioskRepository.findById("KIOSK-DISABLED")).thenReturn(Optional.of(disabled));

            KioskHealthResponse health = kioskAdminService.getKioskHealth("KIOSK-DISABLED");

            assertThat(health.isHealthy()).isFalse();
            assertThat(health.warningMessage()).contains("vô hiệu hóa");
        }
    }

    @Nested
    @DisplayName("5. Ghi nhận mốc ping (recordPing)")
    class RecordPingTests {

        @Test
        @DisplayName("Ghi nhận ping thành công cho trạm đang kích hoạt")
        void recordPing_ActiveKiosk_UpdatesLastPing() {
            Kiosk kiosk = Kiosk.builder()
                    .id("KIOSK-ACTIVE")
                    .isActive(true)
                    .lastPingAt(NOW.minusSeconds(600))
                    .build();

            when(kioskRepository.findById("KIOSK-ACTIVE")).thenReturn(Optional.of(kiosk));

            kioskAdminService.recordPing("KIOSK-ACTIVE");

            assertThat(kiosk.getLastPingAt()).isEqualTo(NOW);
            verify(kioskRepository).save(kiosk);
        }

        @Test
        @DisplayName("Không cập nhật ping cho trạm đang bị vô hiệu hóa")
        void recordPing_InactiveKiosk_DoesNotUpdate() {
            Kiosk kiosk = Kiosk.builder()
                    .id("KIOSK-INACTIVE")
                    .isActive(false)
                    .lastPingAt(NOW.minusSeconds(600))
                    .build();

            when(kioskRepository.findById("KIOSK-INACTIVE")).thenReturn(Optional.of(kiosk));

            kioskAdminService.recordPing("KIOSK-INACTIVE");

            assertThat(kiosk.getLastPingAt()).isEqualTo(NOW.minusSeconds(600));
            verify(kioskRepository, never()).save(any());
        }

        @Test
        @DisplayName("Bỏ qua ping khi kioskId rỗng hoặc null")
        void recordPing_BlankId_ReturnsEarly() {
            kioskAdminService.recordPing(null);
            kioskAdminService.recordPing("  ");
            verify(kioskRepository, never()).findById(anyString());
        }
    }

    @Nested
    @DisplayName("6. Provisioning, danh sách, STOMP và làm giàu gallery")
    class ProvisionListAndGalleryTests {

        @Test
        @DisplayName("registerKioskProvision hỗ trợ siteId, fallback SITE-HQ, kiểm tra TTL và chuẩn hóa ID")
        void registerKioskProvision_SiteAndTtlValidation() {
            Site site2 = Site.builder().id(2L).siteCode("SITE-HCM").build();
            when(kioskRepository.existsById("KIOSK-TRIM")).thenReturn(false);
            when(siteRepository.findById(2L)).thenReturn(Optional.of(site2));
            when(passwordEncoder.encode(anyString())).thenReturn("hashed");
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            RegisterKioskRequest req = new RegisterKioskRequest("  kiosk-trim  ", 2L, "  Sảnh HCM  ", null);
            KioskProvisionResponse provision = fullKioskAdminService.registerKioskProvision(req);

            assertThat(provision.kiosk().id()).isEqualTo("KIOSK-TRIM");
            assertThat(provision.kiosk().siteId()).isEqualTo(2L);
            assertThat(provision.kiosk().locationName()).isEqualTo("Sảnh HCM");
            assertThat(provision.kiosk().offlineCacheTtlHours()).isEqualTo(24);
            assertThat(provision.kioskSecret()).hasSize(36);

            // Default SITE-HQ when siteId is null
            Site hq = Site.builder().id(1L).siteCode("SITE-HQ").build();
            when(kioskRepository.existsById("KIOSK-HQ")).thenReturn(false);
            when(siteRepository.findBySiteCode("SITE-HQ")).thenReturn(Optional.of(hq));
            KioskProvisionResponse hqProvision = fullKioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest("KIOSK-HQ", null, "Cổng chính", 48));
            assertThat(hqProvision.kiosk().siteId()).isEqualTo(1L);
            assertThat(hqProvision.kiosk().offlineCacheTtlHours()).isEqualTo(48);

            // Site not found -> 404
            when(kioskRepository.existsById("KIOSK-BAD-SITE")).thenReturn(false);
            when(siteRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> fullKioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest("KIOSK-BAD-SITE", 999L, "Loc", 12)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            // Invalid TTL < 1 or > 168 -> 400
            when(kioskRepository.existsById("KIOSK-BAD-TTL")).thenReturn(false);
            assertThatThrownBy(() -> fullKioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest("KIOSK-BAD-TTL", null, "Loc", 0)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
            assertThatThrownBy(() -> fullKioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest("KIOSK-BAD-TTL", null, "Loc", 169)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("listKiosks (filter/paged/all) và getKioskById hoạt động đúng")
        void listAndGetKiosks_FiltersAndLookup() {
            Site site1 = Site.builder().id(1L).build();
            Site site2 = Site.builder().id(2L).build();
            Kiosk online = Kiosk.builder().id("K1").site(site1).locationName("L1")
                    .isActive(true).lastPingAt(NOW.minusSeconds(60)).createdAt(NOW).build();
            Kiosk offline = Kiosk.builder().id("K2").site(site1).locationName("L2")
                    .isActive(true).lastPingAt(NOW.minus(Duration.ofMinutes(15))).createdAt(NOW).build();
            Kiosk inactive = Kiosk.builder().id("K3").site(site2).locationName("L3")
                    .isActive(false).createdAt(NOW).build();

            when(kioskRepository.findAll()).thenReturn(List.of(online, offline, inactive));
            when(kioskRepository.findAll(any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(online, offline), PageRequest.of(0, 2), 3));
            when(kioskRepository.findById("K1")).thenReturn(Optional.of(online));

            List<KioskItemResponse> filtered = fullKioskAdminService.listKiosks(1L, KioskStatus.ACTIVE_ONLINE);
            assertThat(filtered).extracting(KioskItemResponse::id).containsExactly("K1");

            List<KioskItemResponse> unfiltered = fullKioskAdminService.listKiosks(null, null);
            assertThat(unfiltered).hasSize(3);

            assertThat(fullKioskAdminService.listAllKiosks()).hasSize(3);

            PageResponse<KioskItemResponse> paged = fullKioskAdminService.listKiosks(PageRequest.of(0, 2));
            assertThat(paged.content()).hasSize(2);
            assertThat(paged.totalElements()).isEqualTo(3);

            KioskItemResponse byId = fullKioskAdminService.getKioskById(" k1 ");
            assertThat(byId.id()).isEqualTo("K1");
            assertThat(byId.status()).isEqualTo(KioskStatus.ACTIVE_ONLINE);

            assertThatThrownBy(() -> fullKioskAdminService.getKioskById(" "))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("rotateSecretProvision và updateKiosk ngắt STOMP session và broadcast trạng thái INACTIVE")
        void rotateAndDeactivate_StompNotificationsAndValidation() {
            Site site1 = Site.builder().id(1L).build();
            Site site2 = Site.builder().id(2L).build();
            Kiosk kiosk = Kiosk.builder()
                    .id("K-STOMP")
                    .site(site1)
                    .locationName("Sảnh")
                    .secretTokenHash("old")
                    .isActive(true)
                    .lastPingAt(NOW.minusSeconds(30))
                    .createdAt(NOW)
                    .build();

            when(kioskRepository.findById("K-STOMP")).thenReturn(Optional.of(kiosk));
            when(passwordEncoder.encode(anyString())).thenReturn("new-hash");
            when(kioskRepository.save(any(Kiosk.class))).thenAnswer(i -> i.getArgument(0));

            KioskProvisionResponse rotated = fullKioskAdminService.rotateSecretProvision("K-STOMP");
            assertThat(rotated.kioskSecret()).hasSize(36);
            verify(stompSessionRegistry).disconnectKioskSessions(
                    eq("K-STOMP"), eq(StompErrorPayload.CODE_KIOSK_SECRET_ROTATED), anyString());

            // Update site, TTL, and deactivate -> disconnects STOMP and broadcasts INACTIVE
            when(siteRepository.findById(2L)).thenReturn(Optional.of(site2));
            UpdateKioskRequest deactivateReq = new UpdateKioskRequest(2L, "Sảnh mới", false, 72);
            KioskItemResponse updated = fullKioskAdminService.updateKiosk("K-STOMP", deactivateReq);

            assertThat(updated.siteId()).isEqualTo(2L);
            assertThat(updated.offlineCacheTtlHours()).isEqualTo(72);
            assertThat(updated.isActive()).isFalse();
            verify(stompSessionRegistry).disconnectKioskSessions(
                    eq("K-STOMP"), eq(StompErrorPayload.CODE_KIOSK_DEACTIVATED), anyString());
            verify(stompEventBroadcaster).broadcastKioskStatus(
                    eq("K-STOMP"), eq(2L), eq(KioskStatus.INACTIVE), any(OffsetDateTime.class), isNull());

            // Broadcast exception does not fail updateKiosk, and null request keeps state
            kiosk.setIsActive(true);
            kiosk.setLastPingAt(null);
            doThrow(new RuntimeException("broker down")).when(stompEventBroadcaster)
                    .broadcastKioskStatus(anyString(), any(), any(), any(), any());
            KioskItemResponse stillSaved = fullKioskAdminService.updateKiosk(
                    "K-STOMP", new UpdateKioskRequest(null, false));
            assertThat(stillSaved.isActive()).isFalse();

            // Invalid TTL and missing site in updateKiosk
            assertThatThrownBy(() -> fullKioskAdminService.updateKiosk(
                    "K-STOMP", new UpdateKioskRequest(null, null, null, 200)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            when(siteRepository.findById(888L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> fullKioskAdminService.updateKiosk(
                    "K-STOMP", new UpdateKioskRequest(888L, null, null, null)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            KioskItemResponse noOp = fullKioskAdminService.updateKiosk("K-STOMP", null);
            assertThat(noOp.id()).isEqualTo("K-STOMP");
        }

        @Test
        @DisplayName("enrichGalleryForKiosk lọc theo site chính, allowedSites và xử lý lỗi watermark")
        void enrichGalleryForKiosk_SiteFilteringAndWatermarkFallback() {
            Site site1 = Site.builder().id(1L).build();
            Site site2 = Site.builder().id(2L).build();
            Kiosk kiosk = Kiosk.builder().id("K-GAL").site(site1).offlineCacheTtlHours(36).build();

            User primaryMatch = User.builder().id(10L).site(site1).build();
            User allowedMatch = User.builder().id(11L).site(site2).allowedSites(Set.of(site1)).build();
            User otherSite = User.builder().id(12L).site(site2).allowedSites(Set.of()).build();

            GalleryItem i1 = new GalleryItem(10L, "E10", "User 10", "IT", "FRONTAL", List.of(0.1f), null);
            GalleryItem i2 = new GalleryItem(11L, "E11", "User 11", "HR", "LEFT_TILT", List.of(0.2f), null);
            GalleryItem i3 = new GalleryItem(12L, "E12", "User 12", "FIN", "FRONTAL", List.of(0.3f), null);
            GalleryItem i4 = new GalleryItem(13L, "E13", "Missing", "OPS", "FRONTAL", List.of(0.4f), null);
            GalleryResponse base = new GalleryResponse(7, 4, List.of(i1, i2, i3, i4));

            when(biometricTemplateRepository.nextSyncWatermark()).thenReturn(99L);
            when(userRepository.findAllById(Set.of(10L, 11L, 12L, 13L)))
                    .thenReturn(List.of(primaryMatch, allowedMatch, otherSite));

            GalleryResponse enriched = fullKioskAdminService.enrichGalleryForKiosk(kiosk, base);
            assertThat(enriched.siteId()).isEqualTo(1L);
            assertThat(enriched.watermark()).isEqualTo(99L);
            assertThat(enriched.offlineCacheTtlHours()).isEqualTo(36);
            assertThat(enriched.galleryVersion()).isEqualTo(7);
            assertThat(enriched.totalCount()).isEqualTo(3);
            assertThat(enriched.items()).extracting(GalleryItem::employeeId).containsExactly(10L, 11L, 13L);
            assertThat(enriched.templates()).hasSize(3);

            // Watermark exception and null kiosk/base fallbacks
            when(biometricTemplateRepository.nextSyncWatermark()).thenThrow(new RuntimeException("seq missing"));
            GalleryResponse fallback = fullKioskAdminService.enrichGalleryForKiosk(null, null);
            assertThat(fallback.siteId()).isNull();
            assertThat(fallback.watermark()).isEqualTo(1L);
            assertThat(fallback.offlineCacheTtlHours()).isEqualTo(24);
            assertThat(fallback.galleryVersion()).isEqualTo(1);
            assertThat(fallback.items()).isEmpty();
        }
    }
}

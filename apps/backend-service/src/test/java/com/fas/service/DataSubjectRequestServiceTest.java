package com.fas.service;

import com.fas.api.dto.request.CreateDataSubjectRequest;
import com.fas.api.dto.request.UpdateDataSubjectRequest;
import com.fas.api.dto.response.DataSubjectRequestResponse;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.DataSubjectRequestRepository;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử đơn vị cho DataSubjectRequestService & DsrSlaScheduler
 * (SOL-BE-025, FR-BE-022, BLD-BE-032, TASK-BE-037, ADR-0003, ADR-0007).
 */
@ExtendWith(MockitoExtension.class)
class DataSubjectRequestServiceTest {

    @Mock
    private DataSubjectRequestRepository dataSubjectRequestRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private NotificationService notificationService;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    @Mock
    private StompEventBroadcaster stompEventBroadcaster;

    @Mock
    private ConsentWithdrawalRepository consentWithdrawalRepository;

    @Mock
    private HolidayRepository holidayRepository;

    private final Instant fixedInstant = Instant.parse("2026-10-10T10:00:00Z");
    private final Clock fixedClock = Clock.fixed(fixedInstant, ZoneId.of("UTC"));

    private DataSubjectRequestService requestService;
    private DsrSlaScheduler dsrSlaScheduler;
    private User employee;
    private User dpoUser;
    private User adminUser;

    @BeforeEach
    void setUp() {
        requestService = new DataSubjectRequestService(
                dataSubjectRequestRepository,
                userRepository,
                notificationService,
                auditLogRepository,
                biometricTemplateRepository,
                stompEventBroadcaster,
                consentWithdrawalRepository,
                holidayRepository,
                fixedClock
        );

        dsrSlaScheduler = new DsrSlaScheduler(
                dataSubjectRequestRepository,
                userRepository,
                notificationService,
                fixedClock
        );

        employee = User.builder()
                .id(100L)
                .employeeCode("EMP001")
                .fullName("Nguyen Van A")
                .email("nva@fas.com")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .biometricStatus(BiometricStatus.ENROLLED)
                .build();

        dpoUser = User.builder()
                .id(20L)
                .employeeCode("DPO001")
                .fullName("Can Bo DPO")
                .email("dpo@fas.com")
                .role(Role.DPO)
                .status(EmployeeStatus.ACTIVE)
                .build();

        adminUser = User.builder()
                .id(10L)
                .employeeCode("ADM001")
                .fullName("Quan Tri Vien")
                .email("admin@fas.com")
                .role(Role.ADMIN)
                .status(EmployeeStatus.ACTIVE)
                .build();
    }

    @Nested
    @DisplayName("Tạo yêu cầu dữ liệu cá nhân (createRequest)")
    class CreateRequestTests {

        @Test
        @DisplayName("Tạo yêu cầu thành công với trạng thái RECEIVED và dueAt = createdAt + 72h")
        void createRequest_success() {
            CreateDataSubjectRequest request = new CreateDataSubjectRequest(
                    DataSubjectRequestType.ACCESS,
                    "Xin trích xuất toàn bộ dữ liệu chấm công quý 3/2026"
            );

            when(userRepository.findById(100L)).thenReturn(Optional.of(employee));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> {
                DataSubjectRequest entity = inv.getArgument(0);
                entity.setId(10L);
                return entity;
            });

            DataSubjectRequestResponse response = requestService.createRequest(100L, request);

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo(10L);
            assertThat(response.userId()).isEqualTo(100L);
            assertThat(response.requestType()).isEqualTo(DataSubjectRequestType.ACCESS);
            assertThat(response.status()).isEqualTo(DataSubjectRequestStatus.RECEIVED);
            assertThat(response.detail()).isEqualTo("Xin trích xuất toàn bộ dữ liệu chấm công quý 3/2026");
            assertThat(response.description()).isEqualTo("Xin trích xuất toàn bộ dữ liệu chấm công quý 3/2026");
            // 2026-10-10T10:00:00Z is Saturday 17:00+07:00 -> skips Sat/Sun -> Mon+Tue+Wed = 72 working hours -> Thu 00:00+07:00
            assertThat(response.dueAt()).isEqualTo(Instant.parse("2026-10-14T17:00:00Z"));
            assertThat(response.isOverdue()).isFalse();
            assertThat(response.createdAt()).isEqualTo(fixedInstant);

            verify(dataSubjectRequestRepository).save(any(DataSubjectRequest.class));
        }

        @Test
        @DisplayName("Tính dueAt 72 giờ làm việc bỏ qua ngày nghỉ lễ (Holiday)")
        void createRequest_skipsHolidayWhenComputingWorkingHoursSla() {
            // Monday 2026-10-12 03:00Z = 10:00+07:00; Tuesday 2026-10-13 is a holiday -> due Friday 10:00+07:00 (03:00Z)
            Clock mondayClock = Clock.fixed(Instant.parse("2026-10-12T03:00:00Z"), ZoneId.of("UTC"));
            DataSubjectRequestService svc = new DataSubjectRequestService(
                    dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                    biometricTemplateRepository, stompEventBroadcaster, consentWithdrawalRepository,
                    holidayRepository, mondayClock);
            Holiday tuesdayHoliday = Holiday.builder()
                    .id(1L).holidayDate(LocalDate.of(2026, 10, 13)).isActive(true).build();
            when(userRepository.findById(100L)).thenReturn(Optional.of(employee));
            when(holidayRepository.findByHolidayDateBetweenAndIsActiveTrue(any(), any()))
                    .thenReturn(List.of(tuesdayHoliday));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> {
                DataSubjectRequest entity = inv.getArgument(0);
                entity.setId(12L);
                return entity;
            });

            DataSubjectRequestResponse res = svc.createRequest(
                    100L, new CreateDataSubjectRequest(DataSubjectRequestType.ACCESS, "Holiday SLA test"));

            assertThat(res.dueAt()).isEqualTo(Instant.parse("2026-10-16T03:00:00Z"));
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED nếu request hoặc requestType bị null")
        void createRequest_nullType_throwsException() {
            assertThatThrownBy(() -> requestService.createRequest(100L, null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            CreateDataSubjectRequest invalidReq = new CreateDataSubjectRequest(null, "Chi tiết");
            assertThatThrownBy(() -> requestService.createRequest(100L, invalidReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("Ném EMPLOYEE_NOT_FOUND khi nhân viên không tồn tại và cắt gọn detail > 1000 ký tự")
        void createRequest_unknownUserAndLongDetail() {
            when(userRepository.findById(404L)).thenReturn(Optional.empty());
            CreateDataSubjectRequest req = new CreateDataSubjectRequest(DataSubjectRequestType.CORRECTION, "Fix");
            assertThatThrownBy(() -> requestService.createRequest(404L, req))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            String longDetail = "A".repeat(1200);
            when(userRepository.findById(100L)).thenReturn(Optional.of(employee));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> {
                DataSubjectRequest entity = inv.getArgument(0);
                entity.setId(11L);
                return entity;
            });

            DataSubjectRequestResponse res = requestService.createRequest(
                    100L, new CreateDataSubjectRequest(DataSubjectRequestType.ACCESS, "  " + longDetail + "  "));
            assertThat(res.detail()).hasSize(1000);
            assertThat(res.description()).hasSize(1200);
        }
    }

    @Nested
    @DisplayName("Cập nhật trạng thái xử lý bởi DPO (updateRequestStatus)")
    class UpdateRequestStatusTests {

        @Test
        @DisplayName("Cập nhật trạng thái thành FULFILLED, sinh thông báo cho nhân viên & ghi audit")
        void updateRequestStatus_success() {
            DataSubjectRequest existing = DataSubjectRequest.builder()
                    .id(10L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.IN_PROGRESS)
                    .createdAt(fixedInstant)
                    .build();

            UpdateDataSubjectRequest updateReq = new UpdateDataSubjectRequest(
                    DataSubjectRequestStatus.FULFILLED,
                    "Đã trích xuất và gửi dữ liệu vào hòm thư cá nhân"
            );

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(10L)).thenReturn(Optional.of(existing));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> inv.getArgument(0));

            DataSubjectRequestResponse response = requestService.updateRequestStatus(10L, 20L, updateReq);

            assertThat(response.status()).isEqualTo(DataSubjectRequestStatus.FULFILLED);
            assertThat(response.handledBy()).isEqualTo(20L);
            assertThat(response.handledById()).isEqualTo(20L);
            assertThat(response.response()).isEqualTo("Đã trích xuất và gửi dữ liệu vào hòm thư cá nhân");
            assertThat(response.reviewNote()).isEqualTo("Đã trích xuất và gửi dữ liệu vào hòm thư cá nhân");
            assertThat(response.respondedAt()).isEqualTo(fixedInstant);

            verify(notificationService).createNotification(
                    eq(100L),
                    eq(NotificationEventType.DATA_REQUEST_UPDATED),
                    anyString(),
                    anyString(),
                    eq("DATA_SUBJECT_REQUEST"),
                    eq("10")
            );

            verify(auditLogRepository).save(argThat(log ->
                    "UPDATE_DATA_SUBJECT_REQUEST".equals(log.getAction())
                            && "DATA_SUBJECT_REQUEST".equals(log.getEntityType())
                            && dpoUser.equals(log.getActor())
            ));
        }

        @Test
        @DisplayName("ERASURE -> FULFILLED: xóa cứng tức thì template, đặt WITHDRAWN, phát DELETE_VECTOR và ghi audit")
        void updateRequestStatus_ErasureFulfilled_DeletesTemplatesAndBroadcasts() {
            DataSubjectRequest erasure = DataSubjectRequest.builder()
                    .id(55L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ERASURE)
                    .status(DataSubjectRequestStatus.IN_PROGRESS)
                    .createdAt(fixedInstant)
                    .build();

            UpdateDataSubjectRequest updateReq = new UpdateDataSubjectRequest(
                    DataSubjectRequestStatus.FULFILLED,
                    "Đã xóa toàn bộ dữ liệu sinh trắc học"
            );

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(55L)).thenReturn(Optional.of(erasure));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> inv.getArgument(0));
            ConsentWithdrawal openWithdrawal = ConsentWithdrawal.builder()
                    .id(88L).user(employee).withdrawnAt(fixedInstant.minusSeconds(3600))
                    .biometricDisposalDueAt(fixedInstant.plus(7, ChronoUnit.DAYS)).processedAt(null).build();
            when(consentWithdrawalRepository.findByUserIdAndProcessedAtIsNull(100L))
                    .thenReturn(List.of(openWithdrawal));

            DataSubjectRequestResponse response = requestService.updateRequestStatus(55L, 20L, updateReq);

            assertThat(response.status()).isEqualTo(DataSubjectRequestStatus.FULFILLED);
            assertThat(employee.getBiometricStatus()).isEqualTo(BiometricStatus.WITHDRAWN);
            assertThat(openWithdrawal.getProcessedAt()).isEqualTo(fixedInstant);
            verify(consentWithdrawalRepository).saveAll(List.of(openWithdrawal));
            verify(biometricTemplateRepository).deleteByUserId(100L);
            verify(userRepository).save(employee);
            verify(stompEventBroadcaster).broadcastGalleryVectorDeleted(
                    eq(100L), eq("DSR_ERASURE"), any(OffsetDateTime.class));
            verify(auditLogRepository).save(argThat(log ->
                    "DELETE_BIOMETRIC_DATA".equals(log.getAction())
                            && "100".equals(log.getEntityId())));
        }

        @Test
        @DisplayName("ADMIN cố gắng xử lý DSR -> ném 403 SOD_VIOLATION (độc quyền DPO)")
        void updateRequestStatus_ByAdmin_ThrowsSodViolation() {
            DataSubjectRequest existing = DataSubjectRequest.builder()
                    .id(10L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(10L)).thenReturn(Optional.of(adminUser));
            when(dataSubjectRequestRepository.findById(10L)).thenReturn(Optional.of(existing));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    10L, 10L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Override")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.SOD_VIOLATION));

            verify(auditLogRepository).save(argThat(log -> "DSR_SOD_VIOLATION".equals(log.getAction())));
            verify(dataSubjectRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("DPO tự xử lý DSR của chính mình -> ném 403 SELF_APPROVAL_FORBIDDEN")
        void updateRequestStatus_SelfApproval_ThrowsForbidden() {
            DataSubjectRequest ownRequest = DataSubjectRequest.builder()
                    .id(15L)
                    .user(dpoUser)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(15L)).thenReturn(Optional.of(ownRequest));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    15L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Self")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));

            verify(auditLogRepository).save(argThat(log -> "DSR_SELF_APPROVAL_FORBIDDEN".equals(log.getAction())));
            verify(dataSubjectRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Ném lỗi khi DPO hoặc yêu cầu không tồn tại")
        void updateRequestStatus_notFound_throwsException() {
            UpdateDataSubjectRequest updateReq = new UpdateDataSubjectRequest(
                    DataSubjectRequestStatus.FULFILLED, "Xong");

            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> requestService.updateRequestStatus(10L, 999L, updateReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> requestService.updateRequestStatus(999L, 20L, updateReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Chặn chuyển trạng thái khi yêu cầu đã ở trạng thái kết thúc FULFILLED hoặc REJECTED")
        void updateRequestStatus_FromTerminalState_ThrowsValidationFailed() {
            DataSubjectRequest fulfilled = DataSubjectRequest.builder()
                    .id(11L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.FULFILLED)
                    .createdAt(fixedInstant)
                    .build();
            DataSubjectRequest rejected = DataSubjectRequest.builder()
                    .id(12L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.CORRECTION)
                    .status(DataSubjectRequestStatus.REJECTED)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(11L)).thenReturn(Optional.of(fulfilled));
            when(dataSubjectRequestRepository.findById(12L)).thenReturn(Optional.of(rejected));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    11L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.IN_PROGRESS, "Mở lại")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    12L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Duyệt lại")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(dataSubjectRequestRepository, never()).save(any());
            verify(notificationService, never()).createNotification(any(), any(), any(), any(), any(), any());
            verify(auditLogRepository, never()).save(any());
        }

        @Test
        @DisplayName("Chặn chuyển ngược từ IN_PROGRESS về RECEIVED")
        void updateRequestStatus_InProgressToReceived_ThrowsValidationFailed() {
            DataSubjectRequest inProgress = DataSubjectRequest.builder()
                    .id(13L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.IN_PROGRESS)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(13L)).thenReturn(Optional.of(inProgress));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    13L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.RECEIVED, "Quay lại")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(dataSubjectRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("REJECTED yêu cầu reviewNote không rỗng -> ném 400 VALIDATION_FAILED")
        void updateRequestStatus_RejectedWithoutReviewNote_ThrowsValidationFailed() {
            DataSubjectRequest pending = DataSubjectRequest.builder()
                    .id(58L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(58L)).thenReturn(Optional.of(pending));

            assertThatThrownBy(() -> requestService.updateRequestStatus(
                    58L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.REJECTED, "   ")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(dataSubjectRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối ERASURE (REJECTED) không xóa mẫu sinh trắc học; request null ném VALIDATION_FAILED")
        void updateRequestStatus_RejectedAndNullInputAndBroadcastFailure() {
            assertThatThrownBy(() -> requestService.updateRequestStatus(10L, 20L, null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            DataSubjectRequest erasure = DataSubjectRequest.builder()
                    .id(56L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ERASURE)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(dpoUser));
            when(dataSubjectRequestRepository.findById(56L)).thenReturn(Optional.of(erasure));
            when(dataSubjectRequestRepository.save(any(DataSubjectRequest.class))).thenAnswer(inv -> inv.getArgument(0));

            DataSubjectRequestResponse rejected = requestService.updateRequestStatus(
                    56L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.REJECTED, "Không đủ căn cứ"));

            assertThat(rejected.status()).isEqualTo(DataSubjectRequestStatus.REJECTED);
            verify(biometricTemplateRepository, never()).deleteByUserId(any());

            // Khi broadcast lỗi trong lúc ERASURE -> FULFILLED vẫn hoàn tất xóa dữ liệu
            DataSubjectRequest erasure2 = DataSubjectRequest.builder()
                    .id(57L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ERASURE)
                    .status(DataSubjectRequestStatus.IN_PROGRESS)
                    .createdAt(fixedInstant)
                    .build();
            when(dataSubjectRequestRepository.findById(57L)).thenReturn(Optional.of(erasure2));
            doThrow(new RuntimeException("WS down"))
                    .when(stompEventBroadcaster).broadcastGalleryVectorDeleted(any(), any(), any());

            DataSubjectRequestResponse fulfilled = requestService.updateRequestStatus(
                    57L, 20L, new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "OK"));
            assertThat(fulfilled.status()).isEqualTo(DataSubjectRequestStatus.FULFILLED);
            verify(biometricTemplateRepository).deleteByUserId(100L);
        }
    }

    @Nested
    @DisplayName("Giám sát SLA 72 giờ (DsrSlaScheduler)")
    class DsrSlaSchedulerTests {

        @Test
        @DisplayName("Gửi cảnh báo DSR_SLA_WARNING cho DPO khi có DSR sắp đến hạn SLA")
        @SuppressWarnings("unchecked")
        void checkApproachingSla_NotifiesActiveDpos() {
            DataSubjectRequest approaching = DataSubjectRequest.builder()
                    .id(77L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.ERASURE)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .dueAt(fixedInstant.plus(12, ChronoUnit.HOURS))
                    .build();

            when(dataSubjectRequestRepository.findPendingApproachingSla(fixedInstant.plus(24, ChronoUnit.HOURS)))
                    .thenReturn(List.of(approaching));
            when(userRepository.findAll(any(Specification.class))).thenReturn(List.of(dpoUser));

            dsrSlaScheduler.checkApproachingSla();

            verify(notificationService).createNotification(
                    eq(20L),
                    eq(NotificationEventType.DSR_SLA_WARNING),
                    anyString(),
                    anyString(),
                    eq("DATA_SUBJECT_REQUEST"),
                    eq("77"));
        }
    }

    @Nested
    @DisplayName("Tra cứu danh sách yêu cầu")
    class QueryRequestsTests {

        @Test
        @DisplayName("Tra cứu yêu cầu của nhân viên thành công")
        void getRequestsByUser_success() {
            when(userRepository.existsById(100L)).thenReturn(true);

            DataSubjectRequest req = DataSubjectRequest.builder()
                    .id(1L)
                    .user(employee)
                    .requestType(DataSubjectRequestType.CORRECTION)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .build();

            Pageable pageable = PageRequest.of(0, 10);
            when(dataSubjectRequestRepository.findByUserId(100L, pageable))
                    .thenReturn(new PageImpl<>(List.of(req), pageable, 1));

            Page<DataSubjectRequestResponse> result = requestService.getRequestsByUser(100L, pageable);

            assertThat(result.getTotalElements()).isEqualTo(1);
            assertThat(result.getContent().get(0).requestType()).isEqualTo(DataSubjectRequestType.CORRECTION);
        }

        @Test
        @DisplayName("getRequestsByUser ném EMPLOYEE_NOT_FOUND khi user không tồn tại")
        void getRequestsByUser_unknownUser_throwsNotFound() {
            when(userRepository.existsById(999L)).thenReturn(false);
            assertThatThrownBy(() -> requestService.getRequestsByUser(999L, PageRequest.of(0, 10)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("getAllRequests lọc theo status, requestType, overdueOnly và phân trang")
        void getAllRequests_filtersStatusTypeAndOverdue() {
            Pageable pageable = PageRequest.of(0, 10);
            DataSubjectRequest overdueErasure = DataSubjectRequest.builder()
                    .id(1L).user(employee).requestType(DataSubjectRequestType.ERASURE)
                    .status(DataSubjectRequestStatus.RECEIVED)
                    .dueAt(fixedInstant.minus(2, ChronoUnit.HOURS))
                    .build();
            DataSubjectRequest onTimeAccess = DataSubjectRequest.builder()
                    .id(2L).user(employee).requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.IN_PROGRESS)
                    .dueAt(fixedInstant.plus(10, ChronoUnit.HOURS))
                    .build();

            when(dataSubjectRequestRepository.findByStatus(DataSubjectRequestStatus.RECEIVED, pageable))
                    .thenReturn(new PageImpl<>(List.of(overdueErasure), pageable, 1));
            assertThat(requestService.getAllRequests(DataSubjectRequestStatus.RECEIVED, pageable).getTotalElements())
                    .isEqualTo(1);

            when(dataSubjectRequestRepository.findAll(pageable))
                    .thenReturn(new PageImpl<>(List.of(overdueErasure, onTimeAccess), pageable, 2));
            assertThat(requestService.getAllRequests(null, pageable).getTotalElements()).isEqualTo(2);

            when(dataSubjectRequestRepository.findAll()).thenReturn(List.of(overdueErasure, onTimeAccess));
            Page<DataSubjectRequestResponse> overdueOnly = requestService.getAllRequests(
                    null, DataSubjectRequestType.ERASURE, true, pageable);
            assertThat(overdueOnly.getTotalElements()).isEqualTo(1);
            assertThat(overdueOnly.getContent().get(0).id()).isEqualTo(1L);
        }

        @Test
        @DisplayName("getRequestById và getRequestByIdForUser bảo vệ IDOR")
        void getRequestByIdAndForUser_enforcesOwnership() {
            DataSubjectRequest req = DataSubjectRequest.builder()
                    .id(10L).user(employee).requestType(DataSubjectRequestType.ACCESS)
                    .status(DataSubjectRequestStatus.RECEIVED).build();
            when(dataSubjectRequestRepository.findById(10L)).thenReturn(Optional.of(req));

            assertThat(requestService.getRequestById(10L).id()).isEqualTo(10L);
            assertThat(requestService.getRequestByIdForUser(10L, 100L).id()).isEqualTo(10L);

            assertThatThrownBy(() -> requestService.getRequestByIdForUser(10L, 999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }
    }
}

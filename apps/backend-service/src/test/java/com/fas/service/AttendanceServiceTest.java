package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.PageResponse;
import com.fas.api.dto.attendance.AttendanceModificationHistoryResponse;
import com.fas.api.dto.attendance.CreateManualAttendanceRequest;
import com.fas.api.dto.attendance.DashboardSummaryResponse;
import com.fas.api.dto.request.AdjustAttendanceRequest;
import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.dto.response.PunchResult;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.service.audit.AuditService;
import com.fas.service.cache.CooldownManager;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.Department;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Kiểm thử đơn vị cho {@link AttendanceService} (TASK-BE-013, BLD-BE-011,
 * TST-BE-010).
 */
@ExtendWith(MockitoExtension.class)
class AttendanceServiceTest {

        @Mock
        private AttendanceLogRepository attendanceLogRepository;

        @Mock
        private UserRepository userRepository;

        @Mock
        private KioskRepository kioskRepository;

        @Mock
        private ShiftManagementService shiftManagementService;

        @Mock
        private CooldownManager cooldownManager;

        @Mock
        private StompEventBroadcaster stompEventBroadcaster;

        @Mock
        private com.fas.data.repository.AttendanceModificationHistoryRepository attendanceModificationHistoryRepository;

        @Mock
        private PayrollPeriodService payrollPeriodService;

        @InjectMocks
        private AttendanceService attendanceService;

        private User sampleEmployee;
        private Kiosk sampleKiosk;
        private Shift standardShift;

        private final OffsetDateTime sampleTime = OffsetDateTime.of(2026, 10, 8, 8, 5, 0, 0, ZoneOffset.ofHours(7));

        @BeforeEach
        void setUp() {
                sampleEmployee = User.builder()
                                .id(1042L)
                                .employeeCode("NV-1042")
                                .fullName("Ngô Văn Dũng")
                                .department("Phòng Kỹ thuật")
                                .email("dung@company.com")
                                .status(EmployeeStatus.ACTIVE)
                                .role(Role.EMPLOYEE)
                                .build();

                sampleKiosk = Kiosk.builder()
                                .id("KIOSK-HN-01")
                                .locationName("Sảnh Tầng 1 - Cửa Chính")
                                .secretTokenHash("hashed-token-123")
                                .isActive(true)
                                .build();

                standardShift = Shift.builder()
                                .id(1L)
                                .shiftCode("CA-HANH-CHINH")
                                .shiftName("Ca Hành Chính Chuẩn")
                                .startTime(LocalTime.of(8, 0))
                                .endTime(LocalTime.of(17, 0))
                                .gracePeriodMinutes(15)
                                .isActive(true)
                                .build();
        }

        private KioskPunchRequest createRequest(OffsetDateTime time, String method) {
                return new KioskPunchRequest(
                                sampleEmployee.getId(),
                                time,
                                method,
                                BigDecimal.valueOf(0.9234));
        }

        @Nested
        @DisplayName("1. Ghi nhận CHECK_IN (Lượt đầu tiên trong ngày)")
        class CheckInTests {

                @Test
                @DisplayName("CHECK_IN đúng giờ -> Trạng thái ON_TIME, lateMinutes = 0, phát sóng STOMP")
                void recordPunch_CheckIn_OnTime() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        // Chưa có log nào trong ngày -> CHECK_IN
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(sampleEmployee.getId()), any(), any()))
                                        .thenReturn(Optional.empty());

                        // Ca kíp đánh giá: đúng giờ
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HANH-CHINH",
                                                        LocalTime.of(8, 0), 15));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1001L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.recordId()).isEqualTo(1001L);
                        assertThat(result.employeeId()).isEqualTo(sampleEmployee.getId());
                        assertThat(result.employeeCode()).isEqualTo("NV-1042");
                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(result.lateMinutes()).isEqualTo(0);

                        // Xác nhận lưu CSDL
                        ArgumentCaptor<AttendanceLog> logCaptor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(logCaptor.capture());
                        AttendanceLog saved = logCaptor.getValue();
                        assertThat(saved.getPunchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(saved.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(saved.getLateMinutes()).isEqualTo(0);
                        assertThat(saved.getVerificationMethod()).isEqualTo(VerificationMethod.VERIFICATION_FACE);

                        // Xác nhận cập nhật Cooldown post-commit
                        verify(cooldownManager).recordPunchAfterCommit(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(Instant.class), eq(PunchType.CHECK_IN), eq(sampleKiosk.getId()));

                        // Xác nhận phát sóng STOMP
                        verify(stompEventBroadcaster).broadcastAttendancePunch(any(AttendanceLogItem.class));
                }

                @Test
                @DisplayName("CHECK_IN đi muộn -> Trạng thái LATE, tính đúng lateMinutes")
                void recordPunch_CheckIn_Late() {
                        OffsetDateTime lateTime = OffsetDateTime.of(2026, 10, 8, 8, 45, 0, 0, ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(lateTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.empty());

                        // Ca kíp đánh giá: muộn 45 phút
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.late(1L, "CA-HANH-CHINH", 45L,
                                                        LocalTime.of(8, 0), 15));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1002L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.LATE);
                        assertThat(result.lateMinutes()).isEqualTo(45);
                }

                @Test
                @DisplayName("CHECK_IN nhân viên chưa được phân ca -> Trạng thái ANOMALOUS, lateMinutes = 0")
                void recordPunch_CheckIn_Anomalous() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_PIN");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.empty());

                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.anomalous());

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1003L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ANOMALOUS);
                        assertThat(result.lateMinutes()).isEqualTo(0);
                }
        }

        @Nested
        @DisplayName("2. Ghi nhận CHECK_OUT (Lượt tiếp theo trong ngày)")
        class CheckOutTests {

                @Test
                @DisplayName("CHECK_OUT sau giờ tan ca -> Trạng thái ON_TIME")
                void recordPunch_CheckOut_OnTime() {
                        OffsetDateTime checkOutTime = OffsetDateTime.of(2026, 10, 8, 17, 10, 0, 0,
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(checkOutTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        // Đã có 1 log CHECK_IN trước đó
                        AttendanceLog previousIn = AttendanceLog.builder()
                                        .id(1001L)
                                        .punchType(PunchType.CHECK_IN)
                                        .punchTimestamp(sampleTime.toInstant())
                                        .build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(previousIn));

                        // Ca kết thúc lúc 17:00
                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()),
                                        any(LocalDate.class)))
                                        .thenReturn(Optional.of(standardShift));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1004L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(result.lateMinutes()).isEqualTo(0);
                }

                @Test
                @DisplayName("CHECK_OUT trước giờ tan ca -> Trạng thái EARLY_LEAVE")
                void recordPunch_CheckOut_EarlyLeave() {
                        OffsetDateTime earlyOutTime = OffsetDateTime.of(2026, 10, 8, 16, 30, 0, 0,
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(earlyOutTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        AttendanceLog previousIn = AttendanceLog.builder()
                                        .id(1001L)
                                        .punchType(PunchType.CHECK_IN)
                                        .punchTimestamp(sampleTime.toInstant())
                                        .build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(previousIn));

                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()),
                                        any(LocalDate.class)))
                                        .thenReturn(Optional.of(standardShift));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1005L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
                        assertThat(result.lateMinutes()).isEqualTo(0);
                }

                @Test
                @DisplayName("CHECK_OUT khi chưa được phân ca -> Trạng thái ANOMALOUS")
                void recordPunch_CheckOut_Anomalous() {
                        OffsetDateTime outTime = OffsetDateTime.of(2026, 10, 8, 17, 30, 0, 0, ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(outTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        AttendanceLog previousIn = AttendanceLog.builder()
                                        .id(1001L)
                                        .punchType(PunchType.CHECK_IN)
                                        .punchTimestamp(sampleTime.toInstant())
                                        .build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(previousIn));

                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()),
                                        any(LocalDate.class)))
                                        .thenReturn(Optional.empty());

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1006L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ANOMALOUS);
                }

                @Test
                @DisplayName("Sau CHECK_OUT, lượt quẹt tiếp theo chuyển lại thành CHECK_IN")
                void recordPunch_SubsequentPunch_TogglesTo_CheckIn() {
                        OffsetDateTime eveningInTime = OffsetDateTime.of(2026, 10, 8, 18, 0, 0, 0,
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(eveningInTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        // Đã có 1 log CHECK_IN và 1 log CHECK_OUT
                        AttendanceLog log1 = AttendanceLog.builder().punchType(PunchType.CHECK_IN)
                                        .punchTimestamp(sampleTime.toInstant()).build();
                        AttendanceLog log2 = AttendanceLog.builder().punchType(PunchType.CHECK_OUT)
                                        .punchTimestamp(eveningInTime.minusMinutes(30).toInstant()).build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(log2));

                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HANH-CHINH",
                                                        LocalTime.of(8, 0), 15));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1007L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_IN);
                }
        }

        @Nested
        @DisplayName("3. Kiểm tra các ngoại lệ & Chặn vi phạm")
        class ValidationAndExceptionTests {

                @Test
                @DisplayName("Trạm Kiosk không tồn tại hoặc inactive -> 401 KIOSK_UNAUTHORIZED")
                void recordPunch_KioskNotFound_Throws401() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");
                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId())).thenReturn(Optional.empty());

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED));

                        verify(attendanceLogRepository, never()).save(any());
                }

                @Test
                @DisplayName("Nhân viên không tồn tại -> 404 EMPLOYEE_NOT_FOUND")
                void recordPunch_EmployeeNotFound_Throws404() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");
                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.empty());

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

                        verify(attendanceLogRepository, never()).save(any());
                }

                @Test
                @DisplayName("Nhân viên đã nghỉ việc (TERMINATED) -> 403 ACCESS_DENIED")
                void recordPunch_EmployeeTerminated_Throws403() {
                        sampleEmployee.setStatus(EmployeeStatus.TERMINATED);
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.ACCESS_DENIED));

                        verify(attendanceLogRepository, never()).save(any());
                }

                @Test
                @DisplayName("Kích hoạt Cooldown 120s từ CSDL -> 409 COOLDOWN_ACTIVE, không lưu bản ghi mới")
                void recordPunch_CooldownActive_Throws409() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        when(cooldownManager.getCooldownSeconds()).thenReturn(120L);
                        AttendanceLog recentPunch = AttendanceLog.builder()
                                        .id(999L)
                                        .user(sampleEmployee)
                                        .punchTimestamp(sampleTime.toInstant().minusSeconds(30))
                                        .punchType(PunchType.CHECK_IN)
                                        .build();
                        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                                        eq(sampleEmployee.getId()), any(Instant.class), any(Instant.class), any()))
                                        .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(recentPunch)));

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.COOLDOWN_ACTIVE));

                        verify(attendanceLogRepository, never()).save(any());
                        verify(stompEventBroadcaster, never()).broadcastAttendancePunch(any());
                }

                @Test
                @DisplayName("Phương thức xác thực không hợp lệ -> 400 VALIDATION_FAILED")
                void recordPunch_InvalidMethod_Throws400() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FINGERPRINT"); // Không hỗ trợ

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

                        verify(attendanceLogRepository, never()).save(any());
                }

                @Test
                @DisplayName("Lỗi STOMP không làm sập giao dịch điểm danh -> Vẫn trả về PunchResult")
                void recordPunch_StompFailure_HandledGracefully() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.evaluatePunch(any(), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HANH-CHINH",
                                                        LocalTime.of(8, 0), 15));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1008L);
                                return log;
                        });

                        doThrow(new RuntimeException("WebSocket broker down"))
                                        .when(stompEventBroadcaster).broadcastAttendancePunch(any());

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.recordId()).isEqualTo(1008L);
                }
        }

        @Nested
        @DisplayName("Kịch bản điều chỉnh giờ công thủ công (adjustAttendanceLog - FR-BE-008, SOL-BE-007)")
        class AdjustAttendanceLogTests {

                @Test
                @DisplayName("Điều chỉnh giờ công thành công -> Cập nhật các trường và trả về AttendanceLogItem")
                void adjustAttendanceLog_Success() {
                        Long logId = 500L;
                        AttendanceLog existingLog = AttendanceLog.builder()
                                        .id(logId)
                                        .user(sampleEmployee)
                                        .kiosk(sampleKiosk)
                                        .punchTimestamp(sampleTime.toInstant())
                                        .punchType(PunchType.CHECK_IN)
                                        .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                                        .status(AttendanceStatus.LATE)
                                        .lateMinutes(25)
                                        .build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existingLog));
                        when(attendanceLogRepository.save(any(AttendanceLog.class)))
                                        .thenAnswer(inv -> inv.getArgument(0));
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "SHF-01", LocalTime.of(8, 0), 15));

                        OffsetDateTime newTimestamp = sampleTime.minusMinutes(25);
                        AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                                        newTimestamp,
                                        AttendanceStatus.ON_TIME,
                                        "Nhân viên có giải trình được duyệt");

                        AttendanceLogItem item = attendanceService.adjustAttendanceLog(logId, request);

                        assertThat(item).isNotNull();
                        assertThat(item.recordId()).isEqualTo(logId);
                        assertThat(item.status()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(item.lateMinutes()).isEqualTo(0);

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(captor.capture());
                        AttendanceLog saved = captor.getValue();
                        assertThat(saved.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(saved.getLateMinutes()).isEqualTo(0);
                        assertThat(saved.getPunchTimestamp()).isEqualTo(newTimestamp.toInstant());
                }

                @Test
                @DisplayName("Điều chỉnh punchTimestamp khi status=null -> Tự động đánh giá ca làm việc và tính lateMinutes")
                void adjustAttendanceLog_AutoCalculatesShiftAndLateMinutes() {
                        Long logId = 1001L;
                        AttendanceLog existingLog = AttendanceLog.builder()
                                        .id(logId)
                                        .user(sampleEmployee)
                                        .kiosk(sampleKiosk)
                                        .punchTimestamp(sampleTime.toInstant())
                                        .punchType(PunchType.CHECK_IN)
                                        .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                                        .status(AttendanceStatus.ON_TIME)
                                        .lateMinutes(0)
                                        .build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existingLog));
                        when(attendanceLogRepository.save(any(AttendanceLog.class)))
                                        .thenAnswer(inv -> inv.getArgument(0));

                        OffsetDateTime lateTimestamp = sampleTime.plusMinutes(30);
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.late(1L, "SHF-01", 30, LocalTime.of(8, 0),
                                                        15));

                        AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                                        lateTimestamp,
                                        null,
                                        "Tự động tính giờ trễ");

                        AttendanceLogItem item = attendanceService.adjustAttendanceLog(logId, request);

                        assertThat(item).isNotNull();
                        assertThat(item.status()).isEqualTo(AttendanceStatus.LATE);
                        assertThat(item.lateMinutes()).isEqualTo(30);
                }

                @Test
                @DisplayName("Không tìm thấy bản ghi điểm danh -> Ném ApiException RESOURCE_NOT_FOUND")
                void adjustAttendanceLog_NotFound_ThrowsApiException() {
                        Long notFoundId = 9999L;
                        when(attendanceLogRepository.findById(notFoundId)).thenReturn(Optional.empty());

                        AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                                        null,
                                        AttendanceStatus.ON_TIME,
                                        "Không tìm thấy log");

                        assertThatThrownBy(() -> attendanceService.adjustAttendanceLog(notFoundId, request))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

                        verify(attendanceLogRepository, never()).save(any());
                }
        }

        @Nested
        @DisplayName("Ca kiểm thử getAttendanceStats")
        class GetAttendanceStatsTests {

                @Test
                @DisplayName("Thống kê KPI với ngày cụ thể thành công")
                void getAttendanceStats_WithTargetDate_ReturnsValidKpis() {
                        java.time.LocalDate targetDate = java.time.LocalDate.of(2026, 10, 30);
                        java.time.Instant start = targetDate.atStartOfDay(com.fas.common.util.TimeConstants.VIETNAM_ZONE)
                                        .toInstant();
                        java.time.Instant end = targetDate.plusDays(1)
                                        .atStartOfDay(com.fas.common.util.TimeConstants.VIETNAM_ZONE).toInstant();

                        when(userRepository.countByStatus(EmployeeStatus.ACTIVE)).thenReturn(100L);
                        when(attendanceLogRepository.countDistinctUserByPunchTimestampBetween(start, end))
                                        .thenReturn(85L);
                        when(attendanceLogRepository.countByPunchTimestampBetweenAndStatus(start, end,
                                        AttendanceStatus.ON_TIME)).thenReturn(80L);
                        when(attendanceLogRepository.countByPunchTimestampBetweenAndStatus(start, end,
                                        AttendanceStatus.LATE)).thenReturn(5L);

                        var response = attendanceService.getAttendanceStats(targetDate);

                        assertThat(response).isNotNull();
                        assertThat(response.totalEmployees()).isEqualTo(100L);
                        assertThat(response.presentCount()).isEqualTo(85L);
                        assertThat(response.onTimeCount()).isEqualTo(80L);
                        assertThat(response.lateCount()).isEqualTo(5L);
                        assertThat(response.absentCount()).isEqualTo(15L);
                }

                @Test
                @DisplayName("Thống kê KPI với targetDate null sẽ mặc định hôm nay")
                void getAttendanceStats_WithNullDate_DefaultsToToday() {
                        when(userRepository.countByStatus(EmployeeStatus.ACTIVE)).thenReturn(0L);
                        when(userRepository.count()).thenReturn(50L);
                        when(attendanceLogRepository.countDistinctUserByPunchTimestampBetween(
                                        any(java.time.Instant.class), any(java.time.Instant.class))).thenReturn(40L);
                        when(attendanceLogRepository.countByPunchTimestampBetweenAndStatus(any(java.time.Instant.class),
                                        any(java.time.Instant.class), eq(AttendanceStatus.ON_TIME))).thenReturn(38L);
                        when(attendanceLogRepository.countByPunchTimestampBetweenAndStatus(any(java.time.Instant.class),
                                        any(java.time.Instant.class), eq(AttendanceStatus.LATE))).thenReturn(2L);

                        var response = attendanceService.getAttendanceStats(null);

                        assertThat(response).isNotNull();
                        assertThat(response.totalEmployees()).isEqualTo(50L);
                        assertThat(response.presentCount()).isEqualTo(40L);
                        assertThat(response.onTimeCount()).isEqualTo(38L);
                        assertThat(response.lateCount()).isEqualTo(2L);
                        assertThat(response.absentCount()).isEqualTo(10L);
                }
        }

        @Nested
        @DisplayName("6. Tăng ca, ca đêm và nhật ký kiểm toán điều chỉnh (FINDING-BE-DOM-001, DOM-003, DOM-005)")
        class OvertimeAndOvernightAttendanceTests {

                @Test
                @DisplayName("Tính toán tăng ca floor quantize 15m khi checkout muộn hơn giờ kết thúc ca (40m -> 30m OT)")
                void recordPunch_CheckOutOvertime_FloorQuantizedTo15Minutes() {
                        Shift dayShift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .isOvernight(false)
                                        .build();

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId()))
                                        .thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));
                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()), any(LocalDate.class)))
                                        .thenReturn(Optional.of(dayShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> {
                                AttendanceLog log = i.getArgument(0);
                                log.setId(777L);
                                return log;
                        });

                        // Quẹt về lúc 17:40 (vượt ca 40 phút -> 30 phút tăng ca)
                        OffsetDateTime punchTime = OffsetDateTime.of(
                                        LocalDate.of(2026, 10, 11),
                                        LocalTime.of(17, 40),
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = new KioskPunchRequest(
                                        sampleEmployee.getId(),
                                        punchTime,
                                        "VERIFICATION_FACE",
                                        BigDecimal.valueOf(0.95));

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.OVERTIME);
                        assertThat(result.overtimeMinutes()).isEqualTo(30);
                }

                @Test
                @DisplayName("Tăng ca dưới 15 phút được tính đúng giờ ON_TIME và 0 phút tăng ca")
                void recordPunch_CheckOutOvertimeLessThan15Min_OnTime() {
                        Shift dayShift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .isOvernight(false)
                                        .build();

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId()))
                                        .thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));
                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()), any(LocalDate.class)))
                                        .thenReturn(Optional.of(dayShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> {
                                AttendanceLog log = i.getArgument(0);
                                log.setId(778L);
                                return log;
                        });

                        // Quẹt về lúc 17:10 (vượt ca 10 phút -> 0 phút tăng ca)
                        OffsetDateTime punchTime = OffsetDateTime.of(
                                        LocalDate.of(2026, 10, 11),
                                        LocalTime.of(17, 10),
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = new KioskPunchRequest(
                                        sampleEmployee.getId(),
                                        punchTime,
                                        "VERIFICATION_FACE",
                                        BigDecimal.valueOf(0.95));

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(result.overtimeMinutes()).isEqualTo(0);
                }

                @Test
                @DisplayName("Xác định punchType cho ca đêm vượt nửa đêm: Có CHECK_IN hôm trước -> Trả về CHECK_OUT")
                void determinePunchType_OvernightShift_ReturnsCheckOut() {
                        LocalDate today = LocalDate.of(2026, 10, 12);
                        Shift nightShift = Shift.builder()
                                        .id(2L)
                                        .shiftCode("CA-DEM")
                                        .startTime(LocalTime.of(22, 0))
                                        .endTime(LocalTime.of(6, 0))
                                        .isOvernight(true)
                                        .build();

                        // Hôm nay chưa có lượt quẹt
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(sampleEmployee.getId()),
                                        eq(today.atStartOfDay(com.fas.common.util.TimeConstants.VIETNAM_ZONE).toInstant()),
                                        any(Instant.class)))
                                        .thenReturn(Optional.empty());

                        // Hôm qua có CHECK_IN lúc 22:00
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(sampleEmployee.getId()),
                                        eq(today.minusDays(1).atStartOfDay(com.fas.common.util.TimeConstants.VIETNAM_ZONE).toInstant()),
                                        eq(today.atStartOfDay(com.fas.common.util.TimeConstants.VIETNAM_ZONE).toInstant())))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));

                        when(shiftManagementService.findActiveShiftForUser(sampleEmployee.getId(), today.minusDays(1)))
                                        .thenReturn(Optional.of(nightShift));

                        PunchType type = attendanceService.determinePunchType(
                                        sampleEmployee.getId(), today, com.fas.common.util.TimeConstants.VIETNAM_ZONE);

                        assertThat(type).isEqualTo(PunchType.CHECK_OUT);
                }

                @Test
                @DisplayName("Điều chỉnh giờ công lưu vết append-only vào attendance_modification_history")
                void adjustAttendanceLog_RecordsAttendanceModificationHistory() {
                        Long logId = 555L;
                        AttendanceLog existingLog = AttendanceLog.builder()
                                        .id(logId)
                                        .user(sampleEmployee)
                                        .kiosk(sampleKiosk)
                                        .punchTimestamp(Instant.parse("2026-10-11T01:00:00Z"))
                                        .punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.LATE)
                                        .lateMinutes(30)
                                        .build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existingLog));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        AdjustAttendanceRequest req = new AdjustAttendanceRequest(
                                        null,
                                        AttendanceStatus.ON_TIME,
                                        "Giải trình được phê duyệt bởi HR Manager");

                        AttendanceLogItem item = attendanceService.adjustAttendanceLog(logId, req);

                        assertThat(item).isNotNull();
                        assertThat(item.status()).isEqualTo(AttendanceStatus.ON_TIME);

                        verify(attendanceModificationHistoryRepository).save(argThat(h ->
                                        h.getAttendanceLogId().equals(logId)
                                                        && "LATE".equals(h.getOriginalStatus())
                                                        && "ON_TIME".equals(h.getUpdatedStatus())
                                                        && "Giải trình được phê duyệt bởi HR Manager".equals(h.getReason())
                        ));
                }

                @Test
                @DisplayName("Tính toán tăng ca floor quantize 15m/30m: 35 phút trễ -> 30 phút tăng ca")
                void recordPunch_CheckOutOvertime35Min_FloorQuantizedTo30Minutes() {
                        Shift dayShift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .isOvernight(false)
                                        .build();

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId()))
                                        .thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));
                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()), any(LocalDate.class)))
                                        .thenReturn(Optional.of(dayShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> {
                                AttendanceLog log = i.getArgument(0);
                                log.setId(779L);
                                return log;
                        });

                        // Quẹt về lúc 17:35 (vượt ca 35 phút -> floor quantize thành 30 phút tăng ca)
                        OffsetDateTime punchTime = OffsetDateTime.of(
                                        LocalDate.of(2026, 10, 11),
                                        LocalTime.of(17, 35),
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = new KioskPunchRequest(
                                        sampleEmployee.getId(),
                                        punchTime,
                                        "VERIFICATION_FACE",
                                        BigDecimal.valueOf(0.95));

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.OVERTIME);
                        assertThat(result.overtimeMinutes()).isEqualTo(30);
                }

                @Test
                @DisplayName("Tính toán tăng ca floor quantize 15m/30m: 60 phút trễ -> 60 phút tăng ca")
                void recordPunch_CheckOutOvertime60Min_FloorQuantizedTo60Minutes() {
                        Shift dayShift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .isOvernight(false)
                                        .build();

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId()))
                                        .thenReturn(Optional.of(sampleEmployee));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));
                        when(shiftManagementService.findActiveShiftForUser(eq(sampleEmployee.getId()), any(LocalDate.class)))
                                        .thenReturn(Optional.of(dayShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> {
                                AttendanceLog log = i.getArgument(0);
                                log.setId(780L);
                                return log;
                        });

                        // Quẹt về lúc 18:00 (vượt ca 60 phút -> 60 phút tăng ca)
                        OffsetDateTime punchTime = OffsetDateTime.of(
                                        LocalDate.of(2026, 10, 11),
                                        LocalTime.of(18, 0),
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = new KioskPunchRequest(
                                        sampleEmployee.getId(),
                                        punchTime,
                                        "VERIFICATION_FACE",
                                        BigDecimal.valueOf(0.95));

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result).isNotNull();
                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.OVERTIME);
                        assertThat(result.overtimeMinutes()).isEqualTo(60);
                }

                @Test
                @DisplayName("Điều chỉnh giờ công lưu vết supervisor ID từ SecurityContextHolder vào AttendanceModificationHistory")
                void adjustAttendanceLog_WithAuthenticatedSupervisor_RecordsSupervisorNameInHistory() {
                        Long logId = 556L;
                        AttendanceLog existingLog = AttendanceLog.builder()
                                        .id(logId)
                                        .user(sampleEmployee)
                                        .kiosk(sampleKiosk)
                                        .punchTimestamp(Instant.parse("2026-10-11T01:00:00Z"))
                                        .punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.LATE)
                                        .lateMinutes(30)
                                        .build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existingLog));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        try {
                                SecurityContextHolder.getContext().setAuthentication(
                                                new UsernamePasswordAuthenticationToken(
                                                                "supervisor_dung_nv",
                                                                "credentials",
                                                                List.of(new SimpleGrantedAuthority("ROLE_HR_MANAGER"))
                                                )
                                );

                                AdjustAttendanceRequest req = new AdjustAttendanceRequest(
                                                null,
                                                AttendanceStatus.ON_TIME,
                                                "Phê duyệt đơn khiếu nại công ngày 11/10");

                                AttendanceLogItem item = attendanceService.adjustAttendanceLog(logId, req);

                                assertThat(item).isNotNull();
                                verify(attendanceModificationHistoryRepository).save(argThat(h ->
                                                h.getAttendanceLogId().equals(logId)
                                                                && "supervisor_dung_nv".equals(h.getModifiedBy())
                                                                && "LATE".equals(h.getOriginalStatus())
                                                                && "ON_TIME".equals(h.getUpdatedStatus())
                                                                && "Phê duyệt đơn khiếu nại công ngày 11/10".equals(h.getReason())
                                ));
                        } finally {
                                SecurityContextHolder.clearContext();
                        }
                }

                @Test
                @DisplayName("Điểm danh vào kỳ công đã chốt (LOCKED) -> Ném 409 PERIOD_LOCKED")
                void recordPunch_LockedPeriod_Throws409() {
                        KioskPunchRequest req = createRequest(sampleTime, "VERIFICATION_FACE");
                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Kỳ công đã chốt"))
                                        .when(payrollPeriodService)
                                        .assertPeriodNotLocked(eq(sampleTime.toInstant()), any(java.time.ZoneId.class));

                        assertThatThrownBy(() -> attendanceService.recordPunch(sampleKiosk.getId(), req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.PERIOD_LOCKED));
                        verify(attendanceLogRepository, never()).save(any());
                }

                @Test
                @DisplayName("Lượt quẹt trùng loại CHECK_IN trong cùng ngày -> Đánh dấu ANOMALOUS, lateMinutes=0")
                void recordPunch_DuplicateTypeSameDay_FlaggedAsAnomalous() {
                        OffsetDateTime eveningInTime = OffsetDateTime.of(2026, 10, 8, 18, 0, 0, 0,
                                        ZoneOffset.ofHours(7));
                        KioskPunchRequest req = createRequest(eveningInTime, "VERIFICATION_FACE");

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        AttendanceLog log2 = AttendanceLog.builder().punchType(PunchType.CHECK_OUT)
                                        .punchTimestamp(eveningInTime.minusMinutes(30).toInstant()).build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.of(log2));
                        when(attendanceLogRepository.existsByUserIdAndPunchTimestampBetweenAndPunchType(
                                        eq(sampleEmployee.getId()), any(), any(), eq(PunchType.CHECK_IN)))
                                        .thenReturn(true);
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog log = inv.getArgument(0);
                                log.setId(1099L);
                                return log;
                        });

                        PunchResult result = attendanceService.recordPunch(sampleKiosk.getId(), req);

                        assertThat(result.punchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(result.status()).isEqualTo(AttendanceStatus.ANOMALOUS);
                        assertThat(result.lateMinutes()).isEqualTo(0);
                }

                @Test
                @DisplayName("adjustAttendanceLog đổi status=LATE mà không đổi punchTimestamp -> Tự tính lại lateMinutes từ ca")
                void adjustAttendanceLog_StatusLateWithoutTimestamp_RecalculatesLateMinutes() {
                        Long logId = 888L;
                        OffsetDateTime latePunch = OffsetDateTime.of(2026, 10, 8, 8, 35, 0, 0,
                                        ZoneOffset.ofHours(7));
                        AttendanceLog existingLog = AttendanceLog.builder()
                                        .id(logId)
                                        .user(sampleEmployee)
                                        .kiosk(sampleKiosk)
                                        .punchTimestamp(latePunch.toInstant())
                                        .punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.ON_TIME)
                                        .lateMinutes(0)
                                        .overtimeMinutes(0)
                                        .build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existingLog));
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()),
                                        eq(latePunch.toLocalDate()), eq(latePunch.toLocalTime())))
                                        .thenReturn(ShiftEvaluationResult.late(1L, "CA-HANH-CHINH", 35L,
                                                        LocalTime.of(8, 0), 15));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        AdjustAttendanceRequest req = new AdjustAttendanceRequest(
                                        null,
                                        AttendanceStatus.LATE,
                                        "Khôi phục trạng thái đi muộn");

                        AttendanceLogItem item = attendanceService.adjustAttendanceLog(logId, req);

                        assertThat(item.status()).isEqualTo(AttendanceStatus.LATE);
                        assertThat(item.lateMinutes()).isEqualTo(35);
                        assertThat(item.overtimeMinutes()).isEqualTo(0);
                }
        }

        private AttendanceService createFullService(
                        UserAdvisoryLockService lockService,
                        TimelineEngine timelineEngine,
                        AuditService auditService,
                        SiteRepository siteRepository,
                        LeaveRecordRepository leaveRecordRepository,
                        OfflineSyncConflictRepository conflictRepository,
                        Clock clock) {
                return new AttendanceService(
                                attendanceLogRepository,
                                userRepository,
                                kioskRepository,
                                shiftManagementService,
                                cooldownManager,
                                stompEventBroadcaster,
                                attendanceModificationHistoryRepository,
                                payrollPeriodService,
                                lockService,
                                timelineEngine,
                                auditService,
                                siteRepository,
                                leaveRecordRepository,
                                conflictRepository,
                                clock);
        }

        @Nested
        @DisplayName("7. Constructor, Idempotency, Future Timestamp, Timezone, Pin & Overnight Edge Cases")
        class ExtendedPunchAndConstructorTests {

                @Test
                @DisplayName("Legacy 6/7/8-arg constructors construct valid instances")
                void legacyConstructors_constructWithoutError() {
                        AttendanceService s6 = new AttendanceService(
                                        attendanceLogRepository, userRepository, kioskRepository,
                                        shiftManagementService, cooldownManager, stompEventBroadcaster);
                        AttendanceService s7 = new AttendanceService(
                                        attendanceLogRepository, userRepository, kioskRepository,
                                        shiftManagementService, cooldownManager, stompEventBroadcaster,
                                        attendanceModificationHistoryRepository);
                        AttendanceService s8 = new AttendanceService(
                                        attendanceLogRepository, userRepository, kioskRepository,
                                        shiftManagementService, cooldownManager, stompEventBroadcaster,
                                        attendanceModificationHistoryRepository, payrollPeriodService);
                        assertThat(s6).isNotNull();
                        assertThat(s7).isNotNull();
                        assertThat(s8).isNotNull();
                }

                @Test
                @DisplayName("Punch in future > 2m, suspended employee, blank method, invalid timezone throw expected ApiException")
                void recordPunch_validationAndInactiveBranches_throwExpectedExceptions() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        AttendanceService svc = createFullService(
                                        null, null, null, null, null, null, fixedClock);

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));

                        // EmploymentStatus SUSPENDED -> ACCESS_DENIED
                        User suspendedEmployment = User.builder().id(2001L).status(EmployeeStatus.ACTIVE)
                                        .employmentStatus(EmploymentStatus.SUSPENDED).build();
                        when(userRepository.findById(2001L)).thenReturn(Optional.of(suspendedEmployment));
                        assertThatThrownBy(() -> svc.recordPunch(sampleKiosk.getId(),
                                        new KioskPunchRequest(2001L, sampleTime, "VERIFICATION_FACE", BigDecimal.ONE)))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.ACCESS_DENIED));

                        // EmployeeStatus SUSPENDED -> ACCESS_DENIED
                        User suspendedStatus = User.builder().id(2002L).status(EmployeeStatus.SUSPENDED)
                                        .employmentStatus(EmploymentStatus.ACTIVE).build();
                        when(userRepository.findById(2002L)).thenReturn(Optional.of(suspendedStatus));
                        assertThatThrownBy(() -> svc.recordPunch(sampleKiosk.getId(),
                                        new KioskPunchRequest(2002L, sampleTime, "VERIFICATION_FACE", BigDecimal.ONE)))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.ACCESS_DENIED));

                        // Invalid requested timezone -> VALIDATION_FAILED
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        assertThatThrownBy(() -> svc.recordPunch(sampleKiosk.getId(),
                                        new KioskPunchRequest(sampleEmployee.getId(), sampleTime,
                                                        "VERIFICATION_FACE", BigDecimal.ONE, null, "Bad/Zone")))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

                        // Future timestamp > 2 minutes -> VALIDATION_FAILED
                        assertThatThrownBy(() -> svc.recordPunch(sampleKiosk.getId(),
                                        new KioskPunchRequest(sampleEmployee.getId(), sampleTime.plusMinutes(5),
                                                        "VERIFICATION_FACE", BigDecimal.ONE)))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

                        // Blank verificationMethod -> VALIDATION_FAILED
                        assertThatThrownBy(() -> svc.recordPunch(sampleKiosk.getId(),
                                        new KioskPunchRequest(sampleEmployee.getId(), sampleTime,
                                                        "  ", BigDecimal.ONE)))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
                }

                @Test
                @DisplayName("Idempotency-Key returns existing log without saving duplicate; Specification predicate verified")
                @SuppressWarnings({"unchecked", "rawtypes"})
                void recordPunch_idempotencyHit_returnsExistingLog() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        UserAdvisoryLockService lockSvc = mock(UserAdvisoryLockService.class);
                        AttendanceService svc = createFullService(
                                        lockSvc, null, null, null, null, null, fixedClock);

                        Site bkkSite = Site.builder().id(10L).timezone("Asia/Bangkok").build();
                        Kiosk siteKiosk = Kiosk.builder().id("KIOSK-BKK").site(bkkSite).isActive(true).build();
                        AttendanceLog existing = AttendanceLog.builder()
                                        .id(700L).user(sampleEmployee).kiosk(siteKiosk)
                                        .punchTimestamp(sampleTime.toInstant()).punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.ON_TIME).workDate(sampleTime.toLocalDate())
                                        .siteTimezone("Asia/Bangkok").build();

                        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-BKK")).thenReturn(Optional.of(siteKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));

                        ArgumentCaptor<Specification<AttendanceLog>> specCaptor = ArgumentCaptor.forClass(Specification.class);
                        when(attendanceLogRepository.findAll(specCaptor.capture())).thenReturn(List.of(existing));

                        PunchResult result = svc.recordPunch("KIOSK-BKK",
                                        createRequest(sampleTime, "KIOSK_FACE"), "  idem-123  ");

                        assertThat(result.recordId()).isEqualTo(700L);
                        assertThat(result.siteTimezone()).isEqualTo("Asia/Bangkok");
                        verify(lockSvc).lockForUser(sampleEmployee.getId());
                        verify(attendanceLogRepository, never()).save(any());

                        Root root = mock(Root.class);
                        CriteriaQuery cq = mock(CriteriaQuery.class);
                        CriteriaBuilder cb = mock(CriteriaBuilder.class,
                                        withSettings().strictness(org.mockito.quality.Strictness.LENIENT));
                        Path path = mock(Path.class);
                        Predicate pred = mock(Predicate.class);
                        when(root.get(any(String.class))).thenReturn(path);
                        when(path.get(any(String.class))).thenReturn(path);
                        when(cb.equal(any(), (Object) any())).thenReturn(pred);
                        when(cb.and(any(), any())).thenReturn(pred);
                        assertThat(specCaptor.getValue().toPredicate(root, cq, cb)).isNotNull();
                }

                @Test
                @DisplayName("recordVerifiedPinPunch with null timestamp, TimelineEngine reevaluation, and cooldown<=0 fallback")
                void recordVerifiedPinPunch_withTimelineEngineAndEmployeeSiteZone_succeeds() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        TimelineEngine timelineEngine = mock(TimelineEngine.class);
                        AttendanceService svc = createFullService(
                                        null, timelineEngine, null, null, null, null, fixedClock);

                        Site empSite = Site.builder().id(2L).timezone("Asia/Tokyo").build();
                        sampleEmployee.setSite(empSite);

                        when(kioskRepository.findByIdAndIsActiveTrue(sampleKiosk.getId()))
                                        .thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(sampleEmployee.getId())).thenReturn(Optional.of(sampleEmployee));
                        when(cooldownManager.getCooldownSeconds()).thenReturn(0L);
                        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                                        eq(sampleEmployee.getId()), any(), any(), any()))
                                        .thenReturn(new PageImpl<>(List.of()));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        any(), any(), any()))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.evaluatePunch(eq(sampleEmployee.getId()), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-1", LocalTime.of(8, 0), 15));

                        AttendanceLog saved = AttendanceLog.builder()
                                        .id(801L).user(sampleEmployee).kiosk(sampleKiosk)
                                        .punchTimestamp(sampleTime.toInstant()).punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.ON_TIME).lateMinutes(0).overtimeMinutes(0)
                                        .workDate(LocalDate.of(2026, 10, 8)).siteTimezone("Asia/Tokyo").build();
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenReturn(saved);
                        when(timelineEngine.reevaluate(eq(sampleEmployee.getId()), any(LocalDate.class), any(ZoneId.class)))
                                        .thenReturn(List.of(saved));

                        PunchResult result = svc.recordVerifiedPinPunch(
                                        sampleKiosk.getId(), sampleEmployee.getId(), null, "pin-key-1");

                        assertThat(result.recordId()).isEqualTo(801L);
                        assertThat(result.siteTimezone()).isEqualTo("Asia/Tokyo");
                        verify(timelineEngine).reevaluate(eq(sampleEmployee.getId()), any(LocalDate.class),
                                        eq(ZoneId.of("Asia/Tokyo")));
                }

                @Test
                @DisplayName("determinePunchType overnight window exceeded or yesterday shift missing falls back cleanly")
                void determinePunchType_overnightWindowExceededAndFallback_returnsCheckIn() {
                        LocalDate today = LocalDate.of(2026, 10, 12);
                        ZoneId zone = TimeConstants.VIETNAM_ZONE;
                        Instant yesterdayPunch = OffsetDateTime.of(2026, 10, 11, 10, 0, 0, 0,
                                        ZoneOffset.ofHours(7)).toInstant();
                        Instant todayPunch = OffsetDateTime.of(2026, 10, 12, 8, 0, 0, 0,
                                        ZoneOffset.ofHours(7)).toInstant();

                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(sampleEmployee.getId()), eq(today.atStartOfDay(zone).toInstant()), any()))
                                        .thenReturn(Optional.empty());
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(sampleEmployee.getId()),
                                        eq(today.minusDays(1).atStartOfDay(zone).toInstant()),
                                        eq(today.atStartOfDay(zone).toInstant())))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .punchTimestamp(yesterdayPunch).build()));

                        // Yesterday shift empty -> falls back to today shift (16h window exceeded: 22h > 16h)
                        when(shiftManagementService.findActiveShiftForUser(sampleEmployee.getId(), today.minusDays(1)))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.findActiveShiftForUser(sampleEmployee.getId(), today))
                                        .thenReturn(Optional.of(standardShift));

                        PunchType expired = attendanceService.determinePunchType(
                                        sampleEmployee.getId(), todayPunch, today, zone);
                        assertThat(expired).isEqualTo(PunchType.CHECK_IN);

                        // Without punchInstant and non-overnight shift -> returns CHECK_IN
                        PunchType nonOvernight = attendanceService.determinePunchType(
                                        sampleEmployee.getId(), null, today, zone);
                        assertThat(nonOvernight).isEqualTo(PunchType.CHECK_IN);
                }
        }

        @Nested
        @DisplayName("8. Manual Attendance Creation & Admin Adjustment with Actor/Audit/History")
        class ManualAttendanceAndAdjustmentTests {

                @Test
                @DisplayName("createManualAttendance rejects missing employee/actor, self-approval, locked period, and duplicate timestamp")
                void createManualAttendance_errorBranches_throwExpectedExceptions() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        AuditService auditService = mock(AuditService.class);
                        AttendanceService svc = createFullService(
                                        null, null, auditService, null, null, null, fixedClock);

                        CreateManualAttendanceRequest req = new CreateManualAttendanceRequest(
                                        1042L, PunchType.CHECK_IN, sampleTime, "Bổ sung chấm công");

                        // Employee not found
                        when(userRepository.findById(1042L)).thenReturn(Optional.empty());
                        assertThatThrownBy(() -> svc.createManualAttendance(req, 9999L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

                        // Actor not found
                        when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleEmployee));
                        when(userRepository.findById(9999L)).thenReturn(Optional.empty());
                        assertThatThrownBy(() -> svc.createManualAttendance(req, 9999L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

                        // Self-approval blocked (ADMIN -> isFallbackOverride=true)
                        sampleEmployee.setRole(Role.ADMIN);
                        assertThatThrownBy(() -> svc.createManualAttendance(req, 1042L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));
                        verify(auditService).logAudit(eq("SELF_APPROVAL_BLOCKED"), eq("ATTENDANCE_LOG"),
                                        eq("1042"), eq(null), any(), eq(true));

                        // Duplicate timestamp -> CONFLICT
                        User hrActor = User.builder().id(2000L).email("hr@company.com").role(Role.HR_MANAGER).build();
                        when(userRepository.findById(2000L)).thenReturn(Optional.of(hrActor));
                        when(attendanceLogRepository.existsByUserIdAndPunchTimestamp(1042L, sampleTime.toInstant()))
                                        .thenReturn(true);
                        assertThatThrownBy(() -> svc.createManualAttendance(req, 2000L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.CONFLICT));
                }

                @Test
                @DisplayName("createManualAttendance creates CHECK_IN and CHECK_OUT logs with history, lock, timeline, and audit")
                void createManualAttendance_checkInAndCheckOut_succeed() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        UserAdvisoryLockService lockSvc = mock(UserAdvisoryLockService.class);
                        TimelineEngine timelineEngine = mock(TimelineEngine.class);
                        AuditService auditService = mock(AuditService.class);
                        AttendanceService svc = createFullService(
                                        lockSvc, timelineEngine, auditService, null, null, null, fixedClock);

                        User adminActor = User.builder().id(3000L).employeeCode("ADM-1")
                                        .email(null).role(Role.ADMIN).build();
                        when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleEmployee));
                        when(userRepository.findById(3000L)).thenReturn(Optional.of(adminActor));
                        when(attendanceLogRepository.existsByUserIdAndPunchTimestamp(eq(1042L), any()))
                                        .thenReturn(false);

                        // 1. CHECK_IN
                        when(shiftManagementService.evaluatePunch(eq(1042L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog l = inv.getArgument(0);
                                l.setId(501L);
                                return l;
                        });
                        when(timelineEngine.reevaluate(eq(1042L), any(), any())).thenReturn(List.of());

                        CreateManualAttendanceRequest inReq = new CreateManualAttendanceRequest(
                                        1042L, PunchType.CHECK_IN, sampleTime, "  Quên chấm công sáng  ");
                        AttendanceLogItem inItem = svc.createManualAttendance(inReq, 3000L);

                        assertThat(inItem.recordId()).isEqualTo(501L);
                        assertThat(inItem.captureSource()).isEqualTo(CaptureSource.HR_MANUAL);
                        assertThat(inItem.verificationMethod()).isEqualTo(VerificationMethod.MANUAL_HR);
                        verify(lockSvc).lockForUser(1042L);
                        verify(payrollPeriodService).assertPeriodNotLocked(eq(sampleTime.toInstant()), any());
                        verify(attendanceModificationHistoryRepository).save(argThat(h ->
                                        "ADM-1".equals(h.getModifiedBy())
                                                        && "Quên chấm công sáng".equals(h.getReason())));
                        verify(auditService).logAudit(eq("CREATE_MANUAL_ATTENDANCE"), eq("ATTENDANCE_LOG"),
                                        eq("501"), eq(null), any(), eq(true));

                        // 2. CHECK_OUT with actorUserId == null
                        OffsetDateTime outTime = sampleTime.withHour(17).withMinute(35);
                        when(shiftManagementService.findActiveShiftForUser(eq(1042L), any()))
                                        .thenReturn(Optional.of(standardShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                                AttendanceLog l = inv.getArgument(0);
                                l.setId(502L);
                                return l;
                        });
                        CreateManualAttendanceRequest outReq = new CreateManualAttendanceRequest(
                                        1042L, PunchType.CHECK_OUT, outTime, "Bổ sung giờ ra");
                        AttendanceLogItem outItem = svc.createManualAttendance(outReq, null);

                        assertThat(outItem.recordId()).isEqualTo(502L);
                        assertThat(outItem.punchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(outItem.overtimeMinutes()).isEqualTo(30);
                }

                @Test
                @DisplayName("adjustAttendanceLog with actor: self-approval blocked, CHECK_OUT update, OVERTIME recalc, timeline reevaluation")
                void adjustAttendanceLog_withActorAndTimelineAndOvertime_executesAllPaths() {
                        Clock fixedClock = Clock.fixed(sampleTime.toInstant(), ZoneOffset.ofHours(7));
                        UserAdvisoryLockService lockSvc = mock(UserAdvisoryLockService.class);
                        TimelineEngine timelineEngine = mock(TimelineEngine.class);
                        AuditService auditService = mock(AuditService.class);
                        AttendanceService svc = createFullService(
                                        lockSvc, timelineEngine, auditService, null, null, null, fixedClock);

                        Long logId = 600L;
                        AttendanceLog existing = AttendanceLog.builder()
                                        .id(logId).user(sampleEmployee).kiosk(sampleKiosk)
                                        .punchTimestamp(sampleTime.toInstant()).punchType(PunchType.CHECK_IN)
                                        .status(AttendanceStatus.LATE).lateMinutes(15)
                                        .workDate(sampleTime.toLocalDate()).build();

                        when(attendanceLogRepository.findById(logId)).thenReturn(Optional.of(existing));

                        // Missing actor -> EMPLOYEE_NOT_FOUND
                        when(userRepository.findById(9999L)).thenReturn(Optional.empty());
                        assertThatThrownBy(() -> svc.adjustAttendanceLog(logId,
                                        new AdjustAttendanceRequest(null, AttendanceStatus.ON_TIME, "Lý do hợp lệ"), 9999L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

                        // Self-approval -> SELF_APPROVAL_FORBIDDEN
                        when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleEmployee));
                        assertThatThrownBy(() -> svc.adjustAttendanceLog(logId,
                                        new AdjustAttendanceRequest(null, AttendanceStatus.ON_TIME, "Tự duyệt"), 1042L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));

                        // Admin actor changing punchType=CHECK_OUT & moving timestamp to next day -> reevaluates both dates
                        User adminActor = User.builder().id(3000L).email("admin@company.com").role(Role.ADMIN).build();
                        when(userRepository.findById(3000L)).thenReturn(Optional.of(adminActor));
                        when(shiftManagementService.findActiveShiftForUser(eq(1042L), any()))
                                        .thenReturn(Optional.of(standardShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> inv.getArgument(0));

                        OffsetDateTime nextDayOut = sampleTime.plusDays(1).withHour(17).withMinute(40);
                        AttendanceLog reevaluatedSelf = AttendanceLog.builder()
                                        .id(logId).user(sampleEmployee).kiosk(sampleKiosk)
                                        .punchTimestamp(nextDayOut.toInstant()).punchType(PunchType.CHECK_OUT)
                                        .status(AttendanceStatus.OVERTIME).overtimeMinutes(30).lateMinutes(0)
                                        .workDate(nextDayOut.toLocalDate()).build();
                        when(timelineEngine.reevaluate(eq(1042L), eq(sampleTime.toLocalDate()), any()))
                                        .thenReturn(List.of());
                        when(timelineEngine.reevaluate(eq(1042L), eq(nextDayOut.toLocalDate()), any()))
                                        .thenReturn(List.of(reevaluatedSelf));

                        AdjustAttendanceRequest moveToOutReq = new AdjustAttendanceRequest(
                                        nextDayOut, PunchType.CHECK_OUT, AttendanceStatus.EARLY_LEAVE, "Chuyển sang ngày mới");
                        AttendanceLogItem adjusted = svc.adjustAttendanceLog(logId, moveToOutReq, 3000L);

                        assertThat(adjusted.status()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
                        assertThat(adjusted.overtimeMinutes()).isEqualTo(0);
                        verify(auditService).logAudit(eq("UPDATE_ATTENDANCE"), eq("ATTENDANCE_LOG"),
                                        eq("600"), any(), any(), eq(true));

                        // Status OVERTIME without timestamp -> recalculates overtimeMinutes from shift
                        existing.setWorkDate(sampleTime.toLocalDate());
                        existing.setPunchTimestamp(sampleTime.withHour(17).withMinute(45).toInstant());
                        when(timelineEngine.reevaluate(eq(1042L), eq(sampleTime.toLocalDate()), any()))
                                        .thenReturn(List.of(existing));

                        AdjustAttendanceRequest otOnlyReq = new AdjustAttendanceRequest(
                                        null, null, AttendanceStatus.OVERTIME, "Xác nhận tăng ca 45 phút");
                        AttendanceLogItem otItem = svc.adjustAttendanceLog(logId, otOnlyReq, 3000L);
                        assertThat(otItem.status()).isEqualTo(AttendanceStatus.OVERTIME);
                        assertThat(otItem.overtimeMinutes()).isEqualTo(45);

                        // Null employee branch with status != null
                        AttendanceLog orphanLog = AttendanceLog.builder().id(601L).user(null)
                                        .punchTimestamp(sampleTime.toInstant()).status(AttendanceStatus.ANOMALOUS).build();
                        when(attendanceLogRepository.findById(601L)).thenReturn(Optional.of(orphanLog));
                        AttendanceLogItem orphanRes = svc.adjustAttendanceLog(601L,
                                        new AdjustAttendanceRequest(sampleTime, AttendanceStatus.INCOMPLETE, "Cập nhật log trống"));
                        assertThat(orphanRes.status()).isEqualTo(AttendanceStatus.INCOMPLETE);
                }

                @Test
                @DisplayName("getAttendanceModificationHistory returns mapped entries or throws RESOURCE_NOT_FOUND")
                void getAttendanceModificationHistory_foundAndNotFound_handledCorrectly() {
                        when(attendanceLogRepository.existsById(999L)).thenReturn(false);
                        assertThatThrownBy(() -> attendanceService.getAttendanceModificationHistory(999L))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

                        User modifier = User.builder().id(50L).email("hr@company.com").build();
                        AttendanceModificationHistory h1 = AttendanceModificationHistory.builder()
                                        .id(1L).attendanceLogId(100L)
                                        .originalTimestamp(sampleTime.toInstant())
                                        .updatedTimestamp(sampleTime.minusMinutes(10).toInstant())
                                        .originalStatus("LATE").updatedStatus("ON_TIME")
                                        .modifiedBy("hr@company.com").modifiedByUser(modifier)
                                        .reason("Sửa giờ").createdAt(sampleTime.toInstant()).build();
                        when(attendanceLogRepository.existsById(100L)).thenReturn(true);
                        when(attendanceModificationHistoryRepository.findByAttendanceLogIdOrderByCreatedAtDesc(100L))
                                        .thenReturn(List.of(h1));

                        List<AttendanceModificationHistoryResponse> list =
                                        attendanceService.getAttendanceModificationHistory(100L);

                        assertThat(list).hasSize(1);
                        assertThat(list.get(0).originalStatus()).isEqualTo(AttendanceStatus.LATE);
                        assertThat(list.get(0).updatedStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(list.get(0).modifiedBy()).isEqualTo(50L);
                }
        }

        @Nested
        @DisplayName("9. Query Logs & Dashboard Summary")
        class QueryAndDashboardTests {

                @Test
                @DisplayName("queryAttendanceLogs executes all Specification filter predicates and maps PageResponse")
                @SuppressWarnings({"unchecked", "rawtypes"})
                void queryAttendanceLogs_withCriteriaAndNullCriteria_returnsMappedPage() {
                        Site site = Site.builder().id(1L).timezone("Asia/Ho_Chi_Minh").build();
                        Department dept = Department.builder().id(2L).departmentCode("ENG").build();
                        sampleEmployee.setSite(site);
                        sampleEmployee.setDepartmentRef(dept);

                        AttendanceLog logEntry = AttendanceLog.builder()
                                        .id(900L).user(sampleEmployee).kiosk(sampleKiosk)
                                        .punchTimestamp(sampleTime.toInstant()).punchType(PunchType.CHECK_IN)
                                        .captureSource(CaptureSource.KIOSK_FACE)
                                        .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                                        .status(AttendanceStatus.ON_TIME).workDate(sampleTime.toLocalDate())
                                        .siteTimezone("Asia/Ho_Chi_Minh").lateMinutes(0).overtimeMinutes(0).build();

                        Pageable pageable = PageRequest.of(0, 20);
                        ArgumentCaptor<Specification<AttendanceLog>> specCaptor = ArgumentCaptor.forClass(Specification.class);
                        when(attendanceLogRepository.findAll(specCaptor.capture(), eq(pageable)))
                                        .thenReturn(new PageImpl<>(List.of(logEntry), pageable, 1));

                        AttendanceSearchCriteria fullCriteria = new AttendanceSearchCriteria(
                                        0, 20,
                                        LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31),
                                        "Phòng Kỹ thuật", AttendanceStatus.ON_TIME, "Dũng",
                                        1L, 2L, 1042L, CaptureSource.KIOSK_FACE);

                        PageResponse<AttendanceLogItem> res = attendanceService.queryAttendanceLogs(fullCriteria, pageable);
                        assertThat(res.totalElements()).isEqualTo(1);
                        assertThat(res.content().get(0).siteId()).isEqualTo(1L);
                        assertThat(res.content().get(0).departmentId()).isEqualTo(2L);

                        // Also test criteria == null
                        PageResponse<AttendanceLogItem> emptyFilterRes = attendanceService.queryAttendanceLogs(null, pageable);
                        assertThat(emptyFilterRes.content()).hasSize(1);

                        // Execute captured Specification predicates
                        Root root = mock(Root.class);
                        CriteriaQuery cq = mock(CriteriaQuery.class);
                        CriteriaBuilder cb = mock(CriteriaBuilder.class,
                                        withSettings().strictness(org.mockito.quality.Strictness.LENIENT));
                        Path path = mock(Path.class);
                        Predicate pred = mock(Predicate.class);
                        when(root.get(any(String.class))).thenReturn(path);
                        when(path.get(any(String.class))).thenReturn(path);
                        when(cb.equal(any(), (Object) any())).thenReturn(pred);
                        when(cb.isNull(any())).thenReturn(pred);
                        when(cb.lower(any())).thenReturn(path);
                        when(cb.upper(any())).thenReturn(path);
                        when(cb.like(any(), any(String.class))).thenReturn(pred);
                        when(cb.greaterThanOrEqualTo(any(), any(Comparable.class))).thenReturn(pred);
                        when(cb.lessThanOrEqualTo(any(), any(Comparable.class))).thenReturn(pred);
                        when(cb.and(any(), any())).thenReturn(pred);
                        when(cb.and(any(Predicate[].class))).thenReturn(pred);
                        when(cb.or(any(), any())).thenReturn(pred);

                        for (Specification<AttendanceLog> spec : specCaptor.getAllValues()) {
                                assertThat(spec.toPredicate(root, cq, cb)).isNotNull();
                        }
                }

                @Test
                @DisplayName("getDashboardSummary computes KPIs with site/department filters, leaves, and open DLQ conflicts")
                @SuppressWarnings({"unchecked", "rawtypes"})
                void getDashboardSummary_withSiteFiltersAndNoFilters_computesAllKpis() {
                        SiteRepository siteRepo = mock(SiteRepository.class);
                        LeaveRecordRepository leaveRepo = mock(LeaveRecordRepository.class);
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        AttendanceService svc = createFullService(
                                        null, null, null, siteRepo, leaveRepo, conflictRepo, Clock.systemDefaultZone());

                        LocalDate targetDate = LocalDate.of(2026, 10, 8);
                        Site site1 = Site.builder().id(1L).timezone("Asia/Bangkok").build();
                        Site site2 = Site.builder().id(2L).timezone("Asia/Ho_Chi_Minh").build();
                        when(siteRepo.findById(1L)).thenReturn(Optional.of(site1));

                        User emp1 = User.builder().id(1L).employmentStatus(EmploymentStatus.ACTIVE).build();
                        User emp2 = User.builder().id(2L).employmentStatus(EmploymentStatus.ACTIVE).build();
                        User emp3 = User.builder().id(3L).employmentStatus(EmploymentStatus.ACTIVE).build();
                        User emp4 = User.builder().id(4L).employmentStatus(EmploymentStatus.ACTIVE).build();

                        ArgumentCaptor<Specification<User>> userSpecCaptor = ArgumentCaptor.forClass(Specification.class);
                        when(userRepository.findAll(userSpecCaptor.capture())).thenReturn(List.of(emp1, emp2, emp3, emp4));

                        AttendanceLog l1 = AttendanceLog.builder().id(1L).user(emp1).status(AttendanceStatus.ON_TIME).build();
                        AttendanceLog l2 = AttendanceLog.builder().id(2L).user(emp2).status(AttendanceStatus.LATE).build();
                        AttendanceLog l3 = AttendanceLog.builder().id(3L).user(emp2).status(AttendanceStatus.INCOMPLETE).build();
                        ArgumentCaptor<Specification<AttendanceLog>> logSpecCaptor = ArgumentCaptor.forClass(Specification.class);
                        when(attendanceLogRepository.findAll(logSpecCaptor.capture())).thenReturn(List.of(l1, l2, l3));

                        LeaveRecord leaveActive = LeaveRecord.builder().id(10L).user(emp3)
                                        .startDate(LocalDate.of(2026, 10, 7)).endDate(LocalDate.of(2026, 10, 9))
                                        .status(LeaveStatus.ACTIVE).build();
                        LeaveRecord leaveOutOfRange = LeaveRecord.builder().id(11L).user(emp4)
                                        .startDate(LocalDate.of(2026, 10, 1)).endDate(LocalDate.of(2026, 10, 2))
                                        .status(LeaveStatus.ACTIVE).build();
                        when(leaveRepo.findByStatus(LeaveStatus.ACTIVE, Pageable.unpaged()))
                                        .thenReturn(new PageImpl<>(List.of(leaveActive, leaveOutOfRange)));

                        Kiosk kSite1 = Kiosk.builder().id("K1").site(site1).build();
                        Kiosk kSite2 = Kiosk.builder().id("K2").site(site2).build();
                        OfflineSyncConflict c1 = OfflineSyncConflict.builder().id(1L).kiosk(kSite1).build();
                        OfflineSyncConflict c2 = OfflineSyncConflict.builder().id(2L).kiosk(kSite2).build();
                        OfflineSyncConflict c3 = OfflineSyncConflict.builder().id(3L).kiosk(null).build();
                        when(conflictRepo.findByStatus(OfflineSyncConflictStatus.OPEN, Pageable.unpaged()))
                                        .thenReturn(new PageImpl<>(List.of(c1, c2, c3)));

                        DashboardSummaryResponse summary = svc.getDashboardSummary(targetDate, 1L, 2L);

                        assertThat(summary.date()).isEqualTo(targetDate);
                        assertThat(summary.totalActiveEmployees()).isEqualTo(4);
                        assertThat(summary.checkedInCount()).isEqualTo(2);
                        assertThat(summary.onTimeCount()).isEqualTo(1);
                        assertThat(summary.lateCount()).isEqualTo(1);
                        assertThat(summary.incompleteCount()).isEqualTo(1);
                        assertThat(summary.onLeaveCount()).isEqualTo(1);
                        assertThat(summary.absentCount()).isEqualTo(1);
                        assertThat(summary.openDlqCount()).isEqualTo(1);

                        // Also verify unfiltered (date == null, siteId == null, departmentId == null)
                        DashboardSummaryResponse unfiltered = svc.getDashboardSummary(null, null, null);
                        assertThat(unfiltered.openDlqCount()).isEqualTo(3);

                        // Execute captured user and log specifications
                        Root root = mock(Root.class);
                        CriteriaQuery cq = mock(CriteriaQuery.class);
                        CriteriaBuilder cb = mock(CriteriaBuilder.class,
                                        withSettings().strictness(org.mockito.quality.Strictness.LENIENT));
                        Path path = mock(Path.class);
                        Predicate pred = mock(Predicate.class);
                        when(root.get(any(String.class))).thenReturn(path);
                        when(path.get(any(String.class))).thenReturn(path);
                        when(cb.equal(any(), (Object) any())).thenReturn(pred);
                        when(cb.isNull(any())).thenReturn(pred);
                        when(cb.greaterThanOrEqualTo(any(), any(Comparable.class))).thenReturn(pred);
                        when(cb.lessThan(any(), any(Comparable.class))).thenReturn(pred);
                        when(cb.and(any(), any(), any())).thenReturn(pred);
                        when(cb.and(any(Predicate[].class))).thenReturn(pred);
                        when(cb.or(any(), any())).thenReturn(pred);

                        for (Specification<User> s : userSpecCaptor.getAllValues()) {
                                assertThat(s.toPredicate(root, cq, cb)).isNotNull();
                        }
                        for (Specification<AttendanceLog> s : logSpecCaptor.getAllValues()) {
                                assertThat(s.toPredicate(root, cq, cb)).isNotNull();
                        }
                }
        }
}

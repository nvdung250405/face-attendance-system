package com.fas.service;

import com.fas.api.dto.request.KioskSyncBatchRequest;
import com.fas.api.dto.request.OfflinePunchRecord;
import com.fas.api.dto.response.BatchSyncResult;
import com.fas.api.dto.response.BatchSyncResult.KioskSyncFailedItem;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import org.springframework.data.jpa.domain.Specification;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.cache.CooldownManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Bộ kiểm thử đơn vị cho {@link OfflineBatchSyncService} (TASK-BE-014,
 * BLD-BE-012, TST-BE-011, SOL-BE-003, FR-BE-003).
 */
@ExtendWith(MockitoExtension.class)
class OfflineBatchSyncServiceTest {

        @Mock
        private AttendanceLogRepository attendanceLogRepository;

        @Mock
        private KioskRepository kioskRepository;

        @Mock
        private UserRepository userRepository;

        @Mock
        private ShiftManagementService shiftManagementService;

        private final Instant fixedInstant = Instant.parse("2026-10-11T12:00:00Z");
        private final Clock fixedClock = Clock.fixed(fixedInstant, ZoneId.of("UTC"));

        private OfflineBatchSyncService batchSyncService;

        private Kiosk sampleKiosk;
        private User sampleUser;

        @BeforeEach
        void setUp() {
                batchSyncService = new OfflineBatchSyncService(
                                attendanceLogRepository,
                                kioskRepository,
                                userRepository,
                                shiftManagementService,
                                fixedClock);

                sampleKiosk = Kiosk.builder()
                                .id("KIOSK-01")
                                .locationName("Cổng chính tòa nhà A")
                                .secretTokenHash("hashed-token-123")
                                .isActive(true)
                                .build();

                sampleUser = User.builder()
                                .id(100L)
                                .employeeCode("NV-1042")
                                .fullName("Nguyễn Văn A")
                                .email("nva@fas.com")
                                .role(Role.EMPLOYEE)
                                .status(EmployeeStatus.ACTIVE)
                                .build();
        }

        @Nested
        @DisplayName("1. Thẩm định yêu cầu & tính hợp lệ của trạm Kiosk")
        class ValidationAndKioskTests {

                @Test
                @DisplayName("Ném lỗi VALIDATION_FAILED khi request null hoặc kioskId rỗng")
                void validate_nullOrEmptyRequest_throwsException() {
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("KIOSK-01", null))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

                        KioskSyncBatchRequest emptyKioskIdReq = new KioskSyncBatchRequest(
                                        List.of(createRecord(1L, 100L, 8, 0)));
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("", emptyKioskIdReq))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
                }

                @Test
                @DisplayName("Ném lỗi VALIDATION_FAILED khi records rỗng hoặc vượt quá 50 phần tử")
                void validate_invalidRecordsSize_throwsException() {
                        KioskSyncBatchRequest emptyRecordsReq = new KioskSyncBatchRequest(Collections.emptyList());
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("KIOSK-01", emptyRecordsReq))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

                        List<OfflinePunchRecord> over50Records = new ArrayList<>();
                        for (long i = 1; i <= 51; i++) {
                                over50Records.add(createRecord(i, 100L, 8, 0));
                        }
                        KioskSyncBatchRequest over50Req = new KioskSyncBatchRequest(over50Records);
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("KIOSK-01", over50Req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
                }

                @Test
                @DisplayName("Tính số lượng bản ghi trực tiếp từ records.size()")
                void validate_recordsSize_usedDirectly() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.evaluatePunch(any(), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        KioskSyncBatchRequest req = new KioskSyncBatchRequest(List.of(createRecord(1L, 100L, 8, 0)));
                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", req);
                        assertThat(result.syncedCount()).isEqualTo(1);
                }

                @Test
                @DisplayName("Ném lỗi KIOSK_NOT_FOUND khi trạm Kiosk không tồn tại trong CSDL")
                void kiosk_notFound_throwsException() {
                        when(kioskRepository.findById("KIOSK-99")).thenReturn(Optional.empty());

                        KioskSyncBatchRequest req = new KioskSyncBatchRequest(List.of(createRecord(1L, 100L, 8, 0)));
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("KIOSK-99", req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.KIOSK_NOT_FOUND));
                }

                @Test
                @DisplayName("Ném lỗi KIOSK_UNAUTHORIZED khi trạm Kiosk đã bị vô hiệu hóa")
                void kiosk_inactive_throwsException() {
                        sampleKiosk.setIsActive(false);
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        KioskSyncBatchRequest req = new KioskSyncBatchRequest(List.of(createRecord(1L, 100L, 8, 0)));
                        assertThatThrownBy(() -> batchSyncService.processOfflineBatch("KIOSK-01", req))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED));
                }

                @Test
                @DisplayName("Cập nhật lastPingAt cho trạm Kiosk khi đồng bộ")
                void kiosk_updatesLastPingAt() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.evaluatePunch(any(), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        KioskSyncBatchRequest req = new KioskSyncBatchRequest(List.of(createRecord(1L, 100L, 8, 0)));
                        batchSyncService.processOfflineBatch("KIOSK-01", req);

                        assertThat(sampleKiosk.getLastPingAt()).isEqualTo(fixedInstant);
                        verify(kioskRepository).save(sampleKiosk);
                }
        }

        @Nested
        @DisplayName("2. Xử lý đồng bộ bù lô tối đa 50 bản ghi thành công 100% (TST-BE-011)")
        class BatchSyncFullSuccessTests {

                @Test
                @DisplayName("Tiếp nhận gói 50 bản ghi ngoại tuyến và lưu thành công 100% vào CSDL")
                void processOfflineBatch_fiftyRecords_success() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        List<OfflinePunchRecord> fiftyRecords = new ArrayList<>();
                        for (long i = 1; i <= 50; i++) {
                                User user = User.builder().id(i).employeeCode("NV-" + i).status(EmployeeStatus.ACTIVE)
                                                .build();
                                when(userRepository.findById(i)).thenReturn(Optional.of(user));
                                when(attendanceLogRepository
                                                .findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                                                eq(i), any(), any()))
                                                .thenReturn(Optional.empty());
                                when(shiftManagementService.evaluatePunch(eq(i), any(), any()))
                                                .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC",
                                                                LocalTime.of(8, 0), 15));

                                fiftyRecords.add(createRecord(i, i, 8, 0));
                        }

                        when(attendanceLogRepository.save(any(AttendanceLog.class)))
                                        .thenAnswer(inv -> inv.getArgument(0));

                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(fiftyRecords);
                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result).isNotNull();
                        assertThat(result.syncedCount()).isEqualTo(50);
                        assertThat(result.syncedLocalIds()).hasSize(50);
                        assertThat(result.failedLocalIds()).isEmpty();

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository, times(50)).save(captor.capture());

                        List<AttendanceLog> savedLogs = captor.getAllValues();
                        assertThat(savedLogs).hasSize(50);
                        assertThat(savedLogs.get(0).getIsOfflineSync()).isTrue();
                        assertThat(savedLogs.get(0).getKiosk().getId()).isEqualTo("KIOSK-01");
                        assertThat(savedLogs.get(0).getCreatedAt()).isEqualTo(fixedInstant);
                }
        }

        @Nested
        @DisplayName("3. Xử lý Idempotency chống trùng lặp & lọc nhân sự không hợp lệ")
        class IdempotencyAndInvalidUserTests {

                @Test
                @DisplayName("Bỏ qua bản ghi trùng lặp khóa tự nhiên (user_id, punch_timestamp, punch_type) và đánh dấu đã đồng bộ (idempotency)")
                void processOfflineBatch_duplicateRecord_skipped() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

                        // Giả lập bản ghi localQueueId = 1 đã tồn tại trong CSDL
                        when(attendanceLogRepository.existsByUserIdAndPunchTimestamp(eq(100L), any()))
                                        .thenReturn(true);

                        OfflinePunchRecord duplicateRecord = createRecord(1L, 100L, 8, 0);
                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(duplicateRecord));

                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);
                        assertThat(result.syncedLocalIds()).containsExactly("1");
                        assertThat(result.failedLocalIds()).isEmpty();
                        verify(attendanceLogRepository, never()).save(any(AttendanceLog.class));
                }

                @Test
                @DisplayName("Bỏ qua bản ghi của nhân viên đã thôi việc (TERMINATED) hoặc không tồn tại")
                void processOfflineBatch_terminatedOrNonExistentUser_skipped() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        // User 100L: TERMINATED
                        User terminatedUser = User.builder().id(100L).status(EmployeeStatus.TERMINATED).build();
                        when(userRepository.findById(100L)).thenReturn(Optional.of(terminatedUser));

                        // User 200L: không tồn tại
                        when(userRepository.findById(200L)).thenReturn(Optional.empty());

                        // User 300L: ACTIVE hợp lệ
                        User activeUser = User.builder().id(300L).status(EmployeeStatus.ACTIVE).build();
                        when(userRepository.findById(300L)).thenReturn(Optional.of(activeUser));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(300L), any(), any()))
                                        .thenReturn(Optional.empty());
                        when(shiftManagementService.evaluatePunch(eq(300L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        OfflinePunchRecord rec1 = createRecord(1L, 100L, 8, 0);
                        OfflinePunchRecord rec2 = createRecord(2L, 200L, 8, 5);
                        OfflinePunchRecord rec3 = createRecord(3L, 300L, 8, 10);

                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(rec1, rec2, rec3));
                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);
                        assertThat(result.syncedLocalIds()).containsExactly("3");
                        assertThat(result.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::localRecordId)
                                        .containsExactlyInAnyOrder("1", "2");
                }
        }

        @Nested
        @DisplayName("4. Xác định PunchType tuần tự và đánh giá ca kíp trong cùng lô")
        class SequentialPunchTypeTests {

                @Test
                @DisplayName("Hai lượt quẹt trong ngày của cùng một nhân viên được xác định lần lượt CHECK_IN và CHECK_OUT")
                void processOfflineBatch_sameUserMultiplePunches_sequentialTypes() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

                        // Lượt quẹt ban đầu chưa có gì trong ngày -> CHECK_IN
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty());

                        when(shiftManagementService.evaluatePunch(eq(100L), any(), eq(LocalTime.of(8, 0))))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        Shift activeShift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .build();
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), any()))
                                        .thenReturn(Optional.of(activeShift));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        // Bản ghi 1 lúc 08:00 (Check in), bản ghi 2 lúc 17:05 (Check out)
                        OfflinePunchRecord punchMorning = createRecord(101L, 100L, 8, 0);
                        OfflinePunchRecord punchEvening = createRecord(102L, 100L, 17, 5);

                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(punchMorning, punchEvening));
                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(2);

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository, times(2)).save(captor.capture());

                        List<AttendanceLog> savedLogs = captor.getAllValues();
                        assertThat(savedLogs).hasSize(2);
                        assertThat(savedLogs.get(0).getPunchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(savedLogs.get(0).getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                        assertThat(savedLogs.get(1).getPunchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(savedLogs.get(1).getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                }

                @Test
                @DisplayName("CHECK_OUT về sớm trước giờ kết thúc ca được gán trạng thái EARLY_LEAVE")
                void processOfflineBatch_checkOutEarly_assignedEarlyLeave() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        // Đã có bản ghi CHECK_IN trong ngày -> lượt tiếp theo là CHECK_OUT
                        AttendanceLog checkInLog = AttendanceLog.builder().punchType(PunchType.CHECK_IN).build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.of(checkInLog));

                        Shift activeShift = Shift.builder()
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .build();
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), any()))
                                        .thenReturn(Optional.of(activeShift));

                        // Quẹt ra lúc 16:30 (sớm hơn 17:00)
                        OfflinePunchRecord punchEarly = createRecord(105L, 100L, 16, 30);
                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(punchEarly));

                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(captor.capture());

                        AttendanceLog savedLog = captor.getValue();
                        assertThat(savedLog.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(savedLog.getStatus()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
                }
        }

        @Nested
        @DisplayName("4. Cooldown 120s, tăng ca và xử lý DataIntegrityViolationException (FINDING-BE-DOM-003, DOM-004)")
        class OfflineCooldownAndOvertimeTests {

                @Test
                @DisplayName("Từ chối bản ghi thứ 2 của cùng nhân viên nếu cách nhau dưới 120 giây (vi phạm Cooldown)")
                void processOfflineBatch_DuplicateWithin120sCooldown_Rejected() {
                        batchSyncService.clearCooldownBuffer();

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        User user = User.builder()
                                        .id(100L)
                                        .employeeCode("NV-100")
                                        .status(EmployeeStatus.ACTIVE)
                                        .build();
                        when(userRepository.findById(100L)).thenReturn(Optional.of(user));

                        when(shiftManagementService.evaluatePunch(eq(100L), any(LocalDate.class), any(LocalTime.class)))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        // 2 bản ghi chỉ cách nhau 30 giây (08:00:00 và 08:00:30)
                        OfflinePunchRecord punch1 = createRecord(1L, 100L, 8, 0);
                        OffsetDateTime punch2Time = OffsetDateTime.of(
                                        LocalDate.of(2026, 10, 11),
                                        LocalTime.of(8, 0, 30),
                                        ZoneOffset.ofHours(7));
                        OfflinePunchRecord punch2 = new OfflinePunchRecord(
                                        2L,
                                        100L,
                                        punch2Time,
                                        "VERIFICATION_FACE",
                                        BigDecimal.valueOf(0.95));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));
                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(punch1, punch2));

                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);
                        assertThat(result.syncedLocalIds()).containsExactly("1");
                        assertThat(result.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::localRecordId)
                                        .containsExactly("2");
                        assertThat(result.failedLocalIds().get(0).failureCode()).isEqualTo("COOLDOWN_ACTIVE");
                }

                @Test
                @DisplayName("Tính toán tăng ca floor quantize 15 phút khi checkout ngoại tuyến muộn 40 phút")
                void processOfflineBatch_OvertimeQuantization_Success() {
                        batchSyncService.clearCooldownBuffer();

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        User user = User.builder()
                                        .id(100L)
                                        .employeeCode("NV-100")
                                        .status(EmployeeStatus.ACTIVE)
                                        .build();
                        when(userRepository.findById(100L)).thenReturn(Optional.of(user));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        Shift shift = Shift.builder()
                                        .id(1L)
                                        .shiftCode("CA-HC")
                                        .startTime(LocalTime.of(8, 0))
                                        .endTime(LocalTime.of(17, 0))
                                        .build();
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class)))
                                        .thenReturn(Optional.of(shift));

                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.of(AttendanceLog.builder()
                                                        .punchType(PunchType.CHECK_IN)
                                                        .build()));

                        // Checkout lúc 17:40 (vượt 40 phút -> quantize 15m thành 30m OT)
                        OfflinePunchRecord checkout = createRecord(10L, 100L, 17, 40);
                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(checkout));

                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(captor.capture());

                        AttendanceLog saved = captor.getValue();
                        assertThat(saved.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
                        assertThat(saved.getOvertimeMinutes()).isEqualTo(30);
                }

                @Test
                @DisplayName("Lưu bản ghi đơn lẻ từng lượt qua save() trong REQUIRES_NEW transaction")
                void processOfflineBatch_SavePerRecord_Success() {
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));

                        User user = User.builder()
                                        .id(100L)
                                        .employeeCode("NV-100")
                                        .status(EmployeeStatus.ACTIVE)
                                        .build();
                        when(userRepository.findById(100L)).thenReturn(Optional.of(user));

                        when(shiftManagementService.evaluatePunch(eq(100L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));

                        OfflinePunchRecord record = createRecord(5L, 100L, 8, 0);
                        KioskSyncBatchRequest request = new KioskSyncBatchRequest(List.of(record));

                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        BatchSyncResult result = batchSyncService.processOfflineBatch("KIOSK-01", request);

                        assertThat(result.syncedCount()).isEqualTo(1);
                        assertThat(result.syncedLocalIds()).contains("5");
                        verify(attendanceLogRepository).save(any(AttendanceLog.class));
                }

                @Test
                @DisplayName("Bản ghi thuộc kỳ công đã chốt (PERIOD_LOCKED) -> Đưa vào failedLocalIds và ghi DLQ")
                void processOfflineBatch_LockedPeriod_RoutedToFailedLocalIds() {
                        PayrollPeriodService mockPayrollPeriodService = mock(PayrollPeriodService.class);
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        UserAdvisoryLockService advisoryLockService = mock(UserAdvisoryLockService.class);
                        TimelineEngine mockTimelineEngine = mock(TimelineEngine.class);
                        CooldownManager mockCooldownManager = mock(CooldownManager.class);
                        when(mockCooldownManager.getCooldownSeconds()).thenReturn(120L);

                        OfflineBatchSyncService serviceWithPayroll = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        mockPayrollPeriodService,
                                        conflictRepo,
                                        advisoryLockService,
                                        mockTimelineEngine,
                                        mockCooldownManager,
                                        (TransactionTemplate) null,
                                        fixedClock);

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

                        OfflinePunchRecord lockedRecord = createRecord(21L, 100L, 8, 0);
                        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Kỳ công đã chốt"))
                                        .when(mockPayrollPeriodService)
                                        .assertPeriodNotLocked(eq(lockedRecord.punchTimestamp().toInstant()), any(ZoneId.class));

                        BatchSyncResult result = serviceWithPayroll.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(lockedRecord)));

                        assertThat(result.syncedCount()).isEqualTo(0);
                        assertThat(result.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::localRecordId)
                                        .containsExactly("21");
                        verify(advisoryLockService).lockForUser(100L);
                        verify(conflictRepo).save(argThat(c ->
                                "21".equals(c.getLocalRecordId())
                                        && "PERIOD_LOCKED".equals(c.getFailureCode())
                                        && c.getStatus() == OfflineSyncConflictStatus.OPEN));
                        verify(attendanceLogRepository, never()).save(any(AttendanceLog.class));
                }

                @Test
                @DisplayName("Offline PIN đang trong cửa sổ khóa hoặc verifier lỗi thời -> đưa vào DLQ")
                void processOfflineBatch_OfflinePinPostVerification_RoutesConflictsToDlq() {
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        UserAdvisoryLockService advisoryLockService = mock(UserAdvisoryLockService.class);
                        OfflineBatchSyncService pinService = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        null,
                                        conflictRepo,
                                        advisoryLockService,
                                        null,
                                        null,
                                        (TransactionTemplate) null,
                                        fixedClock);

                        Instant pinLockedAt = Instant.parse("2026-10-11T01:00:00Z");
                        Instant pinUpdatedAt = Instant.parse("2026-10-11T02:00:00Z");
                        User lockedUser = User.builder()
                                        .id(100L)
                                        .employeeCode("NV-100")
                                        .status(EmployeeStatus.ACTIVE)
                                        .pinLockedAt(pinLockedAt)
                                        .pinUpdatedAt(pinUpdatedAt)
                                        .build();

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(lockedUser));

                        OfflinePunchRecord lockedPinPunch = new OfflinePunchRecord(
                                        "pin-1", null, null, 100L,
                                        OffsetDateTime.parse("2026-10-11T01:05:00Z"),
                                        "VERIFICATION_PIN", null, true,
                                        OffsetDateTime.parse("2026-10-11T00:00:00Z"), 0L, null);

                        OfflinePunchRecord staleVerifierPunch = new OfflinePunchRecord(
                                        "pin-2", null, null, 100L,
                                        OffsetDateTime.parse("2026-10-11T03:00:00Z"),
                                        "VERIFICATION_PIN", null, true,
                                        OffsetDateTime.parse("2026-10-11T01:30:00Z"), 0L, null);

                        BatchSyncResult result = pinService.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(lockedPinPunch, staleVerifierPunch)));

                        assertThat(result.syncedCount()).isEqualTo(0);
                        assertThat(result.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::failureCode)
                                        .containsExactly("OFFLINE_PIN_LOCKED", "STALE_OFFLINE_PIN_VERIFIER");
                        verify(conflictRepo, times(2)).save(any(OfflineSyncConflict.class));
                }

                @Test
                @DisplayName("Lô offline ca qua đêm (CHECK_IN D 22:00 và CHECK_OUT D+1 06:00) -> Phân loại đúng CHECK_IN và CHECK_OUT")
                void processOfflineBatch_OvernightCrossMidnightInSameBatch_ClassifiesCheckOutCorrectly() {
                        Clock postNightClock = Clock.fixed(Instant.parse("2026-10-12T01:00:00Z"), ZoneId.of("UTC"));
                        OfflineBatchSyncService overnightService = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        null,
                                        postNightClock);

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty());

                        Shift nightShift = Shift.builder()
                                        .id(10L)
                                        .shiftCode("CA-DEM")
                                        .startTime(LocalTime.of(22, 0))
                                        .endTime(LocalTime.of(6, 0))
                                        .isOvernight(true)
                                        .build();
                        when(shiftManagementService.evaluatePunch(eq(100L), eq(LocalDate.of(2026, 10, 10)),
                                        eq(LocalTime.of(22, 0))))
                                        .thenReturn(ShiftEvaluationResult.onTime(10L, "CA-DEM", LocalTime.of(22, 0), 15));
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), eq(LocalDate.of(2026, 10, 10))))
                                        .thenReturn(Optional.of(nightShift));

                        OfflinePunchRecord checkInNight = new OfflinePunchRecord(
                                        31L, 100L,
                                        OffsetDateTime.of(2026, 10, 10, 22, 0, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", BigDecimal.valueOf(0.95));
                        OfflinePunchRecord checkOutMorning = new OfflinePunchRecord(
                                        32L, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 6, 0, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", BigDecimal.valueOf(0.95));

                        BatchSyncResult result = overnightService.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(checkInNight, checkOutMorning)));

                        assertThat(result.syncedCount()).isEqualTo(2);

                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository, times(2)).save(captor.capture());
                        List<AttendanceLog> savedLogs = captor.getAllValues();
                        assertThat(savedLogs).hasSize(2);
                        assertThat(savedLogs.get(0).getPunchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(savedLogs.get(1).getPunchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(savedLogs.get(1).getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
                }

                @Test
                @DisplayName("Idempotency qua header/item key, conflict DLQ đã tồn tại (OPEN vs RESOLVED_MANUAL), future timestamp, invalid timezone và userId <= 0")
                @SuppressWarnings("unchecked")
                void processOfflineBatch_DlqIdempotencyFutureInvalidTimezoneAndInvalidUserId() {
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        UserAdvisoryLockService advisoryLockService = mock(UserAdvisoryLockService.class);
                        TimelineEngine mockTimelineEngine = mock(TimelineEngine.class);
                        CooldownManager mockCooldownManager = mock(CooldownManager.class);
                        when(mockCooldownManager.getCooldownSeconds()).thenReturn(120L);

                        OfflineBatchSyncService fullService = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        null,
                                        conflictRepo,
                                        advisoryLockService,
                                        mockTimelineEngine,
                                        mockCooldownManager,
                                        (TransactionTemplate) null,
                                        fixedClock);

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

                        // 1. Invalid userId <= 0
                        OfflinePunchRecord invalidUserRec = createRecord(900L, 0L, 8, 0);

                        // 2. Invalid timezone
                        OfflinePunchRecord badTzRec = new OfflinePunchRecord(
                                        "bad-tz", null, null, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 8, 0, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Invalid/Timezone",
                                        false, null, 0L, BigDecimal.valueOf(0.95));

                        // 3. Idempotency key already exists in DB
                        OfflinePunchRecord idempKeyRec = new OfflinePunchRecord(
                                        "idemp-1", null, "key-1", 100L,
                                        OffsetDateTime.of(2026, 10, 11, 8, 5, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh",
                                        false, null, 0L, BigDecimal.valueOf(0.95));
                        when(attendanceLogRepository.existsByUserIdAndPunchTimestamp(eq(100L), any())).thenReturn(false);
                        when(attendanceLogRepository.findAll(any(Specification.class)))
                                        .thenReturn(List.of(AttendanceLog.builder().id(1L).build()))
                                        .thenReturn(Collections.emptyList());

                        // 4. Existing OPEN conflict -> returned as failed without re-saving
                        OfflinePunchRecord openConflictRec = createRecord(901L, 100L, 8, 10);
                        lenient().when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "bad-tz"))
                                        .thenReturn(Optional.empty());
                        lenient().when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "future-1"))
                                        .thenReturn(Optional.empty());
                        lenient().when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "901"))
                                        .thenReturn(Optional.of(OfflineSyncConflict.builder()
                                                        .status(OfflineSyncConflictStatus.OPEN)
                                                        .failureCode("PERIOD_LOCKED")
                                                        .failureDetail("Locked")
                                                        .build()));

                        // 5. Existing RESOLVED_MANUAL conflict -> idempotent synced
                        OfflinePunchRecord resolvedConflictRec = createRecord(902L, 100L, 8, 15);
                        lenient().when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "902"))
                                        .thenReturn(Optional.of(OfflineSyncConflict.builder()
                                                        .status(OfflineSyncConflictStatus.RESOLVED_MANUAL)
                                                        .failureCode("PERIOD_LOCKED")
                                                        .build()));

                        // 6. Future timestamp (> fixedInstant + 2m) -> FUTURE_TIMESTAMP DLQ
                        OfflinePunchRecord futureRec = new OfflinePunchRecord(
                                        "future-1", null, null, 100L,
                                        OffsetDateTime.ofInstant(fixedInstant.plusSeconds(300), ZoneOffset.UTC),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh",
                                        false, null, 0L, BigDecimal.valueOf(0.95));

                        BatchSyncResult result = fullService.processOfflineBatch(
                                        "KIOSK-01",
                                        new KioskSyncBatchRequest(List.of(
                                                        invalidUserRec, badTzRec, idempKeyRec,
                                                        openConflictRec, resolvedConflictRec, futureRec)),
                                        "hdr-key");

                        assertThat(result.syncedCount()).isEqualTo(2);
                        assertThat(result.syncedLocalIds()).containsExactlyInAnyOrder("idemp-1", "902");
                        assertThat(result.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::failureCode)
                                        .containsExactlyInAnyOrder(
                                                        "VALIDATION_FAILED",
                                                        "INVALID_TIMEZONE",
                                                        "PERIOD_LOCKED",
                                                        "FUTURE_TIMESTAMP");
                        verify(conflictRepo, times(2)).save(any(OfflineSyncConflict.class));
                }

                @Test
                @DisplayName("Offline PIN hợp lệ được chấp nhận, lưu KIOSK_PIN, gọi TimelineEngine và CooldownManager")
                void processOfflineBatch_ValidOfflinePin_SucceedsAndTriggersTimelineAndCooldown() {
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        UserAdvisoryLockService advisoryLockService = mock(UserAdvisoryLockService.class);
                        TimelineEngine mockTimelineEngine = mock(TimelineEngine.class);
                        CooldownManager mockCooldownManager = mock(CooldownManager.class);
                        when(mockCooldownManager.getCooldownSeconds()).thenReturn(120L);

                        OfflineBatchSyncService pinService = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        null,
                                        conflictRepo,
                                        advisoryLockService,
                                        mockTimelineEngine,
                                        mockCooldownManager,
                                        (TransactionTemplate) null,
                                        fixedClock);

                        User pinUser = User.builder()
                                        .id(100L)
                                        .employeeCode("NV-100")
                                        .status(EmployeeStatus.ACTIVE)
                                        .pinUpdatedAt(Instant.parse("2026-10-10T00:00:00Z"))
                                        .build();

                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(pinUser));
                        when(shiftManagementService.evaluatePunch(eq(100L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        OfflinePunchRecord validPinPunch = new OfflinePunchRecord(
                                        "pin-ok", null, null, 100L,
                                        OffsetDateTime.parse("2026-10-11T08:00:00+07:00"),
                                        "VERIFICATION_PIN", "Asia/Ho_Chi_Minh", true,
                                        OffsetDateTime.parse("2026-10-10T01:00:00Z"), 0L, null);

                        BatchSyncResult result = pinService.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(validPinPunch)));

                        assertThat(result.syncedCount()).isEqualTo(1);
                        ArgumentCaptor<AttendanceLog> captor = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(captor.capture());
                        assertThat(captor.getValue().getCaptureSource()).isEqualTo(CaptureSource.KIOSK_PIN);
                        assertThat(captor.getValue().getOfflinePinVerified()).isTrue();
                        verify(mockTimelineEngine).reevaluate(eq(100L), eq(LocalDate.of(2026, 10, 11)), any(ZoneId.class));
                        verify(mockCooldownManager).recordPunchAfterCommit(
                                        eq(100L), eq(LocalDate.of(2026, 10, 11)), any(Instant.class),
                                        eq(PunchType.CHECK_IN), eq("KIOSK-01"));
                }

                @Test
                @DisplayName("Kills surviving mutants: sorting, DB/exact cooldown, conflict persistence, overnight yesterday lookup, zones, idempotency keys, tx manager")
                void processOfflineBatch_MutationBoundaryAndDbCooldownTests() {
                        OfflineSyncConflictRepository conflictRepo = mock(OfflineSyncConflictRepository.class);
                        UserAdvisoryLockService advisoryLockService = mock(UserAdvisoryLockService.class);
                        CooldownManager mockCooldownManager = mock(CooldownManager.class);
                        PayrollPeriodService mockPayrollService = mock(PayrollPeriodService.class);
                        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
                        when(txManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
                        when(mockCooldownManager.getCooldownSeconds()).thenReturn(0L);

                        OfflineBatchSyncService service = new OfflineBatchSyncService(
                                        attendanceLogRepository,
                                        kioskRepository,
                                        userRepository,
                                        shiftManagementService,
                                        mockPayrollService,
                                        conflictRepo,
                                        advisoryLockService,
                                        null,
                                        mockCooldownManager,
                                        txManager);

                        // Unsorted punches in same batch: 17:05 first, 08:00 second -> must sort chronologically
                        Shift dayShift = Shift.builder()
                                        .id(1L).shiftCode("CA-HC").startTime(LocalTime.of(8, 0)).endTime(LocalTime.of(17, 0))
                                        .build();
                        when(kioskRepository.findById("KIOSK-01")).thenReturn(Optional.of(sampleKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
                        when(shiftManagementService.evaluatePunch(eq(100L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), any()))
                                        .thenReturn(Optional.of(dayShift));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));

                        OfflinePunchRecord evening = new OfflinePunchRecord(
                                        "ev-1", null, "item-key-ev", 100L,
                                        OffsetDateTime.of(2026, 10, 11, 17, 5, 0, 0, ZoneOffset.ofHours(7)),
                                        null, "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95));
                        OfflinePunchRecord morning = new OfflinePunchRecord(
                                        "mo-1", null, null, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 8, 0, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95));

                        BatchSyncResult sortedResult = service.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(evening, morning)), "hdr-1");
                        assertThat(sortedResult.syncedCount()).isEqualTo(2);
                        ArgumentCaptor<AttendanceLog> cap = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository, times(2)).save(cap.capture());
                        assertThat(cap.getAllValues().get(0).getPunchType()).isEqualTo(PunchType.CHECK_IN);
                        assertThat(cap.getAllValues().get(0).getIdempotencyKey()).isEqualTo("hdr-1:mo-1");
                        assertThat(cap.getAllValues().get(0).getCaptureSource()).isEqualTo(CaptureSource.KIOSK_FACE);
                        assertThat(cap.getAllValues().get(1).getPunchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(cap.getAllValues().get(1).getIdempotencyKey()).isEqualTo("item-key-ev");
                        verify(txManager, atLeastOnce()).commit(any());

                        // Exact 120s cooldown boundary (configured=0 falls back to 120s) -> ALLOWED
                        clearInvocations(attendanceLogRepository, conflictRepo);
                        OfflinePunchRecord p1 = new OfflinePunchRecord(
                                        "cd-1", null, null, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 9, 0, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95));
                        OfflinePunchRecord p2Exact120 = new OfflinePunchRecord(
                                        "cd-2", null, null, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 9, 2, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95));
                        BatchSyncResult cdBoundary = service.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(p1, p2Exact120)));
                        assertThat(cdBoundary.syncedCount()).isEqualTo(2);

                        // DB cooldown blocks punch within 120s of existing DB log and persists conflict
                        Instant dbExistingTs = OffsetDateTime.of(
                                        2026, 10, 11, 10, 0, 0, 0, ZoneOffset.ofHours(7)).toInstant();
                        AttendanceLog nearbyDbLog = AttendanceLog.builder().id(99L).punchTimestamp(dbExistingTs).build();
                        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                                        eq(100L), any(), any(), any()))
                                        .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(nearbyDbLog)));

                        OfflinePunchRecord blockedByDb = new OfflinePunchRecord(
                                        "db-cd-1", null, null, 100L,
                                        OffsetDateTime.of(2026, 10, 11, 10, 1, 0, 0, ZoneOffset.ofHours(7)),
                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95));
                        BatchSyncResult dbBlockedResult = service.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(blockedByDb)));
                        assertThat(dbBlockedResult.failedLocalIds())
                                        .extracting(KioskSyncFailedItem::failureCode)
                                        .containsExactly("COOLDOWN_ACTIVE");
                        verify(conflictRepo).save(argThat(c -> "COOLDOWN_ACTIVE".equals(c.getFailureCode())));

                        // Existing conflict already in repo -> persistConflictIdempotently does NOT duplicate save
                        clearInvocations(conflictRepo);
                        User inactiveUser = User.builder().id(200L).status(EmployeeStatus.TERMINATED).build();
                        when(userRepository.findById(200L)).thenReturn(Optional.of(inactiveUser));
                        when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "inact-new")).thenReturn(Optional.empty());
                        when(conflictRepo.findByKioskIdAndLocalRecordId("KIOSK-01", "inact-dup"))
                                        .thenReturn(Optional.of(OfflineSyncConflict.builder()
                                                        .status(OfflineSyncConflictStatus.OPEN)
                                                        .failureCode("USER_INACTIVE").build()));
                        service.processOfflineBatch("KIOSK-01", new KioskSyncBatchRequest(List.of(
                                        new OfflinePunchRecord("inact-new", null, null, 200L,
                                                        OffsetDateTime.of(2026, 10, 11, 8, 0, 0, 0, ZoneOffset.ofHours(7)),
                                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95)),
                                        new OfflinePunchRecord("inact-dup", null, null, 200L,
                                                        OffsetDateTime.of(2026, 10, 11, 8, 5, 0, 0, ZoneOffset.ofHours(7)),
                                                        "VERIFICATION_FACE", "Asia/Ho_Chi_Minh", false, null, 0L, BigDecimal.valueOf(0.95)))));
                        verify(conflictRepo, times(1)).save(argThat(c -> "USER_INACTIVE".equals(c.getFailureCode())));

                        // Non-PERIOD_LOCKED ApiException propagates out of assertPeriodNotLocked
                        doThrow(new ApiException(ApiErrorCode.VALIDATION_FAILED, "Boom"))
                                        .when(mockPayrollService).assertPeriodNotLocked(any(Instant.class), any(ZoneId.class));
                        OfflinePunchRecord errRec = createRecord(501L, 100L, 11, 0);
                        assertThatThrownBy(() -> service.processOfflineBatch(
                                        "KIOSK-01", new KioskSyncBatchRequest(List.of(errRec))))
                                        .isInstanceOf(ApiException.class)
                                        .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                                                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
                }

                @Test
                @DisplayName("Kills surviving mutants: yesterday overnight DB lookup within/beyond window and site timezone resolution")
                void processOfflineBatch_YesterdayOvernightAndSiteTimezoneTests() {
                        Clock clockAfterNight = Clock.fixed(Instant.parse("2026-10-12T05:00:00Z"), ZoneId.of("UTC"));
                        OfflineBatchSyncService service = new OfflineBatchSyncService(
                                        attendanceLogRepository, kioskRepository, userRepository,
                                        shiftManagementService, null, clockAfterNight);

                        Site utcSite = Site.builder().id(1L).timezone("UTC").build();
                        Kiosk utcKiosk = Kiosk.builder().id("KIOSK-UTC").isActive(true).site(utcSite).build();
                        User siteUser = User.builder().id(100L).status(EmployeeStatus.ACTIVE).site(utcSite).build();
                        Shift nightShift = Shift.builder()
                                        .id(10L).shiftCode("CA-DEM").startTime(LocalTime.of(22, 0)).endTime(LocalTime.of(6, 0))
                                        .isOvernight(true).maxPairingWindowHours(10).build();

                        when(kioskRepository.findById("KIOSK-UTC")).thenReturn(Optional.of(utcKiosk));
                        when(userRepository.findById(100L)).thenReturn(Optional.of(siteUser));
                        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(i -> i.getArgument(0));
                        when(shiftManagementService.findActiveShiftForUser(eq(100L), eq(LocalDate.of(2026, 10, 10))))
                                        .thenReturn(Optional.of(nightShift));

                        // Today empty, yesterday has CHECK_IN at 22:00 UTC -> checkout at 06:00 UTC (8h <= 10h) is CHECK_OUT
                        AttendanceLog yesterdayCheckIn = AttendanceLog.builder()
                                        .punchType(PunchType.CHECK_IN)
                                        .punchTimestamp(Instant.parse("2026-10-10T22:00:00Z")).build();
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty())
                                        .thenReturn(Optional.of(yesterdayCheckIn));

                        OfflinePunchRecord withinWindow = new OfflinePunchRecord(
                                        "night-in-win", null, null, 100L,
                                        OffsetDateTime.parse("2026-10-11T06:00:00Z"),
                                        "VERIFICATION_FACE", null, false, null, 0L, BigDecimal.valueOf(0.95));
                        service.processOfflineBatch("KIOSK-UTC", new KioskSyncBatchRequest(List.of(withinWindow)));

                        ArgumentCaptor<AttendanceLog> cap = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(cap.capture());
                        assertThat(cap.getValue().getPunchType()).isEqualTo(PunchType.CHECK_OUT);
                        assertThat(cap.getValue().getSiteTimezone()).isEqualTo("UTC");

                        // Beyond maxPairingWindowHours (11h > 10h) -> classified as new CHECK_IN
                        clearInvocations(attendanceLogRepository);
                        when(attendanceLogRepository.findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                                        eq(100L), any(), any()))
                                        .thenReturn(Optional.empty())
                                        .thenReturn(Optional.of(yesterdayCheckIn));
                        when(shiftManagementService.evaluatePunch(eq(100L), any(), any()))
                                        .thenReturn(ShiftEvaluationResult.onTime(10L, "CA-DEM", LocalTime.of(22, 0), 15));

                        OfflinePunchRecord beyondWindow = new OfflinePunchRecord(
                                        "night-out-win", null, null, 100L,
                                        OffsetDateTime.parse("2026-10-11T09:00:00Z"),
                                        "VERIFICATION_FACE", null, false, null, 0L, BigDecimal.valueOf(0.95));
                        service.processOfflineBatch("KIOSK-UTC", new KioskSyncBatchRequest(List.of(beyondWindow)));

                        ArgumentCaptor<AttendanceLog> cap2 = ArgumentCaptor.forClass(AttendanceLog.class);
                        verify(attendanceLogRepository).save(cap2.capture());
                        assertThat(cap2.getValue().getPunchType()).isEqualTo(PunchType.CHECK_IN);
                }
        }

        private OfflinePunchRecord createRecord(Long localQueueId, Long employeeId, int hour, int minute) {
                OffsetDateTime timestamp = OffsetDateTime.of(
                                LocalDate.of(2026, 10, 11),
                                LocalTime.of(hour, minute),
                                ZoneOffset.ofHours(7));
                return new OfflinePunchRecord(
                                localQueueId,
                                employeeId,
                                timestamp,
                                "VERIFICATION_FACE",
                                BigDecimal.valueOf(0.9234));
        }
}

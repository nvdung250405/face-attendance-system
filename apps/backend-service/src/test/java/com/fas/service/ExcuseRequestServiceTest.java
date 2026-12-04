package com.fas.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fas.api.dto.request.ApproveExcuseRequest;
import com.fas.api.dto.request.RejectExcuseRequest;
import com.fas.api.dto.request.SubmitExcuseRequest;
import com.fas.api.dto.response.ExcuseRequestResponse;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.ExcuseRequest;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AttendanceModificationHistoryRepository;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.ExcuseRequestRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử đơn vị toàn diện cho {@link ExcuseRequestService} (TASK-BE-030, BLD-BE-025, TST-BE-026).
 */
@ExtendWith(MockitoExtension.class)
class ExcuseRequestServiceTest {

    @Mock
    private ExcuseRequestRepository excuseRequestRepository;

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private ShiftManagementService shiftManagementService;

    @Mock
    private AttendanceModificationHistoryRepository modificationHistoryRepository;

    @Mock
    private UserAdvisoryLockService userAdvisoryLockService;

    @Mock
    private TimelineEngine timelineEngine;

    @Mock
    private NotificationService notificationService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private final Instant fixedNow = Instant.parse("2026-10-10T10:00:00Z");
    private final Clock clock = Clock.fixed(fixedNow, ZoneId.of("UTC"));

    private ExcuseRequestService service;
    private ExcuseRequestService fullService;

    private User employee;
    private User otherEmployee;
    private User hrManager;
    private User adminUser;
    private AttendanceLog sampleLog;

    @BeforeEach
    void setUp() {
        service = new ExcuseRequestService(
                excuseRequestRepository,
                attendanceLogRepository,
                userRepository,
                auditLogRepository,
                objectMapper,
                payrollPeriodService,
                clock
        );
        fullService = new ExcuseRequestService(
                excuseRequestRepository,
                attendanceLogRepository,
                userRepository,
                auditLogRepository,
                objectMapper,
                payrollPeriodService,
                shiftManagementService,
                modificationHistoryRepository,
                userAdvisoryLockService,
                timelineEngine,
                notificationService,
                clock
        );

        employee = User.builder()
                .id(101L)
                .employeeCode("NV-1042")
                .fullName("Ngô Văn Dũng")
                .email("dung@company.com")
                .role(Role.EMPLOYEE)
                .build();

        otherEmployee = User.builder()
                .id(102L)
                .employeeCode("NV-1043")
                .fullName("Trần Thị Mai")
                .email("mai@company.com")
                .role(Role.EMPLOYEE)
                .build();

        hrManager = User.builder()
                .id(201L)
                .employeeCode("HR-001")
                .fullName("Lê Quản Trị")
                .email("hr@company.com")
                .role(Role.HR_MANAGER)
                .build();

        adminUser = User.builder()
                .id(301L)
                .employeeCode("ADM-001")
                .fullName("Admin Hệ Thống")
                .email("  ")
                .role(Role.ADMIN)
                .build();

        sampleLog = AttendanceLog.builder()
                .id(501L)
                .user(employee)
                .punchTimestamp(fixedNow.minus(Duration.ofDays(2))) // 2 ngày trước
                .punchType(PunchType.CHECK_IN)
                .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                .status(AttendanceStatus.LATE)
                .lateMinutes(15)
                .build();
    }

    @Nested
    @DisplayName("1. Nộp đơn giải trình công (submitExcuseRequest)")
    class SubmitExcuseRequestTests {

        @Test
        @DisplayName("Nộp đơn thành công cho bản ghi của chính mình trong 30 ngày -> Tạo đơn PENDING")
        void submitExcuseRequest_Success() {
            Instant requestedTime = fixedNow.minus(Duration.ofDays(2)).minus(Duration.ofMinutes(15));
            SubmitExcuseRequest request = new SubmitExcuseRequest(
                    sampleLog.getId(),
                    "Máy quét nhận diện trễ do ngược sáng",
                    requestedTime
            );

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));
            when(excuseRequestRepository.existsByAttendanceLogIdAndStatus(sampleLog.getId(), ExcuseRequestStatus.PENDING))
                    .thenReturn(false);

            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(invocation -> {
                ExcuseRequest req = invocation.getArgument(0);
                req.setId(888L);
                return req;
            });

            ExcuseRequestResponse response = service.submitExcuseRequest(employee.getId(), request);

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo(888L);
            assertThat(response.userId()).isEqualTo(employee.getId());
            assertThat(response.attendanceLogId()).isEqualTo(sampleLog.getId());
            assertThat(response.status()).isEqualTo(ExcuseRequestStatus.PENDING);
            assertThat(response.reason()).isEqualTo("Máy quét nhận diện trễ do ngược sáng");
            assertThat(response.requestedPunchTimestamp()).isEqualTo(requestedTime);

            verify(excuseRequestRepository).save(any(ExcuseRequest.class));
        }

        @Test
        @DisplayName("Từ chối khi không tìm thấy nhân viên -> 404 EMPLOYEE_NOT_FOUND")
        void submitExcuseRequest_EmployeeNotFound() {
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.submitExcuseRequest(999L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("Từ chối khi không tìm thấy bản ghi điểm danh -> 404 RESOURCE_NOT_FOUND")
        void submitExcuseRequest_AttendanceLogNotFound() {
            SubmitExcuseRequest request = new SubmitExcuseRequest(999L, "Lý do", null);
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Từ chối khi nộp đơn cho bản ghi của người khác -> 404 RESOURCE_NOT_FOUND")
        void submitExcuseRequest_NotOwnedLog_Throws404() {
            sampleLog.setUser(otherEmployee); // Gán bản ghi cho nhân viên khác
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối khi bản ghi điểm danh quá 30 ngày -> 400 EXCUSE_WINDOW_EXPIRED")
        void submitExcuseRequest_OlderThan30Days_Throws400() {
            sampleLog.setPunchTimestamp(fixedNow.minus(Duration.ofDays(31))); // 31 ngày trước
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_WINDOW_EXPIRED));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Chấp nhận khi bản ghi điểm danh nằm chính xác trong 30 ngày (boundary)")
        void submitExcuseRequest_ExactlyWithin30Days_Success() {
            sampleLog.setPunchTimestamp(fixedNow.minus(Duration.ofDays(29)).minus(Duration.ofHours(23)));
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));
            when(excuseRequestRepository.existsByAttendanceLogIdAndStatus(sampleLog.getId(), ExcuseRequestStatus.PENDING))
                    .thenReturn(false);
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(invocation -> invocation.getArgument(0));

            ExcuseRequestResponse res = service.submitExcuseRequest(employee.getId(), request);
            assertThat(res.status()).isEqualTo(ExcuseRequestStatus.PENDING);
        }

        @Test
        @DisplayName("Từ chối khi đã có đơn PENDING cho lượt điểm danh đó -> 409 EXCUSE_ALREADY_PENDING")
        void submitExcuseRequest_AlreadyPending_Throws409() {
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));
            when(excuseRequestRepository.existsByAttendanceLogIdAndStatus(sampleLog.getId(), ExcuseRequestStatus.PENDING))
                    .thenReturn(true);

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PENDING));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối khi kỳ công đã bị chốt -> 409 PERIOD_LOCKED")
        void submitExcuseRequest_LockedPeriod_Throws409() {
            SubmitExcuseRequest request = new SubmitExcuseRequest(sampleLog.getId(), "Lý do", null);

            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(attendanceLogRepository.findById(sampleLog.getId())).thenReturn(Optional.of(sampleLog));
            doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Kỳ công đã bị chốt"))
                    .when(payrollPeriodService).assertPeriodNotLocked(eq(sampleLog.getPunchTimestamp()), any(ZoneId.class));

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối ADJUST_PUNCH khi attendanceLogId null -> 400 VALIDATION_FAILED")
        void submitExcuseRequest_AdjustWithoutLogId_Throws400() {
            SubmitExcuseRequest request = new SubmitExcuseRequest(
                    ExcuseType.ADJUST_PUNCH, null, null, PunchType.CHECK_IN, "Lý do", fixedNow);
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));

            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("Nộp đơn MISSING_PUNCH thành công và kiểm tra các nhánh lỗi MISSING_PUNCH")
        void submitExcuseRequest_MissingPunch_SuccessAndGuards() {
            employee.setSite(Site.builder().id(1L).timezone("Invalid/Zone").build());
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));

            // Null requestedPunchTimestamp -> 400
            SubmitExcuseRequest noTs = new SubmitExcuseRequest(
                    ExcuseType.MISSING_PUNCH, null, null, null, "Quên chấm công", null);
            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), noTs))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            // Older than 30 days -> 400 EXCUSE_WINDOW_EXPIRED
            SubmitExcuseRequest expired = new SubmitExcuseRequest(
                    null, null, null, null, "Quá hạn", fixedNow.minus(Duration.ofDays(31)));
            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), expired))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.EXCUSE_WINDOW_EXPIRED));

            // Duplicate PENDING MISSING_PUNCH on same targetDate & punchType -> 409
            Instant ts = fixedNow.minus(Duration.ofDays(1));
            LocalDate inferredDate = ts.atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate();
            ExcuseRequest existingPending = ExcuseRequest.builder()
                    .id(700L)
                    .excuseType(ExcuseType.MISSING_PUNCH)
                    .targetDate(inferredDate)
                    .punchType(PunchType.CHECK_IN)
                    .build();
            when(excuseRequestRepository.findByUserIdAndStatus(employee.getId(), ExcuseRequestStatus.PENDING, Pageable.unpaged()))
                    .thenReturn(new PageImpl<>(List.of(existingPending)));

            SubmitExcuseRequest dup = new SubmitExcuseRequest(
                    null, null, null, null, "  Quên check-in  ", ts);
            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), dup))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PENDING));

            // Different punchType (CHECK_OUT) succeeds
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(inv -> {
                ExcuseRequest r = inv.getArgument(0);
                r.setId(701L);
                return r;
            });
            SubmitExcuseRequest valid = new SubmitExcuseRequest(
                    ExcuseType.MISSING_PUNCH, null, null, PunchType.CHECK_OUT, "  Quên check-out  ", ts);
            ExcuseRequestResponse res = service.submitExcuseRequest(employee.getId(), valid);

            assertThat(res.id()).isEqualTo(701L);
            assertThat(res.excuseType()).isEqualTo(ExcuseType.MISSING_PUNCH);
            assertThat(res.punchType()).isEqualTo(PunchType.CHECK_OUT);
            assertThat(res.targetDate()).isEqualTo(inferredDate);
            assertThat(res.reason()).isEqualTo("Quên check-out");
        }

        @Test
        @DisplayName("Từ chối MISSING_PUNCH khi kỳ công đã chốt -> 409 PERIOD_LOCKED")
        void submitExcuseRequest_MissingPunchLockedPeriod_Throws409() {
            Instant ts = fixedNow.minus(Duration.ofDays(1));
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"))
                    .when(payrollPeriodService).assertPeriodNotLocked(eq(ts), any(ZoneId.class));

            SubmitExcuseRequest req = new SubmitExcuseRequest(
                    ExcuseType.MISSING_PUNCH, null, LocalDate.of(2026, 10, 9), PunchType.CHECK_IN, "Quên", ts);
            assertThatThrownBy(() -> service.submitExcuseRequest(employee.getId(), req))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        }
    }

    @Nested
    @DisplayName("2. Tra cứu danh sách đơn giải trình")
    class QueryExcuseRequestTests {

        @Test
        @DisplayName("Nhân viên tra cứu đơn của chính mình -> Phân trang thành công")
        void getEmployeeExcuseRequests_Success() {
            Pageable pageable = PageRequest.of(0, 10);
            ExcuseRequest r1 = ExcuseRequest.builder().id(1L).user(employee).reason("Lý do 1").build();
            ExcuseRequest r2 = ExcuseRequest.builder().id(2L).user(employee).reason("Lý do 2").build();

            when(userRepository.existsById(employee.getId())).thenReturn(true);
            when(excuseRequestRepository.findByUserId(employee.getId(), pageable))
                    .thenReturn(new PageImpl<>(List.of(r1, r2), pageable, 2));

            Page<ExcuseRequestResponse> page = service.getEmployeeExcuseRequests(employee.getId(), pageable);

            assertThat(page.getTotalElements()).isEqualTo(2);
            assertThat(page.getContent()).extracting(res -> res.id()).containsExactly(1L, 2L);
        }

        @Test
        @DisplayName("Nhân viên tra cứu nhưng user không tồn tại -> 404 EMPLOYEE_NOT_FOUND")
        void getEmployeeExcuseRequests_UserNotFound() {
            when(userRepository.existsById(999L)).thenReturn(false);

            assertThatThrownBy(() -> service.getEmployeeExcuseRequests(999L, PageRequest.of(0, 10)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("HR tra cứu lọc theo trạng thái PENDING -> Gọi findByStatus")
        void getExcuseRequests_ByStatus() {
            Pageable pageable = PageRequest.of(0, 10);
            ExcuseRequest r = ExcuseRequest.builder().id(1L).user(employee).status(ExcuseRequestStatus.PENDING).build();

            when(excuseRequestRepository.findByStatus(ExcuseRequestStatus.PENDING, pageable))
                    .thenReturn(new PageImpl<>(List.of(r), pageable, 1));

            Page<ExcuseRequestResponse> page = service.getExcuseRequests(ExcuseRequestStatus.PENDING, pageable);

            assertThat(page.getTotalElements()).isEqualTo(1);
            verify(excuseRequestRepository).findByStatus(ExcuseRequestStatus.PENDING, pageable);
            verify(excuseRequestRepository, never()).findAll(any(Pageable.class));
        }

        @Test
        @DisplayName("HR tra cứu không truyền status -> Gọi findAll")
        void getExcuseRequests_All() {
            Pageable pageable = PageRequest.of(0, 10);
            when(excuseRequestRepository.findAll(pageable))
                    .thenReturn(new PageImpl<>(List.of(), pageable, 0));

            Page<ExcuseRequestResponse> page = service.getExcuseRequests(null, pageable);

            assertThat(page.getTotalElements()).isEqualTo(0);
            verify(excuseRequestRepository).findAll(pageable);
        }

        @Test
        @DisplayName("Tra cứu chi tiết đơn theo ID thành công")
        void getExcuseRequestById_Success() {
            ExcuseRequest r = ExcuseRequest.builder().id(10L).user(employee).reason("Lý do").build();
            when(excuseRequestRepository.findById(10L)).thenReturn(Optional.of(r));

            ExcuseRequestResponse res = service.getExcuseRequestById(10L);
            assertThat(res.id()).isEqualTo(10L);
            assertThat(res.reason()).isEqualTo("Lý do");
        }

        @Test
        @DisplayName("Tra cứu chi tiết đơn theo ID không tồn tại -> 404 RESOURCE_NOT_FOUND")
        void getExcuseRequestById_NotFound() {
            when(excuseRequestRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.getExcuseRequestById(999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Nhân viên lọc đơn theo trạng thái và HR lọc theo site/department qua Criteria API")
        @SuppressWarnings("unchecked")
        void queryExcuseRequests_ByEmployeeStatusAndAdminCriteria() {
            Pageable pageable = PageRequest.of(0, 10);
            ExcuseRequest r = ExcuseRequest.builder().id(11L).user(employee).status(ExcuseRequestStatus.APPROVED).build();
            when(userRepository.existsById(employee.getId())).thenReturn(true);
            when(excuseRequestRepository.findByUserIdAndStatus(employee.getId(), ExcuseRequestStatus.APPROVED, pageable))
                    .thenReturn(new PageImpl<>(List.of(r), pageable, 1));

            Page<ExcuseRequestResponse> byStatus = service.getEmployeeExcuseRequests(
                    employee.getId(), ExcuseRequestStatus.APPROVED, pageable);
            assertThat(byStatus.getContent()).extracting(ExcuseRequestResponse::id).containsExactly(11L);

            EntityManager em = mock(EntityManager.class);
            CriteriaBuilder cb = mock(CriteriaBuilder.class);
            CriteriaQuery<ExcuseRequest> cq = mock(CriteriaQuery.class);
            CriteriaQuery<Long> countCq = mock(CriteriaQuery.class);
            Root<ExcuseRequest> root = mock(Root.class);
            Root<ExcuseRequest> countRoot = mock(Root.class);
            TypedQuery<ExcuseRequest> typedQuery = mock(TypedQuery.class);
            TypedQuery<Long> countTypedQuery = mock(TypedQuery.class);
            Path<Object> path = mock(Path.class);
            Predicate predicate = mock(Predicate.class);

            when(em.getCriteriaBuilder()).thenReturn(cb);
            when(cb.createQuery(ExcuseRequest.class)).thenReturn(cq);
            when(cb.createQuery(Long.class)).thenReturn(countCq);
            when(cq.from(ExcuseRequest.class)).thenReturn(root);
            when(countCq.from(ExcuseRequest.class)).thenReturn(countRoot);
            when(root.get(anyString())).thenReturn(path);
            when(countRoot.get(anyString())).thenReturn(path);
            when(path.get(anyString())).thenReturn(path);
            when(cb.equal(any(), any(Object.class))).thenReturn(predicate);
            when(cb.desc(any())).thenReturn(mock(Order.class));
            when(em.createQuery(cq)).thenReturn(typedQuery);
            when(em.createQuery(countCq)).thenReturn(countTypedQuery);
            when(typedQuery.setFirstResult(anyInt())).thenReturn(typedQuery);
            when(typedQuery.setMaxResults(anyInt())).thenReturn(typedQuery);
            when(typedQuery.getResultList()).thenReturn(List.of(r));
            when(countTypedQuery.getSingleResult()).thenReturn(1L);

            ReflectionTestUtils.setField(fullService, "entityManager", em);
            Page<ExcuseRequestResponse> criteriaPage = fullService.getExcuseRequests(
                    ExcuseRequestStatus.APPROVED, 1L, 2L, pageable);
            assertThat(criteriaPage.getTotalElements()).isEqualTo(1);
            assertThat(criteriaPage.getContent()).extracting(ExcuseRequestResponse::id).containsExactly(11L);
        }
    }

    @Nested
    @DisplayName("3. Phê duyệt đơn giải trình công (approveExcuseRequest)")
    class ApproveExcuseRequestTests {

        @Test
        @DisplayName("Duyệt đơn thành công -> Đổi status APPROVED, sửa AttendanceLog thành ON_TIME, sinh 1 bản ghi AuditLog")
        void approveExcuseRequest_Success() {
            Instant requestedTime = fixedNow.minus(Duration.ofDays(2)).minus(Duration.ofMinutes(15));
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(301L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .requestedPunchTimestamp(requestedTime)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(invocation -> invocation.getArgument(0));

            ApproveExcuseRequest approveReq = new ApproveExcuseRequest("Đã xác minh camera");
            ExcuseRequestResponse response = service.approveExcuseRequest(excuse.getId(), hrManager.getId(), approveReq);

            // 1. Kiểm tra đơn giải trình
            assertThat(response.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
            assertThat(response.decidedById()).isEqualTo(hrManager.getId());
            assertThat(response.decidedByName()).isEqualTo(hrManager.getFullName());
            assertThat(response.decidedAt()).isEqualTo(fixedNow);

            // 2. Kiểm tra AttendanceLog được cập nhật
            assertThat(sampleLog.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
            assertThat(sampleLog.getLateMinutes()).isEqualTo(0);
            assertThat(sampleLog.getPunchTimestamp()).isEqualTo(requestedTime);
            verify(attendanceLogRepository).save(sampleLog);

            // 3. Kiểm tra AuditLog được tạo với đầy đủ before/after state
            ArgumentCaptor<AuditLog> auditCaptor = ArgumentCaptor.forClass(AuditLog.class);
            verify(auditLogRepository).save(auditCaptor.capture());

            AuditLog auditLog = auditCaptor.getValue();
            assertThat(auditLog.getActor()).isEqualTo(hrManager);
            assertThat(auditLog.getAction()).isEqualTo("APPROVE_EXCUSE_REQUEST");
            assertThat(auditLog.getEntityType()).isEqualTo("ATTENDANCE_LOG");
            assertThat(auditLog.getEntityId()).isEqualTo(sampleLog.getId().toString());
            assertThat(auditLog.getBeforeState()).contains("\"status\":\"LATE\"");
            assertThat(auditLog.getBeforeState()).contains("\"lateMinutes\":15");
            assertThat(auditLog.getAfterState()).contains("\"status\":\"ON_TIME\"");
            assertThat(auditLog.getAfterState()).contains("\"lateMinutes\":0");
        }

        @Test
        @DisplayName("Duyệt đơn khi requestedPunchTimestamp=null -> Đặt ON_TIME, lateMinutes=0, overtimeMinutes=0")
        void approveExcuseRequest_NullRequestedTimestamp_MarksOnTimeAndZeroMinutes() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(302L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .requestedPunchTimestamp(null)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(invocation -> invocation.getArgument(0));

            ExcuseRequestResponse response = service.approveExcuseRequest(excuse.getId(), hrManager.getId(), null);

            assertThat(response.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
            assertThat(sampleLog.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
            assertThat(sampleLog.getLateMinutes()).isEqualTo(0);
            assertThat(sampleLog.getOvertimeMinutes()).isEqualTo(0);
            verify(attendanceLogRepository).save(sampleLog);
        }

        @Test
        @DisplayName("Từ chối duyệt khi đơn đã APPROVED -> 409 EXCUSE_ALREADY_PROCESSED")
        void approveExcuseRequest_AlreadyApproved_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(301L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.APPROVED)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));

            assertThatThrownBy(() -> service.approveExcuseRequest(excuse.getId(), hrManager.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PROCESSED));

            verify(attendanceLogRepository, never()).save(any());
            verify(auditLogRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối duyệt khi đơn đã REJECTED -> 409 EXCUSE_ALREADY_PROCESSED")
        void approveExcuseRequest_AlreadyRejected_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(301L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.REJECTED)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));

            assertThatThrownBy(() -> service.approveExcuseRequest(excuse.getId(), hrManager.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PROCESSED));
        }

        @Test
        @DisplayName("Từ chối duyệt khi không tìm thấy HR User -> 404 EMPLOYEE_NOT_FOUND")
        void approveExcuseRequest_HrNotFound_Throws404() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.approveExcuseRequest(301L, 999L, null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("Từ chối duyệt khi không tìm thấy đơn -> 404 RESOURCE_NOT_FOUND")
        void approveExcuseRequest_RequestNotFound_Throws404() {
            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.approveExcuseRequest(999L, hrManager.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Từ chối duyệt khi kỳ công đã bị chốt -> 409 PERIOD_LOCKED")
        void approveExcuseRequest_LockedPeriod_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(301L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));
            doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Kỳ công đã bị chốt"))
                    .when(payrollPeriodService).assertPeriodNotLocked(eq(sampleLog.getPunchTimestamp()), any(ZoneId.class));

            assertThatThrownBy(() -> service.approveExcuseRequest(excuse.getId(), hrManager.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));

            verify(attendanceLogRepository, never()).save(any());
            verify(auditLogRepository, never()).save(any());
            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Chặn tự duyệt đơn (No Self-Approval) và ghi AuditLog SELF_APPROVAL_BLOCKED")
        void approveExcuseRequest_SelfApproval_Throws403() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(310L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(excuseRequestRepository.findById(310L)).thenReturn(Optional.of(excuse));

            assertThatThrownBy(() -> fullService.approveExcuseRequest(310L, employee.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));

            ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
            verify(auditLogRepository).save(captor.capture());
            assertThat(captor.getValue().getAction()).isEqualTo("SELF_APPROVAL_BLOCKED");
            assertThat(captor.getValue().getIsFallbackOverride()).isFalse();
        }

        @Test
        @DisplayName("Duyệt ADJUST_PUNCH qua full pipeline: ShiftManagement, TimelineEngine đa ngày, History, Notification, ADMIN fallback")
        void approveExcuseRequest_FullAdjustPipeline_CheckInAndCheckOut() {
            sampleLog.setSiteTimezone("Asia/Ho_Chi_Minh");
            sampleLog.setWorkDate(LocalDate.of(2026, 10, 8));
            Instant newRequested = Instant.parse("2026-10-09T01:20:00Z");

            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(311L)
                    .user(employee)
                    .excuseType(ExcuseType.ADJUST_PUNCH)
                    .attendanceLog(sampleLog)
                    .requestedPunchTimestamp(newRequested)
                    .reason("Sửa giờ vào")
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(adminUser.getId())).thenReturn(Optional.of(adminUser));
            when(excuseRequestRepository.findById(311L)).thenReturn(Optional.of(excuse));
            when(shiftManagementService.evaluatePunch(
                    eq(employee.getId()), eq(LocalDate.of(2026, 10, 9)), eq(LocalTime.of(8, 20))))
                    .thenReturn(ShiftEvaluationResult.late(1L, "CA-HC", 5L, LocalTime.of(8, 0), 15));
            when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> inv.getArgument(0));
            when(timelineEngine.reevaluate(eq(employee.getId()), any(LocalDate.class), eq(ZoneId.of("Asia/Ho_Chi_Minh"))))
                    .thenReturn(List.of(sampleLog));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(inv -> inv.getArgument(0));

            ExcuseRequestResponse res = fullService.approveExcuseRequest(311L, adminUser.getId(), new ApproveExcuseRequest("OK"));

            assertThat(res.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
            assertThat(sampleLog.getStatus()).isEqualTo(AttendanceStatus.LATE);
            assertThat(sampleLog.getLateMinutes()).isEqualTo(5);
            verify(userAdvisoryLockService).lockForUser(employee.getId());
            verify(timelineEngine, times(2)).reevaluate(
                    eq(employee.getId()), any(LocalDate.class), eq(ZoneId.of("Asia/Ho_Chi_Minh")));

            ArgumentCaptor<AuditLog> auditCaptor = ArgumentCaptor.forClass(AuditLog.class);
            verify(auditLogRepository).save(auditCaptor.capture());
            assertThat(auditCaptor.getValue().getIsFallbackOverride()).isTrue();

            ArgumentCaptor<AttendanceModificationHistory> historyCaptor =
                    ArgumentCaptor.forClass(AttendanceModificationHistory.class);
            verify(modificationHistoryRepository).save(historyCaptor.capture());
            assertThat(historyCaptor.getValue().getModifiedBy()).isEqualTo("ADM-001");
            verify(notificationService).createNotification(
                    eq(employee.getId()), eq(NotificationEventType.EXCUSE_REQUEST_DECIDED),
                    anyString(), anyString(), eq("EXCUSE_REQUEST"), eq("311"));
        }

        @Test
        @DisplayName("Duyệt MISSING_PUNCH cho CHECK_OUT: tạo AttendanceLog EXCUSE_APPROVED, tính OT và gắn vào đơn")
        void approveExcuseRequest_MissingPunchCheckOut_CreatesLogAndEvaluatesOvertime() {
            Instant checkOutTs = Instant.parse("2026-10-09T10:35:00Z");
            Shift dayShift = Shift.builder()
                    .id(1L)
                    .startTime(LocalTime.of(8, 0))
                    .endTime(LocalTime.of(17, 0))
                    .isOvernight(false)
                    .build();

            ExcuseRequest missingExcuse = ExcuseRequest.builder()
                    .id(312L)
                    .user(employee)
                    .excuseType(ExcuseType.MISSING_PUNCH)
                    .attendanceLog(null)
                    .punchType(PunchType.CHECK_OUT)
                    .requestedPunchTimestamp(checkOutTs)
                    .reason("Quên quẹt thẻ ra")
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(312L)).thenReturn(Optional.of(missingExcuse));
            when(shiftManagementService.findActiveShiftForUser(employee.getId(), LocalDate.of(2026, 10, 8)))
                    .thenReturn(Optional.empty());
            when(shiftManagementService.findActiveShiftForUser(employee.getId(), LocalDate.of(2026, 10, 9)))
                    .thenReturn(Optional.of(dayShift));
            when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
                AttendanceLog created = inv.getArgument(0);
                created.setId(999L);
                return created;
            });
            when(timelineEngine.reevaluate(employee.getId(), LocalDate.of(2026, 10, 9), ZoneId.of("Asia/Ho_Chi_Minh")))
                    .thenReturn(List.of());
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(inv -> inv.getArgument(0));

            ExcuseRequestResponse res = fullService.approveExcuseRequest(312L, hrManager.getId(), null);

            assertThat(res.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
            ArgumentCaptor<AttendanceLog> logCaptor = ArgumentCaptor.forClass(AttendanceLog.class);
            verify(attendanceLogRepository).save(logCaptor.capture());
            AttendanceLog created = logCaptor.getValue();
            assertThat(created.getCaptureSource()).isEqualTo(CaptureSource.EXCUSE_APPROVED);
            assertThat(created.getVerificationMethod()).isEqualTo(VerificationMethod.MANUAL_HR);
            assertThat(created.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
            assertThat(created.getOvertimeMinutes()).isEqualTo(30);
            assertThat(missingExcuse.getAttendanceLog()).isSameAs(created);

            ArgumentCaptor<AuditLog> auditCaptor = ArgumentCaptor.forClass(AuditLog.class);
            verify(auditLogRepository).save(auditCaptor.capture());
            assertThat(auditCaptor.getValue().getBeforeState()).isNull();
        }

        @Test
        @DisplayName("Duyệt MISSING_PUNCH với requestedPunchTimestamp=null và lỗi serialize JSON fallback an toàn")
        void approveExcuseRequest_MissingNullTsAndJsonFailureFallback() throws Exception {
            ExcuseRequest nullTsMissing = ExcuseRequest.builder()
                    .id(313L)
                    .user(employee)
                    .excuseType(ExcuseType.MISSING_PUNCH)
                    .attendanceLog(null)
                    .requestedPunchTimestamp(null)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();
            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(313L)).thenReturn(Optional.of(nullTsMissing));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(inv -> inv.getArgument(0));

            ExcuseRequestResponse missingRes = fullService.approveExcuseRequest(313L, hrManager.getId(), null);
            assertThat(missingRes.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
            verify(attendanceLogRepository, never()).save(any());

            ObjectMapper failingMapper = mock(ObjectMapper.class);
            when(failingMapper.writeValueAsString(any())).thenThrow(new JsonProcessingException("boom") {
            });
            ExcuseRequestService serviceWithBadMapper = new ExcuseRequestService(
                    excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                    failingMapper, payrollPeriodService, clock);
            ExcuseRequest adjust = ExcuseRequest.builder()
                    .id(314L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .requestedPunchTimestamp(null)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();
            when(excuseRequestRepository.findById(314L)).thenReturn(Optional.of(adjust));
            when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> inv.getArgument(0));

            ExcuseRequestResponse res = serviceWithBadMapper.approveExcuseRequest(314L, hrManager.getId(), null);
            assertThat(res.status()).isEqualTo(ExcuseRequestStatus.APPROVED);
        }
    }

    @Nested
    @DisplayName("4. Từ chối đơn giải trình công (rejectExcuseRequest)")
    class RejectExcuseRequestTests {

        @Test
        @DisplayName("Từ chối đơn thành công -> Đổi status REJECTED, lưu lý do từ chối, không sửa AttendanceLog")
        void rejectExcuseRequest_Success() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(401L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(invocation -> invocation.getArgument(0));

            RejectExcuseRequest rejectReq = new RejectExcuseRequest("Hình ảnh camera cho thấy đến trễ thực sự");
            ExcuseRequestResponse response = service.rejectExcuseRequest(excuse.getId(), hrManager.getId(), rejectReq);

            assertThat(response.status()).isEqualTo(ExcuseRequestStatus.REJECTED);
            assertThat(response.decidedById()).isEqualTo(hrManager.getId());
            assertThat(response.rejectionReason()).isEqualTo("Hình ảnh camera cho thấy đến trễ thực sự");
            assertThat(response.decidedAt()).isEqualTo(fixedNow);

            // Không thay đổi AttendanceLog; ghi AuditLog REJECT_EXCUSE_REQUEST
            verify(attendanceLogRepository, never()).save(any());
            verify(auditLogRepository).save(argThat(log -> "REJECT_EXCUSE_REQUEST".equals(log.getAction())));
        }

        @Test
        @DisplayName("Từ chối đơn thất bại khi thiếu lý do từ chối -> 400 VALIDATION_FAILED")
        void rejectExcuseRequest_BlankReason_Throws400() {
            RejectExcuseRequest rejectReq = new RejectExcuseRequest("   ");

            assertThatThrownBy(() -> service.rejectExcuseRequest(401L, hrManager.getId(), rejectReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối đơn khi request null -> 400 VALIDATION_FAILED")
        void rejectExcuseRequest_NullRequest_Throws400() {
            assertThatThrownBy(() -> service.rejectExcuseRequest(401L, hrManager.getId(), null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("Từ chối đơn khi đơn đã APPROVED -> 409 EXCUSE_ALREADY_PROCESSED")
        void rejectExcuseRequest_AlreadyApproved_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(401L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.APPROVED)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));

            RejectExcuseRequest rejectReq = new RejectExcuseRequest("Lý do từ chối");
            assertThatThrownBy(() -> service.rejectExcuseRequest(excuse.getId(), hrManager.getId(), rejectReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PROCESSED));
        }

        @Test
        @DisplayName("Từ chối đơn khi đơn đã REJECTED -> 409 EXCUSE_ALREADY_PROCESSED")
        void rejectExcuseRequest_AlreadyRejected_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(401L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.REJECTED)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));

            RejectExcuseRequest rejectReq = new RejectExcuseRequest("Lý do từ chối");
            assertThatThrownBy(() -> service.rejectExcuseRequest(excuse.getId(), hrManager.getId(), rejectReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EXCUSE_ALREADY_PROCESSED));
        }

        @Test
        @DisplayName("Từ chối xử lý khi kỳ công đã bị chốt -> 409 PERIOD_LOCKED")
        void rejectExcuseRequest_LockedPeriod_Throws409() {
            ExcuseRequest excuse = ExcuseRequest.builder()
                    .id(401L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(excuse.getId())).thenReturn(Optional.of(excuse));
            doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Kỳ công đã bị chốt"))
                    .when(payrollPeriodService).assertPeriodNotLocked(eq(sampleLog.getPunchTimestamp()), any(ZoneId.class));

            RejectExcuseRequest rejectReq = new RejectExcuseRequest("Lý do từ chối");
            assertThatThrownBy(() -> service.rejectExcuseRequest(excuse.getId(), hrManager.getId(), rejectReq))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));

            verify(excuseRequestRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối đơn với lý do < 3 ký tự, không tìm thấy user/đơn, hoặc tự từ chối (No Self-Approval)")
        void rejectExcuseRequest_GuardsAndAdminNotification() {
            assertThatThrownBy(() -> fullService.rejectExcuseRequest(401L, hrManager.getId(), new RejectExcuseRequest("ab")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> fullService.rejectExcuseRequest(401L, 999L, new RejectExcuseRequest("Hợp lệ")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            when(userRepository.findById(hrManager.getId())).thenReturn(Optional.of(hrManager));
            when(excuseRequestRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> fullService.rejectExcuseRequest(999L, hrManager.getId(), new RejectExcuseRequest("Hợp lệ")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            ExcuseRequest selfExcuse = ExcuseRequest.builder()
                    .id(402L)
                    .user(employee)
                    .attendanceLog(sampleLog)
                    .status(ExcuseRequestStatus.PENDING)
                    .build();
            when(userRepository.findById(employee.getId())).thenReturn(Optional.of(employee));
            when(excuseRequestRepository.findById(402L)).thenReturn(Optional.of(selfExcuse));

            assertThatThrownBy(() -> fullService.rejectExcuseRequest(402L, employee.getId(), new RejectExcuseRequest("Tự từ chối")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));
            verify(auditLogRepository).save(argThat(log -> "SELF_APPROVAL_BLOCKED".equals(log.getAction())));

            when(userRepository.findById(adminUser.getId())).thenReturn(Optional.of(adminUser));
            when(excuseRequestRepository.save(any(ExcuseRequest.class))).thenAnswer(inv -> inv.getArgument(0));
            ExcuseRequestResponse rejected = fullService.rejectExcuseRequest(
                    402L, adminUser.getId(), new RejectExcuseRequest("Sai giờ \"camera\" ghi nhận"));

            assertThat(rejected.status()).isEqualTo(ExcuseRequestStatus.REJECTED);
            verify(auditLogRepository).save(argThat(log ->
                    "REJECT_EXCUSE_REQUEST".equals(log.getAction())
                            && Boolean.TRUE.equals(log.getIsFallbackOverride())
                            && log.getAfterState().contains("\\\"camera\\\"")));
            verify(notificationService).createNotification(
                    eq(employee.getId()), eq(NotificationEventType.EXCUSE_REQUEST_DECIDED),
                    anyString(), anyString(), eq("EXCUSE_REQUEST"), eq("402"));
        }
    }
}

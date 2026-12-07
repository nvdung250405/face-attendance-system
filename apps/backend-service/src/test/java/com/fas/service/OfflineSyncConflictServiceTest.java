package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.conflict.OfflineSyncConflictResponse;
import com.fas.api.dto.conflict.ResolveConflictRequest;
import com.fas.api.dto.kiosk.KioskDlqResolutionsResponse;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AttendanceModificationHistoryRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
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
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link OfflineSyncConflictService} (ADR-0002, ADR-0007).
 */
@ExtendWith(MockitoExtension.class)
class OfflineSyncConflictServiceTest {

    @Mock
    private OfflineSyncConflictRepository conflictRepository;

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private AttendanceModificationHistoryRepository historyRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private UserAdvisoryLockService userAdvisoryLockService;

    @Mock
    private TimelineEngine timelineEngine;

    @Mock
    private ShiftManagementService shiftManagementService;

    @Mock
    private AuditService auditService;

    @Mock
    private NotificationService notificationService;

    private final Instant fixedNow = Instant.parse("2026-10-12T04:00:00Z");
    private OfflineSyncConflictService service;
    private User employee;
    private User adminActor;
    private OfflineSyncConflict openConflict;

    @BeforeEach
    void setUp() {
        service = new OfflineSyncConflictService(
                conflictRepository,
                attendanceLogRepository,
                historyRepository,
                userRepository,
                payrollPeriodService,
                userAdvisoryLockService,
                timelineEngine,
                shiftManagementService,
                auditService,
                notificationService,
                Clock.fixed(fixedNow, ZoneId.of("UTC")));

        Site site = Site.builder().id(1L).timezone("Asia/Ho_Chi_Minh").build();
        employee = User.builder().id(101L).employeeCode("NV-101").fullName("Employee").role(Role.EMPLOYEE).site(site).build();
        adminActor = User.builder().id(1L).employeeCode("ADMIN-1").fullName("Admin").role(Role.ADMIN).build();
        Kiosk kiosk = Kiosk.builder().id("KIOSK-01").site(site).build();

        openConflict = OfflineSyncConflict.builder()
                .id(77L)
                .kiosk(kiosk)
                .localRecordId("local-77")
                .user(employee)
                .punchTimestamp(Instant.parse("2026-10-12T01:05:00Z"))
                .captureSource(CaptureSource.KIOSK_FACE)
                .failureCode("PERIOD_LOCKED")
                .failureDetail("Kỳ công đã khóa")
                .status(OfflineSyncConflictStatus.OPEN)
                .createdAt(fixedNow.minusSeconds(300))
                .build();
    }

    @Test
    @DisplayName("Blocks No Self-Approval with 403 SELF_APPROVAL_FORBIDDEN and writes audit")
    void resolveConflict_selfApproval_throws403() {
        when(userRepository.findById(101L)).thenReturn(Optional.of(employee));
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));

        ResolveConflictRequest req = new ResolveConflictRequest(
                OfflineSyncConflictStatus.DISMISSED, "Tự hủy bản ghi xung đột", null);

        assertThatThrownBy(() -> service.resolveConflict(77L, req, 101L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));

        verify(auditService).logAudit(eq("SELF_APPROVAL_BLOCKED"), eq("OFFLINE_SYNC_CONFLICT"),
                eq("77"), any(), any(), eq(false));
    }

    @Test
    @DisplayName("ADMIN RESOLVED_MANUAL creates AttendanceLog, triggers TimelineEngine, notifies user, sets isFallbackOverride")
    void resolveConflict_resolvedManualByAdmin_createsLogAndReevaluates() {
        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));
        when(shiftManagementService.evaluatePunch(eq(101L), any(LocalDate.class), any(LocalTime.class)))
                .thenReturn(ShiftEvaluationResult.onTime(1L, "CA-HC", LocalTime.of(8, 0), 15));
        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
            AttendanceLog saved = inv.getArgument(0);
            saved.setId(901L);
            return saved;
        });
        when(conflictRepository.save(any(OfflineSyncConflict.class))).thenAnswer(inv -> inv.getArgument(0));

        ResolveConflictRequest req = new ResolveConflictRequest(
                OfflineSyncConflictStatus.RESOLVED_MANUAL, "HR xác nhận bổ sung thủ công", null);

        OfflineSyncConflictResponse res = service.resolveConflict(77L, req, 1L);

        assertThat(res.status()).isEqualTo(OfflineSyncConflictStatus.RESOLVED_MANUAL);
        assertThat(res.resolvedBy()).isEqualTo(1L);
        verify(userAdvisoryLockService).lockForUser(101L);
        verify(timelineEngine).reevaluate(eq(101L), any(LocalDate.class), eq(ZoneId.of("Asia/Ho_Chi_Minh")));
        verify(historyRepository).save(any(AttendanceModificationHistory.class));
        verify(auditService).logAudit(eq("RESOLVE_OFFLINE_SYNC_CONFLICT"), eq("OFFLINE_SYNC_CONFLICT"),
                eq("77"), any(), any(), eq(true));
        verify(notificationService).createNotification(
                eq(101L), eq(NotificationEventType.OFFLINE_SYNC_CONFLICT_RESOLVED), any(), any(), any(), any());
    }

    @Test
    @DisplayName("listConflicts routes to repository methods when entityManager is absent")
    void listConflicts_WithoutEntityManager_RoutesByFilters() {
        Pageable pageable = PageRequest.of(0, 10);
        when(conflictRepository.findByKioskIdAndStatus("KIOSK-01", OfflineSyncConflictStatus.OPEN, pageable))
                .thenReturn(new PageImpl<>(List.of(openConflict), pageable, 1));
        when(conflictRepository.findByStatus(OfflineSyncConflictStatus.DISMISSED, pageable))
                .thenReturn(new PageImpl<>(List.of(), pageable, 0));
        when(conflictRepository.findAll(pageable))
                .thenReturn(new PageImpl<>(List.of(openConflict), pageable, 1));

        PageResponse<OfflineSyncConflictResponse> byKioskAndStatus = service.listConflicts(
                OfflineSyncConflictStatus.OPEN, " KIOSK-01 ", null, pageable);
        assertThat(byKioskAndStatus.content()).hasSize(1);

        PageResponse<OfflineSyncConflictResponse> byStatus = service.listConflicts(
                OfflineSyncConflictStatus.DISMISSED, "  ", null, pageable);
        assertThat(byStatus.content()).isEmpty();

        PageResponse<OfflineSyncConflictResponse> all = service.listConflicts(null, null, null, pageable);
        assertThat(all.content()).hasSize(1);
    }

    @Test
    @DisplayName("listConflicts uses Criteria API when entityManager and siteId or kiosk-only filter provided")
    @SuppressWarnings("unchecked")
    void listConflicts_WithEntityManagerCriteria_QueriesWithPredicates() {
        EntityManager entityManager = mock(EntityManager.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class);
        CriteriaQuery<OfflineSyncConflict> cq = mock(CriteriaQuery.class);
        CriteriaQuery<Long> countCq = mock(CriteriaQuery.class);
        Root<OfflineSyncConflict> root = mock(Root.class);
        Root<OfflineSyncConflict> countRoot = mock(Root.class);
        TypedQuery<OfflineSyncConflict> typedQuery = mock(TypedQuery.class);
        TypedQuery<Long> countTypedQuery = mock(TypedQuery.class);
        Path<Object> path = mock(Path.class);
        Predicate predicate = mock(Predicate.class);

        when(entityManager.getCriteriaBuilder()).thenReturn(cb);
        when(cb.createQuery(OfflineSyncConflict.class)).thenReturn(cq);
        when(cb.createQuery(Long.class)).thenReturn(countCq);
        when(cq.from(OfflineSyncConflict.class)).thenReturn(root);
        when(countCq.from(OfflineSyncConflict.class)).thenReturn(countRoot);
        when(root.get(anyString())).thenReturn(path);
        when(countRoot.get(anyString())).thenReturn(path);
        when(path.get(anyString())).thenReturn(path);
        when(cb.equal(any(), any(Object.class))).thenReturn(predicate);
        when(cb.desc(any())).thenReturn(mock(Order.class));
        when(entityManager.createQuery(cq)).thenReturn(typedQuery);
        when(entityManager.createQuery(countCq)).thenReturn(countTypedQuery);
        when(typedQuery.setFirstResult(anyInt())).thenReturn(typedQuery);
        when(typedQuery.setMaxResults(anyInt())).thenReturn(typedQuery);
        when(typedQuery.getResultList()).thenReturn(List.of(openConflict));
        when(countTypedQuery.getSingleResult()).thenReturn(1L);

        ReflectionTestUtils.setField(service, "entityManager", entityManager);

        PageResponse<OfflineSyncConflictResponse> res = service.listConflicts(
                OfflineSyncConflictStatus.OPEN, "KIOSK-01", 1L, PageRequest.of(0, 10));

        assertThat(res.totalElements()).isEqualTo(1L);
        assertThat(res.content()).hasSize(1);
    }

    @Test
    @DisplayName("resolveConflict rejects invalid resolution, blank note, missing actor/conflict, or already resolved")
    void resolveConflict_ValidationAndStateGuards() {
        assertThatThrownBy(() -> service.resolveConflict(77L, null, 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        assertThatThrownBy(() -> service.resolveConflict(77L,
                new ResolveConflictRequest(null, "note text", null), 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        assertThatThrownBy(() -> service.resolveConflict(77L,
                new ResolveConflictRequest(OfflineSyncConflictStatus.OPEN, "note text", null), 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        assertThatThrownBy(() -> service.resolveConflict(77L,
                new ResolveConflictRequest(OfflineSyncConflictStatus.DISMISSED, "   ", null), 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        when(userRepository.findById(999L)).thenReturn(Optional.empty());
        ResolveConflictRequest validReq = new ResolveConflictRequest(
                OfflineSyncConflictStatus.DISMISSED, "Valid resolution note", null);
        assertThatThrownBy(() -> service.resolveConflict(77L, validReq, 999L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(conflictRepository.findById(888L)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.resolveConflict(888L, validReq, 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

        openConflict.setStatus(OfflineSyncConflictStatus.DISMISSED);
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));
        assertThatThrownBy(() -> service.resolveConflict(77L, validReq, 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("HR DISMISSED resolves conflict without creating AttendanceLog and sets isFallbackOverride=false")
    void resolveConflict_DismissedByHr_DoesNotCreateLog() {
        User hrActor = User.builder().id(2L).employeeCode("HR-2").fullName("HR").role(Role.HR_MANAGER).build();
        when(userRepository.findById(2L)).thenReturn(Optional.of(hrActor));
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));
        when(conflictRepository.save(any(OfflineSyncConflict.class))).thenAnswer(inv -> inv.getArgument(0));

        ResolveConflictRequest req = new ResolveConflictRequest(
                OfflineSyncConflictStatus.DISMISSED, "  Bản ghi trùng nhiễu  ", null);
        OfflineSyncConflictResponse response = service.resolveConflict(77L, req, 2L);

        assertThat(response.status()).isEqualTo(OfflineSyncConflictStatus.DISMISSED);
        assertThat(response.resolutionNote()).isEqualTo("Bản ghi trùng nhiễu");
        verify(attendanceLogRepository, never()).save(any());
        verify(timelineEngine, never()).reevaluate(any(), any(), any());
        verify(auditService).logAudit(eq("RESOLVE_OFFLINE_SYNC_CONFLICT"), eq("OFFLINE_SYNC_CONFLICT"),
                eq("77"), any(), any(), eq(false));
        verify(notificationService).createNotification(
                eq(101L), eq(NotificationEventType.OFFLINE_SYNC_CONFLICT_RESOLVED), any(), any(), any(), any());
    }

    @Test
    @DisplayName("RESOLVED_MANUAL uses overridePunchTimestamp, checks payroll lock, and skips duplicate log")
    void resolveConflict_OverrideTimestampLockedAndDuplicateLog() {
        OffsetDateTime overrideTime = OffsetDateTime.of(2026, 9, 15, 8, 5, 0, 0, ZoneOffset.ofHours(7));
        ResolveConflictRequest req = new ResolveConflictRequest(
                OfflineSyncConflictStatus.RESOLVED_MANUAL, "Override time", overrideTime);

        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));
        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"))
                .when(payrollPeriodService).assertPeriodNotLocked(eq(overrideTime.toInstant()), eq(ZoneId.of("Asia/Ho_Chi_Minh")));

        assertThatThrownBy(() -> service.resolveConflict(77L, req, 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        verify(conflictRepository, never()).save(any());

        // Now period is open, but AttendanceLog already exists -> skips log creation and still resolves
        OfflineSyncConflictService noLockService = new OfflineSyncConflictService(
                conflictRepository, attendanceLogRepository, historyRepository, userRepository,
                payrollPeriodService, userAdvisoryLockService, timelineEngine, null,
                auditService, notificationService);
        org.mockito.Mockito.reset(payrollPeriodService);
        when(attendanceLogRepository.existsByUserIdAndPunchTimestamp(101L, overrideTime.toInstant())).thenReturn(true);
        when(conflictRepository.save(any(OfflineSyncConflict.class))).thenAnswer(inv -> inv.getArgument(0));

        OfflineSyncConflictResponse res = noLockService.resolveConflict(77L, req, 1L);
        assertThat(res.status()).isEqualTo(OfflineSyncConflictStatus.RESOLVED_MANUAL);
        verify(attendanceLogRepository, never()).save(any());
        verify(historyRepository, never()).save(any());
    }

    @Test
    @DisplayName("RESOLVED_MANUAL handles fallback zones, null optional services, and timelineEngine result matching")
    void resolveConflict_FallbackZoneAndTimelineMatch() {
        Site invalidSite = Site.builder().id(2L).timezone("Invalid/Zone").build();
        User userWithInvalidSite = User.builder().id(102L).employeeCode("NV-102").site(invalidSite).build();
        OfflineSyncConflict conflictNoKiosk = OfflineSyncConflict.builder()
                .id(88L)
                .kiosk(null)
                .localRecordId("local-88")
                .user(userWithInvalidSite)
                .punchTimestamp(Instant.parse("2026-10-12T01:05:00Z"))
                .status(OfflineSyncConflictStatus.OPEN)
                .build();

        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(conflictRepository.findById(88L)).thenReturn(Optional.of(conflictNoKiosk));
        when(attendanceLogRepository.save(any(AttendanceLog.class))).thenAnswer(inv -> {
            AttendanceLog logEntry = inv.getArgument(0);
            logEntry.setId(555L);
            return logEntry;
        });
        AttendanceLog updatedFromEngine = AttendanceLog.builder()
                .id(555L)
                .punchTimestamp(conflictNoKiosk.getPunchTimestamp())
                .status(AttendanceStatus.ANOMALOUS)
                .build();
        when(timelineEngine.reevaluate(eq(102L), any(LocalDate.class), eq(ZoneId.of("Asia/Ho_Chi_Minh"))))
                .thenReturn(List.of(updatedFromEngine));
        when(conflictRepository.save(any(OfflineSyncConflict.class))).thenAnswer(inv -> inv.getArgument(0));

        OfflineSyncConflictService minimalService = new OfflineSyncConflictService(
                conflictRepository, attendanceLogRepository, historyRepository, userRepository,
                null, null, timelineEngine, null, null, null, Clock.fixed(fixedNow, ZoneId.of("UTC")));

        OfflineSyncConflictResponse res = minimalService.resolveConflict(88L,
                new ResolveConflictRequest(OfflineSyncConflictStatus.RESOLVED_MANUAL, "Fallback resolve", null), 1L);

        assertThat(res.status()).isEqualTo(OfflineSyncConflictStatus.RESOLVED_MANUAL);
        ArgumentCaptor<AttendanceModificationHistory> historyCaptor =
                ArgumentCaptor.forClass(AttendanceModificationHistory.class);
        verify(historyRepository).save(historyCaptor.capture());
        assertThat(historyCaptor.getValue().getModifiedBy()).isEqualTo("ADMIN-1");
        assertThat(historyCaptor.getValue().getUpdatedStatus()).isEqualTo("ANOMALOUS");
    }

    @Test
    @DisplayName("resolveConflict handles null targetUser safely without advisory lock or notification")
    void resolveConflict_NullTargetUser_SkipsUserSideEffects() {
        openConflict.setUser(null);
        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(conflictRepository.findById(77L)).thenReturn(Optional.of(openConflict));
        when(conflictRepository.save(any(OfflineSyncConflict.class))).thenAnswer(inv -> inv.getArgument(0));

        OfflineSyncConflictResponse res = service.resolveConflict(77L,
                new ResolveConflictRequest(OfflineSyncConflictStatus.RESOLVED_MANUAL, "No user attached", null), 1L);

        assertThat(res.status()).isEqualTo(OfflineSyncConflictStatus.RESOLVED_MANUAL);
        verify(userAdvisoryLockService, never()).lockForUser(any());
        verify(notificationService, never()).createNotification(any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("getResolvedLocalIdsForKiosk handles empty, cursor parsing, invalid cursor, and pagination cap")
    void getResolvedLocalIdsForKiosk_AllBranches() {
        when(conflictRepository.findResolvedAfterCursor("KIOSK-01", OfflineSyncConflictStatus.OPEN, Instant.EPOCH))
                .thenReturn(List.of());
        KioskDlqResolutionsResponse empty = service.getResolvedLocalIdsForKiosk("KIOSK-01", null);
        assertThat(empty.resolvedLocalIds()).isEmpty();
        assertThat(empty.nextDlqCursor()).isNull();

        assertThatThrownBy(() -> service.getResolvedLocalIdsForKiosk("KIOSK-01", "not-an-instant"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        Instant cursor = Instant.parse("2026-10-12T00:00:00Z");
        List<OfflineSyncConflict> largeList = new ArrayList<>();
        for (int i = 0; i < 105; i++) {
            largeList.add(OfflineSyncConflict.builder()
                    .localRecordId("rec-" + i)
                    .resolvedAt(cursor.plusSeconds(i + 1))
                    .build());
        }
        when(conflictRepository.findResolvedAfterCursor("KIOSK-01", OfflineSyncConflictStatus.OPEN, cursor))
                .thenReturn(largeList);

        KioskDlqResolutionsResponse capped = service.getResolvedLocalIdsForKiosk("KIOSK-01", cursor.toString());
        assertThat(capped.resolvedLocalIds()).hasSize(100);
        assertThat(capped.resolvedLocalIds().get(0)).isEqualTo("rec-0");
        assertThat(capped.resolvedLocalIds().get(99)).isEqualTo("rec-99");
        assertThat(capped.nextDlqCursor()).isEqualTo(cursor.plusSeconds(100).toString());

        OfflineSyncConflict noResolvedAt = OfflineSyncConflict.builder().localRecordId("rec-null").resolvedAt(null).build();
        when(conflictRepository.findResolvedAfterCursor("KIOSK-01", OfflineSyncConflictStatus.OPEN, cursor))
                .thenReturn(List.of(noResolvedAt));
        KioskDlqResolutionsResponse fallbackCursor = service.getResolvedLocalIdsForKiosk("KIOSK-01", cursor.toString());
        assertThat(fallbackCursor.resolvedLocalIds()).containsExactly("rec-null");
        assertThat(fallbackCursor.nextDlqCursor()).isEqualTo(cursor.toString());
    }
}

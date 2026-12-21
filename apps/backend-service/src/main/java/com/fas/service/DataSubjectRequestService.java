package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.request.CreateDataSubjectRequest;
import com.fas.api.dto.request.UpdateDataSubjectRequest;
import com.fas.api.dto.response.DataSubjectRequestResponse;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.DataSubjectRequestRepository;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Dịch vụ Yêu cầu của Chủ thể Dữ liệu Cá nhân
 * (SOL-BE-025, FR-BE-022, DATA-BE-024, ADR-0003, ADR-0007).
 */
@Slf4j
@Service
public class DataSubjectRequestService {

    public static final Duration DSR_SLA_DURATION = Duration.ofHours(72);

    private static final Map<DataSubjectRequestStatus, Set<DataSubjectRequestStatus>> ALLOWED_STATUS_TRANSITIONS =
            createAllowedStatusTransitions();

    private static Map<DataSubjectRequestStatus, Set<DataSubjectRequestStatus>> createAllowedStatusTransitions() {
        Map<DataSubjectRequestStatus, Set<DataSubjectRequestStatus>> transitions =
                new EnumMap<>(DataSubjectRequestStatus.class);
        transitions.put(DataSubjectRequestStatus.RECEIVED, EnumSet.of(
                DataSubjectRequestStatus.IN_PROGRESS,
                DataSubjectRequestStatus.FULFILLED,
                DataSubjectRequestStatus.REJECTED));
        transitions.put(DataSubjectRequestStatus.IN_PROGRESS, EnumSet.of(
                DataSubjectRequestStatus.FULFILLED,
                DataSubjectRequestStatus.REJECTED));
        transitions.put(DataSubjectRequestStatus.FULFILLED, EnumSet.noneOf(DataSubjectRequestStatus.class));
        transitions.put(DataSubjectRequestStatus.REJECTED, EnumSet.noneOf(DataSubjectRequestStatus.class));
        return transitions;
    }

    private final DataSubjectRequestRepository dataSubjectRequestRepository;
    private final UserRepository userRepository;
    private final NotificationService notificationService;
    private final AuditLogRepository auditLogRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final ConsentWithdrawalRepository consentWithdrawalRepository;
    private final HolidayRepository holidayRepository;
    private final Clock clock;

    @Autowired
    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            StompEventBroadcaster stompEventBroadcaster,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            HolidayRepository holidayRepository) {
        this(dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                biometricTemplateRepository, stompEventBroadcaster, consentWithdrawalRepository,
                holidayRepository, Clock.systemDefaultZone());
    }

    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            StompEventBroadcaster stompEventBroadcaster) {
        this(dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                biometricTemplateRepository, stompEventBroadcaster, null, null, Clock.systemDefaultZone());
    }

    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository) {
        this(dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                null, null, null, null, Clock.systemDefaultZone());
    }

    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            Clock clock) {
        this(dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                null, null, null, null, clock);
    }

    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            StompEventBroadcaster stompEventBroadcaster,
            Clock clock) {
        this(dataSubjectRequestRepository, userRepository, notificationService, auditLogRepository,
                biometricTemplateRepository, stompEventBroadcaster, null, null, clock);
    }

    public DataSubjectRequestService(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            StompEventBroadcaster stompEventBroadcaster,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            HolidayRepository holidayRepository,
            Clock clock) {
        this.dataSubjectRequestRepository = dataSubjectRequestRepository;
        this.userRepository = userRepository;
        this.notificationService = notificationService;
        this.auditLogRepository = auditLogRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.consentWithdrawalRepository = consentWithdrawalRepository;
        this.holidayRepository = holidayRepository;
        this.clock = clock;
    }

    /**
     * Nhân viên gửi yêu cầu mới về dữ liệu cá nhân (ACCESS, CORRECTION hoặc ERASURE) với hạn SLA 72 giờ.
     */
    @Transactional
    public DataSubjectRequestResponse createRequest(Long userId, CreateDataSubjectRequest request) {
        if (request == null || request.requestType() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Loại yêu cầu không được để trống");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + userId));

        Instant now = clock.instant();
        Instant dueAt = computeWorkingHoursDueAt(now, user, DSR_SLA_DURATION);
        String trimmedDesc = request.detail() != null ? request.detail().trim() : null;
        String truncatedDetail = trimmedDesc != null && trimmedDesc.length() > 1000
                ? trimmedDesc.substring(0, 1000) : trimmedDesc;

        DataSubjectRequest entity = DataSubjectRequest.builder()
                .user(user)
                .requestType(request.requestType())
                .detail(truncatedDetail)
                .description(trimmedDesc)
                .status(DataSubjectRequestStatus.RECEIVED)
                .dueAt(dueAt)
                .createdAt(now)
                .updatedAt(now)
                .build();

        DataSubjectRequest saved = dataSubjectRequestRepository.save(entity);
        log.info("Nhân viên ID={} đã gửi yêu cầu dữ liệu cá nhân: ID={}, Type={}, dueAt={}",
                userId, saved.getId(), request.requestType(), dueAt);
        return DataSubjectRequestResponse.fromEntity(saved, clock.instant());
    }

    /**
     * Tra cứu danh sách yêu cầu của chính nhân viên.
     */
    @Transactional(readOnly = true)
    public Page<DataSubjectRequestResponse> getRequestsByUser(Long userId, Pageable pageable) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + userId);
        }
        return dataSubjectRequestRepository.findByUserId(userId, pageable)
                .map(DataSubjectRequestResponse::fromEntity);
    }

    /**
     * Tra cứu danh sách yêu cầu dành cho DPO/ADMIN (lọc theo trạng thái).
     */
    @Transactional(readOnly = true)
    public Page<DataSubjectRequestResponse> getAllRequests(DataSubjectRequestStatus status, Pageable pageable) {
        if (status != null) {
            return dataSubjectRequestRepository.findByStatus(status, pageable)
                    .map(DataSubjectRequestResponse::fromEntity);
        }
        return dataSubjectRequestRepository.findAll(pageable)
                .map(DataSubjectRequestResponse::fromEntity);
    }

    /**
     * Tra cứu danh sách yêu cầu dành cho DPO/ADMIN có lọc theo trạng thái, loại yêu cầu và quá hạn SLA.
     */
    @Transactional(readOnly = true)
    public Page<DataSubjectRequestResponse> getAllRequests(
            DataSubjectRequestStatus status,
            DataSubjectRequestType requestType,
            Boolean overdueOnly,
            Pageable pageable) {
        if (requestType == null && !Boolean.TRUE.equals(overdueOnly)) {
            return getAllRequests(status, pageable);
        }

        Instant now = clock.instant();
        List<DataSubjectRequestResponse> filtered = dataSubjectRequestRepository.findAll().stream()
                .filter(dsr -> status == null || dsr.getStatus() == status)
                .filter(dsr -> requestType == null || dsr.getRequestType() == requestType)
                .filter(dsr -> !Boolean.TRUE.equals(overdueOnly) || isOverdue(dsr, now))
                .map(DataSubjectRequestResponse::fromEntity)
                .toList();

        int start = (int) pageable.getOffset();
        int end = Math.min(start + pageable.getPageSize(), filtered.size());
        List<DataSubjectRequestResponse> content = start >= filtered.size() ? List.of() : filtered.subList(start, end);
        return new PageImpl<>(content, pageable, filtered.size());
    }

    @Transactional(readOnly = true)
    public DataSubjectRequestResponse getRequestById(Long requestId) {
        DataSubjectRequest request = dataSubjectRequestRepository.findById(requestId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy yêu cầu ID=" + requestId));
        return DataSubjectRequestResponse.fromEntity(request, clock.instant());
    }

    @Transactional(readOnly = true)
    public DataSubjectRequestResponse getRequestByIdForUser(Long requestId, Long userId) {
        DataSubjectRequest request = dataSubjectRequestRepository.findById(requestId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy yêu cầu ID=" + requestId));

        if (request.getUser() == null || !request.getUser().getId().equals(userId)) {
            log.warn("Nhân viên ID={} cố gắng xem yêu cầu dữ liệu ID={} của người khác (User ID={})",
                    userId, requestId, request.getUser() != null ? request.getUser().getId() : null);
            throw new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy yêu cầu ID=" + requestId);
        }

        return DataSubjectRequestResponse.fromEntity(request, clock.instant());
    }

    /**
     * DPO cập nhật trạng thái xử lý (độc quyền DPO, cấm tự phê duyệt; ERASURE->FULFILLED xóa cứng tức thì).
     */
    @Transactional(noRollbackFor = ApiException.class)
    public DataSubjectRequestResponse updateRequestStatus(
            Long requestId,
            Long dpoUserId,
            UpdateDataSubjectRequest request) {
        if (request == null || request.status() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Trạng thái mới không được để trống");
        }

        User dpoUser = userRepository.findById(dpoUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy cán bộ DPO ID=" + dpoUserId));

        DataSubjectRequest entity = dataSubjectRequestRepository.findById(requestId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy yêu cầu ID=" + requestId));

        if (dpoUser.getRole() != Role.DPO) {
            recordViolationAudit(dpoUser, "DSR_SOD_VIOLATION", requestId,
                    "Role " + dpoUser.getRole() + " attempted DSR decision");
            throw new ApiException(ApiErrorCode.SOD_VIOLATION,
                    "Chỉ cán bộ Bảo vệ Dữ liệu (DPO) mới có quyền xử lý yêu cầu chủ thể dữ liệu");
        }

        if (entity.getUser() != null && entity.getUser().getId().equals(dpoUserId)) {
            recordViolationAudit(dpoUser, "DSR_SELF_APPROVAL_FORBIDDEN", requestId,
                    "Actor attempted self-approval on DSR");
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự phê duyệt hoặc xử lý yêu cầu dữ liệu cá nhân của chính mình");
        }

        DataSubjectRequestStatus currentStatus = entity.getStatus();
        DataSubjectRequestStatus targetStatus = request.status();
        if (currentStatus == DataSubjectRequestStatus.FULFILLED || currentStatus == DataSubjectRequestStatus.REJECTED) {
            log.warn("Từ chối cập nhật yêu cầu ID={}: đang ở trạng thái kết thúc {}", requestId, currentStatus);
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Yêu cầu dữ liệu cá nhân ID=" + requestId + " đã ở trạng thái kết thúc ("
                            + currentStatus + "), không thể thay đổi");
        }
        Set<DataSubjectRequestStatus> allowedTargets =
                ALLOWED_STATUS_TRANSITIONS.getOrDefault(currentStatus, EnumSet.noneOf(DataSubjectRequestStatus.class));
        if (currentStatus != targetStatus && !allowedTargets.contains(targetStatus)) {
            log.warn("Từ chối chuyển trạng thái yêu cầu ID={} từ {} sang {}", requestId, currentStatus, targetStatus);
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Không thể chuyển trạng thái yêu cầu từ " + currentStatus + " sang " + targetStatus);
        }
        if (targetStatus == DataSubjectRequestStatus.REJECTED
                && (request.reviewNote() == null || request.reviewNote().isBlank())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Ghi chú từ chối (reviewNote) không được để trống khi từ chối yêu cầu");
        }

        Instant now = clock.instant();
        String beforeStatus = currentStatus.name();
        entity.setStatus(targetStatus);
        entity.setHandledBy(dpoUser);
        if (request.reviewNote() != null) {
            String trimmedNote = request.reviewNote().trim();
            entity.setReviewNote(trimmedNote);
            entity.setResponse(trimmedNote.length() > 1000 ? trimmedNote.substring(0, 1000) : trimmedNote);
        }
        entity.setRespondedAt(now);
        entity.setUpdatedAt(now);

        DataSubjectRequest saved = dataSubjectRequestRepository.save(entity);

        if (targetStatus == DataSubjectRequestStatus.FULFILLED
                && entity.getRequestType() == DataSubjectRequestType.ERASURE) {
            executeImmediateErasure(dpoUser, entity.getUser(), saved.getId(), now);
        }

        notificationService.createNotification(
                entity.getUser().getId(),
                NotificationEventType.DATA_REQUEST_UPDATED,
                "Cập nhật yêu cầu dữ liệu cá nhân",
                "Yêu cầu #" + requestId + " (" + entity.getRequestType() + ") đã chuyển sang trạng thái: "
                        + request.status()
                        + (request.reviewNote() != null ? ". Phản hồi: " + request.reviewNote().trim() : ""),
                "DATA_SUBJECT_REQUEST",
                String.valueOf(saved.getId())
        );

        AuditLog auditLog = AuditLog.builder()
                .actor(dpoUser)
                .actorEmail(dpoUser.getEmail())
                .action("UPDATE_DATA_SUBJECT_REQUEST")
                .entityType("DATA_SUBJECT_REQUEST")
                .entityId(String.valueOf(saved.getId()))
                .beforeState("{\"status\":\"" + beforeStatus + "\"}")
                .afterState("{\"status\":\"" + request.status() + "\",\"response\":\"" + entity.getResponse() + "\"}")
                .build();
        auditLogRepository.save(auditLog);

        log.info("DPO ID={} đã cập nhật yêu cầu ID={}: Status={}", dpoUserId, saved.getId(), request.status());
        return DataSubjectRequestResponse.fromEntity(saved, clock.instant());
    }

    private void executeImmediateErasure(User dpoUser, User subjectUser, Long dsrId, Instant now) {
        if (subjectUser == null) {
            return;
        }
        if (biometricTemplateRepository != null) {
            biometricTemplateRepository.deleteByUserId(subjectUser.getId());
        }
        subjectUser.setBiometricStatus(BiometricStatus.WITHDRAWN);
        userRepository.save(subjectUser);

        if (consentWithdrawalRepository != null) {
            List<ConsentWithdrawal> openWithdrawals =
                    consentWithdrawalRepository.findByUserIdAndProcessedAtIsNull(subjectUser.getId());
            if (!openWithdrawals.isEmpty()) {
                openWithdrawals.forEach(w -> w.setProcessedAt(now));
                consentWithdrawalRepository.saveAll(openWithdrawals);
                log.info("Đã đóng {} yêu cầu rút consent mở cho userId={} sau khi hoàn tất DSR ERASURE ID={}",
                        openWithdrawals.size(), subjectUser.getId(), dsrId);
            }
        }

        if (stompEventBroadcaster != null) {
            try {
                stompEventBroadcaster.broadcastGalleryVectorDeleted(
                        subjectUser.getId(),
                        "DSR_ERASURE",
                        OffsetDateTime.ofInstant(now, TimeConstants.VIETNAM_ZONE));
            } catch (Exception ex) {
                log.warn("Không thể phát sóng DELETE_VECTOR khi thực thi DSR ERASURE userId={}: {}",
                        subjectUser.getId(), ex.getMessage());
            }
        }

        AuditLog erasureAudit = AuditLog.builder()
                .actor(dpoUser)
                .actorEmail(dpoUser.getEmail())
                .action("DELETE_BIOMETRIC_DATA")
                .entityType("biometric_templates")
                .entityId(String.valueOf(subjectUser.getId()))
                .beforeState("{\"reason\":\"DSR_ERASURE\",\"dsrId\":" + dsrId + "}")
                .afterState("{\"biometricStatus\":\"WITHDRAWN\"}")
                .createdAt(now)
                .build();
        auditLogRepository.save(erasureAudit);
        log.info("Đã xóa cứng toàn bộ mẫu sinh trắc học cho chủ thể ID={} theo DSR ERASURE ID={}",
                subjectUser.getId(), dsrId);
    }

    private void recordViolationAudit(User actor, String action, Long requestId, String detail) {
        AuditLog auditLog = AuditLog.builder()
                .actor(actor)
                .actorEmail(actor.getEmail())
                .action(action)
                .entityType("DATA_SUBJECT_REQUEST")
                .entityId(String.valueOf(requestId))
                .beforeState("{\"detail\":\"" + detail + "\"}")
                .afterState(null)
                .createdAt(clock.instant())
                .build();
        auditLogRepository.save(auditLog);
    }

    private Instant computeWorkingHoursDueAt(Instant startInstant, User user, Duration workingDuration) {
        ZoneId zone = TimeConstants.VIETNAM_ZONE;
        ZonedDateTime current = startInstant.atZone(zone);
        Set<LocalDate> holidayDates = loadHolidayDates(current.toLocalDate(), user);

        Duration remaining = workingDuration;
        int safetyDays = 0;
        while (remaining.isPositive() && safetyDays < 90) {
            LocalDate currentDate = current.toLocalDate();
            ZonedDateTime nextDayStart = currentDate.plusDays(1).atStartOfDay(zone);
            if (isNonWorkingDay(currentDate, holidayDates)) {
                current = nextDayStart;
                safetyDays++;
                continue;
            }
            Duration availableToday = Duration.between(current, nextDayStart);
            if (remaining.compareTo(availableToday) <= 0) {
                current = current.plus(remaining);
                remaining = Duration.ZERO;
            } else {
                remaining = remaining.minus(availableToday);
                current = nextDayStart;
                safetyDays++;
            }
        }
        return current.toInstant();
    }

    private Set<LocalDate> loadHolidayDates(LocalDate startDate, User user) {
        if (holidayRepository == null) {
            return Set.of();
        }
        LocalDate endDate = startDate.plusDays(30);
        List<Holiday> holidays = (user != null && user.getSite() != null && user.getSite().getId() != null)
                ? holidayRepository.findActiveForSiteInRange(user.getSite().getId(), startDate, endDate)
                : holidayRepository.findByHolidayDateBetweenAndIsActiveTrue(startDate, endDate);
        if (holidays == null || holidays.isEmpty()) {
            return Set.of();
        }
        return holidays.stream()
                .map(Holiday::getHolidayDate)
                .collect(Collectors.toCollection(HashSet::new));
    }

    private static boolean isNonWorkingDay(LocalDate date, Set<LocalDate> holidayDates) {
        DayOfWeek dow = date.getDayOfWeek();
        return dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY || holidayDates.contains(date);
    }

    private boolean isOverdue(DataSubjectRequest dsr, Instant now) {
        return dsr.getDueAt() != null
                && dsr.getStatus() != DataSubjectRequestStatus.FULFILLED
                && dsr.getStatus() != DataSubjectRequestStatus.REJECTED
                && dsr.getDueAt().isBefore(now);
    }
}

package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.AssignShiftRequest;
import com.fas.api.dto.request.BatchAssignShiftRequest;
import com.fas.api.dto.request.CreateShiftRequest;
import com.fas.api.dto.request.PatchShiftRequest;
import com.fas.api.dto.request.UpdateEmployeeShiftRequest;
import com.fas.api.dto.request.UpdateShiftRequest;
import com.fas.api.dto.response.EmployeeShiftResponse;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.api.dto.response.ShiftResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.entity.EmployeeShift;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.EmployeeShiftRepository;
import com.fas.data.repository.ShiftRepository;
import com.fas.data.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Manages shift definitions, employee shift assignments (single and atomic batch),
 * and shift-based attendance evaluation.
 */
@Service
@Transactional(readOnly = true)
public class ShiftManagementService {

    private static final Logger logger = LoggerFactory.getLogger(ShiftManagementService.class);

    private static final Set<String> VALID_DAY_TOKENS = Set.of(
            "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN");
    private static final List<String> DEFAULT_WORKING_DAYS = List.of("MON", "TUE", "WED", "THU", "FRI");
    private static final int DEFAULT_GRACE_PERIOD_MINUTES = 15;
    private static final int DEFAULT_MAX_PAIRING_WINDOW_HOURS = 16;

    private final ShiftRepository shiftRepository;
    private final EmployeeShiftRepository employeeShiftRepository;
    private final UserRepository userRepository;
    private final BusinessCodeGenerator businessCodeGenerator;
    private final ShiftAssignmentBatchHelper batchHelper;
    private final PayrollPeriodService payrollPeriodService;

    @Autowired
    public ShiftManagementService(
            ShiftRepository shiftRepository,
            EmployeeShiftRepository employeeShiftRepository,
            UserRepository userRepository,
            BusinessCodeGenerator businessCodeGenerator,
            ShiftAssignmentBatchHelper batchHelper,
            PayrollPeriodService payrollPeriodService) {
        this.shiftRepository = shiftRepository;
        this.employeeShiftRepository = employeeShiftRepository;
        this.userRepository = userRepository;
        this.businessCodeGenerator = businessCodeGenerator;
        this.batchHelper = batchHelper;
        this.payrollPeriodService = payrollPeriodService;
    }

    public ShiftManagementService(
            ShiftRepository shiftRepository,
            EmployeeShiftRepository employeeShiftRepository,
            UserRepository userRepository,
            BusinessCodeGenerator businessCodeGenerator,
            ShiftAssignmentBatchHelper batchHelper) {
        this(shiftRepository, employeeShiftRepository, userRepository, businessCodeGenerator, batchHelper, null);
    }

    public ShiftManagementService(
            ShiftRepository shiftRepository,
            EmployeeShiftRepository employeeShiftRepository,
            UserRepository userRepository,
            BusinessCodeGenerator businessCodeGenerator) {
        this(shiftRepository, employeeShiftRepository, userRepository, businessCodeGenerator,
                new ShiftAssignmentBatchHelper(employeeShiftRepository), null);
    }

    public ShiftManagementService(
            ShiftRepository shiftRepository,
            EmployeeShiftRepository employeeShiftRepository,
            UserRepository userRepository) {
        this(shiftRepository, employeeShiftRepository, userRepository,
                new BusinessCodeGenerator(shiftRepository, null, userRepository),
                new ShiftAssignmentBatchHelper(employeeShiftRepository), null);
    }

    /**
     * Creates a new shift definition with {@code workingDays} and {@code maxPairingWindowHours}.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse createShift(CreateShiftRequest request) {
        String shiftCode;
        if (request.shiftCode() != null && !request.shiftCode().isBlank()) {
            shiftCode = request.shiftCode().trim();
            if (shiftRepository.existsByShiftCode(shiftCode)) {
                throw new ApiException(ApiErrorCode.DATA_INTEGRITY_VIOLATION,
                        "Mã ca làm việc '" + shiftCode + "' đã tồn tại.");
            }
        } else {
            shiftCode = businessCodeGenerator.generateShiftCode(
                    request.shiftName(), request.startTime(), request.endTime());
        }

        Boolean isOvernight = Boolean.TRUE.equals(request.isOvernight());
        int graceMinutes = request.gracePeriodMinutes() != null
                ? request.gracePeriodMinutes()
                : DEFAULT_GRACE_PERIOD_MINUTES;
        int maxPairingWindowHours = request.maxPairingWindowHours() != null
                ? request.maxPairingWindowHours()
                : DEFAULT_MAX_PAIRING_WINDOW_HOURS;
        String workingDaysStr = normalizeWorkingDays(
                request.workingDays() != null ? request.workingDays() : DEFAULT_WORKING_DAYS);

        validateShiftTimes(request.startTime(), request.endTime(), graceMinutes, maxPairingWindowHours, isOvernight);

        Shift shift = Shift.builder()
                .shiftCode(shiftCode)
                .shiftName(request.shiftName().trim())
                .startTime(request.startTime())
                .endTime(request.endTime())
                .workingDays(workingDaysStr)
                .gracePeriodMinutes(graceMinutes)
                .maxPairingWindowHours(maxPairingWindowHours)
                .isOvernight(isOvernight)
                .isActive(request.isActive() != null ? request.isActive() : true)
                .build();

        Shift saved = shiftRepository.save(shift);
        logger.info("Created shift ID={}, Code={}", saved.getId(), saved.getShiftCode());
        return toShiftResponse(saved);
    }

    /**
     * Replaces a shift definition via {@code PUT /api/v1/admin/shifts/{id}}.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse replaceShift(Long shiftId, UpdateShiftRequest request) {
        if (!StringUtils.hasText(request.shiftName())
                || request.startTime() == null
                || request.endTime() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "shiftName, startTime và endTime không được để trống khi cập nhật toàn bộ ca");
        }
        return updateShift(shiftId, request);
    }

    /**
     * Partially updates a shift definition via {@code PATCH /api/v1/admin/shifts/{id}}.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse patchShift(Long shiftId, PatchShiftRequest request) {
        if (request == null) {
            return getShift(shiftId);
        }
        UpdateShiftRequest mapped = new UpdateShiftRequest(
                null,
                request.shiftName(),
                null,
                null,
                request.gracePeriodMinutes(),
                request.isActive(),
                null,
                null,
                request.maxPairingWindowHours()
        );
        return updateShift(shiftId, mapped);
    }

    /**
     * Updates a shift definition via {@code PATCH} or {@code PUT}.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse updateShift(Long shiftId, UpdateShiftRequest request) {
        Shift shift = findShiftById(shiftId);

        if (StringUtils.hasText(request.shiftCode())
                && !request.shiftCode().trim().equals(shift.getShiftCode())) {
            String newCode = request.shiftCode().trim();
            if (shiftRepository.existsByShiftCode(newCode)) {
                throw new ApiException(ApiErrorCode.CONFLICT,
                        "Mã ca làm việc '" + newCode + "' đã tồn tại.");
            }
            shift.setShiftCode(newCode);
        }

        String shiftName = StringUtils.hasText(request.shiftName())
                ? request.shiftName().trim()
                : shift.getShiftName();
        LocalTime startTime = request.startTime() != null ? request.startTime() : shift.getStartTime();
        LocalTime endTime = request.endTime() != null ? request.endTime() : shift.getEndTime();
        int graceMinutes = request.gracePeriodMinutes() != null
                ? request.gracePeriodMinutes()
                : (shift.getGracePeriodMinutes() != null
                        ? shift.getGracePeriodMinutes()
                        : DEFAULT_GRACE_PERIOD_MINUTES);
        int maxPairingWindowHours = request.maxPairingWindowHours() != null
                ? request.maxPairingWindowHours()
                : (shift.getMaxPairingWindowHours() != null
                        ? shift.getMaxPairingWindowHours()
                        : DEFAULT_MAX_PAIRING_WINDOW_HOURS);
        Boolean isOvernight = request.isOvernight() != null
                ? request.isOvernight()
                : Boolean.TRUE.equals(shift.getIsOvernight());

        validateShiftTimes(startTime, endTime, graceMinutes, maxPairingWindowHours, isOvernight);

        if (request.workingDays() != null) {
            shift.setWorkingDays(normalizeWorkingDays(request.workingDays()));
        }

        shift.setShiftName(shiftName);
        shift.setStartTime(startTime);
        shift.setEndTime(endTime);
        shift.setGracePeriodMinutes(graceMinutes);
        shift.setMaxPairingWindowHours(maxPairingWindowHours);
        shift.setIsOvernight(isOvernight);

        if (request.isActive() != null) {
            if (!request.isActive() && Boolean.TRUE.equals(shift.getIsActive())) {
                checkShiftNotInUse(shiftId);
            }
            shift.setIsActive(request.isActive());
        }

        Shift updated = shiftRepository.save(shift);
        logger.info("Updated shift ID={}, Code={}", updated.getId(), updated.getShiftCode());
        return toShiftResponse(updated);
    }

    /**
     * Deactivates a shift definition if not actively assigned.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse deactivateShift(Long shiftId) {
        Shift shift = findShiftById(shiftId);
        checkShiftNotInUse(shiftId);

        shift.setIsActive(false);
        Shift updated = shiftRepository.save(shift);
        logger.info("Deactivated shift ID={}, Code={}", updated.getId(), updated.getShiftCode());
        return toShiftResponse(updated);
    }

    /**
     * Re-activates a deactivated shift definition.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public ShiftResponse activateShift(Long shiftId) {
        Shift shift = findShiftById(shiftId);
        shift.setIsActive(true);
        Shift updated = shiftRepository.save(shift);
        logger.info("Activated shift ID={}, Code={}", updated.getId(), updated.getShiftCode());
        return toShiftResponse(updated);
    }

    /**
     * Returns details of a single shift by ID.
     */
    @Transactional(readOnly = true)
    public ShiftResponse getShift(Long shiftId) {
        return toShiftResponse(findShiftById(shiftId));
    }

    /**
     * Lists all shifts, optionally filtered to active-only.
     */
    @Transactional(readOnly = true)
    public List<ShiftResponse> getAllShifts(Boolean activeOnly) {
        List<Shift> shifts = Boolean.TRUE.equals(activeOnly)
                ? shiftRepository.findByIsActiveTrue()
                : shiftRepository.findAll();
        return shifts.stream().map(this::toShiftResponse).toList();
    }

    /**
     * Assigns a shift to a single employee, checking overlap and payroll locks.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public EmployeeShiftResponse assignShift(AssignShiftRequest request) {
        User user = userRepository.findById(request.userId())
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân sự với ID: " + request.userId()));

        if (isUserInactive(user)) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Không thể phân ca cho nhân sự không ở trạng thái hoạt động.");
        }

        Shift shift = findShiftById(request.shiftId());
        if (!Boolean.TRUE.equals(shift.getIsActive())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Không thể phân ca đã bị vô hiệu hóa.");
        }

        LocalDate from = request.effectiveFrom();
        LocalDate to = request.effectiveTo();
        if (to != null && from.isAfter(to)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Ngày bắt đầu hiệu lực phải nhỏ hơn hoặc bằng ngày kết thúc.");
        }

        assertAssignmentRangeNotLocked(from, to);
        assertNoOverlap(user, from, to);

        EmployeeShift employeeShift = EmployeeShift.builder()
                .user(user)
                .shift(shift)
                .effectiveFrom(from)
                .effectiveTo(to)
                .build();

        EmployeeShift saved = employeeShiftRepository.save(employeeShift);
        logger.info("Assigned shift ID={}, User={}, Shift={}", saved.getId(), user.getEmployeeCode(), shift.getShiftCode());
        return toEmployeeShiftResponse(saved);
    }

    /**
     * Atomically assigns a shift to a batch of employees, rolling back all assignments
     * if any user is missing, inactive, overlapping, or touching a locked payroll period.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public List<EmployeeShiftResponse> assignShiftBatchAtomic(BatchAssignShiftRequest request) {
        Shift shift = findShiftById(request.shiftId());
        if (!Boolean.TRUE.equals(shift.getIsActive())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Không thể phân ca đã bị vô hiệu hóa.");
        }

        LocalDate from = request.effectiveFrom();
        LocalDate to = request.effectiveTo();
        if (to != null && from.isAfter(to)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Ngày bắt đầu hiệu lực phải nhỏ hơn hoặc bằng ngày kết thúc.");
        }

        assertAssignmentRangeNotLocked(from, to);

        List<EmployeeShift> toSave = new ArrayList<>(request.userIds().size());
        Set<Long> seenUserIds = new LinkedHashSet<>();
        for (Long userId : request.userIds()) {
            if (userId == null || !seenUserIds.add(userId)) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Danh sách userIds chứa ID không hợp lệ hoặc trùng lặp: " + userId);
            }

            User user = userRepository.findById(userId)
                    .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                            "Không tìm thấy nhân sự với ID: " + userId));

            if (isUserInactive(user)) {
                throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                        "Nhân sự không ở trạng thái hoạt động: " + user.getEmployeeCode());
            }

            assertNoOverlap(user, from, to);

            toSave.add(EmployeeShift.builder()
                    .user(user)
                    .shift(shift)
                    .effectiveFrom(from)
                    .effectiveTo(to)
                    .build());
        }

        List<EmployeeShift> saved = employeeShiftRepository.saveAll(toSave);
        logger.info("Atomically assigned shift {} to {} employee(s)", shift.getShiftCode(), saved.size());
        return saved.stream().map(this::toEmployeeShiftResponse).toList();
    }

    /**
     * Updates the {@code effectiveTo} end date of an employee shift assignment, checking
     * date order, payroll period locks, and overlap with other assignments of the same user.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public EmployeeShiftResponse updateEmployeeShift(Long employeeShiftId, UpdateEmployeeShiftRequest request) {
        EmployeeShift employeeShift = employeeShiftRepository.findById(employeeShiftId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy bản ghi phân ca với ID: " + employeeShiftId));

        LocalDate from = employeeShift.getEffectiveFrom();
        LocalDate newTo = request != null ? request.effectiveTo() : null;
        if (newTo != null && newTo.isBefore(from)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Ngày kết thúc hiệu lực phải lớn hơn hoặc bằng ngày bắt đầu.");
        }

        assertAssignmentRangeNotLocked(from, employeeShift.getEffectiveTo());
        assertAssignmentRangeNotLocked(from, newTo);
        assertNoOverlap(employeeShift.getUser(), from, newTo, employeeShiftId);

        employeeShift.setEffectiveTo(newTo);
        EmployeeShift saved = employeeShiftRepository.save(employeeShift);
        logger.info("Updated employee shift assignment ID={}, effectiveTo={}", employeeShiftId, newTo);
        return toEmployeeShiftResponse(saved);
    }

    /**
     * Deletes an employee shift assignment, blocking if it touches a locked payroll period.
     */
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public void unassignShift(Long employeeShiftId) {
        EmployeeShift employeeShift = employeeShiftRepository.findById(employeeShiftId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy bản ghi phân ca với ID: " + employeeShiftId));

        assertAssignmentRangeNotLocked(employeeShift.getEffectiveFrom(), employeeShift.getEffectiveTo());
        employeeShiftRepository.delete(employeeShift);
        logger.info("Deleted employee shift assignment ID={}", employeeShiftId);
    }

    /**
     * Looks up the active shift for a user on a given date.
     */
    @Transactional(readOnly = true)
    public Optional<Shift> findActiveShiftForUser(Long userId, LocalDate date) {
        return employeeShiftRepository.findActiveShiftForUser(userId, date)
                .map(EmployeeShift::getShift);
    }

    /**
     * Evaluates a {@code CHECK_IN} punch against the user's active shift.
     */
    @Transactional(readOnly = true)
    public ShiftEvaluationResult evaluatePunch(Long userId, LocalDate punchDate, LocalTime punchTime) {
        LocalDate shiftStartDate = punchDate;
        Optional<EmployeeShift> activeAssignmentOpt = Optional.empty();

        Optional<EmployeeShift> yesterdayAssignmentOpt =
                employeeShiftRepository.findActiveShiftForUser(userId, punchDate.minusDays(1));
        if (yesterdayAssignmentOpt.isPresent()) {
            Shift yesterdayShift = yesterdayAssignmentOpt.get().getShift();
            if (Boolean.TRUE.equals(yesterdayShift.getIsOvernight())
                    && punchTime.isBefore(yesterdayShift.getEndTime())) {
                activeAssignmentOpt = yesterdayAssignmentOpt;
                shiftStartDate = punchDate.minusDays(1);
            }
        }

        if (activeAssignmentOpt.isEmpty()) {
            activeAssignmentOpt = employeeShiftRepository.findActiveShiftForUser(userId, punchDate);
        }

        if (activeAssignmentOpt.isEmpty()) {
            logger.warn("User ID={} has no shift assigned on {}. Returning ANOMALOUS.", userId, punchDate);
            return ShiftEvaluationResult.anomalous();
        }

        Shift shift = activeAssignmentOpt.get().getShift();
        LocalTime startTime = shift.getStartTime();
        int graceMinutes = shift.getGracePeriodMinutes() != null ? shift.getGracePeriodMinutes() : 0;

        LocalDateTime shiftStartDateTime = LocalDateTime.of(shiftStartDate, startTime);
        LocalDateTime cutoffDateTime = shiftStartDateTime.plusMinutes(graceMinutes);

        LocalDateTime punchDateTime = LocalDateTime.of(punchDate, punchTime);
        if (shiftStartDate.equals(punchDate)
                && cutoffDateTime.toLocalDate().isAfter(punchDate)
                && punchTime.isBefore(startTime)) {
            punchDateTime = LocalDateTime.of(punchDate.plusDays(1), punchTime);
        }

        if (!punchDateTime.isAfter(cutoffDateTime)) {
            return ShiftEvaluationResult.onTime(shift.getId(), shift.getShiftCode(), startTime, graceMinutes);
        } else {
            long lateMinutes = Math.max(0L, Duration.between(shiftStartDateTime, punchDateTime).toMinutes());
            return ShiftEvaluationResult.late(shift.getId(), shift.getShiftCode(), lateMinutes, startTime,
                    graceMinutes);
        }
    }

    /**
     * Resolves the applicable shift for a {@code CHECK_OUT} punch, handling overnight shifts.
     */
    public static Optional<Shift> resolveCheckOutShift(
            ShiftManagementService shiftManagementService,
            Long userId,
            LocalDate punchDate,
            LocalTime punchTime) {
        Optional<Shift> yesterdayShiftOpt = shiftManagementService.findActiveShiftForUser(
                userId, punchDate.minusDays(1));
        if (yesterdayShiftOpt.isPresent()
                && Boolean.TRUE.equals(yesterdayShiftOpt.get().getIsOvernight())
                && punchTime.isBefore(yesterdayShiftOpt.get().getEndTime())) {
            return yesterdayShiftOpt;
        }
        Optional<Shift> todayShiftOpt = shiftManagementService.findActiveShiftForUser(userId, punchDate);
        return todayShiftOpt.isPresent() ? todayShiftOpt : yesterdayShiftOpt;
    }

    /**
     * Result of evaluating a {@code CHECK_OUT} punch.
     */
    public record CheckOutEvaluation(AttendanceStatus status, int overtimeMinutes) {
    }

    /**
     * Evaluates a {@code CHECK_OUT} punch against a shift with 15-minute quantized overtime.
     */
    public static CheckOutEvaluation evaluateCheckOut(
            Optional<Shift> shiftOpt,
            LocalDate punchDate,
            LocalTime punchTime) {
        if (shiftOpt.isEmpty()) {
            return new CheckOutEvaluation(AttendanceStatus.ANOMALOUS, 0);
        }

        Shift shift = shiftOpt.get();
        LocalDate shiftStartDate = punchDate;
        LocalDateTime shiftEndDateTime;
        if (Boolean.TRUE.equals(shift.getIsOvernight())) {
            if (punchTime.isBefore(shift.getStartTime())) {
                shiftStartDate = punchDate.minusDays(1);
            }
            shiftEndDateTime = LocalDateTime.of(shiftStartDate.plusDays(1), shift.getEndTime());
        } else {
            shiftEndDateTime = LocalDateTime.of(shiftStartDate, shift.getEndTime());
        }

        LocalDateTime punchDateTime = LocalDateTime.of(punchDate, punchTime);
        if (punchDateTime.isBefore(shiftEndDateTime)) {
            return new CheckOutEvaluation(AttendanceStatus.EARLY_LEAVE, 0);
        }

        long diffMinutes = Duration.between(shiftEndDateTime, punchDateTime).toMinutes();
        int quantized = (int) (diffMinutes / 15) * 15;
        if (quantized > 0) {
            return new CheckOutEvaluation(AttendanceStatus.OVERTIME, quantized);
        }
        return new CheckOutEvaluation(AttendanceStatus.ON_TIME, 0);
    }

    /**
     * Lists employee shift assignments matching criteria (unpaged helper).
     */
    @Transactional(readOnly = true)
    public List<EmployeeShiftResponse> getEmployeeShifts(
            Long userId, Long shiftId, LocalDate fromDate, LocalDate toDate) {
        return employeeShiftRepository.findByCriteria(userId, shiftId, fromDate, toDate).stream()
                .map(this::toEmployeeShiftResponse)
                .toList();
    }

    /**
     * Returns paginated employee shift assignments filtered by {@code userId}, {@code shiftId},
     * {@code siteId}, {@code fromDate}, and {@code toDate}.
     */
    @Transactional(readOnly = true)
    public PageResponse<EmployeeShiftResponse> getEmployeeShifts(
            Long userId,
            Long shiftId,
            Long siteId,
            LocalDate fromDate,
            LocalDate toDate,
            Pageable pageable) {
        List<EmployeeShiftResponse> filtered = employeeShiftRepository
                .findByCriteria(userId, shiftId, fromDate, toDate).stream()
                .filter(es -> siteId == null
                        || (es.getUser() != null
                                && es.getUser().getSite() != null
                                && siteId.equals(es.getUser().getSite().getId())))
                .map(this::toEmployeeShiftResponse)
                .toList();

        int total = filtered.size();
        int start = (int) Math.min(pageable.getOffset(), total);
        int end = Math.min(start + pageable.getPageSize(), total);
        Page<EmployeeShiftResponse> page = new PageImpl<>(filtered.subList(start, end), pageable, total);
        return PageResponse.from(page);
    }

    /**
     * Checks whether two date ranges {@code [startA, endA]} and {@code [startB, endB]} overlap.
     */
    public boolean isOverlapping(LocalDate startA, LocalDate endA, LocalDate startB, LocalDate endB) {
        return (endA == null || !startB.isAfter(endA)) && (endB == null || !startA.isAfter(endB));
    }

    private void assertNoOverlap(User user, LocalDate from, LocalDate to) {
        assertNoOverlap(user, from, to, null);
    }

    private void assertNoOverlap(User user, LocalDate from, LocalDate to, Long excludeAssignmentId) {
        List<EmployeeShift> existingAssignments = employeeShiftRepository.findByUserId(user.getId());
        for (EmployeeShift existing : existingAssignments) {
            if (excludeAssignmentId != null && excludeAssignmentId.equals(existing.getId())) {
                continue;
            }
            if (isOverlapping(from, to, existing.getEffectiveFrom(), existing.getEffectiveTo())) {
                String existingRange = existing.getEffectiveFrom() + " đến "
                        + (existing.getEffectiveTo() != null ? existing.getEffectiveTo() : "vô thời hạn");
                String requestedRange = from + " đến " + (to != null ? to : "vô thời hạn");
                throw new ApiException(ApiErrorCode.SHIFT_OVERLAPPING,
                        "Khoảng thời gian hiệu lực (" + requestedRange + ") bị chồng lấn với phân ca hiện có ("
                                + existingRange + ", Ca: " + existing.getShift().getShiftCode() + ").");
            }
        }
    }

    private void assertAssignmentRangeNotLocked(LocalDate from, LocalDate to) {
        if (payrollPeriodService == null || from == null) {
            return;
        }
        LocalDate effectiveEnd = to != null ? to : from;
        YearMonth current = YearMonth.from(from);
        YearMonth endYm = YearMonth.from(effectiveEnd);
        int guard = 0;
        while (!current.isAfter(endYm) && guard < 120) {
            payrollPeriodService.assertPeriodNotLocked(current.getYear(), current.getMonthValue());
            current = current.plusMonths(1);
            guard++;
        }
    }

    private boolean isUserInactive(User user) {
        return user.getEmploymentStatus() != EmploymentStatus.ACTIVE
                || user.getStatus() == EmployeeStatus.TERMINATED
                || user.getStatus() == EmployeeStatus.SUSPENDED;
    }

    private void checkShiftNotInUse(Long shiftId) {
        LocalDate today = LocalDate.now(com.fas.common.util.TimeConstants.VIETNAM_ZONE);
        boolean inUse = employeeShiftRepository.findByShiftId(shiftId).stream()
                .anyMatch(es -> es.getEffectiveTo() == null || !es.getEffectiveTo().isBefore(today));

        if (inUse) {
            throw new ApiException(ApiErrorCode.SHIFT_IN_USE,
                    "Không thể vô hiệu hóa ca làm việc đang được phân công cho nhân sự. "
                            + "Vui lòng gỡ phân ca trước khi vô hiệu hóa.");
        }
    }

    private Shift findShiftById(Long shiftId) {
        return shiftRepository.findById(shiftId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy ca làm việc với ID: " + shiftId));
    }

    private void validateShiftTimes(
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Integer maxPairingWindowHours,
            Boolean isOvernight) {
        boolean overnight = Boolean.TRUE.equals(isOvernight);
        if (!overnight && !startTime.isBefore(endTime)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Giờ bắt đầu ca (" + startTime + ") phải nhỏ hơn giờ kết thúc ca (" + endTime + ").");
        }
        if (gracePeriodMinutes == null || gracePeriodMinutes < 0 || gracePeriodMinutes > 60) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Thời gian ân hạn phải nằm trong khoảng từ 0 đến 60 phút.");
        }
        if (maxPairingWindowHours == null || maxPairingWindowHours < 8 || maxPairingWindowHours > 20) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Cửa sổ ghép ca tối đa phải nằm trong khoảng từ 8 đến 20 giờ.");
        }
    }

    private String normalizeWorkingDays(List<String> rawDays) {
        if (rawDays == null || rawDays.isEmpty()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "workingDays phải có ít nhất 1 ngày làm việc.");
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String token : rawDays) {
            if (token == null || token.isBlank()) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Giá trị workingDays không hợp lệ.");
            }
            String upper = token.trim().toUpperCase(Locale.ROOT);
            if (!VALID_DAY_TOKENS.contains(upper)) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Ngày làm việc không hợp lệ: " + token + " (chấp nhận MON..SUN)");
            }
            normalized.add(upper);
        }
        return String.join(",", normalized);
    }

    private List<String> parseWorkingDays(String raw) {
        if (!StringUtils.hasText(raw)) {
            return DEFAULT_WORKING_DAYS;
        }
        return Arrays.stream(raw.split(","))
                .map(s -> s.trim().toUpperCase(Locale.ROOT))
                .filter(s -> !s.isEmpty())
                .toList();
    }

    private ShiftResponse toShiftResponse(Shift shift) {
        return new ShiftResponse(
                shift.getId(),
                shift.getShiftCode(),
                shift.getShiftName(),
                shift.getStartTime(),
                shift.getEndTime(),
                shift.getGracePeriodMinutes(),
                shift.getIsActive(),
                Boolean.TRUE.equals(shift.getIsOvernight()),
                parseWorkingDays(shift.getWorkingDays()),
                shift.getMaxPairingWindowHours() != null
                        ? shift.getMaxPairingWindowHours()
                        : DEFAULT_MAX_PAIRING_WINDOW_HOURS);
    }

    private EmployeeShiftResponse toEmployeeShiftResponse(EmployeeShift es) {
        return new EmployeeShiftResponse(
                es.getId(),
                es.getUser().getId(),
                es.getUser().getEmployeeCode(),
                es.getUser().getFullName(),
                es.getShift().getId(),
                es.getShift().getShiftCode(),
                es.getShift().getShiftName(),
                es.getEffectiveFrom(),
                es.getEffectiveTo());
    }
}

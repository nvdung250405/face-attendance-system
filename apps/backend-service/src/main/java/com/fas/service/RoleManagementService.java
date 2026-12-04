package com.fas.service;

import com.fas.api.dto.response.UserRoleResponse;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.security.websocket.StompSessionRegistry;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * Dịch vụ Quản lý Vòng đời Quyền Quản trị (SOL-BE-026, FR-BE-023, DD-BE-026, ADR-0007).
 */
@Slf4j
@Service
public class RoleManagementService {

    private final UserRepository userRepository;
    private final AuditLogRepository auditLogRepository;
    private final SessionService sessionService;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final StompSessionRegistry stompSessionRegistry;

    @Autowired
    public RoleManagementService(
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            SessionService sessionService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry) {
        this.userRepository = userRepository;
        this.auditLogRepository = auditLogRepository;
        this.sessionService = sessionService;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.stompSessionRegistry = stompSessionRegistry;
    }

    public RoleManagementService(
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            SessionService sessionService,
            JwtAuthenticationFilter jwtAuthenticationFilter) {
        this(userRepository, auditLogRepository, sessionService, jwtAuthenticationFilter, null);
    }

    public RoleManagementService(UserRepository userRepository, AuditLogRepository auditLogRepository) {
        this(userRepository, auditLogRepository, null, null, null);
    }

    /**
     * Cập nhật vai trò người dùng (chặn tự thay đổi vai trò và chặn hạ cấp ADMIN đang hoạt động cuối cùng).
     *
     * @param targetUserId ID của người dùng cần cập nhật vai trò
     * @param newRole      vai trò mới cần gán
     * @param actorUserId  ID của quản trị viên thực hiện thao tác
     * @return phản hồi chi tiết sau khi cập nhật vai trò
     */
    @Transactional(noRollbackFor = ApiException.class)
    public UserRoleResponse updateUserRole(Long targetUserId, Role newRole, Long actorUserId) {
        if (newRole == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Vai trò mới không được để trống");
        }

        User targetUser = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người dùng ID=" + targetUserId));

        User actorUser = userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy quản trị viên ID=" + actorUserId));

        // 1. No Self-Approval (ADR-0007)
        if (actorUser.getId().equals(targetUser.getId())) {
            AuditLog blockedLog = AuditLog.builder()
                    .actor(actorUser)
                    .actorEmail(actorUser.getEmail())
                    .action("SELF_APPROVAL_BLOCKED")
                    .entityType("USER")
                    .entityId(String.valueOf(targetUserId))
                    .afterState("{\"operation\":\"UPDATE_USER_ROLE\",\"targetRole\":\"" + newRole.name() + "\"}")
                    .build();
            auditLogRepository.save(blockedLog);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự thay đổi vai trò của chính mình");
        }

        Role oldRole = targetUser.getRole();

        // 2. Bảo vệ tài khoản ADMIN đang hoạt động cuối cùng (DD-BE-026, FR-BE-023)
        if (oldRole == Role.ADMIN && newRole != Role.ADMIN && isTargetActive(targetUser)) {
            ensureNotLastActiveAdmin(targetUserId);
        }

        String beforeState = "{\"role\":\"" + (oldRole != null ? oldRole.name() : "NONE") + "\"}";
        targetUser.setRole(newRole);
        int currentVersion = targetUser.getTokenVersion() != null ? targetUser.getTokenVersion() : 1;
        targetUser.setTokenVersion(currentVersion + 1);
        User saved = userRepository.save(targetUser);
        String afterState = "{\"role\":\"" + newRole.name() + "\"}";

        if (stompSessionRegistry != null) {
            stompSessionRegistry.disconnectUserSessions(
                    targetUserId,
                    StompErrorPayload.CODE_ROLE_CHANGED,
                    "Vai trò tài khoản đã được cập nhật");
        }
        if (sessionService != null) {
            sessionService.revokeAllSessionsForUser(targetUserId);
        }
        evictTokenVersionCache(saved);

        AuditLog auditLog = AuditLog.builder()
                .actor(actorUser)
                .actorEmail(actorUser.getEmail())
                .action("UPDATE_USER_ROLE")
                .entityType("USER")
                .entityId(String.valueOf(targetUserId))
                .beforeState(beforeState)
                .afterState(afterState)
                .build();
        auditLogRepository.save(auditLog);

        log.info("Cập nhật vai trò người dùng ID={} từ {} sang {} bởi Admin ID={}",
                targetUserId, oldRole, newRole, actorUserId);

        return UserRoleResponse.fromEntity(saved);
    }

    /**
     * Kiểm tra và ngăn chặn vô hiệu hóa nếu nhân viên là ADMIN đang hoạt động cuối cùng.
     *
     * @param targetUserId ID người dùng sắp bị vô hiệu hóa
     */
    @Transactional
    public void assertCanDeactivateAdmin(Long targetUserId) {
        User targetUser = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người dùng ID=" + targetUserId));

        if (targetUser.getRole() == Role.ADMIN && isTargetActive(targetUser)) {
            ensureNotLastActiveAdmin(targetUserId);
        }
    }

    private void evictTokenVersionCache(User user) {
        if (jwtAuthenticationFilter == null || user == null) {
            return;
        }
        if (StringUtils.hasText(user.getEmail())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmail());
        }
        if (StringUtils.hasText(user.getEmployeeCode())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmployeeCode());
        }
    }

    private static boolean isTargetActive(User user) {
        return user.getEmploymentStatus() != EmploymentStatus.TERMINATED
                && user.getEmploymentStatus() != EmploymentStatus.SUSPENDED
                && user.getStatus() == EmployeeStatus.ACTIVE;
    }

    private void ensureNotLastActiveAdmin(Long targetUserId) {
        List<User> activeAdmins = userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE);
        long activeAdminCount = activeAdmins.size();

        if (activeAdminCount <= 1) {
            log.warn("Từ chối thao tác hạ cấp/thu hồi role: Người dùng ID={} là ADMIN đang hoạt động cuối cùng", targetUserId);
            throw new ApiException(ApiErrorCode.LAST_ADMIN_CANNOT_BE_DEMOTED,
                    "Không thể thu hồi hoặc hạ cấp tài khoản Quản trị viên (ADMIN) đang hoạt động cuối cùng");
        }
    }
}

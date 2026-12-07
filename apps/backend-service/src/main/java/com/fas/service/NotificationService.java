package com.fas.service;

import com.fas.api.dto.response.NotificationResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Notification;
import com.fas.data.entity.User;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.repository.NotificationRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;

/**
 * In-app notification service supporting per-user queries, unread counts, and mark-read operations.
 */
@Slf4j
@Service
public class NotificationService {

    private final NotificationRepository notificationRepository;
    private final UserRepository userRepository;
    private final Clock clock;

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired
    public NotificationService(NotificationRepository notificationRepository, UserRepository userRepository) {
        this(notificationRepository, userRepository, Clock.systemDefaultZone());
    }

    public NotificationService(
            NotificationRepository notificationRepository,
            UserRepository userRepository,
            Clock clock) {
        this.notificationRepository = notificationRepository;
        this.userRepository = userRepository;
        this.clock = clock;
    }

    /**
     * Creates an in-app notification for the specified recipient.
     */
    @Transactional
    public NotificationResponse createNotification(
            Long userId,
            NotificationEventType eventType,
            String title,
            String body,
            String referenceType,
            String referenceId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người nhận ID=" + userId));

        Notification notification = Notification.builder()
                .user(user)
                .eventType(eventType)
                .title(title != null && title.length() > 255 ? title.substring(0, 252) + "..." : title)
                .body(body != null && body.length() > 1000 ? body.substring(0, 997) + "..." : body)
                .referenceType(referenceType)
                .referenceId(referenceId)
                .readAt(null)
                .createdAt(clock.instant())
                .build();

        Notification saved = notificationRepository.save(notification);
        log.info("Created notification ID={} for userId={} (event={})", saved.getId(), userId, eventType);
        return NotificationResponse.fromEntity(saved);
    }

    /**
     * Queries paginated notifications for a user.
     */
    @Transactional(readOnly = true)
    public Page<NotificationResponse> getUserNotifications(Long userId, Pageable pageable) {
        return getUserNotifications(userId, false, pageable);
    }

    /**
     * Queries paginated notifications for a user, optionally restricted to unread items.
     */
    @Transactional(readOnly = true)
    public Page<NotificationResponse> getUserNotifications(Long userId, boolean unreadOnly, Pageable pageable) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + userId);
        }
        if (unreadOnly && entityManager != null) {
            TypedQuery<Notification> query = entityManager.createQuery(
                    "SELECT n FROM Notification n WHERE n.user.id = :userId AND n.readAt IS NULL "
                            + "ORDER BY n.createdAt DESC",
                    Notification.class);
            query.setParameter("userId", userId);
            query.setFirstResult((int) pageable.getOffset());
            query.setMaxResults(pageable.getPageSize());
            List<Notification> content = query.getResultList();

            long total = entityManager.createQuery(
                            "SELECT COUNT(n) FROM Notification n WHERE n.user.id = :userId AND n.readAt IS NULL",
                            Long.class)
                    .setParameter("userId", userId)
                    .getSingleResult();
            return new PageImpl<>(content, pageable, total).map(NotificationResponse::fromEntity);
        }
        return notificationRepository.findByUserIdOrderByCreatedAtDesc(userId, pageable)
                .map(NotificationResponse::fromEntity);
    }

    /**
     * Counts unread notifications for a user.
     */
    @Transactional(readOnly = true)
    public long getUnreadCount(Long userId) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + userId);
        }
        return notificationRepository.countByUserIdAndReadAtIsNull(userId);
    }

    /**
     * Marks a single notification as read after checking ownership.
     */
    @Transactional
    public NotificationResponse markAsRead(Long notificationId, Long userId) {
        Notification notification = notificationRepository.findById(notificationId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy thông báo ID=" + notificationId));

        if (!notification.getUser().getId().equals(userId)) {
            throw new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                    "Thông báo không thuộc về nhân viên ID=" + userId);
        }

        if (notification.getReadAt() == null) {
            notification.setReadAt(clock.instant());
            notification = notificationRepository.save(notification);
        }

        return NotificationResponse.fromEntity(notification);
    }

    /**
     * Marks all notifications for the user as read.
     */
    @Transactional
    public void markAllAsRead(Long userId) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + userId);
        }
        notificationRepository.markAllAsReadByUserId(userId, clock.instant());
    }
}

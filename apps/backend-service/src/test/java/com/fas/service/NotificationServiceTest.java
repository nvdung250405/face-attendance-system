package com.fas.service;

import com.fas.api.dto.response.NotificationResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Notification;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.NotificationRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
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
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit Tests for {@link NotificationService} covering BVA truncation limits,
 * unread JPQL queries, ownership checks, idempotency, and error branches.
 */
@ExtendWith(MockitoExtension.class)
class NotificationServiceTest {

    @Mock
    private NotificationRepository notificationRepository;

    @Mock
    private UserRepository userRepository;

    private final Instant fixedInstant = Instant.parse("2026-10-10T10:00:00Z");
    private final Clock fixedClock = Clock.fixed(fixedInstant, ZoneId.of("UTC"));

    private NotificationService notificationService;
    private User sampleUser;

    @BeforeEach
    void setUp() {
        notificationService = new NotificationService(notificationRepository, userRepository, fixedClock);

        sampleUser = User.builder()
                .id(100L)
                .employeeCode("EMP001")
                .fullName("Nguyen Van A")
                .email("nva@fas.com")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build();
    }

    @Nested
    @DisplayName("1. Create Notification & BVA Truncation")
    class CreateNotificationTests {

        @Test
        @DisplayName("Tạo thông báo thành công khi user tồn tại")
        void createNotification_validUser_savesAndReturnsResponse() {
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(notificationRepository.save(any(Notification.class))).thenAnswer(inv -> {
                Notification saved = inv.getArgument(0);
                saved.setId(1L);
                return saved;
            });

            NotificationResponse response = notificationService.createNotification(
                    100L,
                    NotificationEventType.EXCUSE_REQUEST_DECIDED,
                    "Đơn giải trình đã duyệt",
                    "Đơn xin phép ngày 10/10/2026 đã được duyệt",
                    "EXCUSE_REQUEST",
                    "55");

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo(1L);
            assertThat(response.userId()).isEqualTo(100L);
            assertThat(response.eventType()).isEqualTo(NotificationEventType.EXCUSE_REQUEST_DECIDED);
            assertThat(response.title()).isEqualTo("Đơn giải trình đã duyệt");
            assertThat(response.referenceType()).isEqualTo("EXCUSE_REQUEST");
            assertThat(response.referenceId()).isEqualTo("55");
            assertThat(response.readAt()).isNull();
            assertThat(response.createdAt()).isEqualTo(fixedInstant);
            verify(notificationRepository).save(any(Notification.class));
        }

        @Test
        @DisplayName("BVA: Title > 255 chars and Body > 1000 chars are truncated with ellipsis")
        void createNotification_exceedingMaxLengths_truncatesWithEllipsis() {
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(notificationRepository.save(any(Notification.class))).thenAnswer(inv -> {
                Notification saved = inv.getArgument(0);
                saved.setId(2L);
                return saved;
            });

            String longTitle = "T".repeat(256);
            String longBody = "B".repeat(1001);

            NotificationResponse response = notificationService.createNotification(
                    100L, NotificationEventType.PIN_LOCKED, longTitle, longBody, null, null);

            assertThat(response.title()).hasSize(255).endsWith("...");
            assertThat(response.body()).hasSize(1000).endsWith("...");
        }

        @Test
        @DisplayName("BVA: Exact boundary lengths (255/1000) and null title/body are preserved")
        void createNotification_exactBoundaryAndNullFields_preservedWithoutTruncation() {
            NotificationService defaultClockService =
                    new NotificationService(notificationRepository, userRepository);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(notificationRepository.save(any(Notification.class))).thenAnswer(inv -> {
                Notification saved = inv.getArgument(0);
                saved.setId(3L);
                return saved;
            });

            String exactTitle = "A".repeat(255);
            String exactBody = "C".repeat(1000);
            NotificationResponse exactResp = defaultClockService.createNotification(
                    100L, NotificationEventType.ACCOUNT_CREATED, exactTitle, exactBody, null, null);
            NotificationResponse nullResp = notificationService.createNotification(
                    100L, NotificationEventType.ACCOUNT_CREATED, null, null, null, null);

            assertThat(exactResp.title()).isEqualTo(exactTitle);
            assertThat(exactResp.body()).isEqualTo(exactBody);
            assertThat(exactResp.createdAt()).isNotNull();
            assertThat(nullResp.title()).isNull();
            assertThat(nullResp.body()).isNull();
        }

        @Test
        @DisplayName("Ném lỗi khi người nhận không tồn tại")
        void createNotification_userNotFound_throwsEmployeeNotFound() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> notificationService.createNotification(
                    999L,
                    NotificationEventType.PIN_LOCKED,
                    "Tiêu đề",
                    "Nội dung",
                    null,
                    null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            verify(notificationRepository, never()).save(any());
        }
    }

    @Nested
    @DisplayName("2. Query Notifications & Unread Count")
    class QueryNotificationTests {

        @Test
        @DisplayName("Tra cứu danh sách thông báo theo phân trang")
        void getUserNotifications_defaultAll_returnsPagedNotifications() {
            when(userRepository.existsById(100L)).thenReturn(true);

            Notification notif = Notification.builder()
                    .id(1L)
                    .user(sampleUser)
                    .eventType(NotificationEventType.ACCOUNT_CREATED)
                    .title("Tài khoản đã tạo")
                    .createdAt(fixedInstant)
                    .build();

            Pageable pageable = PageRequest.of(0, 10);
            when(notificationRepository.findByUserIdOrderByCreatedAtDesc(100L, pageable))
                    .thenReturn(new PageImpl<>(List.of(notif), pageable, 1));

            Page<NotificationResponse> result = notificationService.getUserNotifications(100L, pageable);

            assertThat(result.getTotalElements()).isEqualTo(1);
            assertThat(result.getContent().get(0).title()).isEqualTo("Tài khoản đã tạo");
        }

        @Test
        @DisplayName("unreadOnly=true with EntityManager queries unread items and total count via JPQL")
        @SuppressWarnings("unchecked")
        void getUserNotifications_unreadOnlyWithEntityManager_executesJpqlQuery() {
            EntityManager entityManager = mock(EntityManager.class);
            TypedQuery<Notification> listQuery = mock(TypedQuery.class);
            TypedQuery<Long> countQuery = mock(TypedQuery.class);
            ReflectionTestUtils.setField(notificationService, "entityManager", entityManager);

            Notification unread = Notification.builder()
                    .id(10L)
                    .user(sampleUser)
                    .eventType(NotificationEventType.PIN_LOCKED)
                    .title("Chưa đọc")
                    .readAt(null)
                    .createdAt(fixedInstant)
                    .build();

            when(userRepository.existsById(100L)).thenReturn(true);
            when(entityManager.createQuery(anyString(), eq(Notification.class))).thenReturn(listQuery);
            when(listQuery.setParameter("userId", 100L)).thenReturn(listQuery);
            when(listQuery.setFirstResult(10)).thenReturn(listQuery);
            when(listQuery.setMaxResults(10)).thenReturn(listQuery);
            when(listQuery.getResultList()).thenReturn(List.of(unread));

            when(entityManager.createQuery(anyString(), eq(Long.class))).thenReturn(countQuery);
            when(countQuery.setParameter("userId", 100L)).thenReturn(countQuery);
            when(countQuery.getSingleResult()).thenReturn(11L);

            Pageable pageable = PageRequest.of(1, 10);
            Page<NotificationResponse> result = notificationService.getUserNotifications(100L, true, pageable);

            assertThat(result.getTotalElements()).isEqualTo(11L);
            assertThat(result.getContent()).hasSize(1);
            assertThat(result.getContent().get(0).id()).isEqualTo(10L);
            verify(notificationRepository, never()).findByUserIdOrderByCreatedAtDesc(any(), any());
        }

        @Test
        @DisplayName("unreadOnly=true without EntityManager falls back to repository query")
        void getUserNotifications_unreadOnlyWithoutEntityManager_fallsBackToRepository() {
            when(userRepository.existsById(100L)).thenReturn(true);
            Pageable pageable = PageRequest.of(0, 5);
            when(notificationRepository.findByUserIdOrderByCreatedAtDesc(100L, pageable))
                    .thenReturn(new PageImpl<>(List.of(), pageable, 0));

            Page<NotificationResponse> result = notificationService.getUserNotifications(100L, true, pageable);

            assertThat(result.getTotalElements()).isZero();
            verify(notificationRepository).findByUserIdOrderByCreatedAtDesc(100L, pageable);
        }

        @Test
        @DisplayName("Tra cứu thất bại khi nhân viên không tồn tại")
        void getUserNotifications_userNotFound_throwsEmployeeNotFound() {
            when(userRepository.existsById(999L)).thenReturn(false);

            Pageable pageable = PageRequest.of(0, 10);
            assertThatThrownBy(() -> notificationService.getUserNotifications(999L, pageable))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("Đếm số lượng thông báo chưa đọc")
        void getUnreadCount_existingUser_returnsUnreadCount() {
            when(userRepository.existsById(100L)).thenReturn(true);
            when(notificationRepository.countByUserIdAndReadAtIsNull(100L)).thenReturn(3L);

            long count = notificationService.getUnreadCount(100L);

            assertThat(count).isEqualTo(3L);
        }

        @Test
        @DisplayName("Đếm số lượng thông báo chưa đọc ném lỗi khi nhân viên không tồn tại")
        void getUnreadCount_userNotFound_throwsEmployeeNotFound() {
            when(userRepository.existsById(999L)).thenReturn(false);

            assertThatThrownBy(() -> notificationService.getUnreadCount(999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }
    }

    @Nested
    @DisplayName("3. Mark As Read & Mark All As Read")
    class MarkAsReadTests {

        @Test
        @DisplayName("Đánh dấu một thông báo chưa đọc thành công")
        void markAsRead_unreadOwnedNotification_setsReadAtAndSaves() {
            Notification notif = Notification.builder()
                    .id(1L)
                    .user(sampleUser)
                    .eventType(NotificationEventType.PAYROLL_PERIOD_LOCKED)
                    .title("Kỳ công đã chốt")
                    .readAt(null)
                    .createdAt(fixedInstant)
                    .build();

            when(notificationRepository.findById(1L)).thenReturn(Optional.of(notif));
            when(notificationRepository.save(any(Notification.class))).thenAnswer(inv -> inv.getArgument(0));

            NotificationResponse response = notificationService.markAsRead(1L, 100L);

            assertThat(response.readAt()).isEqualTo(fixedInstant);
            verify(notificationRepository).save(notif);
        }

        @Test
        @DisplayName("Đánh dấu đã đọc trên thông báo đã đọc trước đó là idempotent (không gọi save)")
        void markAsRead_alreadyReadNotification_doesNotResave() {
            Instant earlier = Instant.parse("2026-10-09T09:00:00Z");
            Notification notif = Notification.builder()
                    .id(2L)
                    .user(sampleUser)
                    .eventType(NotificationEventType.PAYROLL_PERIOD_LOCKED)
                    .title("Đã đọc")
                    .readAt(earlier)
                    .createdAt(earlier)
                    .build();
            when(notificationRepository.findById(2L)).thenReturn(Optional.of(notif));

            NotificationResponse response = notificationService.markAsRead(2L, 100L);

            assertThat(response.readAt()).isEqualTo(earlier);
            verify(notificationRepository, never()).save(any());
        }

        @Test
        @DisplayName("Ném lỗi RESOURCE_NOT_FOUND khi thông báo không tồn tại")
        void markAsRead_notificationNotFound_throwsResourceNotFound() {
            when(notificationRepository.findById(404L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> notificationService.markAsRead(404L, 100L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Ném lỗi IDOR RESOURCE_NOT_FOUND nếu thông báo không thuộc về nhân viên yêu cầu")
        void markAsRead_notOwner_throwsResourceNotFound() {
            User otherUser = User.builder().id(200L).build();
            Notification notif = Notification.builder()
                    .id(1L)
                    .user(otherUser)
                    .build();

            when(notificationRepository.findById(1L)).thenReturn(Optional.of(notif));

            assertThatThrownBy(() -> notificationService.markAsRead(1L, 100L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            verify(notificationRepository, never()).save(any());
        }

        @Test
        @DisplayName("Đánh dấu tất cả thông báo của nhân viên đã đọc")
        void markAllAsRead_existingUser_updatesAllUnread() {
            when(userRepository.existsById(100L)).thenReturn(true);

            notificationService.markAllAsRead(100L);

            verify(notificationRepository).markAllAsReadByUserId(eq(100L), eq(fixedInstant));
        }

        @Test
        @DisplayName("Đánh dấu tất cả thông báo ném lỗi khi nhân viên không tồn tại")
        void markAllAsRead_userNotFound_throwsEmployeeNotFound() {
            when(userRepository.existsById(999L)).thenReturn(false);

            assertThatThrownBy(() -> notificationService.markAllAsRead(999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            verify(notificationRepository, never()).markAllAsReadByUserId(any(), any());
        }
    }
}

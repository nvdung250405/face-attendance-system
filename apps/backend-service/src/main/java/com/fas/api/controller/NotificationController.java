package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.response.NotificationResponse;
import com.fas.api.dto.response.UnreadCountResponse;
import com.fas.security.CurrentUserService;
import com.fas.service.NotificationService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST controller for personal in-app notifications.
 */
@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {

    private final NotificationService notificationService;
    private final CurrentUserService currentUserService;

    public NotificationController(
            NotificationService notificationService,
            CurrentUserService currentUserService) {
        this.notificationService = notificationService;
        this.currentUserService = currentUserService;
    }

    /**
     * Queries paginated notifications for the authenticated user, optionally filtered to {@code unreadOnly}.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public PageResponse<NotificationResponse> getMyNotifications(
            @RequestParam(name = "unreadOnly", required = false, defaultValue = "false") boolean unreadOnly,
            @PageableDefault(size = 20, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        Page<NotificationResponse> notifications = unreadOnly
                ? notificationService.getUserNotifications(userId, true, pageable)
                : notificationService.getUserNotifications(userId, pageable);
        return PageResponse.from(notifications);
    }

    /**
     * Counts unread notifications for the authenticated user.
     */
    @GetMapping("/unread-count")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public UnreadCountResponse getUnreadCount(Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        long unreadCount = notificationService.getUnreadCount(userId);
        return new UnreadCountResponse(unreadCount);
    }

    /**
     * Marks a single notification as read.
     */
    @PatchMapping("/{id}/read")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public NotificationResponse markAsRead(
            @PathVariable("id") Long id,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return notificationService.markAsRead(id, userId);
    }

    /**
     * Marks all notifications for the authenticated user as read ({@code 204 No Content}).
     */
    @PostMapping("/read-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("isAuthenticated()")
    public void markAllAsRead(Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        notificationService.markAllAsRead(userId);
    }
}

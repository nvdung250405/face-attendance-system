package com.fas.security.jwt;

import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.UserRepository;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.lang.NonNull;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

/**
 * Filter đánh chặn từng HTTP request để trích xuất, xác thực Bearer JWT Token,
 * kiểm tra trạng thái tài khoản và đối chiếu {@code token_version} qua Caffeine cache.
 */
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtTokenProvider tokenProvider;
    private final UserRepository userRepository;
    private final Cache<String, TokenVersionEntry> tokenVersionCache = Caffeine.newBuilder()
            .expireAfterWrite(15, TimeUnit.MINUTES)
            .maximumSize(50_000)
            .build();

    public JwtAuthenticationFilter(JwtTokenProvider tokenProvider) {
        this(tokenProvider, null);
    }

    @Autowired
    public JwtAuthenticationFilter(
            JwtTokenProvider tokenProvider,
            @Autowired(required = false) UserRepository userRepository) {
        this.tokenProvider = tokenProvider;
        this.userRepository = userRepository;
    }

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain) throws ServletException, IOException {

        String token = resolveToken(request);

        if (StringUtils.hasText(token) && tokenProvider.validateToken(token)) {
            String username = tokenProvider.getUsernameFromToken(token);
            AuthEvaluation evaluation = evaluateUserAndTokenVersion(username, token);

            if (evaluation.allowed()) {
                String role = evaluation.role() != null ? evaluation.role() : tokenProvider.getRoleFromToken(token);
                List<SimpleGrantedAuthority> authorities = Collections.singletonList(
                        new SimpleGrantedAuthority("ROLE_" + (role != null ? role : "EMPLOYEE"))
                );

                UsernamePasswordAuthenticationToken authentication =
                        new UsernamePasswordAuthenticationToken(username, null, authorities);
                authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));

                SecurityContextHolder.getContext().setAuthentication(authentication);
            } else {
                SecurityContextHolder.clearContext();
            }
        }

        filterChain.doFilter(request, response);
    }

    /**
     * Evicts a cached user's {@code token_version} entry immediately upon session revocation or
     * status/role change.
     */
    public void evictTokenVersionCache(String username) {
        if (StringUtils.hasText(username)) {
            tokenVersionCache.invalidate(cacheKey(username));
        }
    }

    /**
     * Clears the entire {@code token_version} cache.
     */
    public void evictAllTokenVersionCache() {
        tokenVersionCache.invalidateAll();
    }

    private AuthEvaluation evaluateUserAndTokenVersion(String username, String token) {
        if (userRepository == null || !StringUtils.hasText(username)) {
            return new AuthEvaluation(true, tokenProvider.getRoleFromToken(token));
        }

        String key = cacheKey(username);
        TokenVersionEntry cached = tokenVersionCache.getIfPresent(key);
        if (cached == null) {
            Optional<User> userOpt = userRepository.findByEmail(username)
                    .or(() -> userRepository.findByEmployeeCode(username));
            if (userOpt.isEmpty()) {
                return new AuthEvaluation(true, tokenProvider.getRoleFromToken(token));
            }
            User user = userOpt.get();
            cached = new TokenVersionEntry(
                    isUserActive(user),
                    user.getTokenVersion() != null ? user.getTokenVersion() : 1,
                    user.getRole() != null ? user.getRole().name() : "EMPLOYEE");
            tokenVersionCache.put(key, cached);
        }

        if (!cached.active()) {
            return new AuthEvaluation(false, null);
        }

        Integer tokenVersion = tokenProvider.getTokenVersionFromToken(token);
        if (tokenVersion == null || tokenVersion != cached.tokenVersion()) {
            return new AuthEvaluation(false, null);
        }

        return new AuthEvaluation(true, cached.role());
    }

    private static boolean isUserActive(User user) {
        EmploymentStatus employmentStatus = user.getEmploymentStatus();
        if (employmentStatus == EmploymentStatus.TERMINATED || employmentStatus == EmploymentStatus.SUSPENDED) {
            return false;
        }
        EmployeeStatus legacyStatus = user.getStatus();
        return legacyStatus != EmployeeStatus.TERMINATED && legacyStatus != EmployeeStatus.SUSPENDED;
    }

    private static String cacheKey(String username) {
        return username.trim().toLowerCase(Locale.ROOT);
    }

    private String resolveToken(HttpServletRequest request) {
        String bearerToken = request.getHeader("Authorization");
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            return bearerToken.substring(7);
        }
        return null;
    }

    private record TokenVersionEntry(boolean active, int tokenVersion, String role) {
    }

    private record AuthEvaluation(boolean allowed, String role) {
    }
}

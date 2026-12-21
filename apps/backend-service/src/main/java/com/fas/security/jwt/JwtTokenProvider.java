package com.fas.security.jwt;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

/**
 * JwtTokenProvider: Sinh và thẩm định JSON Web Token (HMAC-SHA256) kèm {@code token_version}.
 */
@Component
public class JwtTokenProvider {

    public static final long DEFAULT_EXPIRATION_MINUTES = 15L;
    public static final String CLAIM_ROLE = "role";
    public static final String CLAIM_TOKEN_VERSION = "token_version";

    private static final Logger logger = LoggerFactory.getLogger(JwtTokenProvider.class);

    private final SecretKey key;
    private final long expirationMillis;

    public JwtTokenProvider(String jwtSecret, long expirationHours) {
        this(jwtSecret, null, expirationHours);
    }

    @Autowired
    public JwtTokenProvider(
            @Value("${fas.security.jwt-secret}") String jwtSecret,
            @Value("${fas.security.jwt-expiration-minutes:#{null}}") Long expirationMinutes,
            @Value("${fas.security.jwt-expiration-hours:#{null}}") Long legacyExpirationHours) {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("Thiếu cấu hình fas.security.jwt-secret (JWT_SECRET)");
        }
        byte[] secretBytes = jwtSecret.getBytes(StandardCharsets.UTF_8);
        if (secretBytes.length < 32) {
            throw new IllegalStateException(
                    "fas.security.jwt-secret phải có độ dài tối thiểu 32 byte để đủ mạnh cho HMAC-SHA256");
        }
        this.key = Keys.hmacShaKeyFor(secretBytes);
        if (expirationMinutes != null && expirationMinutes > 0) {
            this.expirationMillis = expirationMinutes * 60_000L;
        } else if (legacyExpirationHours != null && legacyExpirationHours > 0) {
            this.expirationMillis = legacyExpirationHours * 3_600_000L;
        } else {
            this.expirationMillis = DEFAULT_EXPIRATION_MINUTES * 60_000L;
        }
    }

    /**
     * Sinh JWT Token với {@code token_version = 1} mặc định (tương thích ngược tới Wave 2).
     */
    public String generateToken(String username, String role) {
        return generateToken(username, role, 1);
    }

    /**
     * Sinh JWT Token cho người dùng kèm vai trò và {@code token_version}.
     */
    public String generateToken(String username, String role, int tokenVersion) {
        Date now = new Date();
        Date expiryDate = new Date(now.getTime() + expirationMillis);

        return Jwts.builder()
                .subject(username)
                .claim(CLAIM_ROLE, role)
                .claim(CLAIM_TOKEN_VERSION, tokenVersion)
                .issuedAt(now)
                .expiration(expiryDate)
                .signWith(key)
                .compact();
    }

    /**
     * Thẩm định tính hợp lệ và thời hạn của JWT Token.
     */
    public boolean validateToken(String token) {
        try {
            Jwts.parser()
                    .verifyWith(key)
                    .build()
                    .parseSignedClaims(token);
            return true;
        } catch (ExpiredJwtException e) {
            logger.warn("JWT Token đã hết hạn: {}", e.getMessage());
        } catch (JwtException | IllegalArgumentException e) {
            logger.warn("JWT Token không hợp lệ: {}", e.getMessage());
        }
        return false;
    }

    /**
     * Trích xuất username (subject) từ JWT Token.
     */
    public String getUsernameFromToken(String token) {
        return parseClaims(token).getSubject();
    }

    /**
     * Trích xuất vai trò (Role) từ JWT Token.
     */
    public String getRoleFromToken(String token) {
        return parseClaims(token).get(CLAIM_ROLE, String.class);
    }

    /**
     * Trích xuất {@code token_version} từ JWT Token (null nếu token không có claim này).
     */
    public Integer getTokenVersionFromToken(String token) {
        Number version = parseClaims(token).get(CLAIM_TOKEN_VERSION, Number.class);
        return version != null ? version.intValue() : null;
    }

    public long getExpirationMillis() {
        return expirationMillis;
    }

    private Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }
}

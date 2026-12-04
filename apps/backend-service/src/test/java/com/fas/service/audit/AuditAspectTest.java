package com.fas.service.audit;

import com.fas.data.entity.AuditLog;
import com.fas.data.entity.User;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.reflect.MethodSignature;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.lang.reflect.Method;
import java.util.Collections;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Kiểm thử đơn vị cho {@link AuditAspect} và {@link AuditService}
 * (TASK-BE-017, BLD-BE-015, TST-BE-015, SOL-BE-007, DD-BE-002, ARC-006).
 */
@ExtendWith(MockitoExtension.class)
class AuditAspectTest {

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private ProceedingJoinPoint joinPoint;

    @Mock
    private MethodSignature methodSignature;

    private ObjectMapper objectMapper;
    private AuditService auditService;
    private AuditAspect auditAspect;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        auditService = new AuditService(auditLogRepository, userRepository, objectMapper);
        auditAspect = new AuditAspect(auditService);

        SecurityContextHolder.clearContext();
        RequestContextHolder.resetRequestAttributes();
        AuditContextHolder.clear();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        RequestContextHolder.resetRequestAttributes();
        AuditContextHolder.clear();
    }

    // Dummy service interface & implementation để test reflection & SpEL
    interface SampleService {
        @Auditable(action = "UPDATE_ATTENDANCE", entityType = "ATTENDANCE_LOG", entityId = "#logId")
        SampleResult updateAttendance(Long logId, String newStatus);

        @Auditable(action = "CREATE_USER", entityType = "USER", entityId = "#result.id")
        SampleResult createUser(String email);

        @Auditable(action = "FALLBACK_ACTION", entityType = "ATTENDANCE_LOG")
        void doSomethingWithoutId(Long targetId);

        @Auditable(action = "SPEL_BEFORE", entityType = "USER", beforeState = "#oldState", includeState = false)
        SampleResult updateWithSpelBeforeNoAfter(String oldState, String newState);

        @Auditable(action = "RESULT_RECORD_ID", entityType = "ATTENDANCE_LOG")
        RecordIdResult createRecordWithoutParams();

        @Auditable(action = "NO_ID_ACTION", entityType = "SYSTEM")
        void doSomethingNoIdAtAll();
    }

    record SampleResult(Long id, String status) {
    }

    record RecordIdResult(Long recordId, String status) {
    }

    @Test
    @DisplayName("AuditAspect: Ghi nhận kiểm toán thành công khi có đầy đủ SecurityContext và RequestContext")
    void auditMethod_withFullContext_shouldPersistAuditLog() throws Throwable {
        // GIVEN: Đăng nhập với tài khoản HR
        String hrEmail = "hr@fas.com";
        User hrUser = User.builder().id(99L).email(hrEmail).employeeCode("EMP099").fullName("HR Manager").build();
        when(userRepository.findByEmail(hrEmail)).thenReturn(Optional.of(hrUser));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(hrEmail, null, Collections.emptyList())
        );

        // GIVEN: HTTP Request có header X-Forwarded-For
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Forwarded-For", "203.0.113.195, 10.0.0.1");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        // GIVEN: JoinPoint cho phương thức updateAttendance
        Method method = SampleService.class.getMethod("updateAttendance", Long.class, String.class);
        Auditable auditable = method.getAnnotation(Auditable.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{101L, "ON_TIME"});
        SampleResult expectedResult = new SampleResult(101L, "ON_TIME");
        when(joinPoint.proceed()).thenReturn(expectedResult);

        // Ghi nhận AuditLogRepository save
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // WHEN
        Object result = auditAspect.auditMethod(joinPoint, auditable);

        // THEN
        assertThat(result).isEqualTo(expectedResult);

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository, times(1)).save(captor.capture());
        AuditLog savedLog = captor.getValue();

        assertThat(savedLog.getAction()).isEqualTo("UPDATE_ATTENDANCE");
        assertThat(savedLog.getEntityType()).isEqualTo("ATTENDANCE_LOG");
        assertThat(savedLog.getEntityId()).isEqualTo("101");
        assertThat(savedLog.getActor()).isEqualTo(hrUser);
        assertThat(savedLog.getActorEmail()).isEqualTo(hrEmail);
        assertThat(savedLog.getIpAddress()).isEqualTo("203.0.113.195");
        assertThat(savedLog.getAfterState()).contains("ON_TIME");
    }

    @Test
    @DisplayName("AuditAspect: Chụp beforeState và entityId từ AuditContextHolder")
    void auditMethod_withAuditContextHolder_shouldCaptureBeforeAndAfterStates() throws Throwable {
        // GIVEN: Đặt beforeState và entityId thủ công trong AuditContextHolder
        AuditContextHolder.setEntityId("LOG-999");
        AuditContextHolder.setBeforeState(Map.of("id", 999, "status", "LATE", "lateMinutes", 15));

        Method method = SampleService.class.getMethod("updateAttendance", Long.class, String.class);
        Auditable auditable = method.getAnnotation(Auditable.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{999L, "ON_TIME"});

        SampleResult resultDto = new SampleResult(999L, "ON_TIME");
        when(joinPoint.proceed()).thenReturn(resultDto);
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // WHEN
        auditAspect.auditMethod(joinPoint, auditable);

        // THEN
        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository).save(captor.capture());
        AuditLog saved = captor.getValue();

        assertThat(saved.getEntityId()).isEqualTo("LOG-999");
        assertThat(saved.getBeforeState()).contains("LATE");
        assertThat(saved.getBeforeState()).contains("15");
        assertThat(saved.getAfterState()).contains("ON_TIME");

        // Đảm bảo AuditContextHolder được dọn sạch sau khi Aspect chạy xong
        assertThat(AuditContextHolder.getBeforeState()).isNull();
        assertThat(AuditContextHolder.getEntityId()).isNull();
    }

    @Test
    @DisplayName("AuditAspect: Fallback tác nhân SYSTEM và IP mặc định khi không có ngữ cảnh Web/Auth")
    void auditMethod_withoutContext_shouldFallbackToSystemAndDefaultIp() throws Throwable {
        // GIVEN: Không có SecurityContext và RequestContext (background job)
        Method method = SampleService.class.getMethod("updateAttendance", Long.class, String.class);
        Auditable auditable = method.getAnnotation(Auditable.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{555L, "ON_TIME"});
        when(joinPoint.proceed()).thenReturn(new SampleResult(555L, "ON_TIME"));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // WHEN
        auditAspect.auditMethod(joinPoint, auditable);

        // THEN
        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository).save(captor.capture());
        AuditLog saved = captor.getValue();

        assertThat(saved.getActor()).isNull();
        assertThat(saved.getActorEmail()).isEqualTo("SYSTEM");
        assertThat(saved.getIpAddress()).isEqualTo("127.0.0.1");
    }

    @Test
    @DisplayName("AuditAspect: Trích xuất IP từ header X-Real-IP và RemoteAddr")
    void auditService_resolveClientIpAddress_shouldHandleVariousHeaders() {
        // Test X-Real-IP
        MockHttpServletRequest req1 = new MockHttpServletRequest();
        req1.addHeader("X-Real-IP", "10.10.1.50");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req1));
        assertThat(auditService.resolveClientIpAddress()).isEqualTo("10.10.1.50");

        // Test RemoteAddr fallback
        MockHttpServletRequest req2 = new MockHttpServletRequest();
        req2.setRemoteAddr("172.16.0.22");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req2));
        assertThat(auditService.resolveClientIpAddress()).isEqualTo("172.16.0.22");
    }

    @Test
    @DisplayName("AuditAspect: Trích xuất entityId từ kết quả trả về (#result.id)")
    void auditMethod_withSpelEntityIdFromResult_shouldResolveEntityId() throws Throwable {
        Method method = SampleService.class.getMethod("createUser", String.class);
        Auditable auditable = method.getAnnotation(Auditable.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{"newuser@fas.com"});

        SampleResult resultDto = new SampleResult(777L, "ACTIVE");
        when(joinPoint.proceed()).thenReturn(resultDto);
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // WHEN
        auditAspect.auditMethod(joinPoint, auditable);

        // THEN
        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository).save(captor.capture());
        AuditLog saved = captor.getValue();

        assertThat(saved.getAction()).isEqualTo("CREATE_USER");
        assertThat(saved.getEntityType()).isEqualTo("USER");
        assertThat(saved.getEntityId()).isEqualTo("777");
    }

    @Test
    @DisplayName("AuditAspect: Ném ngoại lệ khi phương thức nghiệp vụ fail và không leak ThreadLocal")
    void auditMethod_whenMethodFails_shouldPropagateExceptionAndClearContext() throws Throwable {
        AuditContextHolder.setBeforeState("dirty-state");
        Method method = SampleService.class.getMethod("updateAttendance", Long.class, String.class);
        Auditable auditable = method.getAnnotation(Auditable.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{123L, "ON_TIME"});
        when(joinPoint.proceed()).thenThrow(new IllegalStateException("Lỗi nghiệp vụ"));

        // WHEN & THEN
        assertThatThrownBy(() -> auditAspect.auditMethod(joinPoint, auditable))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Lỗi nghiệp vụ");

        verify(auditLogRepository, never()).save(any());
        assertThat(AuditContextHolder.getBeforeState()).isNull();
    }

    @Test
    @DisplayName("AuditAspect: Suy luận entityId từ tham số *Id, từ result.recordId() và fallback N/A")
    void auditMethod_resolveEntityIdFallbacks() throws Throwable {
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Suy luận từ tham số targetId
        Method m1 = SampleService.class.getMethod("doSomethingWithoutId", Long.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(m1);
        when(joinPoint.getArgs()).thenReturn(new Object[]{321L});
        when(joinPoint.proceed()).thenReturn(null);
        auditAspect.auditMethod(joinPoint, m1.getAnnotation(Auditable.class));

        // 2. Suy luận từ result.recordId()
        Method m2 = SampleService.class.getMethod("createRecordWithoutParams");
        when(methodSignature.getMethod()).thenReturn(m2);
        when(joinPoint.getArgs()).thenReturn(new Object[0]);
        when(joinPoint.proceed()).thenReturn(new RecordIdResult(654L, "OK"));
        auditAspect.auditMethod(joinPoint, m2.getAnnotation(Auditable.class));

        // 3. Fallback "N/A" khi không có tham số hay result id
        Method m3 = SampleService.class.getMethod("doSomethingNoIdAtAll");
        when(methodSignature.getMethod()).thenReturn(m3);
        when(joinPoint.getArgs()).thenReturn(new Object[0]);
        when(joinPoint.proceed()).thenReturn(null);
        auditAspect.auditMethod(joinPoint, m3.getAnnotation(Auditable.class));

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository, times(3)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(AuditLog::getEntityId)
                .containsExactly("321", "654", "N/A");
    }

    @Test
    @DisplayName("AuditAspect: Đánh giá SpEL beforeState và bỏ qua afterState khi includeState=false")
    void auditMethod_withSpelBeforeAndIncludeStateFalse() throws Throwable {
        Method method = SampleService.class.getMethod("updateWithSpelBeforeNoAfter", String.class, String.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{"OLD_VAL", "NEW_VAL"});
        when(joinPoint.proceed()).thenReturn(new SampleResult(1L, "NEW_VAL"));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        auditAspect.auditMethod(joinPoint, method.getAnnotation(Auditable.class));

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(auditLogRepository).save(captor.capture());
        AuditLog saved = captor.getValue();
        assertThat(saved.getBeforeState()).isEqualTo("OLD_VAL");
        assertThat(saved.getAfterState()).isNull();
    }

    @Test
    @DisplayName("AuditAspect: Ưu tiên AuditContextHolder.setAfterState và không làm fail nghiệp vụ nếu logAudit lỗi")
    void auditMethod_auditFailureIsSwallowedAndAfterStateOverrideWorks() throws Throwable {
        AuditContextHolder.setAfterState(Map.of("override", true));
        Method method = SampleService.class.getMethod("updateAttendance", Long.class, String.class);
        when(joinPoint.getSignature()).thenReturn(methodSignature);
        when(methodSignature.getMethod()).thenReturn(method);
        when(joinPoint.getArgs()).thenReturn(new Object[]{88L, "ON_TIME"});
        SampleResult expected = new SampleResult(88L, "ON_TIME");
        when(joinPoint.proceed()).thenReturn(expected);
        when(auditLogRepository.save(any(AuditLog.class))).thenThrow(new RuntimeException("DB audit down"));

        Object actual = auditAspect.auditMethod(joinPoint, method.getAnnotation(Auditable.class));

        assertThat(actual).isEqualTo(expected);
        assertThat(AuditContextHolder.getAfterState()).isNull();
    }

    @Test
    @DisplayName("AuditService: Ghi cờ isFallbackOverride=true, giải quyết actor qua employeeCode/anonymous và serialize an toàn")
    void auditService_fallbackFlagActorResolutionAndSerialization() {
        // 1. AnonymousAuthenticationToken -> SYSTEM
        SecurityContextHolder.getContext().setAuthentication(
                new AnonymousAuthenticationToken("key", "anon", Collections.singletonList(new SimpleGrantedAuthority("ROLE_ANON")))
        );
        AuditService.ActorContext anonCtx = auditService.resolveCurrentActor();
        assertThat(anonCtx.user()).isNull();
        assertThat(anonCtx.email()).isEqualTo("SYSTEM");

        // 2. Principal là employeeCode (findByEmail empty -> findByEmployeeCode hit)
        User emp = User.builder().id(50L).employeeCode("NV-050").email("nv50@fas.com").build();
        when(userRepository.findByEmail("NV-050")).thenReturn(Optional.empty());
        when(userRepository.findByEmployeeCode("NV-050")).thenReturn(Optional.of(emp));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("NV-050", null, Collections.emptyList())
        );

        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));
        AuditLog fallbackLog = auditService.logAudit(
                "APPROVE_EXCUSE", "EXCUSE_REQUEST", "12", null, Map.of("status", "APPROVED"), true);

        assertThat(fallbackLog.getIsFallbackOverride()).isTrue();
        assertThat(fallbackLog.getActor()).isEqualTo(emp);
        assertThat(fallbackLog.getActorEmail()).isEqualTo("nv50@fas.com");

        // 3. Unknown principal -> (null, principalName)
        when(userRepository.findByEmail("ghost")).thenReturn(Optional.empty());
        when(userRepository.findByEmployeeCode("ghost")).thenReturn(Optional.empty());
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("ghost", null, Collections.emptyList())
        );
        AuditService.ActorContext ghostCtx = auditService.resolveCurrentActor();
        assertThat(ghostCtx.user()).isNull();
        assertThat(ghostCtx.email()).isEqualTo("ghost");

        // 4. serializeStateToJson edge cases
        assertThat(auditService.serializeStateToJson(null)).isNull();
        assertThat(auditService.serializeStateToJson("raw-json")).isEqualTo("raw-json");
        Object unserializable = new Object() {
            @Override
            public String toString() {
                return "fallback-toString";
            }
        };
        assertThat(auditService.serializeStateToJson(unserializable)).isEqualTo("fallback-toString");
    }
}

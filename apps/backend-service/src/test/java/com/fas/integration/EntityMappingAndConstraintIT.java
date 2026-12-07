package com.fas.integration;

import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.EmployeeShift;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import jakarta.persistence.EntityManager;
import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * TST-BE-DAT-002: Kiểm thử Mapping ORM của JPA Entities & Ràng buộc Toàn vẹn Khóa / Duy nhất.
 * Covers: DATA-BE-001 đến DATA-BE-008, DBL-BE-002.
 */
class EntityMappingAndConstraintIT extends AbstractPostgresIT {

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Test
    @DisplayName("TST-BE-DAT-002: Cố tình chèn trùng employee_code phải ném DataIntegrityViolationException")
    void shouldThrowExceptionWhenDuplicateEmployeeCode() {
        transactionTemplate.executeWithoutResult(status -> {
            User user1 = User.builder()
                    .employeeCode("NV-1001")
                    .fullName("Nguyen Van A")
                    .email("nva@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            entityManager.persist(user1);
            entityManager.flush();
        });

        User user2 = User.builder()
                .employeeCode("NV-1001") // Trùng employee_code
                .fullName("Nguyen Van B")
                .email("nvb@fas.com")
                .passwordHash("$2a$12$dummyhash")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build();

        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            entityManager.persist(user2);
            entityManager.flush();
        })).isInstanceOfAny(DataIntegrityViolationException.class, ConstraintViolationException.class);
    }

    @Test
    @DisplayName("TST-BE-DAT-002: Cố tình chèn trùng email phải ném DataIntegrityViolationException")
    void shouldThrowExceptionWhenDuplicateEmail() {
        transactionTemplate.executeWithoutResult(status -> {
            User user1 = User.builder()
                    .employeeCode("NV-1002")
                    .fullName("Tran Thi B")
                    .email("same_email@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            entityManager.persist(user1);
            entityManager.flush();
        });

        User user2 = User.builder()
                .employeeCode("NV-1003")
                .fullName("Le Van C")
                .email("same_email@fas.com") // Trùng email
                .passwordHash("$2a$12$dummyhash")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build();

        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            entityManager.persist(user2);
            entityManager.flush();
        })).isInstanceOfAny(DataIntegrityViolationException.class, ConstraintViolationException.class);
    }

    @Test
    @DisplayName("TST-BE-DAT-002: Ràng buộc duy nhất uq_punch_user_time_type trong attendance_logs")
    void shouldThrowExceptionWhenDuplicateAttendancePunch() {
        Instant punchTime = Instant.now();

        User[] userHolder = new User[1];
        Kiosk[] kioskHolder = new Kiosk[1];

        transactionTemplate.executeWithoutResult(status -> {
            User user = User.builder()
                    .employeeCode("NV-1004")
                    .fullName("Hoang Van D")
                    .email("hvd@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            entityManager.persist(user);

            Kiosk kiosk = Kiosk.builder()
                    .id("KIOSK-TEST-CONSTRAINT")
                    .locationName("Sảnh Tầng 1")
                    .secretTokenHash("$2a$12$dummykiosksecret")
                    .isActive(true)
                    .build();
            entityManager.persist(kiosk);
            entityManager.flush();

            AttendanceLog log1 = AttendanceLog.builder()
                    .user(user)
                    .kiosk(kiosk)
                    .punchTimestamp(punchTime)
                    .punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                    .confidenceScore(new BigDecimal("0.8950"))
                    .status(AttendanceStatus.ON_TIME)
                    .build();
            entityManager.persist(log1);
            entityManager.flush();

            userHolder[0] = user;
            kioskHolder[0] = kiosk;
        });

        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            User managedUser = entityManager.getReference(User.class, userHolder[0].getId());
            Kiosk managedKiosk = entityManager.getReference(Kiosk.class, kioskHolder[0].getId());
            AttendanceLog log2 = AttendanceLog.builder()
                    .user(managedUser)
                    .kiosk(managedKiosk)
                    .punchTimestamp(punchTime) // Trùng user_id, punch_timestamp và punch_type
                    .punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.VERIFICATION_PIN)
                    .status(AttendanceStatus.ON_TIME)
                    .build();
            entityManager.persist(log2);
            entityManager.flush();
        })).isInstanceOfAny(DataIntegrityViolationException.class, ConstraintViolationException.class);
    }

    @Test
    @DisplayName("DBL-BE-002: Persist và truy xuất đầy đủ toàn bộ 8 JPA Entities")
    void shouldPersistAndRetrieveAllEntities() {
        Long[] userIdHolder = new Long[1];
        Long[] logIdHolder = new Long[1];
        String[] kioskIdHolder = new String[1];

        transactionTemplate.executeWithoutResult(status -> {
            // 1. User
            User user = User.builder()
                    .employeeCode("NV-1005")
                    .fullName("Pham Thi E")
                    .email("pte@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.HR_MANAGER)
                    .status(EmployeeStatus.ACTIVE)
                    .department("Nhan su")
                    .build();
            entityManager.persist(user);

            // 2. Shift
            Shift shift = Shift.builder()
                    .shiftCode("CA_HC")
                    .shiftName("Ca Hanh Chinh")
                    .startTime(LocalTime.of(8, 0))
                    .endTime(LocalTime.of(17, 30))
                    .gracePeriodMinutes(15)
                    .isActive(true)
                    .build();
            entityManager.persist(shift);

            // 3. EmployeeShift
            EmployeeShift employeeShift = EmployeeShift.builder()
                    .user(user)
                    .shift(shift)
                    .effectiveFrom(LocalDate.now())
                    .build();
            entityManager.persist(employeeShift);

            // 4. Kiosk
            Kiosk kiosk = Kiosk.builder()
                    .id("KIOSK-HCM-01")
                    .locationName("Chi nhanh HCM")
                    .secretTokenHash("$2a$12$dummykioskhcm")
                    .isActive(true)
                    .build();
            entityManager.persist(kiosk);

            // 5. BiometricTemplate
            BiometricTemplate template = BiometricTemplate.builder()
                    .user(user)
                    .encryptedVector(new byte[]{1, 2, 3, 4})
                    .encryptionIv(new byte[]{5, 6, 7, 8, 9, 10, 11, 12})
                    .algorithm("ARCFACE_512D")
                    .version(1)
                    .isActive(true)
                    .build();
            entityManager.persist(template);

            // 6. AttendanceLog
            AttendanceLog attendanceLog = AttendanceLog.builder()
                    .user(user)
                    .kiosk(kiosk)
                    .punchTimestamp(Instant.now())
                    .punchType(PunchType.CHECK_OUT)
                    .verificationMethod(VerificationMethod.FACE_MATCH)
                    .confidenceScore(new BigDecimal("0.9250"))
                    .status(AttendanceStatus.ON_TIME)
                    .lateMinutes(0)
                    .isOfflineSync(false)
                    .build();
            entityManager.persist(attendanceLog);

            // 7. EnrollmentSession
            EnrollmentSession enrollmentSession = EnrollmentSession.builder()
                    .user(user)
                    .otpHash("$2a$12$dummyotphash")
                    .consentVersion("v1.0")
                    .consentSignedAt(Instant.now())
                    .clientIp("192.168.1.100")
                    .expiresAt(Instant.now().plusSeconds(172800))
                    .isUsed(false)
                    .build();
            entityManager.persist(enrollmentSession);

            // 8. AuditLog
            AuditLog auditLog = AuditLog.builder()
                    .actor(user)
                    .actorEmail(user.getEmail())
                    .action("ENROLL_FACE")
                    .entityType("biometric_templates")
                    .entityId(template.getId() != null ? template.getId().toString() : "1")
                    .beforeState("{\"status\":\"PENDING\"}")
                    .afterState("{\"status\":\"ACTIVE\"}")
                    .ipAddress("127.0.0.1")
                    .build();
            entityManager.persist(auditLog);

            entityManager.flush();
            userIdHolder[0] = user.getId();
            logIdHolder[0] = attendanceLog.getId();
            kioskIdHolder[0] = kiosk.getId();
        });

        transactionTemplate.executeWithoutResult(status -> {
            User foundUser = entityManager.find(User.class, userIdHolder[0]);
            assertThat(foundUser).isNotNull();
            assertThat(foundUser.getEmployeeCode()).isEqualTo("NV-1005");
            assertThat(foundUser.getRole()).isEqualTo(Role.HR_MANAGER);

            AttendanceLog foundLog = entityManager.find(AttendanceLog.class, logIdHolder[0]);
            assertThat(foundLog).isNotNull();
            assertThat(foundLog.getUser().getId()).isEqualTo(userIdHolder[0]);
            assertThat(foundLog.getKiosk().getId()).isEqualTo(kioskIdHolder[0]);
            assertThat(foundLog.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        });
    }

    @Test
    @DisplayName("FINDING-BE-DOM-005: Mapping và lưu trữ bản ghi AttendanceModificationHistory append-only")
    void shouldPersistAndRetrieveAttendanceModificationHistory() {
        Long[] historyIdHolder = new Long[1];
        Long[] attendanceLogIdHolder = new Long[1];

        transactionTemplate.executeWithoutResult(status -> {
            User user = User.builder()
                    .employeeCode("NV-MOD-01")
                    .fullName("Tran Van Mod")
                    .email("mod@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            entityManager.persist(user);

            AttendanceLog attendanceLog = AttendanceLog.builder()
                    .user(user)
                    .punchTimestamp(Instant.now().minusSeconds(3600))
                    .punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                    .status(AttendanceStatus.LATE)
                    .build();
            entityManager.persist(attendanceLog);
            entityManager.flush();

            AttendanceModificationHistory history = AttendanceModificationHistory.builder()
                    .attendanceLogId(attendanceLog.getId())
                    .originalTimestamp(Instant.now().minusSeconds(3600))
                    .updatedTimestamp(Instant.now())
                    .originalStatus("LATE")
                    .updatedStatus("ON_TIME")
                    .modifiedBy("supervisor_admin")
                    .reason("Duyệt đơn giải trình bổ sung")
                    .createdAt(Instant.now())
                    .build();

            entityManager.persist(history);
            entityManager.flush();
            attendanceLogIdHolder[0] = attendanceLog.getId();
            historyIdHolder[0] = history.getId();
        });

        transactionTemplate.executeWithoutResult(status -> {
            AttendanceModificationHistory found =
                    entityManager.find(AttendanceModificationHistory.class, historyIdHolder[0]);
            assertThat(found).isNotNull();
            assertThat(found.getAttendanceLogId()).isEqualTo(attendanceLogIdHolder[0]);
            assertThat(found.getOriginalStatus()).isEqualTo("LATE");
            assertThat(found.getUpdatedStatus()).isEqualTo("ON_TIME");
            assertThat(found.getModifiedBy()).isEqualTo("supervisor_admin");
            assertThat(found.getReason()).isEqualTo("Duyệt đơn giải trình bổ sung");
            assertThat(found.getCreatedAt()).isNotNull();
        });
    }

    @Test
    @DisplayName("FINDING-BE-DOM-001 & DOM-003: Persist Shift với isOvernight và AttendanceLog với overtimeMinutes")
    void shouldPersistShiftOvernightAndAttendanceLogOvertimeMinutes() {
        Long[] shiftIdHolder = new Long[1];
        Long[] logIdHolder = new Long[1];

        transactionTemplate.executeWithoutResult(status -> {
            User user = User.builder()
                    .employeeCode("NV-DOM-99")
                    .fullName("Nguyen Van Night")
                    .email("night@fas.com")
                    .passwordHash("$2a$12$dummyhash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            entityManager.persist(user);

            Shift nightShift = Shift.builder()
                    .shiftCode("CA_DEM_TEST")
                    .shiftName("Ca Dem 22h-06h")
                    .startTime(LocalTime.of(22, 0))
                    .endTime(LocalTime.of(6, 0))
                    .gracePeriodMinutes(15)
                    .isActive(true)
                    .isOvernight(true)
                    .build();
            entityManager.persist(nightShift);

            Kiosk kiosk = Kiosk.builder()
                    .id("KIOSK-NIGHT-01")
                    .locationName("Sanh Ca Dem")
                    .secretTokenHash("$2a$12$dummysecret")
                    .isActive(true)
                    .build();
            entityManager.persist(kiosk);

            AttendanceLog log = AttendanceLog.builder()
                    .user(user)
                    .kiosk(kiosk)
                    .punchTimestamp(Instant.now())
                    .punchType(PunchType.CHECK_OUT)
                    .verificationMethod(VerificationMethod.FACE_MATCH)
                    .confidenceScore(new BigDecimal("0.9600"))
                    .status(AttendanceStatus.OVERTIME)
                    .lateMinutes(0)
                    .overtimeMinutes(45)
                    .isOfflineSync(false)
                    .build();
            entityManager.persist(log);
            entityManager.flush();

            shiftIdHolder[0] = nightShift.getId();
            logIdHolder[0] = log.getId();
        });

        transactionTemplate.executeWithoutResult(status -> {
            Shift foundShift = entityManager.find(Shift.class, shiftIdHolder[0]);
            assertThat(foundShift).isNotNull();
            assertThat(foundShift.getIsOvernight()).isTrue();

            AttendanceLog foundLog = entityManager.find(AttendanceLog.class, logIdHolder[0]);
            assertThat(foundLog).isNotNull();
            assertThat(foundLog.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
            assertThat(foundLog.getOvertimeMinutes()).isEqualTo(45);
        });
    }
}

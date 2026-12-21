package com.fas.data;

import static org.assertj.core.api.Assertions.assertThat;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.data.enums.PoseType;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * TST-BE-DAT-011: Validates enum literals in SQL seed files against backend Java enums.
 */
class SeedDataIntegrityTest {

    private static final Set<String> VALID_ROLES = enumNames(Role.class);
    private static final Set<String> VALID_EMPLOYEE_STATUSES = enumNames(EmployeeStatus.class);
    private static final Set<String> VALID_EMPLOYMENT_STATUSES = enumNames(EmploymentStatus.class);
    private static final Set<String> VALID_BIOMETRIC_STATUSES = enumNames(BiometricStatus.class);
    private static final Set<String> VALID_CAPTURE_SOURCES = enumNames(CaptureSource.class);
    private static final Set<String> VALID_VERIFICATION_METHODS =
            enumNames(VerificationMethod.class);
    private static final Set<String> VALID_ATTENDANCE_STATUSES = enumNames(AttendanceStatus.class);
    private static final Set<String> VALID_PUNCH_TYPES = enumNames(PunchType.class);
    private static final Set<String> VALID_EXCUSE_TYPES = enumNames(ExcuseType.class);
    private static final Set<String> VALID_EXCUSE_STATUSES = enumNames(ExcuseRequestStatus.class);
    private static final Set<String> VALID_PERIOD_STATUSES = enumNames(PayrollPeriodStatus.class);
    private static final Set<String> VALID_DSR_TYPES = enumNames(DataSubjectRequestType.class);
    private static final Set<String> VALID_DSR_STATUSES = enumNames(DataSubjectRequestStatus.class);
    private static final Set<String> VALID_POSE_TYPES = enumNames(PoseType.class);
    private static final Set<String> VALID_NOTIFICATION_EVENT_TYPES =
            enumNames(NotificationEventType.class);

    private static final List<String> SEED_FILES = List.of(
            "../../database/seeds/seed-staging-data.sql",
            "../../database/seeds/seed-e2e-data.sql"
    );

    private static final Pattern INSERT_NOTIFICATION_EVENT = Pattern.compile(
            "INSERT INTO notifications\\s*\\([^)]+\\)[\\s\\S]*?;", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOTIFICATION_EVENT_TUPLE = Pattern.compile(
            "SELECT\\s+(?:u|hr)\\.id\\s*,\\s*'([A-Z_]+)'|\\(\\s*v_u\\d+\\s*,\\s*'([A-Z_]+)'");
    private static final Pattern INSERT_EXCUSE = Pattern.compile(
            "INSERT INTO excuse_requests\\s*\\([^)]+\\)[\\s\\S]*?;", Pattern.CASE_INSENSITIVE);
    private static final Pattern EXCUSE_TYPE_AND_PUNCH = Pattern.compile(
            "'(ADJUST_PUNCH|MISSING_PUNCH|[A-Z_]+)'\\s*,\\s*(?:[A-Za-z_][\\w.]*(?:\\s*-\\s*\\d+)?|CURRENT_DATE(?:\\s*-\\s*\\d+)?)\\s*,\\s*'([A-Z_]+)'");
    private static final Pattern EXCUSE_STATUS = Pattern.compile(
            "'(PENDING|APPROVED|REJECTED)'");
    private static final Pattern USER_ENUM_TUPLE = Pattern.compile(
            "'([A-Z_]+)'\\s*,\\s*'([A-Z_]+)'\\s*,\\s*'([A-Z_]+)'\\s*,\\s*'([A-Z_]+)'\\s*,\\s*\\(\\s*SELECT id FROM sites",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTENDANCE_TUPLE = Pattern.compile(
            "'(CHECK_IN|CHECK_OUT)'\\s*,\\s*'([A-Z_]+)'\\s*,\\s*'([A-Z_]+)'");
    private static final Pattern ATTENDANCE_STATUS_TUPLE = Pattern.compile(
            "'KIOSK-[A-Z0-9-]+'\\s*,\\s*'([A-Z_]+)'\\s*,\\s*\\d+");
    private static final Pattern POSE_VALUES = Pattern.compile(
            "VALUES\\s*\\('([A-Z_]+)'\\)\\s*,\\s*\\('([A-Z_]+)'\\)\\s*,\\s*\\('([A-Z_]+)'\\)");
    private static final Pattern INSERT_PAYROLL = Pattern.compile(
            "INSERT INTO payroll_periods\\s*\\([^)]+\\)[\\s\\S]*?;", Pattern.CASE_INSENSITIVE);
    private static final Pattern PAYROLL_STATUS_LITERAL = Pattern.compile(
            "SET\\s+status\\s*=\\s*'([A-Z_]+)'");
    private static final Pattern INSERT_DSR = Pattern.compile(
            "INSERT INTO data_subject_requests\\s*\\([^)]+\\)[\\s\\S]*?;", Pattern.CASE_INSENSITIVE);
    private static final Pattern DSR_ENUM_LITERALS = Pattern.compile(
            "\\(\\s*v_u\\d+\\s*,\\s*'([A-Z_]+)'\\s*,[\\s\\S]*?,\\s*'([A-Z_]+)'\\s*,\\s*v_dpo");

    private static <E extends Enum<E>> Set<String> enumNames(Class<E> enumClass) {
        return Arrays.stream(enumClass.getEnumConstants())
                .map(Enum::name)
                .collect(Collectors.toSet());
    }

    private static Path resolveSeedPath(String relativePath) {
        Path path = Paths.get(relativePath).normalize();
        if (!Files.exists(path)) {
            path = Paths.get("database/seeds/" + Paths.get(relativePath).getFileName()).normalize();
        }
        return path;
    }

    @Test
    @DisplayName("Seed SQL files must only use valid backend enum values")
    void seedFilesMustContainOnlyValidEnums() throws IOException {
        for (String relativePath : SEED_FILES) {
            Path path = resolveSeedPath(relativePath);
            assertThat(path).as("Seed file must exist: %s", relativePath).exists();

            String content = Files.readString(path);

            assertThat(content)
                    .as("%s must not contain obsolete verification_method 'FACE'", path)
                    .doesNotContain("'FACE',")
                    .doesNotContain("'FACE'\n")
                    .doesNotContain("'FACE' ");

            assertThat(content)
                    .as("%s must not contain obsolete notification event_type values", path)
                    .doesNotContain("'EXCUSE_APPROVED'")
                    .doesNotContain("'EXCUSE_SUBMITTED'");

            assertThat(content)
                    .as("%s must not assign status 'CONSENT_WITHDRAWN' on users", path)
                    .doesNotContain("'EMPLOYEE',\n        'CONSENT_WITHDRAWN'")
                    .doesNotContain("'EMPLOYEE', 'CONSENT_WITHDRAWN'");

            assertUserEnums(path, content);
            assertAttendanceEnums(path, content);
            assertExcuseEnums(path, content);
            assertPoseEnums(path, content);
            assertNotificationEnums(path, content);
            assertPayrollEnums(path, content);
            assertDsrEnums(path, content);
        }
    }

    private static void assertUserEnums(Path path, String content) {
        Matcher matcher = USER_ENUM_TUPLE.matcher(content);
        int count = 0;
        while (matcher.find()) {
            assertThat(VALID_ROLES).as("%s role", path).contains(matcher.group(1));
            assertThat(VALID_EMPLOYEE_STATUSES).as("%s status", path).contains(matcher.group(2));
            assertThat(VALID_EMPLOYMENT_STATUSES)
                    .as("%s employment_status", path).contains(matcher.group(3));
            assertThat(VALID_BIOMETRIC_STATUSES)
                    .as("%s biometric_status", path).contains(matcher.group(4));
            count++;
        }
        assertThat(count).as("%s must validate user enum tuples", path).isGreaterThan(0);
    }

    private static void assertAttendanceEnums(Path path, String content) {
        Matcher tupleMatcher = ATTENDANCE_TUPLE.matcher(content);
        int tupleCount = 0;
        while (tupleMatcher.find()) {
            assertThat(VALID_PUNCH_TYPES).as("%s punch_type", path).contains(tupleMatcher.group(1));
            assertThat(VALID_CAPTURE_SOURCES)
                    .as("%s capture_source", path).contains(tupleMatcher.group(2));
            assertThat(VALID_VERIFICATION_METHODS)
                    .as("%s verification_method", path).contains(tupleMatcher.group(3));
            tupleCount++;
        }
        assertThat(tupleCount).as("%s must validate attendance tuples", path).isGreaterThan(0);

        Matcher statusMatcher = ATTENDANCE_STATUS_TUPLE.matcher(content);
        int statusCount = 0;
        while (statusMatcher.find()) {
            assertThat(VALID_ATTENDANCE_STATUSES)
                    .as("%s attendance status", path).contains(statusMatcher.group(1));
            statusCount++;
        }
        assertThat(statusCount).as("%s must validate attendance statuses", path).isGreaterThan(0);
    }

    private static void assertExcuseEnums(Path path, String content) {
        Matcher insertMatcher = INSERT_EXCUSE.matcher(content);
        int blockCount = 0;
        while (insertMatcher.find()) {
            String block = insertMatcher.group();
            Matcher typeMatcher = EXCUSE_TYPE_AND_PUNCH.matcher(block);
            assertThat(typeMatcher.find())
                    .as("%s excuse insert must contain excuse_type and punch_type", path)
                    .isTrue();
            assertThat(VALID_EXCUSE_TYPES).as("%s excuse_type", path).contains(typeMatcher.group(1));
            assertThat(VALID_PUNCH_TYPES)
                    .as("%s excuse punch_type", path).contains(typeMatcher.group(2));

            Matcher statusMatcher = EXCUSE_STATUS.matcher(block);
            while (statusMatcher.find()) {
                assertThat(VALID_EXCUSE_STATUSES)
                        .as("%s excuse status", path).contains(statusMatcher.group(1));
            }
            blockCount++;
        }
        assertThat(blockCount).as("%s must validate excuse_requests inserts", path).isGreaterThan(0);
    }

    private static void assertPoseEnums(Path path, String content) {
        Matcher matcher = POSE_VALUES.matcher(content);
        int count = 0;
        while (matcher.find()) {
            for (int i = 1; i <= 3; i++) {
                assertThat(VALID_POSE_TYPES).as("%s pose_type", path).contains(matcher.group(i));
            }
            count++;
        }
        assertThat(count).as("%s must validate biometric pose_type values", path).isGreaterThan(0);
    }

    private static void assertNotificationEnums(Path path, String content) {
        Matcher insertMatcher = INSERT_NOTIFICATION_EVENT.matcher(content);
        int count = 0;
        while (insertMatcher.find()) {
            String block = insertMatcher.group();
            Matcher eventMatcher = NOTIFICATION_EVENT_TUPLE.matcher(block);
            while (eventMatcher.find()) {
                String eventType = eventMatcher.group(1) != null
                        ? eventMatcher.group(1)
                        : eventMatcher.group(2);
                assertThat(VALID_NOTIFICATION_EVENT_TYPES)
                        .as("%s notifications.event_type '%s'", path, eventType)
                        .contains(eventType);
                count++;
            }
        }
        assertThat(count).as("%s must validate notifications.event_type", path).isGreaterThan(0);
    }

    private static void assertPayrollEnums(Path path, String content) {
        Matcher insertMatcher = INSERT_PAYROLL.matcher(content);
        int count = 0;
        while (insertMatcher.find()) {
            Matcher statusMatcher = PAYROLL_STATUS_LITERAL.matcher(insertMatcher.group());
            while (statusMatcher.find()) {
                assertThat(VALID_PERIOD_STATUSES)
                        .as("%s payroll_periods.status", path).contains(statusMatcher.group(1));
                count++;
            }
        }
        assertThat(count).as("%s must validate payroll period statuses", path).isGreaterThan(0);
    }

    private static void assertDsrEnums(Path path, String content) {
        Matcher insertMatcher = INSERT_DSR.matcher(content);
        while (insertMatcher.find()) {
            Matcher matcher = DSR_ENUM_LITERALS.matcher(insertMatcher.group());
            int count = 0;
            while (matcher.find()) {
                assertThat(VALID_DSR_TYPES)
                        .as("%s data_subject_requests.request_type", path)
                        .contains(matcher.group(1));
                assertThat(VALID_DSR_STATUSES)
                        .as("%s data_subject_requests.status", path)
                        .contains(matcher.group(2));
                count++;
            }
            assertThat(count).as("%s must validate DSR enums", path).isGreaterThan(0);
        }
    }
}

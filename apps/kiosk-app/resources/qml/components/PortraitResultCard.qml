// Implements: FR-02, FR-03, FR-04, FR-05, UI-20, UI-21, ADR-0002, ADR-0005
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"

Rectangle {
    id: root

    property string stateValue: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.ovalState : "SUCCESS"
    property string employeeName: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastEmployeeName) ? kioskViewModel.lastEmployeeName : ((typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastEmployeeId) ? ("Nhân viên " + kioskViewModel.lastEmployeeId) : "")
    property string employeeCode: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastEmployeeCode) ? kioskViewModel.lastEmployeeCode : ((typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastEmployeeId) ? ("NV-" + kioskViewModel.lastEmployeeId) : "")
    property string department: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastDepartment) ? kioskViewModel.lastDepartment : ""
    property string employeeId: department !== "" ? ("Mã NV: " + employeeCode + " • " + department) : (employeeCode !== "" ? ("Mã NV: " + employeeCode) : "")
    property string punchTime: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastPunchTime) ? kioskViewModel.lastPunchTime : ""
    property string punchLabel: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastPunchLabel) ? kioskViewModel.lastPunchLabel : ""
    property bool isOfflineQueued: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.lastPunchOfflineQueued : false
    property string statusCode: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastPunchStatusCode) ? kioskViewModel.lastPunchStatusCode : (isOfflineQueued ? "OFFLINE_QUEUED" : "SUCCESS")
    property string errorCode: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastPunchErrorCode) ? kioskViewModel.lastPunchErrorCode : ""
    property string errorMessage: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.message) ? kioskViewModel.message : ""
    readonly property bool isErrorState: root.stateValue === "ERROR" || root.errorCode !== ""

    width: Math.min(860, parent ? parent.width - 48 : 860)
    implicitWidth: 860
    implicitHeight: cardContent.implicitHeight + 48
    radius: 20
    color: "#FFFFFF"

    Rectangle {
        anchors.fill: parent
        anchors.topMargin: 12
        radius: root.radius
        color: Qt.rgba(0.067, 0.094, 0.153, 0.20)
        z: -1
    }

    function errorDescriptionForCode(code) {
        switch (code) {
            case "COOLDOWN_ACTIVE": return "Bạn vừa điểm danh rồi (cửa sổ chống trùng 120 giây)."
            case "PERIOD_LOCKED": return "Kỳ chấm công đã bị khóa. Vui lòng liên hệ HR."
            case "OFFLINE_CACHE_EXPIRED": return "Bộ đệm ngoại tuyến đã quá hạn TTL. Cần kết nối máy chủ."
            case "CLOCK_ROLLBACK":
            case "CLOCK_ROLLBACK_DETECTED": return "Phát hiện đồng hồ hệ thống bị tua ngược. Khóa ngoại tuyến."
            case "PIN_LOCKED": return "Mã PIN tạm khóa 15 phút do nhập sai 5 lần."
            case "PIN_NOT_CONFIGURED": return "Nhân viên chưa thiết lập mã PIN dự phòng."
            default: return root.errorMessage
        }
    }

    ColumnLayout {
        id: cardContent
        anchors.fill: parent
        anchors.margins: 24
        spacing: 18

        // 1. Hàng thông tin nhân viên: Avatar + Tên + Huy hiệu trạng thái
        RowLayout {
            Layout.fillWidth: true
            spacing: 20

            Rectangle {
                Layout.preferredWidth: 72
                Layout.preferredHeight: 72
                radius: 36
                color: "#F3F4F6"
                border.color: "#E5E7EB"
                border.width: 1
                clip: true

                Item {
                    anchors.centerIn: parent
                    width: 48
                    height: 48

                    Rectangle {
                        anchors.horizontalCenter: parent.horizontalCenter
                        y: 4
                        width: 32
                        height: 20
                        radius: 8
                        color: "#1F2937"
                    }
                    Rectangle {
                        anchors.horizontalCenter: parent.horizontalCenter
                        y: 12
                        width: 28
                        height: 26
                        radius: 14
                        color: "#FFFFFF"
                    }
                    Rectangle { x: 16; y: 22; width: 3; height: 3; radius: 1.5; color: "#1F2937" }
                    Rectangle { x: 29; y: 22; width: 3; height: 3; radius: 1.5; color: "#1F2937" }
                    Rectangle {
                        anchors.horizontalCenter: parent.horizontalCenter
                        y: 28
                        width: 10
                        height: 4
                        radius: 2
                        color: "transparent"
                        border.color: "#1F2937"
                        border.width: 1
                    }
                }
            }

            ColumnLayout {
                Layout.fillWidth: true
                spacing: 4

                RowLayout {
                    spacing: 10
                    Text {
                        text: root.isErrorState ? "Thông báo" : "Xin chào,"
                        font.family: Theme.fontFamily
                        font.pixelSize: 18
                        font.weight: Font.DemiBold
                        color: "#111827"
                    }

                    // Huy hiệu OFFLINE_QUEUED (UI-20 / UI-21)
                    Rectangle {
                        objectName: "offlineQueuedBadge"
                        visible: !root.isErrorState && (root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED")
                        Layout.preferredHeight: 28
                        Layout.preferredWidth: offlineBadgeTxt.implicitWidth + 20
                        radius: 14
                        color: Theme.statusWarningBg
                        border.color: Theme.statusWarning
                        border.width: 1

                        Text {
                            id: offlineBadgeTxt
                            anchors.centerIn: parent
                            text: "OFFLINE_QUEUED"
                            font.family: Theme.fontFamily
                            font.pixelSize: 12
                            font.bold: true
                            color: Theme.statusWarning
                        }
                    }

                    // Huy hiệu mã lỗi (COOLDOWN_ACTIVE, PERIOD_LOCKED, OFFLINE_CACHE_EXPIRED, PIN_LOCKED, PIN_NOT_CONFIGURED)
                    Rectangle {
                        objectName: "resultErrorBadge"
                        visible: root.isErrorState && root.errorCode !== ""
                        Layout.preferredHeight: 28
                        Layout.preferredWidth: errBadgeTxt.implicitWidth + 20
                        radius: 14
                        color: Theme.statusErrorBg
                        border.color: Theme.statusError
                        border.width: 1

                        Text {
                            id: errBadgeTxt
                            anchors.centerIn: parent
                            text: root.errorCode
                            font.family: Theme.fontFamily
                            font.pixelSize: 12
                            font.bold: true
                            color: Theme.statusError
                        }
                    }
                }

                Text {
                    text: root.isErrorState ? (root.errorCode || "Lỗi điểm danh") : (root.employeeName !== "" ? (root.employeeName + "!") : "---")
                    font.family: Theme.fontFamily
                    font.pixelSize: 22
                    font.bold: true
                    color: root.isErrorState ? Theme.statusError : "#111827"
                }

                Text {
                    visible: root.employeeId !== "" && !root.isErrorState
                    text: root.employeeId
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    color: "#6B7280"
                }
            }

            Rectangle {
                Layout.preferredWidth: 44
                Layout.preferredHeight: 44
                radius: 22
                color: "transparent"
                border.color: root.isErrorState ? Theme.statusError : ((root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED") ? Theme.statusWarning : "#20A464")
                border.width: 1.5

                Text {
                    anchors.centerIn: parent
                    text: root.isErrorState ? "✕" : ((root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED") ? "◷" : "✓")
                    font.family: Theme.fontFamily
                    font.pixelSize: 22
                    font.bold: true
                    color: root.isErrorState ? Theme.statusError : ((root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED") ? Theme.statusWarning : "#20A464")
                }
            }
        }

        // 2. Khung ghi nhận thời gian / thông báo hàng đợi ngoại tuyến / thông báo lỗi
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: Math.max(72, summaryColumn.implicitHeight + 24)
            radius: 14
            color: root.isErrorState ? Theme.statusErrorBg : ((root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED") ? Theme.statusWarningBg : "#E8F7ED")

            ColumnLayout {
                id: summaryColumn
                anchors.fill: parent
                anchors.leftMargin: 20
                anchors.rightMargin: 20
                anchors.topMargin: 12
                anchors.bottomMargin: 12
                spacing: 4

                Text {
                    objectName: "resultPrimaryText"
                    text: {
                        if (root.isErrorState) {
                            return root.errorDescriptionForCode(root.errorCode)
                        }
                        return root.punchLabel !== "" ? (root.punchLabel + " lúc: " + root.punchTime) : ("Điểm danh lúc: " + root.punchTime)
                    }
                    font.family: Theme.fontFamily
                    font.pixelSize: 17
                    font.bold: true
                    color: "#111827"
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Text {
                    objectName: "resultSecondaryText"
                    text: {
                        if (root.isErrorState) {
                            return root.errorMessage || "Vui lòng thử lại hoặc liên hệ bộ phận hỗ trợ."
                        }
                        if (root.isOfflineQueued || root.statusCode === "OFFLINE_QUEUED") {
                            return "Đã lưu hàng đợi ngoại tuyến (OFFLINE_QUEUED) — sẽ tự động đồng bộ khi có mạng"
                        }
                        return root.punchLabel !== "" ? ("Đã ghi nhận " + root.punchLabel + " thành công") : "Đã ghi nhận điểm danh thành công"
                    }
                    font.family: Theme.fontFamily
                    font.pixelSize: 13
                    color: "#4B5563"
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }
            }
        }
    }
}

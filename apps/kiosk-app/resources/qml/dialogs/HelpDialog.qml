// Implements: FR-01, FR-04, FR-05, FR-06, UI-23, ADR-0002, ADR-0005
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"

Item {
    id: root
    anchors.fill: parent
    z: 1000
    visible: opacity > 0
    opacity: 0.0

    property bool isOpen: false

    Timer {
        id: inactivityTimer
        objectName: "inactivityTimer"
        interval: 30000
        repeat: false
        running: root.isOpen
        onTriggered: {
            root.close()
            if (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.setStandby === "function") {
                kioskViewModel.setStandby(true)
            }
        }
    }

    function resetInactivityTimer() {
        if (root.isOpen) {
            inactivityTimer.restart()
        }
    }

    function open() {
        isOpen = true
        opacity = 1.0
        inactivityTimer.restart()
        cardItem.forceActiveFocus()
    }

    function close() {
        inactivityTimer.stop()
        isOpen = false
        opacity = 0.0
    }

    Behavior on opacity {
        NumberAnimation { duration: 220; easing.type: Easing.OutCubic }
    }

    // 1. Backdrop Overlay
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.65)

        MouseArea {
            anchors.fill: parent
            onClicked: root.close()
        }
    }

    // 2. Thẻ Card Dialog chính giữa (800 x 1400)
    Rectangle {
        id: cardItem
        width: 800
        height: 1400
        anchors.centerIn: parent
        radius: 24
        color: "#FFFFFF"
        border.color: "#E5E7EB"
        border.width: 1
        clip: true

        Rectangle {
            anchors.fill: parent
            anchors.topMargin: 16
            radius: 24
            color: Qt.rgba(0, 0, 0, 0.20)
            z: -1
        }

        MouseArea {
            anchors.fill: parent
            onClicked: {
                cardItem.forceActiveFocus()
                root.resetInactivityTimer()
            }
        }

        focus: true
        Keys.onPressed: function(event) {
            root.resetInactivityTimer()
            if (event.key === Qt.Key_Escape || event.key === Qt.Key_F1) {
                root.close()
                event.accepted = true
            }
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 40
            spacing: 20

            // ================= 1. HEADER DIALOG =================
            RowLayout {
                Layout.fillWidth: true

                Text {
                    text: "Hướng dẫn sử dụng"
                    font.family: Theme.fontFamily
                    font.pixelSize: 32
                    font.bold: true
                    color: "#111827"
                }

                Item { Layout.fillWidth: true }

                Rectangle {
                    Layout.preferredWidth: 48
                    Layout.preferredHeight: 48
                    radius: 14
                    color: mouseClose.pressed ? "#E5E7EB" : "#F3F4F6"

                    Text {
                        anchors.centerIn: parent
                        text: "✕"
                        font.pixelSize: 20
                        font.bold: true
                        color: "#6B7280"
                    }

                    MouseArea {
                        id: mouseClose
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.close()
                    }
                }
            }

            // ================= 2. MINH HỌA TRỰC QUAN KHOẢNG CÁCH =================
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 200
                radius: 18
                color: "#EEF2FF"
                clip: true

                Item {
                    anchors.fill: parent

                    Item {
                        x: 80
                        y: 22
                        width: 90
                        height: 156

                        Rectangle {
                            x: 10
                            y: 0
                            width: 70
                            height: 116
                            radius: 10
                            color: "#FFFFFF"
                            border.color: "#111827"
                            border.width: 4

                            Rectangle {
                                anchors.centerIn: parent
                                width: 50
                                height: 86
                                radius: 6
                                color: "#EEF2FF"

                                Rectangle {
                                    anchors.centerIn: parent
                                    width: 32
                                    height: 44
                                    radius: 16
                                    color: "transparent"
                                    border.color: Theme.brandPurple
                                    border.width: 2.5
                                }
                            }
                        }

                        Rectangle {
                            x: 40
                            y: 116
                            width: 10
                            height: 34
                            color: "#9CA3AF"
                        }
                        Rectangle {
                            x: 25
                            y: 150
                            width: 40
                            height: 6
                            radius: 3
                            color: "#6B7280"
                        }
                    }

                    Item {
                        x: 180
                        y: 32
                        width: 340
                        height: 130

                        Text {
                            anchors.horizontalCenter: parent.horizontalCenter
                            y: 20
                            text: "Khoảng cách chuẩn: 0.5m – 1.2m"
                            font.family: Theme.fontFamily
                            font.pixelSize: 15
                            font.bold: true
                            color: Theme.brandPurple
                        }

                        Rectangle {
                            anchors.horizontalCenter: parent.horizontalCenter
                            y: 54
                            width: 300
                            height: 3
                            color: Theme.brandPurple
                        }
                        Text {
                            x: 15
                            y: 44
                            text: "◀"
                            font.pixelSize: 16
                            color: Theme.brandPurple
                        }
                        Text {
                            x: 310
                            y: 44
                            text: "▶"
                            font.pixelSize: 16
                            color: Theme.brandPurple
                        }
                    }

                    Item {
                        x: 540
                        y: 26
                        width: 80
                        height: 156

                        Rectangle {
                            x: 22
                            y: 0
                            width: 36
                            height: 36
                            radius: 18
                            color: "#111827"
                        }
                        Rectangle {
                            x: 10
                            y: 42
                            width: 60
                            height: 76
                            radius: 12
                            color: "#374151"
                        }
                        Rectangle {
                            x: 18
                            y: 118
                            width: 14
                            height: 34
                            radius: 4
                            color: "#111827"
                        }
                        Rectangle {
                            x: 48
                            y: 118
                            width: 14
                            height: 34
                            radius: 4
                            color: "#111827"
                        }
                    }
                }
            }

            // ================= 3. DANH SÁCH HƯỚNG DẪN =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 16

                // Bước 1
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 16

                    Rectangle {
                        Layout.preferredWidth: 44
                        Layout.preferredHeight: 44
                        radius: 22
                        color: "#EEF2FF"

                        Text {
                            anchors.centerIn: parent
                            text: "1"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: true
                            color: Theme.brandPurple
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3
                        Text {
                            text: "Đứng đối diện camera & căn chỉnh khung Oval"
                            font.family: Theme.fontFamily
                            font.pixelSize: 17
                            font.bold: true
                            color: "#111827"
                        }
                        Text {
                            text: "Giữ khoảng cách 0.5 – 1.2 mét, nhìn thẳng vào ống kính. Hệ thống sẽ ghi nhận CHECK_IN / CHECK_OUT tự động."
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            color: "#6B7280"
                            Layout.fillWidth: true
                            wrapMode: Text.WordWrap
                        }
                    }
                }

                // Bước 2: Offline PIN Vault
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 16

                    Rectangle {
                        Layout.preferredWidth: 44
                        Layout.preferredHeight: 44
                        radius: 22
                        color: "#EEF2FF"

                        Text {
                            anchors.centerIn: parent
                            text: "2"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: true
                            color: Theme.brandPurple
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3
                        Text {
                            objectName: "helpOfflinePinTitle"
                            text: "Chấm công PIN dự phòng (Trực tuyến & Offline PIN Vault)"
                            font.family: Theme.fontFamily
                            font.pixelSize: 17
                            font.bold: true
                            color: "#111827"
                        }
                        Text {
                            objectName: "helpOfflinePinDesc"
                            text: "Khi mất mạng, mã PIN 6 số vẫn xác thực được qua Offline PIN Vault mã hóa cục bộ (gắn thẻ OFFLINE_QUEUED). Nhập sai 5 lần liên tiếp sẽ khóa PIN 15 phút (PIN_LOCKED). Khi hết hạn Offline Cache TTL (OFFLINE_CACHE_EXPIRED), trạm khóa chấm công ngoại tuyến tới khi đồng bộ lại."
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            color: "#6B7280"
                            Layout.fillWidth: true
                            wrapMode: Text.WordWrap
                        }
                    }
                }

                // Bước 3: Sync & DLQ Indicators
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 16

                    Rectangle {
                        Layout.preferredWidth: 44
                        Layout.preferredHeight: 44
                        radius: 22
                        color: "#EEF2FF"

                        Text {
                            anchors.centerIn: parent
                            text: "3"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: true
                            color: Theme.brandPurple
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3
                        Text {
                            objectName: "helpSyncDlqTitle"
                            text: "Theo dõi huy hiệu Đồng bộ & Lỗi DLQ trên thanh tiêu đề"
                            font.family: Theme.fontFamily
                            font.pixelSize: 17
                            font.bold: true
                            color: "#111827"
                        }
                        Text {
                            objectName: "helpSyncDlqDesc"
                            text: "Huy hiệu 'Đang đồng bộ / Chờ đồng bộ' hiển thị số lượt chấm công ngoại tuyến đang chờ gửi (ngay cả khi vừa có mạng lại). Huy hiệu 'Lỗi đồng bộ' (DLQ) cảnh báo bản ghi bị từ chối và tự động xóa khi Quản trị viên giải tỏa qua hệ thống."
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            color: "#6B7280"
                            Layout.fillWidth: true
                            wrapMode: Text.WordWrap
                        }
                    }
                }

                // Bước 4: Đăng ký & Đăng ký lại
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 16

                    Rectangle {
                        Layout.preferredWidth: 44
                        Layout.preferredHeight: 44
                        radius: 22
                        color: "#EEF2FF"

                        Text {
                            anchors.centerIn: parent
                            text: "4"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: true
                            color: Theme.brandPurple
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3
                        Text {
                            text: "Đăng ký mới / Đăng ký lại khuôn mặt qua OTP"
                            font.family: Theme.fontFamily
                            font.pixelSize: 17
                            font.bold: true
                            color: "#111827"
                        }
                        Text {
                            text: "Chọn 'Đăng ký mới' và nhập OTP 6 số từ Cổng Web để thu thập 3 góc mặt (Chính diện, Nghiêng trái, Nghiêng phải) cho cả đăng ký lần đầu hoặc cập nhật lại."
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            color: "#6B7280"
                            Layout.fillWidth: true
                            wrapMode: Text.WordWrap
                        }
                    }
                }
            }

            // ================= 4. KHỐI THÔNG TIN HỖ TRỢ =================
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 80
                radius: 14
                color: "#F5F6F8"

                RowLayout {
                    anchors.fill: parent
                    anchors.margins: 16
                    spacing: 16

                    Text {
                        text: "ⓘ"
                        font.pixelSize: 24
                        color: Theme.brandPurple
                    }

                    ColumnLayout {
                        spacing: 2
                        Layout.fillWidth: true

                        Text {
                            text: "Cần trợ giúp thêm?"
                            font.family: Theme.fontFamily
                            font.pixelSize: 16
                            font.bold: true
                            color: "#111827"
                        }
                        Text {
                            text: "Vui lòng liên hệ Phòng IT / HR hoặc Ban Quản trị tại quầy lễ tân."
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            color: "#6B7280"
                        }
                    }
                }
            }

            Item { Layout.fillHeight: true }

            // ================= 5. NÚT ĐÃ HIỂU & ĐÓNG =================
            Rectangle {
                objectName: "helpCloseButton"
                Layout.fillWidth: true
                Layout.preferredHeight: 64
                radius: 14
                color: mouseGotIt.pressed ? Qt.darker(Theme.brandPurple, 1.15) : Theme.brandPurple
                Accessible.role: Accessible.Button
                Accessible.name: "Đã hiểu & Quay lại"

                Text {
                    anchors.centerIn: parent
                    text: "Đã hiểu & Quay lại"
                    font.family: Theme.fontFamily
                    font.pixelSize: 20
                    font.bold: true
                    color: "#FFFFFF"
                }

                MouseArea {
                    id: mouseGotIt
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.close()
                }
            }
        }
    }
}

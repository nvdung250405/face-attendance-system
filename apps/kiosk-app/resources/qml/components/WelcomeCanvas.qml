// Implements: FR-01, UI-19
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"

Rectangle {
    id: root

    property string organizationName: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.organizationName) ? kioskViewModel.organizationName : "FAS Kiosk"
    property string stationLabel: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.stationLabel) ? kioskViewModel.stationLabel : "KIOSK"
    property string organizationGreeting: "Chào mừng bạn đến với\n" + root.organizationName
    property string currentShift: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.shiftLabel) ? kioskViewModel.shiftLabel : "Sẵn sàng chấm công"
    property bool syncingGallery: (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.syncingGallery !== "undefined") ? kioskViewModel.syncingGallery : false
    property string currentTimeText: "00:00:00"
    property string currentDateText: ""

    implicitWidth: Theme.canvasWidth - (Theme.canvasPadding * 2) // 968px
    implicitHeight: Theme.mainViewportHeight                     // 1496px
    radius: Theme.radiusXl                                       // 20px
    color: Theme.bgCard                                          // #FFFFFF
    clip: true

    Rectangle {
        anchors.fill: parent
        anchors.topMargin: 4
        radius: root.radius
        color: Qt.rgba(0.067, 0.094, 0.153, 0.05)
        z: -1
    }

    Timer {
        id: timeTimer
        interval: 1000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: {
            const d = new Date()
            root.currentTimeText = Qt.formatTime(d, "hh:mm:ss")
            root.currentDateText = Qt.formatDate(d, "dddd, dd 'tháng' MM 'năm' yyyy")
        }
    }

    // Quầng trang trí góc trên phải
    Rectangle {
        width: 650
        height: 650
        radius: 325
        x: parent.width - 320
        y: -180
        color: "#EEF2FF"
        opacity: 0.8
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 48
        spacing: 28

        Item { Layout.fillHeight: true }

        // Logo thương hiệu AI vuông bo góc tím đậm
        Rectangle {
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: 96
            Layout.preferredHeight: 96
            radius: 24
            color: Theme.brandPurple

            Text {
                anchors.centerIn: parent
                text: "AI"
                font.family: Theme.fontFamily
                font.pixelSize: 44
                font.bold: true
                color: "#FFFFFF"
            }
        }

        // Tên tổ chức động • TRẠM ĐIỂM DANH
        ColumnLayout {
            Layout.alignment: Qt.AlignHCenter
            spacing: 4

            Text {
                objectName: "welcomeOrgName"
                Layout.alignment: Qt.AlignHCenter
                text: root.organizationName
                font.family: Theme.fontFamily
                font.pixelSize: 28
                font.bold: true
                color: Theme.textPrimary
            }

            Text {
                Layout.alignment: Qt.AlignHCenter
                text: "TRẠM ĐIỂM DANH"
                font.family: Theme.fontFamily
                font.pixelSize: 13
                font.weight: Font.DemiBold
                color: Theme.textSecondary
            }
        }

        // Lời chào mừng
        Text {
            Layout.alignment: Qt.AlignHCenter
            text: root.organizationGreeting
            font.family: Theme.fontFamily
            font.pixelSize: 34
            font.bold: true
            color: Theme.textPrimary
            horizontalAlignment: Text.AlignHCenter
            lineHeight: 1.25
        }

        // Vị trí trạm động
        Text {
            objectName: "welcomeStationLabel"
            Layout.alignment: Qt.AlignHCenter
            text: root.stationLabel
            font.family: Theme.fontFamily
            font.pixelSize: 18
            color: Theme.textSecondary
        }

        // Đồng hồ số khổng lồ
        ColumnLayout {
            Layout.alignment: Qt.AlignHCenter
            spacing: 8

            Text {
                id: giantClock
                Layout.alignment: Qt.AlignHCenter
                text: root.currentTimeText
                font.family: Theme.fontFamily
                font.pixelSize: 72
                font.bold: true
                color: Theme.textPrimary
                horizontalAlignment: Text.AlignHCenter
            }

            Text {
                id: giantDate
                Layout.alignment: Qt.AlignHCenter
                text: root.currentDateText
                font.family: Theme.fontFamily
                font.pixelSize: 18
                color: Theme.textSecondary
                horizontalAlignment: Text.AlignHCenter
            }
        }

        // Thẻ trạng thái / ca làm việc động
        Rectangle {
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: Math.max(380, shiftRow.implicitWidth + 48)
            Layout.preferredHeight: 64
            radius: 16
            color: "#F8F9FA"
            border.color: "#E5E7EB"
            border.width: 1

            RowLayout {
                id: shiftRow
                anchors.centerIn: parent
                spacing: 12

                Text {
                    text: "☼"
                    font.pixelSize: 22
                    color: Theme.brandPurple
                }

                Text {
                    objectName: "welcomeShiftLabel"
                    text: root.currentShift
                    font.family: Theme.fontFamily
                    font.pixelSize: 19
                    font.bold: true
                    color: Theme.textPrimary
                }
            }
        }

        // Chỉ báo đang đồng bộ tập mẫu khuôn mặt (syncing_gallery)
        Rectangle {
            objectName: "welcomeSyncingGalleryIndicator"
            visible: root.syncingGallery
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: Math.max(320, syncWelcomeRow.implicitWidth + 36)
            Layout.preferredHeight: 44
            radius: 22
            color: "#EEF2FF"
            border.color: Theme.brandPurple
            border.width: 1

            RowLayout {
                id: syncWelcomeRow
                anchors.centerIn: parent
                spacing: 10

                Text {
                    text: "↻"
                    font.pixelSize: 18
                    font.bold: true
                    color: Theme.brandPurple
                }

                Text {
                    text: "Đang đồng bộ tập mẫu khuôn mặt..."
                    font.family: Theme.fontFamily
                    font.pixelSize: 15
                    font.bold: true
                    color: Theme.brandPurple
                }
            }
        }

        Item { Layout.fillHeight: true }

        // Dải chỉ dẫn bước tới trạm
        Rectangle {
            Layout.alignment: Qt.AlignHCenter
            Layout.fillWidth: true
            Layout.preferredHeight: 84
            radius: 16
            color: "#EEF2FF"

            RowLayout {
                anchors.centerIn: parent
                spacing: 16

                Text {
                    text: "👣"
                    font.pixelSize: 24
                }

                Text {
                    text: "Vui lòng bước tới trước trạm để điểm danh"
                    font.family: Theme.fontFamily
                    font.pixelSize: 20
                    font.bold: true
                    color: Theme.textPrimary
                }
            }
        }
    }

    // Chạm hoặc nhấp chuột vào Màn hình Chờ để đánh thức Kiosk ngay lập tức
    MouseArea {
        anchors.fill: parent
        cursorShape: Qt.PointingHandCursor
        onClicked: {
            if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                kioskViewModel.setStandby(false)
            } else if (typeof window !== "undefined" && window) {
                window.viewState = "ACTIVE"
            }
        }
    }
}

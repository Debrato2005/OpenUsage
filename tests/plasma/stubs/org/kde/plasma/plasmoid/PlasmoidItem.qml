import QtQuick

/** Shows the full and the compact form side by side, so a test can read both. */
Item {
    property string toolTipMainText
    property string toolTipSubText
    property bool expanded: false
    property Component preferredRepresentation
    property Component compactRepresentation
    property Component fullRepresentation
    property bool open: true
    readonly property Item compactItem: small.item
    readonly property Item fullItem: large.item
    width: 420
    height: 640

    function i18n(text, ...values) { return values.reduce((s, value, i) => s.split(`%${i + 1}`).join(value), text); }

    Loader { id: small; width: 80; height: 40; sourceComponent: parent.compactRepresentation }
    Loader { id: large; y: 40; width: parent.width; height: parent.height - 40; visible: parent.open; sourceComponent: parent.fullRepresentation }
}

pragma Singleton
import QtQuick

/** The settings of the widget, with the defaults that the test reads from contents/config/main.xml. */
QtObject {
    property var configuration: ({})
    property int formFactor: 0
}

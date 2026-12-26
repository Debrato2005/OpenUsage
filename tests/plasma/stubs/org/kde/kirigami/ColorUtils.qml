pragma Singleton
import QtQuick

QtObject {
    function linearInterpolation(one, two, balance) { return Qt.tint(one, Qt.alpha(two, balance)); }
}

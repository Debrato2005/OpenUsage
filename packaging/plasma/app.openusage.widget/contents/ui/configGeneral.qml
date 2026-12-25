import QtQuick
import QtQuick.Controls as QQC2
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami
import org.kde.plasma.plasma5support as P5Support

KCM.SimpleKCM {
    id: page

    property string cfg_profile
    property string cfg_provider
    property string cfg_limit
    property string cfg_direction
    property alias cfg_showPercent: showPercent.checked
    property alias cfg_showReset: showReset.checked
    property alias cfg_showAge: showAge.checked
    property alias cfg_paceState: paceState.checked
    property alias cfg_paceMark: paceMark.checked
    property alias cfg_paceProjection: paceProjection.checked
    property string cfg_density
    property int cfg_columns
    property int cfg_pageSize
    property alias cfg_cycleEnabled: cycleEnabled.checked
    property alias cfg_cycleSeconds: cycleSeconds.value
    property int cfg_refreshSeconds
    property alias cfg_presentationMode: presentationMode.checked

    property var profiles: []

    function accountName(profile) {
        const isPrivate = /[@\/\\]/.test(profile.label) || /^\s*(?:sk-|Bearer )/.test(profile.label);
        return cfg_presentationMode && isPrivate ? i18n("Account %1", profile.id.slice(0, 8)) : profile.label;
    }
    function windowName(minutes) {
        if (minutes === null) return i18n("limit");
        return minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
    }

    P5Support.DataSource {
        engine: "executable"
        connectedSources: ["openusage status --json"]
        onNewData: (source, data) => {
            disconnectSource(source);
            try { page.profiles = JSON.parse(data["stdout"]).profiles ?? []; }
            catch (error) { page.profiles = []; }
        }
    }

    component Choice: QQC2.ComboBox {
        id: choice
        property var value
        property var options: []
        signal chosen(var value)
        textRole: "text"
        valueRole: "value"
        // A saved choice stays in the list while its account cannot be read.
        model: options.some(option => option.value === value) ? options : [...options, { value: value, text: i18n("Saved choice") }]
        currentIndex: Math.max(0, model.findIndex(option => option.value === value))
        onActivated: chosen(currentValue)
    }

    Kirigami.FormLayout {
        Choice {
            Kirigami.FormData.label: i18n("Provider:")
            value: page.cfg_provider
            options: [{ value: "", text: i18n("All providers") }, ...[...new Set(page.profiles.map(p => p.provider))].map(p => ({ value: p, text: p }))]
            onChosen: value => page.cfg_provider = value
        }
        Choice {
            Kirigami.FormData.label: i18n("Account:")
            value: page.cfg_profile
            options: [{ value: "", text: i18n("All accounts") }, ...page.profiles.map(p => ({ value: p.id, text: page.accountName(p) }))]
            onChosen: value => page.cfg_profile = value
        }
        Choice {
            Kirigami.FormData.label: i18n("Limit:")
            value: page.cfg_limit
            options: [{ value: "", text: i18n("All limits") }, ...[].concat(...page.profiles.map(p => p.quota.windows.map(w => ({ value: `${p.id}/${w.limitId}/${w.role}`, text: `${page.accountName(p)} · ${page.windowName(w.durationMins)}` }))))]
            onChosen: value => page.cfg_limit = value
        }

        Item { Kirigami.FormData.isSection: true }
        Choice {
            Kirigami.FormData.label: i18n("Percentages:")
            value: page.cfg_direction
            options: [{ value: "remaining", text: i18n("Left") }, { value: "used", text: i18n("Used") }]
            onChosen: value => page.cfg_direction = value
        }
        QQC2.CheckBox { id: showPercent; Kirigami.FormData.label: i18n("Shown:"); text: i18n("Percentage") }
        QQC2.CheckBox { id: showReset; text: i18n("Time to the reset") }
        QQC2.CheckBox { id: showAge; text: i18n("Age of the reading") }
        QQC2.CheckBox { id: paceState; text: i18n("Pace") }
        QQC2.CheckBox { id: paceMark; text: i18n("Even pace mark") }
        QQC2.CheckBox { id: paceProjection; text: i18n("Projected use at the reset") }

        Item { Kirigami.FormData.isSection: true }
        Choice {
            Kirigami.FormData.label: i18n("Spacing:")
            value: page.cfg_density
            options: [{ value: "comfortable", text: i18n("Comfortable") }, { value: "compact", text: i18n("Compact") }]
            onChosen: value => page.cfg_density = value
        }
        Choice {
            Kirigami.FormData.label: i18n("Columns:")
            value: page.cfg_columns
            options: [1, 2].map(n => ({ value: n, text: String(n) }))
            onChosen: value => page.cfg_columns = value
        }
        Choice {
            Kirigami.FormData.label: i18n("Limits on a page:")
            value: page.cfg_pageSize
            options: [4, 6, 8, 12, 16].map(n => ({ value: n, text: String(n) }))
            onChosen: value => page.cfg_pageSize = value
        }
        QQC2.CheckBox { id: cycleEnabled; Kirigami.FormData.label: i18n("Pages:"); text: i18n("Turn the pages") }
        QQC2.SpinBox { id: cycleSeconds; Kirigami.FormData.label: i18n("Seconds on a page:"); from: 5; to: 300; enabled: cycleEnabled.checked }

        Item { Kirigami.FormData.isSection: true }
        Choice {
            Kirigami.FormData.label: i18n("Read saved data:")
            value: page.cfg_refreshSeconds
            options: [{ value: 30, text: i18n("Every 30 seconds") }, { value: 60, text: i18n("Every minute") }, { value: 300, text: i18n("Every 5 minutes") }, { value: 900, text: i18n("Every 15 minutes") }]
            onChosen: value => page.cfg_refreshSeconds = value
        }
        QQC2.CheckBox { id: presentationMode; Kirigami.FormData.label: i18n("Presentation:"); text: i18n("Hide names") }
    }
}

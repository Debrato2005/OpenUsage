import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasma5support as P5Support
import org.kde.plasma.plasmoid

PlasmoidItem {
    id: root

    // This reads saved data only. The widget starts no reading and holds no account.
    readonly property string readCommand: "openusage status --json"
    // The engine answers a command text that is already connected from its cache, so a fresh read needs another text.
    readonly property string freshReadCommand: "openusage status  --json"
    readonly property string openCommand: "openusage app"
    readonly property var settings: Plasmoid.configuration

    property var limits: []
    property string problem: i18n("Loading…")
    property double now: Date.now()
    property bool openFailed: false
    property bool globalPresentationMode: false
    property int page: 0
    property double used: 0

    readonly property var shown: {
        const own = limits.filter(l => (!settings.profile || l.profile === settings.profile)
            && (!settings.provider || l.provider === settings.provider) && (!settings.limit || l.key === settings.limit));
        const providers = [...new Set(own.map(l => l.provider))];
        return [].concat(...providers.map(p => own.filter(l => l.provider === p)));
    }
    readonly property int pageSize: Math.max(1, settings.pageSize)
    readonly property int pages: Math.max(1, Math.ceil(shown.length / pageSize))
    readonly property int current: Math.min(page, pages - 1)
    readonly property var groups: {
        const rows = shown.slice(current * pageSize, (current + 1) * pageSize);
        return [...new Set(rows.map(l => l.provider))].map(p => ({ provider: p, rows: rows.filter(l => l.provider === p) }));
    }
    readonly property var lowest: shown.reduce((best, l) => l.left !== null && (best === null || l.left < best.left) ? l : best, null)

    readonly property var providerNames: ({
        "codex": "Codex", "claude": "Claude Code", "antigravity": "Antigravity", "gemini": "Gemini CLI", "github-copilot": "GitHub Copilot", "kiro": "Kiro",
        "openrouter": "OpenRouter", "glm": "GLM", "deepseek": "DeepSeek", "kimi": "Kimi", "minimax": "MiniMax", "cline": "Cline"
    })

    function accountName(limit) {
        const isPrivate = /[@\/\\]/.test(limit.label) || /^\s*(?:sk-|Bearer )/.test(limit.label);
        return (settings.presentationMode || root.globalPresentationMode) && isPrivate ? i18n("Account %1", limit.profile.slice(0, 8)) : limit.label;
    }
    function windowName(minutes) {
        if (minutes === null) return "";
        return minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
    }
    function percentText(limit) {
        return limit.left === null ? i18n("Not available") : `${settings.direction === "used" ? 100 - limit.left : limit.left}%`;
    }
    function levelColor(limit) {
        if (limit === null || limit.left === null || limit.mark) return Kirigami.ColorUtils.linearInterpolation(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.55);
        return limit.left >= 50 ? Kirigami.Theme.highlightColor : limit.left >= 20 ? Kirigami.Theme.neutralTextColor : Kirigami.Theme.negativeTextColor;
    }
    function resetText(limit) {
        if (limit.reset === null) return i18n("Reset time Not available");
        const minutes = Math.floor((limit.reset - now) / 60000);
        const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
        return days > 0 ? i18n("Resets in %1d %2h", days, hours) : i18n("Resets in %1h %2m", hours, minutes % 60);
    }
    function ageText(limit) {
        const minutes = limit.observed === null ? NaN : Math.floor((now - limit.observed) / 60000);
        if (!(minutes >= 0)) return i18n("Reading time Not available");
        return minutes < 1 ? i18n("Read now") : minutes < 60 ? i18n("Read %1m ago", minutes) : minutes < 1440 ? i18n("Read %1h ago", Math.floor(minutes / 60)) : i18n("Read %1d ago", Math.floor(minutes / 1440));
    }
    function evenPercent(limit) {
        if (!settings.paceMark || limit.pace === null || limit.pace.evenPaceBp === null) return null;
        const even = Math.round(limit.pace.evenPaceBp / 100);
        return settings.direction === "used" ? even : 100 - even;
    }
    function details(limit) {
        const names = { "fast_burn": i18n("Fast burn"), "on_pace": i18n("On pace"), "idle": i18n("Idle") }, even = evenPercent(limit), parts = [];
        // A mark never hides behind a setting.
        if (limit.account) parts.push(limit.account);
        if (limit.mark) parts.push(limit.mark);
        if (limit.left === null) return parts.join(" · ");
        if (settings.paceState && limit.pace !== null) parts.push(names[limit.pace.state]);
        if (even !== null) parts.push(i18n("even %1%", even));
        if (settings.paceProjection && limit.pace !== null && limit.pace.projectedUsedBp !== null) parts.push(i18n("%1% projected", Math.round(limit.pace.projectedUsedBp / 100)));
        if (settings.showReset && !limit.mark) parts.push(resetText(limit));
        if (settings.showAge) parts.push(ageText(limit));
        return parts.join(" · ");
    }

    function rowsOf(status) {
        const states = {
            "authentication_required": i18n("Sign-in needed"), "unauthorized": i18n("Sign-in needed"),
            "offline": i18n("Offline"), "unsupported": i18n("Unsupported"), "error": i18n("Error")
        };
        const time = text => { const value = text ? Date.parse(text) : NaN; return Number.isNaN(value) ? null : value; };
        return [].concat(...status.profiles.map(profile => {
            const base = { profile: profile.id, label: profile.label, provider: profile.provider, account: states[profile.connectionState] ?? "" };
            const quota = profile.quota;
            if (!quota.windows.length) return [Object.assign({ key: `${profile.id}//`, minutes: null, left: null, due: false, mark: "", reset: null, observed: null, pace: null }, base)];
            const aged = quota.state === "stale" ? i18n("Stale") : quota.state === "unknown" ? i18n("Freshness unknown") : quota.audit && !quota.status ? i18n("No reading record") : "";
            return quota.windows.map(window => Object.assign({
                key: `${profile.id}/${window.limitId}/${window.role}`, minutes: window.durationMins, left: window.remainingPercent,
                due: window.resetState === "due", mark: aged, reset: time(window.resetsAtUtc), observed: time(quota.observedAtUtc),
                pace: window.pace.state === "not_available" ? null : window.pace
            }, base));
        }));
    }
    function resetPassed(limit) {
        return limit.due || limit.reset !== null && limit.reset <= now;
    }
    // A pace belongs to the window that ended, and only a new reading confirms the next one.
    function markResets(rows) {
        return rows.map(l => resetPassed(l) ? Object.assign({}, l, { due: true, mark: i18n("Reset due"), pace: null }) : l);
    }
    function tick() {
        now = Date.now();
        if (limits.some(l => !l.due && resetPassed(l))) limits = markResets(limits);
    }
    function take(code, output) {
        now = Date.now();
        let next = [], text = "", globalPresentation = false;
        try {
            const reply = JSON.parse(output);
            if (reply.error) text = reply.error.message;
            else if (reply.schemaVersion !== 2) text = i18n("This widget and the openusage command have different versions.");
            else {
                globalPresentation = reply.presentationMode === true;
                next = rowsOf(reply);
            }
        } catch (error) {
            next = [];
            text = code === 127 ? i18n("The openusage command was not found.") : i18n("The saved readings could not be read.");
        }
        globalPresentationMode = globalPresentation;
        limits = markResets(next);
        problem = text || (next.length ? "" : i18n("No accounts yet"));
    }
    // Only a successful status can say that no sign-in runs. An older command has no field.
    function noSignIn(code, output) {
        try {
            const reply = JSON.parse(output);
            return code === 0 && reply.schemaVersion === 2 && !reply.error && Array.isArray(reply.profiles)
                && (reply.signInActive === undefined || reply.signInActive === false);
        } catch (error) {
            return false;
        }
    }
    function turn(step) {
        used = Date.now();
        page = (current + step + pages) % pages;
    }

    P5Support.DataSource {
        engine: "executable"
        interval: Math.max(30, root.settings.refreshSeconds) * 1000
        connectedSources: [root.readCommand]
        onNewData: (source, data) => root.take(data["exit code"], data["stdout"])
    }
    P5Support.DataSource {
        id: starter
        engine: "executable"
        onNewData: (source, data) => {
            disconnectSource(source);
            root.openFailed = data["exit code"] !== 0;
        }
    }
    Timer {
        interval: 30000
        repeat: true
        running: true
        onTriggered: root.tick()
    }

    Plasmoid.icon: "utilities-system-monitor"
    toolTipMainText: "OpenUsage"
    toolTipSubText: lowest === null ? problem || i18n("Not available") : [accountName(lowest), windowName(lowest.minutes), percentText(lowest), details(lowest)].filter(text => text).join(" · ")
    preferredRepresentation: Plasmoid.formFactor === PlasmaCore.Types.Planar ? fullRepresentation : compactRepresentation

    component Meter: Rectangle {
        id: meter
        property var limit: null
        readonly property var even: limit === null || limit.left === null ? null : root.evenPercent(limit)
        implicitHeight: Math.round(Kirigami.Units.gridUnit / 3)
        radius: height / 2
        color: Kirigami.ColorUtils.linearInterpolation(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.2)
        Rectangle {
            readonly property int share: meter.limit === null || meter.limit.left === null ? 0 : root.settings.direction === "used" ? 100 - meter.limit.left : meter.limit.left
            width: parent.width * share / 100
            height: parent.height
            radius: parent.radius
            color: root.levelColor(meter.limit)
        }
        Rectangle {
            visible: meter.even !== null
            x: (parent.width - width) * Math.max(0, Math.min(100, meter.even ?? 0)) / 100
            y: -2
            width: 2
            height: parent.height + 4
            color: Kirigami.Theme.textColor
        }
    }

    compactRepresentation: MouseArea {
        id: compact
        readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
        Layout.minimumWidth: vertical ? 0 : label.implicitWidth + Kirigami.Units.smallSpacing * 2
        Layout.minimumHeight: vertical ? label.implicitHeight + Kirigami.Units.gridUnit : 0
        activeFocusOnTab: true
        Accessible.role: Accessible.Button
        Accessible.name: `OpenUsage, ${root.toolTipSubText}`
        Keys.onReturnPressed: root.expanded = !root.expanded
        Keys.onSpacePressed: root.expanded = !root.expanded
        onClicked: root.expanded = !root.expanded
        ColumnLayout {
            anchors.centerIn: parent
            width: compact.vertical ? parent.width : label.implicitWidth
            spacing: 1
            PlasmaComponents.Label {
                id: label
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                font.bold: compact.activeFocus
                // The mark is a sign and not only a color.
                text: root.lowest === null ? "—" : root.percentText(root.lowest) + (root.lowest.mark ? "?" : "")
            }
            Meter {
                Layout.fillWidth: true
                limit: root.lowest
            }
        }
    }

    fullRepresentation: FocusScope {
        id: full
        readonly property int pad: root.settings.density === "compact" ? Kirigami.Units.smallSpacing : Kirigami.Units.largeSpacing
        Layout.minimumWidth: Kirigami.Units.gridUnit * 14
        Layout.minimumHeight: Kirigami.Units.gridUnit * 10
        Layout.preferredWidth: Kirigami.Units.gridUnit * (root.settings.columns === 2 ? 32 : 18)
        Layout.preferredHeight: Kirigami.Units.gridUnit * 22

        HoverHandler {
            onPointChanged: root.used = Date.now()
        }
        // The next page comes by itself while nobody uses the widget. Plasma sets the durations to zero for reduced motion.
        // A closed popup hides its window and not this item.
        readonly property bool cycling: root.settings.cycleEnabled && root.pages > 1 && full.visible && full.Window.visibility !== Window.Hidden
            && !full.activeFocus && Kirigami.Units.longDuration > 1
        function free() {
            return full.cycling && Date.now() - root.used >= 60000;
        }
        Timer {
            interval: Math.max(5, root.settings.cycleSeconds) * 1000
            repeat: true
            running: full.cycling
            onTriggered: if (full.free()) signInCheck.connectSource(root.freshReadCommand)
        }
        // A sign-in can start and end between two regular reads, so each page turn asks first.
        P5Support.DataSource {
            id: signInCheck
            engine: "executable"
            onNewData: (source, data) => {
                disconnectSource(source);
                if (full.free() && root.noSignIn(data["exit code"], data["stdout"])) root.page = (root.current + 1) % root.pages;
            }
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: full.pad
            spacing: full.pad

            PlasmaComponents.Label {
                visible: root.problem !== ""
                Layout.fillWidth: true
                Layout.fillHeight: true
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                wrapMode: Text.Wrap
                textFormat: Text.PlainText
                text: root.problem
            }
            PlasmaComponents.Label {
                visible: root.problem === "" && root.shown.length === 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                wrapMode: Text.Wrap
                text: i18n("All limits are hidden.")
            }
            PlasmaComponents.ScrollView {
                id: scroll
                visible: root.shown.length > 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: availableWidth
                ColumnLayout {
                    width: scroll.availableWidth
                    spacing: full.pad
                    Repeater {
                        model: root.groups
                        ColumnLayout {
                            id: group
                            required property var modelData
                            Layout.fillWidth: true
                            spacing: full.pad
                            Kirigami.Heading {
                                level: 5
                                text: root.providerNames[group.modelData.provider] ?? group.modelData.provider
                                textFormat: Text.PlainText
                            }
                            GridLayout {
                                Layout.fillWidth: true
                                columns: Math.max(1, root.settings.columns)
                                uniformCellWidths: true
                                columnSpacing: Kirigami.Units.largeSpacing
                                rowSpacing: full.pad
                                Repeater {
                                    model: group.modelData.rows
                                    ColumnLayout {
                                        id: row
                                        required property var modelData
                                        Layout.fillWidth: true
                                        Layout.alignment: Qt.AlignTop
                                        spacing: Math.round(Kirigami.Units.smallSpacing / 2)
                                        RowLayout {
                                            Layout.fillWidth: true
                                            PlasmaComponents.Label {
                                                Layout.fillWidth: true
                                                elide: Text.ElideRight
                                                textFormat: Text.PlainText
                                                text: root.accountName(row.modelData)
                                            }
                                            PlasmaComponents.Label {
                                                opacity: 0.75
                                                text: root.windowName(row.modelData.minutes)
                                            }
                                            PlasmaComponents.Label {
                                                visible: root.settings.showPercent || row.modelData.left === null
                                                font.bold: row.modelData.left !== null
                                                text: root.percentText(row.modelData)
                                            }
                                            PlasmaComponents.Label {
                                                visible: root.settings.showPercent && row.modelData.left !== null
                                                opacity: 0.75
                                                text: root.settings.direction === "used" ? i18n("used") : i18n("left")
                                            }
                                        }
                                        Meter {
                                            visible: row.modelData.left !== null
                                            Layout.fillWidth: true
                                            limit: row.modelData
                                        }
                                        PlasmaComponents.Label {
                                            visible: text !== ""
                                            Layout.fillWidth: true
                                            wrapMode: Text.Wrap
                                            opacity: 0.75
                                            font: Kirigami.Theme.smallFont
                                            text: root.details(row.modelData)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            PlasmaComponents.Label {
                visible: root.openFailed
                Layout.fillWidth: true
                wrapMode: Text.Wrap
                color: Kirigami.Theme.negativeTextColor
                text: i18n("The dashboard could not open.")
            }
            RowLayout {
                Layout.fillWidth: true
                PlasmaComponents.Label {
                    visible: root.limits.length > 0
                    Layout.fillWidth: true
                    elide: Text.ElideRight
                    font: Kirigami.Theme.smallFont
                    text: i18n("%1 of %2 limits", root.shown.length, root.limits.length)
                }
                Item {
                    visible: root.limits.length === 0
                    Layout.fillWidth: true
                }
                PlasmaComponents.ToolButton {
                    visible: root.pages > 1
                    icon.name: "go-previous"
                    display: PlasmaComponents.ToolButton.IconOnly
                    text: i18n("Previous page")
                    onClicked: root.turn(-1)
                }
                PlasmaComponents.Label {
                    visible: root.pages > 1
                    text: `${root.current + 1}/${root.pages}`
                }
                PlasmaComponents.ToolButton {
                    visible: root.pages > 1
                    icon.name: "go-next"
                    display: PlasmaComponents.ToolButton.IconOnly
                    text: i18n("Next page")
                    onClicked: root.turn(1)
                }
                PlasmaComponents.Button {
                    text: i18n("Open dashboard")
                    onClicked: starter.connectSource(root.openCommand)
                }
            }
        }
    }
}

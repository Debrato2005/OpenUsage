import QtQuick
import QtTest
import org.kde.kirigami as Kirigami
import org.kde.plasma.plasma5support
import org.kde.plasma.plasmoid
import virtual
import widget

/** Synthetic answers of `openusage status --json`, schema version 2. See widget.test.mjs. */
TestCase {
    id: suite
    name: "Widget"
    when: windowShown
    width: 440
    height: 700
    visible: true

    readonly property double start: Date.parse("2026-12-20T06:30:00Z")
    readonly property int second: 1000
    readonly property int minute: 60 * second
    property var answer: ({})
    property Item shown: null

    Component { id: component; Widget {} }

    function utc(at) { return new Date(at).toISOString(); }
    function pace(state, evenPaceBp, projectedUsedBp) { return { state, evenPaceBp, rateBpPerHour: state === "not_available" ? null : 400, projectedUsedBp }; }
    readonly property var noPace: pace("not_available", null, null)
    /** One account. `extra` changes its connection and its reading. */
    function account(n, windows, extra) {
        const { connectionState = "connected", quota = {}, label = `Synthetic ${n}` } = extra ?? {};
        return {
            id: `6200000${n}-0000-4000-8000-000000000000`, label, provider: "codex", connectionState,
            quota: Object.assign({ state: "current", status: "official", source: "codex app-server 0.163.0", observedAtUtc: utc(start - minute),
                audit: { availability: "complete", readingStatus: "official", sourceLevel: "official" }, windows }, quota)
        };
    }
    function limit(resetsAt, itsPace, extra) {
        return Object.assign({ limitId: "codex", limitName: null, role: "primary", durationMins: 300, usedPercent: 37, remainingPercent: 63,
            resetsAtUtc: resetsAt === null ? null : utc(resetsAt), resetState: "expected", pace: itsPace }, extra ?? {});
    }
    function status(profiles, extra) {
        return Object.assign({ schemaVersion: 2, command: "status", observedAtUtc: utc(Clock.now()), profiles, local: { scopes: [] } }, extra ?? {});
    }

    function init() {
        Clock.start(start);
        Kirigami.Units.longDuration = 200;
        Executables.start(command => {
            // Spaces alone make a new source of the same command. The real command refuses any other word that it does not know.
            if (command.trim().split(/ +/).join(" ") !== "openusage status --json") fail(`The widget ran ${command}`);
            return { code: 0, stdout: JSON.stringify(answer) };
        });
    }
    function cleanup() { close(); }
    function open(settings) {
        Plasmoid.configuration = Object.assign({}, Defaults.values, settings ?? {});
        shown = component.createObject(suite);
        verify(shown);
        Clock.advance(100);
        waitForRendering(shown);
    }
    function close() {
        if (!shown) return;
        shown.destroy();
        shown = null;
        wait(0);
        Clock.advance(20);
    }

    /** The visible words of one part, in order. */
    function words(item) {
        const found = [];
        const walk = node => {
            if (!node.visible) return;
            if (typeof node.text === "string" && node.text !== "" && node.implicitHeight > 0) found.push(node.text);
            for (const child of node.children) walk(child);
        };
        walk(item);
        return found.filter((text, i) => text !== found[i - 1]);
    }
    /** The line below each meter. */
    function lines() { return words(shown.fullItem).filter(text => / ago$|Read now|Reading time/.test(text)); }
    function page() { return Number(words(shown.fullItem).find(text => /^\d+\/\d+$/.test(text)).split("/")[0]); }
    function key(name) {
        const find = node => node.visible && node.text === name && node.clicked ? node : [...node.children].reduce((found, child) => found ?? find(child), null);
        const found = find(shown.fullItem);
        verify(found, name);
        return found;
    }
    /** Everything that a person can see or hear of the widget. */
    function face() {
        waitForRendering(shown, 200);
        return { words: words(shown.fullItem), small: words(shown.compactItem), tip: shown.toolTipSubText, name: shown.compactItem.Accessible.name, picture: grabImage(shown) };
    }

    // ---- CB-03 ----

    function test_reset_passes_between_two_reads_data() {
        const at = start + 10 * minute, reset = "Resets in 0h 9m", even = 6000;
        return [
            { tag: "on pace", pace: pace("on_pace", even, 9100), before: `On pace · even 40% · 91% projected · ${reset} · Read 1m ago` },
            { tag: "fast burn", pace: pace("fast_burn", even, 12600), before: `Fast burn · even 40% · 126% projected · ${reset} · Read 1m ago` },
            { tag: "fast burn from history", pace: pace("fast_burn", even, null), before: `Fast burn · even 40% · ${reset} · Read 1m ago` },
            { tag: "idle", pace: pace("idle", even, null), before: `Idle · even 40% · ${reset} · Read 1m ago` },
            { tag: "used", settings: { direction: "used" }, pace: pace("on_pace", even, 9100), left: "37%", before: `On pace · even 60% · 91% projected · ${reset} · Read 1m ago` },
            { tag: "no pace", pace: noPace, before: `${reset} · Read 1m ago` },
            // A mark never hides behind a setting, so the reset shows also when the countdown does not.
            { tag: "countdown off", settings: { showReset: false }, pace: pace("on_pace", even, 9100), before: "On pace · even 40% · 91% projected · Read 1m ago" },
            { tag: "stale", pace: noPace, extra: { quota: { state: "stale", observedAtUtc: utc(start - 20 * minute) } }, before: "Stale · Read 20m ago", age: "30m" },
            { tag: "freshness unknown", pace: noPace, extra: { quota: { state: "unknown", observedAtUtc: utc(start + 5 * minute) } }, before: "Freshness unknown · Reading time Not available", age: "5m" },
            { tag: "no reading record", pace: noPace, extra: { quota: { status: null, audit: { availability: "partial", readingStatus: null, sourceLevel: null } } }, before: "No reading record · Read 1m ago" },
            { tag: "sign-in needed", pace: noPace, extra: { connectionState: "authentication_required" }, account: "Sign-in needed · ", before: `Sign-in needed · ${reset} · Read 1m ago` },
        ].map(row => Object.assign({ at, left: "63%", age: "11m", account: "", settings: {}, extra: {} }, row));
    }
    /** OU-FLEET-003, OU-QUOTA-015. The next read is 15 minutes away. The reset passes after 10. */
    function test_reset_passes_between_two_reads(row) {
        const reply = (resetState, itsPace) => status([account(1, [limit(row.at, itsPace, { resetState })], row.extra)]);
        answer = reply("expected", row.pace);
        const settings = Object.assign({ refreshSeconds: 900 }, row.settings);
        open(settings);
        compare(lines(), [row.before]);

        // The deadline itself counts as passed, as it does in Rust. No reading came, so the number stays.
        Clock.advance(10 * minute - 100);
        const passed = `${row.account}Reset due · Read ${row.age} ago`;
        compare(lines(), [passed]);
        const face = suite.face();
        verify(face.words.includes(row.left), face.words.join("|"));
        for (const text of [...face.words, face.tip, face.name]) {
            verify(!/On pace|Fast burn|Idle|even \d|projected|Resets in|passed|Stale|unknown|No reading record/.test(text), text);
            verify(text.split("Reset due").length <= 2, text);
        }
        compare(face.small, [`${row.left}?`]);
        compare(Executables.runs.length, 1, "Time alone starts no read");

        // A widget that reads now gets `due` from Rust. Both must look the same: words, colour, pace mark and sign.
        close();
        answer = reply("due", noPace);
        open(settings);
        const read = suite.face();
        compare(face.words, read.words);
        compare(face.small, read.small);
        compare(face.tip, read.tip);
        compare(face.name, read.name);
        verify(face.picture.equals(read.picture), "the same picture as after a read that says the reset is due");
    }

    /** OU-QUOTA-015. Only an accepted reading of a new window ends the mark. */
    function test_new_reading_ends_the_mark() {
        const at = start + 10 * minute;
        answer = status([account(1, [limit(at, pace("on_pace", 6000, 9100))])]);
        open({ refreshSeconds: 900 });
        Clock.advance(14 * minute);
        compare(lines(), ["Reset due · Read 15m ago"]);
        answer = status([account(1, [limit(at + 301 * minute, pace("on_pace", 200, 9000), { usedPercent: 2, remainingPercent: 98, resetState: "confirmed" })], { quota: { observedAtUtc: utc(start + 14 * minute) } })]);
        Clock.advance(minute);
        compare(lines(), ["On pace · even 98% · 90% projected · Resets in 4h 55m · Read 1m ago"]);
        compare(words(shown.compactItem), ["98%"]);
    }

    /** The provider can move a reset that nobody confirmed. Rust then says `due` with a later time, or with none. */
    function test_unconfirmed_earlier_reset_data() { return [{ tag: "later time", at: start + 60 * minute }, { tag: "no time", at: null }]; }
    function test_unconfirmed_earlier_reset(row) {
        answer = status([account(1, [limit(row.at, noPace, { resetState: "due" })])]);
        open();
        compare(lines(), ["Reset due · Read 1m ago"]);
        compare(words(shown.compactItem), ["63%?"]);
        verify(shown.toolTipSubText.includes("Reset due"), shown.toolTipSubText);
    }

    /** Each window has its own reset. The reading is not yet 10 minutes old, so its pace may still show (OU-INS-003). */
    function test_only_the_passed_window_is_marked() {
        answer = status([account(1, [
            limit(start + 5 * minute, pace("on_pace", 6000, 9100)),
            limit(start + 2 * 1440 * minute, pace("fast_burn", 7000, 12600), { role: "secondary", durationMins: 10080, usedPercent: 80, remainingPercent: 20 }),
            limit(null, noPace, { limitId: "other", durationMins: null })])]);
        open({ refreshSeconds: 900 });
        Clock.advance(6 * minute);
        compare(lines(), ["Reset due · Read 7m ago", "Fast burn · even 30% · 126% projected · Resets in 1d 23h · Read 7m ago", "Reset time Not available · Read 7m ago"]);
    }

    // ---- CB-04 ----

    readonly property int cycle: 15 * second
    function roster(extra, connectionState) {
        return status([1, 2, 3].map(n => account(n, [limit(start + 200 * minute, noPace)], { connectionState: connectionState ?? "connected" })), extra);
    }
    function cycling(settings) { open(Object.assign({ cycleEnabled: true, cycleSeconds: 15, pageSize: 1 }, settings ?? {})); compare(page(), 1); }

    function turnsAgain() {
        const seen = new Set();
        for (let turn = 0; turn < 3; turn++) { Clock.advance(cycle); seen.add(page()); }
        compare(seen.size, 3, "the pages turn again after the sign-in");
    }

    function test_pages_turn_without_a_sign_in_data() {
        // An older `openusage` sends no sign-in state. An account that needs a sign-in is not a sign-in that runs.
        return [{ tag: "no field", extra: {} }, { tag: "false", extra: { signInActive: false } }, { tag: "account signed out", extra: {}, state: "authentication_required" }];
    }
    function test_pages_turn_without_a_sign_in(row) {
        answer = roster(row.extra, row.state);
        cycling();
        Clock.advance(second);
        for (const next of [2, 3, 1, 2]) { Clock.advance(cycle); compare(page(), next); }
    }

    /** OU-FLEET-003: never advance during sign-in. */
    function test_pages_stay_during_a_sign_in() {
        answer = roster({ signInActive: true });
        cycling();
        for (let turn = 0; turn < 20; turn++) { Clock.advance(cycle); compare(page(), 1, `after ${turn + 1} cycles`); }
        // A person can still turn the page, and it stays there.
        mouseClick(key("Next page"));
        suite.forceActiveFocus();
        compare(page(), 2);
        Clock.advance(5 * minute);
        compare(page(), 2);
        answer = roster();
        Clock.advance(minute + cycle);
        turnsAgain();
    }

    /** The next regular read is 15 minutes away, and a sign-in is over by then. So a page asks before it turns. */
    function test_sign_in_that_starts_between_two_reads() {
        answer = roster();
        cycling({ refreshSeconds: 900 });
        Clock.advance(cycle + second);
        compare(page(), 2);
        answer = roster({ signInActive: true });
        for (let turn = 0; turn < 8; turn++) { Clock.advance(cycle); compare(page(), 2, `${turn + 1} cycles after the sign-in started`); }
        answer = roster();
        Clock.advance(15 * minute + 2 * cycle);
        turnsAgain();
    }

    function test_other_pauses_stay_data() {
        return [
            { tag: "focus", pause: () => { key("Next page").forceActiveFocus(); tryVerify(() => key("Next page").activeFocus); } },
            { tag: "reduced motion", pause: () => { Kirigami.Units.longDuration = 0; } },
            { tag: "hidden", pause: () => { shown.open = false; }, end: () => { shown.open = true; } },
            { tag: "just used", pause: () => { mouseClick(key("Next page")); mouseClick(key("Previous page")); suite.forceActiveFocus(); }, turns: 3 },
        ];
    }
    function test_other_pauses_stay(row) {
        answer = roster();
        cycling();
        row.pause();
        // Eight turns of three pages do not end on the first page.
        for (let turn = 0; turn < (row.turns ?? 8); turn++) { Clock.advance(cycle); if (!row.end) compare(page(), 1); }
        if (row.end) row.end();
        compare(page(), 1);
    }

    /** The answer takes time. A person who comes, or a widget that hides, in that time stops the turn that waits for it. */
    function test_pause_during_the_question_data() { return test_other_pauses_stay_data(); }
    function test_pause_during_the_question(row) {
        answer = roster();
        cycling({ refreshSeconds: 900 });
        const before = Executables.runs.length;
        for (let waited = 0; Executables.runs.length === before; waited += 5) {
            verify(waited <= 2 * cycle, "a question comes before the page turns");
            compare(page(), 1, "no turn before the question");
            Clock.advance(5);
        }
        compare(page(), 1, "no turn before the answer");
        row.pause();
        Clock.advance(Executables.took);
        if (!row.end) compare(page(), 1, "the answer turns no page");
        for (let turn = 0; turn < (row.turns ?? 8); turn++) { Clock.advance(cycle); if (!row.end) compare(page(), 1); }
        if (row.end) row.end();
        compare(page(), 1);
    }

    /** A widget that does not cycle only reads at its own interval, and saved data only. */
    function test_no_extra_reads() {
        answer = roster();
        open({ pageSize: 1 });
        Clock.advance(5 * minute);
        compare(Executables.runs.length, 6);
        compare(page(), 1);
    }
}

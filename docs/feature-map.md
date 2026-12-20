# OpenUsage feature map

Status on 20 December 2026. [Implementation status](implementation-status.md) owns the current state. [SRS 3.5](SRS.md) owns the requirements.

## In short

OpenUsage is a free desktop app for developers who use several AI coding tools. Each tool shows only its own limits, reset times and logs. OpenUsage combines the supported sources in one view. It shows what is left on each account and when each limit resets. It helps you compare accounts and shows what you used by tool, model and day.

OpenUsage is observe-only. It never switches accounts, routes traffic, reads browser cookies or uses credentials that another tool saved. Token counts are exact, and a missing value never shows as zero. Pace and cost from price tables are estimates. Only a new reading confirms a reset. Your data stays in an encrypted store on your computer. The private website and the public Rank are optional.

Today on Linux: Codex quota, 18 enabled log sources with qualification still open, the desktop app, the tray, bar text and the CLI. Slices 2 to 9 add any number of accounts, more providers, pace, cost, projects, widgets, read-only MCP and a small background process. Slice 10 is design polish and launch.

## 1. The problem

A developer uses several AI coding tools. Each tool has its own limits, reset times and logs. Nothing shows them together.

```mermaid
flowchart TB
    subgraph Today["Without OpenUsage"]
        direction TB
        A1["Codex<br/>5-hour and weekly"] --> Q
        A2["Claude Code<br/>session and weekly"] --> Q
        A3["Antigravity,<br/>Gemini CLI, others"] --> Q
        A4["Token logs in<br/>18 folders"] --> Q
        Q{{"Open each tool.<br/>Guess what is left.<br/>No history, no total."}}
    end
    subgraph With["With OpenUsage"]
        direction TB
        O["One app reads<br/>all of them"] --> R1["What is left<br/>on each account"]
        O --> R2["When each<br/>limit resets"]
        O --> R3["Compare<br/>accounts"]
        O --> R4["What I used: model,<br/>project, cost"]
    end
    Today --> With
```

## 2. How it works

This is the target design. Section 3 shows what works today.

OpenUsage only reads. It never switches accounts, starts agents, routes traffic or keeps a window alive. Those actions can break provider terms and get an account banned. It never reads browser cookies or credentials that another tool saved.

```mermaid
flowchart TB
    subgraph Sources["Where the numbers come from"]
        direction TB
        S1["Sign-in in<br/>OpenUsage<br/>Codex, Copilot"]
        S2["Claude Code<br/>status line<br/>opt-in hook"]
        S3["Provider CLI<br/>Kiro, agy by hand"]
        S4["Your own key<br/>OpenRouter,<br/>z.ai, DeepSeek"]
        S5["Local logs<br/>18 tools"]
    end
    subgraph Core["Rust core"]
        direction TB
        C1["Scheduler<br/>1-60 min"]
        C2["Exact math<br/>missing is<br/>not zero"]
        C3["Reset rule<br/>time alone<br/>never confirms"]
        C4["Account binding<br/>email is not<br/>identity"]
    end
    DB[("Encrypted store<br/>SQLCipher, local only")]
    subgraph Local["On your computer"]
        direction TB
        U1[Desktop<br/>app]
        U2[Tray and<br/>panel]
        U3["Waybar, tmux,<br/>Plasma 6, GNOME,<br/>floating widget"]
        U4[CLI and<br/>JSON]
        U5[Read-only<br/>MCP]
    end
    subgraph Web["On the web, only if you choose"]
        direction TB
        U6["Private website<br/>end-to-end encrypted"]
        U7["Public Rank<br/>and Leagues"]
    end
    Sources --> Core --> DB --> Local --> Web
```

## 3. Feature map

Bright border: works on synthetic Linux data. Grey border: partly built. Dashed border: not built.

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 8, "rankSpacing": 50}}}%%
flowchart LR
    OU((OpenUsage))
    OU --> Q[Quota]
    OU --> T[Tokens and cost]
    OU --> AC[Accounts]
    OU --> SF[Surfaces]
    OU --> W[Website and sharing]
    OU --> BG[Background]

    Q --> Q1[Codex limits and history]:::done
    Q --> Q2[Reset confirmation]:::done
    Q --> Q3[Alerts and quiet hours]:::done
    Q --> Q4[Claude and Antigravity quota]:::part
    Q --> Q5[Pace and burn per window]:::part
    Q --> Q6[Key and device-flow providers]:::todo

    T --> T1[18 tools from local logs]:::done
    T --> T2[Daily, model and session views]:::done
    T --> T3[Heatmaps, Fingerprint, Records]:::done
    T --> T4[Cost by billing channel]:::part
    T --> T5[Cache hit rate]:::todo
    T --> T6[Speed and time to first token]:::todo
    T --> T7[Projects, by consent]:::todo
    T --> T8[Live agent activity]:::todo

    AC --> A1[Sign-in and sign-out]:::done
    AC --> A2[Compare, filter, used or left]:::done
    AC --> A3[Several providers at once]:::part
    AC --> A4[No fixed account limit]:::todo

    SF --> F1[Desktop: Overview, Accounts, Rank, Settings]:::done
    SF --> F2[Tray, panel, bar text]:::done
    SF --> F3[CLI status and reports]:::done
    SF --> F4[Plasma 6 and floating widgets, tmux]:::todo
    SF --> F5[Read-only MCP]:::todo
    SF --> F6[CSV and JSON export]:::part

    W --> W1[Private website, local]:::done
    W --> W2[Rank and Leagues]:::done
    W --> W3[Public profile controls]:::todo
    W --> W4[Stop all sharing]:::todo

    BG --> B1[Collection every 5 min]:::done
    BG --> B2[User interval 1-60 min]:::todo
    BG --> B3[Background under 30 MiB]:::todo
    BG --> B4[Sleep and wake]:::part

    classDef done fill:#1f1f1f,stroke:#e6e6e6,color:#e6e6e6
    classDef part fill:#3a3a3a,stroke:#9a9a9a,color:#e6e6e6
    classDef todo fill:#0b0b0b,stroke:#9a9a9a,color:#9a9a9a,stroke-dasharray: 5 5
```

## 4. Road to launch

Slices 2 to 9 finish all function and UX. Slice 10 is design polish and launch. Each slice part gets frozen tests first. The [task queue](task-queue.md#slices-for-srs-35) has the details.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 18}}}%%
flowchart TB
    S1[1 Reconciliation]:::done --> T0[T0 Test harness]:::next
    T0 --> S2[2 Accounts and collection]
    S2 --> S3[3 Provider adapters]
    S3 --> S4[4 Roster and pace]
    S4 --> S5[5 Usage, cost, projects]
    S5 --> S6[6 Widgets, MCP, export]
    S6 --> S7[7 Light background]
    S7 --> S8[8 Website and sharing]
    S8 --> S9[9 Release checks]
    S9 --> S10[10 Design and launch]
    classDef done fill:#1f1f1f,stroke:#e6e6e6,color:#e6e6e6
    classDef next fill:#3a3a3a,stroke:#e6e6e6,color:#ffffff
```

## 5. Why it helps

| Need | Without OpenUsage | With OpenUsage |
|---|---|---|
| Know what is left | Open each tool and each account | One view for all accounts and providers |
| Avoid a lockout mid-task | Find out when a limit stops you | Alerts, reset times and burn pace before it happens |
| Compare accounts | Guess | Remaining quota side by side |
| Know real usage | Scattered logs, no totals | Exact token totals by tool, model, day and project |
| Stay safe | Some trackers read cookies or rotate accounts | Observe only. No cookies, no borrowed credentials, no switching |
| Keep data private | Cloud dashboards | Local encrypted store. Website and Rank only by choice |
| Use it without a window | Not possible | Tray, bar, widgets, CLI and MCP |

Competitors cover parts of this. CodexBar covers providers, Tokscale and ccusage cover tokens, and Cockpit Tools covers accounts. OpenUsage puts quota, tokens, accounts, widgets and a private website in one small app. The [competitor review](requirements/monitoring-launch.md) lists 47 projects.

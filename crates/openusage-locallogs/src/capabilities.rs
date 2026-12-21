//! One canonical capability record and versioned adapter contract (OU-FLEET-005, OU-FLEET-006,
//! OU-SRC-001–010, SC-048, SC-049, SC-050, SC-051).
//!
//! Shared by `openusage capabilities --json`, the desktop app, and approved web views.
//! No file writes, no network, no secrets, no local paths.

use crate::tools;
use serde::Serialize;
use serde_json::json;
use std::collections::BTreeMap;

pub const CAPABILITIES_SCHEMA_VERSION: u32 = 1;
const SC048_EVIDENCE: &str =
    "docs/srs-clarifications.md#sc-048-observe-only-scope-provider-access-and-test-ownership";
const SC051_EVIDENCE: &str =
    "docs/srs-clarifications.md#sc-051-slice-3b-provider-evidence-qwen-route-and-copilot-client";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityRecord {
    pub schema_version: u32,
    pub providers: Vec<ProviderRecord>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRecord {
    pub id: String,
    pub name: String,
    pub quota_route: &'static str,
    pub log_sources: Vec<String>,
    pub adapters: Vec<AdapterManifest>,
    pub capabilities: CapabilityMap,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityMap {
    pub quota: CapabilityEntry,
    pub balance: CapabilityEntry,
    pub activity: CapabilityEntry,
    pub cost: CapabilityEntry,
    pub history: CapabilityEntry,
    pub sign_in: CapabilityEntry,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum CapabilityEntry {
    Available {
        adapter: String,
        level: &'static str,
        interface: &'static str,
        #[serde(rename = "accountScope")]
        account_scope: &'static str,
        authentication: &'static str,
        terms: &'static str,
        version: &'static str,
        platforms: Vec<&'static str>,
        fields: Vec<&'static str>,
        acceptance: &'static str,
        mark: Option<&'static str>,
    },
    NotAvailable {
        reason: &'static str,
        detail: &'static str,
        evidence: &'static str,
    },
    Unsupported {
        reason: &'static str,
        detail: &'static str,
        evidence: &'static str,
    },
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TermsReview {
    pub date: &'static str,
    pub url: &'static str,
    pub result: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterManifest {
    pub id: String,
    pub contract_version: u32,
    pub provider: String,
    pub tool: String,
    pub level: &'static str,
    pub metrics: Vec<&'static str>,
    pub sign_in: &'static str,
    pub hosts: Vec<&'static str>,
    pub folders: Vec<String>,
    pub commands: Vec<&'static str>,
    pub fingerprints: Vec<String>,
    pub tolerances: serde_json::Value,
    pub schedule: &'static str,
    pub interval_floor_minutes: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terms_review: Option<TermsReview>,
    pub default_enabled: bool,
}

fn unavailable(
    reason: &'static str,
    detail: &'static str,
    evidence: &'static str,
) -> CapabilityEntry {
    CapabilityEntry::NotAvailable {
        reason,
        detail,
        evidence,
    }
}

fn no_quota(reason: &'static str, detail: &'static str, evidence: &'static str) -> CapabilityEntry {
    unavailable(reason, detail, evidence)
}

fn no_balance(detail: &'static str, evidence: &'static str) -> CapabilityEntry {
    unavailable("provider_does_not_supply", detail, evidence)
}

fn no_activity(evidence: &'static str) -> CapabilityEntry {
    unavailable(
        "no_documented_interface",
        "No bundled local log source or documented activity interface exists.",
        evidence,
    )
}

fn no_cost(evidence: &'static str) -> CapabilityEntry {
    unavailable(
        "no_documented_interface",
        "No bundled local log source supplies token usage for cost estimates.",
        evidence,
    )
}

fn no_history(evidence: &'static str) -> CapabilityEntry {
    unavailable(
        "provider_does_not_supply",
        "No local history or documented quota history endpoint is configured.",
        evidence,
    )
}

fn no_sign_in(
    reason: &'static str,
    detail: &'static str,
    evidence: &'static str,
) -> CapabilityEntry {
    unavailable(reason, detail, evidence)
}

fn local_log_adapter(provider_id: &str, tool_id: &str) -> AdapterManifest {
    let tool = tools::tool(tool_id).expect("bundled catalog tool exists");
    let folders: Vec<String> = tool.roots.iter().map(|root| root.path.clone()).collect();
    AdapterManifest {
        id: format!("{tool_id}-local-log"),
        contract_version: 1,
        provider: provider_id.to_owned(),
        tool: format!("{} local logs", tool.name),
        level: "local_log",
        metrics: vec!["activity", "cost", "history"],
        sign_in: "none",
        hosts: vec![],
        folders,
        commands: vec!["openusage-ccusage"],
        fingerprints: vec![format!("ccusage/{tool_id}/v1")],
        tolerances: json!({}),
        schedule: "local_scan",
        interval_floor_minutes: None,
        document: None,
        terms_review: None,
        default_enabled: tool.enabled,
    }
}

fn local_cap(
    adapter_id: &str,
    interface: &'static str,
    terms: &'static str,
    fields: Vec<&'static str>,
) -> CapabilityEntry {
    CapabilityEntry::Available {
        adapter: adapter_id.to_owned(),
        level: "local_log",
        interface,
        account_scope: "local_tool_logs",
        authentication: "none",
        terms,
        version: "ccusage-v1",
        platforms: vec!["linux"],
        fields,
        acceptance: "fixture",
        mark: Some("Unverified"),
    }
}

fn apply_local_log_caps(
    caps: &mut CapabilityMap,
    adapter_id: &str,
    terms: &'static str,
    fill_history: bool,
) {
    caps.activity = local_cap(
        adapter_id,
        "ccusage daily --json",
        terms,
        vec!["date", "inputTokens", "outputTokens", "cacheReadTokens"],
    );
    caps.cost = local_cap(
        adapter_id,
        "ccusage daily --json (estimated API prices)",
        terms,
        vec!["costUSD", "modelBreakdowns"],
    );
    if fill_history {
        caps.history = local_cap(
            adapter_id,
            "local SQLCipher daily history",
            terms,
            vec!["date", "tokens", "costUSD"],
        );
    }
}

fn local_only_provider(
    provider_id: &str,
    tool_id: &str,
    name: &str,
    terms: &'static str,
) -> ProviderRecord {
    let adapter = local_log_adapter(provider_id, tool_id);
    let adapter_id = adapter.id.clone();
    let mut caps = CapabilityMap {
        quota: no_quota(
            "no_documented_interface",
            "No permitted quota interface is configured for this local log source.",
            SC048_EVIDENCE,
        ),
        balance: no_balance(
            "This local log source does not report a monetary balance.",
            SC048_EVIDENCE,
        ),
        activity: no_activity(SC048_EVIDENCE),
        cost: no_cost(SC048_EVIDENCE),
        history: no_history(SC048_EVIDENCE),
        sign_in: no_sign_in(
            "provider_does_not_supply",
            "Local log scanning requires no provider sign-in or credential.",
            SC048_EVIDENCE,
        ),
    };
    apply_local_log_caps(&mut caps, &adapter_id, terms, true);
    ProviderRecord {
        id: provider_id.to_owned(),
        name: name.to_owned(),
        quota_route: "none",
        log_sources: vec![tool_id.to_owned()],
        adapters: vec![adapter],
        capabilities: caps,
    }
}

#[allow(clippy::too_many_arguments)]
fn official_adapter(
    id: &str,
    provider: &str,
    tool: &str,
    metrics: Vec<&'static str>,
    sign_in: &'static str,
    hosts: Vec<&'static str>,
    folders: Vec<String>,
    commands: Vec<&'static str>,
    fingerprint: &str,
    schedule: &'static str,
    floor: Option<u16>,
    document: &'static str,
) -> AdapterManifest {
    AdapterManifest {
        id: id.to_owned(),
        contract_version: 1,
        provider: provider.to_owned(),
        tool: tool.to_owned(),
        level: "official",
        metrics,
        sign_in,
        hosts,
        folders,
        commands,
        fingerprints: vec![fingerprint.to_owned()],
        tolerances: json!({ "ignoreUnknownFields": true }),
        schedule,
        interval_floor_minutes: floor,
        document: Some(document),
        terms_review: None,
        default_enabled: true,
    }
}

#[allow(clippy::too_many_arguments)]
fn unofficial_adapter(
    id: &str,
    provider: &str,
    tool: &str,
    metrics: Vec<&'static str>,
    sign_in: &'static str,
    hosts: Vec<&'static str>,
    folders: Vec<String>,
    commands: Vec<&'static str>,
    fingerprint: &str,
    schedule: &'static str,
    floor: Option<u16>,
    review_url: &'static str,
) -> AdapterManifest {
    AdapterManifest {
        id: id.to_owned(),
        contract_version: 1,
        provider: provider.to_owned(),
        tool: tool.to_owned(),
        level: "unofficial",
        metrics,
        sign_in,
        hosts,
        folders,
        commands,
        fingerprints: vec![fingerprint.to_owned()],
        tolerances: json!({ "ignoreUnknownFields": true }),
        schedule,
        interval_floor_minutes: floor,
        document: None,
        terms_review: Some(TermsReview {
            date: "2026-12-21",
            url: review_url,
            result: "permitted",
        }),
        default_enabled: false,
    }
}

#[allow(clippy::too_many_arguments)]
fn avail(
    adapter: &str,
    level: &'static str,
    interface: &'static str,
    account_scope: &'static str,
    authentication: &'static str,
    terms: &'static str,
    version: &'static str,
    fields: Vec<&'static str>,
    acceptance: &'static str,
    mark: Option<&'static str>,
) -> CapabilityEntry {
    CapabilityEntry::Available {
        adapter: adapter.to_owned(),
        level,
        interface,
        account_scope,
        authentication,
        terms,
        version,
        platforms: vec!["linux"],
        fields,
        acceptance,
        mark,
    }
}

fn empty_caps(quota: CapabilityEntry) -> CapabilityMap {
    CapabilityMap {
        quota,
        balance: no_balance(
            "This provider does not report a supported balance endpoint.",
            SC048_EVIDENCE,
        ),
        activity: no_activity(SC048_EVIDENCE),
        cost: no_cost(SC048_EVIDENCE),
        history: no_history(SC048_EVIDENCE),
        sign_in: no_sign_in(
            "provider_does_not_supply",
            "No in-app sign-in route is enabled for this provider.",
            SC048_EVIDENCE,
        ),
    }
}

/// Returns the canonical capability record for every named provider and bundled log source.
pub fn capability_record() -> CapabilityRecord {
    let mut providers = Vec::new();

    // 1. Codex (official sign_in + local_log)
    {
        let log = local_log_adapter("codex", "codex");
        let log_id = log.id.clone();
        let app = official_adapter(
            "codex-app-server",
            "codex",
            "Codex app-server",
            vec!["quota", "history", "signIn"],
            "sign_in",
            vec![],
            vec![".codex".into()],
            vec!["codex"],
            "codex/account/rateLimits/read/v1",
            "interval",
            Some(5),
            "https://developers.openai.com/codex/",
        );
        let mut caps = empty_caps(avail(
            "codex-app-server",
            "official",
            "codex app-server account/rateLimits/read",
            "account_quota_with_unknown_application_scope",
            "sign_in",
            "https://openai.com/policies/terms-of-use/",
            "0.163.0",
            vec!["usedPercent", "windowDurationMins", "resetsAt"],
            "real_account",
            None,
        ));
        caps.history = avail(
            "codex-app-server",
            "official",
            "local SQLCipher quota history",
            "profile",
            "sign_in",
            "https://openai.com/policies/terms-of-use/",
            "0.163.0",
            vec!["observedAtUtc", "usedPercent", "windowDurationMins"],
            "real_account",
            None,
        );
        caps.sign_in = avail(
            "codex-app-server",
            "official",
            "Codex device code and browser OAuth",
            "profile_isolated_home",
            "sign_in",
            "https://openai.com/policies/terms-of-use/",
            "0.163.0",
            vec!["connectionState"],
            "real_account",
            None,
        );
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://openai.com/policies/terms-of-use/",
            false,
        );
        providers.push(ProviderRecord {
            id: "codex".into(),
            name: "Codex".into(),
            quota_route: "sign_in",
            log_sources: vec!["codex".into()],
            adapters: vec![app, log],
            capabilities: caps,
        });
    }

    // 2. Claude Code (official passive status_line + local_log)
    {
        let log = local_log_adapter("claude-code", "claude");
        let log_id = log.id.clone();
        let hook = official_adapter(
            "claude-status-line",
            "claude-code",
            "Claude Code status line",
            vec!["quota"],
            "status_line",
            vec![],
            vec![".claude".into()],
            vec!["claude"],
            "claude/statusLine/rate_limits/v1",
            "passive",
            None,
            "https://docs.anthropic.com/en/docs/claude-code/statusline",
        );
        let mut caps = empty_caps(avail(
            "claude-status-line",
            "official",
            "Claude Code statusLine rate_limits capture",
            "identity_unverified_local_folder",
            "status_line",
            "https://www.anthropic.com/legal/consumer-terms",
            "statusLine",
            vec!["used_percentage", "resets_at"],
            "real_account",
            None,
        ));
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://www.anthropic.com/legal/consumer-terms",
            true,
        );
        providers.push(ProviderRecord {
            id: "claude-code".into(),
            name: "Claude Code".into(),
            quota_route: "status_line",
            log_sources: vec!["claude".into()],
            adapters: vec![hook, log],
            capabilities: caps,
        });
    }

    // 3. Gemini CLI (no permitted quota route: borrowed credentials; local_log available)
    {
        let log = local_log_adapter("gemini-cli", "gemini");
        let log_id = log.id.clone();
        let mut caps = empty_caps(no_quota(
            "borrowed_credentials",
            "Gemini CLI quota requires borrowing saved CLI credentials, which is prohibited.",
            SC048_EVIDENCE,
        ));
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://policies.google.com/terms",
            true,
        );
        providers.push(ProviderRecord {
            id: "gemini-cli".into(),
            name: "Gemini CLI".into(),
            quota_route: "none",
            log_sources: vec!["gemini".into()],
            adapters: vec![log],
            capabilities: caps,
        });
    }

    // 4. Antigravity (unofficial manual provider_cli per SC-049 + local_log)
    {
        let log = local_log_adapter("antigravity", "antigravity");
        let log_id = log.id.clone();
        let cli = unofficial_adapter(
            "antigravity-cli",
            "antigravity",
            "Antigravity CLI",
            vec!["quota"],
            "provider_cli",
            vec![],
            vec![".gemini/antigravity".into()],
            vec!["agy"],
            "agy/usage/json/v1",
            "manual",
            Some(5),
            "https://policies.google.com/terms",
        );
        let mut caps = empty_caps(avail(
            "antigravity-cli",
            "unofficial",
            "agy -p /usage --output-format json",
            "profile_isolated_home",
            "provider_cli",
            "https://policies.google.com/terms",
            "agy-cli",
            vec!["remaining_fraction", "window", "reset_time"],
            "fixture",
            Some("Unverified"),
        ));
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://policies.google.com/terms",
            true,
        );
        providers.push(ProviderRecord {
            id: "antigravity".into(),
            name: "Antigravity".into(),
            quota_route: "provider_cli",
            log_sources: vec!["antigravity".into()],
            adapters: vec![cli, log],
            capabilities: caps,
        });
    }

    // 5. Cursor (none permitted)
    providers.push(ProviderRecord {
        id: "cursor".into(),
        name: "Cursor".into(),
        quota_route: "none",
        log_sources: vec![],
        adapters: vec![],
        capabilities: empty_caps(no_quota(
            "cookie_only",
            "Cursor quota endpoints require browser cookies or private sessions.",
            SC048_EVIDENCE,
        )),
    });

    // 6. GitHub Copilot (unofficial device flow sign_in + local_log)
    {
        let log = local_log_adapter("github-copilot", "copilot");
        let log_id = log.id.clone();
        let device = unofficial_adapter(
            "github-copilot-device",
            "github-copilot",
            "GitHub Copilot",
            vec!["quota", "signIn"],
            "sign_in",
            vec!["api.github.com", "github.com"],
            vec![],
            vec![],
            "github-copilot/user/v1",
            "interval",
            Some(5),
            "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
        );
        let mut caps = empty_caps(avail(
            "github-copilot-device",
            "unofficial",
            "GET api.github.com/copilot_internal/user",
            "account_numeric_id",
            "sign_in",
            "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
            "copilot-api",
            vec!["quota_snapshots", "quota_reset_date", "percent_remaining"],
            "fixture",
            Some("Unverified"),
        ));
        caps.sign_in = avail(
            "github-copilot-device",
            "unofficial",
            "GitHub OAuth device flow",
            "profile",
            "sign_in",
            "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
            "copilot-api",
            vec!["user_code", "verification_uri"],
            "fixture",
            Some("Unverified"),
        );
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
            true,
        );
        providers.push(ProviderRecord {
            id: "github-copilot".into(),
            name: "GitHub Copilot".into(),
            quota_route: "sign_in",
            log_sources: vec!["copilot".into()],
            adapters: vec![device, log],
            capabilities: caps,
        });
    }

    // 7. OpenCode (none permitted; local_log available)
    providers.push(local_only_provider(
        "opencode",
        "opencode",
        "OpenCode",
        "https://opencode.ai/docs/",
    ));

    // 8. Grok (none permitted; local_log available)
    providers.push(local_only_provider(
        "grok",
        "grok",
        "Grok",
        "https://x.ai/legal/terms-of-service",
    ));

    // 9. Kimi (official user_key balance on api.moonshot.ai + local_log)
    {
        let log = local_log_adapter("kimi", "kimi");
        let log_id = log.id.clone();
        let api = official_adapter(
            "kimi-balance",
            "kimi",
            "Kimi",
            vec!["balance"],
            "user_key",
            vec!["api.moonshot.ai"],
            vec![],
            vec![],
            "moonshot/balance/v1",
            "interval",
            Some(5),
            "https://platform.kimi.ai/docs/api/balance",
        );
        let mut caps = empty_caps(no_quota(
            "provider_does_not_supply",
            "The Moonshot API key endpoint reports account balance instead of quota windows.",
            SC051_EVIDENCE,
        ));
        caps.balance = avail(
            "kimi-balance",
            "official",
            "Moonshot API account balance endpoint",
            "api_key",
            "user_key",
            "https://platform.kimi.ai/docs/api/balance",
            "kimi-api",
            vec!["available_balance", "voucher_balance", "cash_balance"],
            "fixture",
            None,
        );
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://platform.kimi.ai/docs/api/balance",
            true,
        );
        providers.push(ProviderRecord {
            id: "kimi".into(),
            name: "Kimi".into(),
            quota_route: "user_key",
            log_sources: vec!["kimi".into()],
            adapters: vec![api, log],
            capabilities: caps,
        });
    }

    // 10. GLM (unofficial user_key quota on api.z.ai)
    {
        let api = unofficial_adapter(
            "glm-quota",
            "glm",
            "GLM",
            vec!["quota"],
            "user_key",
            vec!["api.z.ai"],
            vec![],
            vec![],
            "zai/quota-limit/v1",
            "interval",
            Some(5),
            "https://docs.z.ai/legal-agreement/terms-of-service",
        );
        let caps = empty_caps(avail(
            "glm-quota",
            "unofficial",
            "GET api.z.ai/api/monitor/usage/quota/limit",
            "api_key",
            "user_key",
            "https://docs.z.ai/legal-agreement/terms-of-service",
            "glm-api",
            vec!["type", "unit", "number", "percentage", "nextResetTime"],
            "fixture",
            Some("Unverified"),
        ));
        providers.push(ProviderRecord {
            id: "glm".into(),
            name: "GLM".into(),
            quota_route: "user_key",
            log_sources: vec![],
            adapters: vec![api],
            capabilities: caps,
        });
    }

    // 11. MiniMax (unofficial user_key quota + balance on api.minimax.io)
    {
        let api = unofficial_adapter(
            "minimax-token-plan",
            "minimax",
            "MiniMax",
            vec!["quota", "balance"],
            "user_key",
            vec!["api.minimax.io"],
            vec![],
            vec![],
            "minimax/token-plan-remains/v1",
            "interval",
            Some(5),
            "https://www.minimax.io/terms-of-service",
        );
        let mut caps = empty_caps(avail(
            "minimax-token-plan",
            "unofficial",
            "GET api.minimax.io/v1/token_plan/remains",
            "api_key",
            "user_key",
            "https://www.minimax.io/terms-of-service",
            "minimax-api",
            vec![
                "current_interval_remaining_percent",
                "current_weekly_remaining_percent",
                "end_time",
                "weekly_end_time",
            ],
            "fixture",
            Some("Unverified"),
        ));
        caps.balance = avail(
            "minimax-token-plan",
            "unofficial",
            "GET api.minimax.io/v1/token_plan/remains",
            "api_key",
            "user_key",
            "https://www.minimax.io/terms-of-service",
            "minimax-api",
            vec!["points_balance"],
            "fixture",
            Some("Unverified"),
        );
        providers.push(ProviderRecord {
            id: "minimax".into(),
            name: "MiniMax".into(),
            quota_route: "user_key",
            log_sources: vec![],
            adapters: vec![api],
            capabilities: caps,
        });
    }

    // 12. Qwen (SC-051: quota not_available, local_log retained)
    {
        let log = local_log_adapter("qwen", "qwen");
        let log_id = log.id.clone();
        let mut caps = empty_caps(no_quota(
            "no_documented_interface",
            "No public interface reads the Alibaba Coding Plan quota with a user key.",
            SC051_EVIDENCE,
        ));
        apply_local_log_caps(
            &mut caps,
            &log_id,
            "https://www.alibabacloud.com/help/en/legal/",
            true,
        );
        providers.push(ProviderRecord {
            id: "qwen".into(),
            name: "Qwen".into(),
            quota_route: "none",
            log_sources: vec!["qwen".into()],
            adapters: vec![log],
            capabilities: caps,
        });
    }

    // 13. Mistral (none permitted)
    providers.push(ProviderRecord {
        id: "mistral".into(),
        name: "Mistral".into(),
        quota_route: "none",
        log_sources: vec![],
        adapters: vec![],
        capabilities: empty_caps(no_quota(
            "no_documented_interface",
            "No permitted quota interface is configured for Mistral.",
            SC048_EVIDENCE,
        )),
    });

    // 14. OpenRouter (official user_key balance on openrouter.ai)
    {
        let api = official_adapter(
            "openrouter-credits",
            "openrouter",
            "OpenRouter",
            vec!["balance"],
            "user_key",
            vec!["openrouter.ai"],
            vec![],
            vec![],
            "openrouter/credits/v1",
            "interval",
            Some(5),
            "https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits",
        );
        let mut caps = empty_caps(no_quota(
            "provider_does_not_supply",
            "OpenRouter reports credit balances instead of fixed quota windows.",
            "https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits",
        ));
        caps.balance = avail(
            "openrouter-credits",
            "official",
            "GET openrouter.ai/api/v1/credits",
            "api_key",
            "user_key",
            "https://openrouter.ai/terms",
            "openrouter-api",
            vec!["total_credits", "total_usage"],
            "fixture",
            None,
        );
        providers.push(ProviderRecord {
            id: "openrouter".into(),
            name: "OpenRouter".into(),
            quota_route: "user_key",
            log_sources: vec![],
            adapters: vec![api],
            capabilities: caps,
        });
    }

    // 15. DeepSeek (official user_key balance on api.deepseek.com)
    {
        let api = official_adapter(
            "deepseek-balance",
            "deepseek",
            "DeepSeek",
            vec!["balance"],
            "user_key",
            vec!["api.deepseek.com"],
            vec![],
            vec![],
            "deepseek/user-balance/v1",
            "interval",
            Some(5),
            "https://api-docs.deepseek.com/api/get-user-balance/",
        );
        let mut caps = empty_caps(no_quota(
            "provider_does_not_supply",
            "DeepSeek reports account balances instead of fixed quota windows.",
            "https://api-docs.deepseek.com/api/get-user-balance/",
        ));
        caps.balance = avail(
            "deepseek-balance",
            "official",
            "GET api.deepseek.com/user/balance",
            "api_key",
            "user_key",
            "https://api-docs.deepseek.com/api/get-user-balance/",
            "deepseek-api",
            vec![
                "currency",
                "total_balance",
                "granted_balance",
                "topped_up_balance",
            ],
            "fixture",
            None,
        );
        providers.push(ProviderRecord {
            id: "deepseek".into(),
            name: "DeepSeek".into(),
            quota_route: "user_key",
            log_sources: vec![],
            adapters: vec![api],
            capabilities: caps,
        });
    }

    // 16. Muse (none permitted)
    providers.push(ProviderRecord {
        id: "muse".into(),
        name: "Muse".into(),
        quota_route: "none",
        log_sources: vec![],
        adapters: vec![],
        capabilities: empty_caps(no_quota(
            "no_documented_interface",
            "No permitted quota interface has completed source review for Muse.",
            SC048_EVIDENCE,
        )),
    });

    // 17. Droid (none permitted: cookie_only; local_log available)
    {
        let log = local_log_adapter("droid", "droid");
        let log_id = log.id.clone();
        let mut caps = empty_caps(no_quota(
            "cookie_only",
            "Droid quota endpoints require browser cookies, which are prohibited.",
            SC048_EVIDENCE,
        ));
        apply_local_log_caps(&mut caps, &log_id, "https://factory.ai/terms", true);
        providers.push(ProviderRecord {
            id: "droid".into(),
            name: "Droid".into(),
            quota_route: "none",
            log_sources: vec!["droid".into()],
            adapters: vec![log],
            capabilities: caps,
        });
    }

    // 18. Windsurf (none permitted)
    providers.push(ProviderRecord {
        id: "windsurf".into(),
        name: "Windsurf".into(),
        quota_route: "none",
        log_sources: vec![],
        adapters: vec![],
        capabilities: empty_caps(no_quota(
            "no_documented_interface",
            "No permitted quota interface has completed source review for Windsurf.",
            SC048_EVIDENCE,
        )),
    });

    // 19. Kiro (unofficial provider_cli on interval)
    {
        let cli = unofficial_adapter(
            "kiro-cli",
            "kiro",
            "Kiro CLI",
            vec!["quota"],
            "provider_cli",
            vec![],
            vec![],
            vec!["kiro-cli"],
            "kiro-cli/usage-v2/text/v1",
            "interval",
            Some(5),
            "https://aws.amazon.com/service-terms/",
        );
        let caps = empty_caps(avail(
            "kiro-cli",
            "unofficial",
            "kiro-cli chat --no-interactive /usage --v2",
            "profile_isolated_home",
            "provider_cli",
            "https://aws.amazon.com/service-terms/",
            "kiro-cli",
            vec!["used_percent", "reset_date"],
            "fixture",
            Some("Unverified"),
        ));
        providers.push(ProviderRecord {
            id: "kiro".into(),
            name: "Kiro".into(),
            quota_route: "provider_cli",
            log_sources: vec![],
            adapters: vec![cli],
            capabilities: caps,
        });
    }

    // 20. Cline (unofficial user_key quota on api.cline.bot)
    {
        let api = unofficial_adapter(
            "cline-pass",
            "cline",
            "Cline",
            vec!["quota"],
            "user_key",
            vec!["api.cline.bot"],
            vec![],
            vec![],
            "cline/usage-limits/v1",
            "interval",
            Some(5),
            "https://cline.bot/tos",
        );
        let caps = empty_caps(avail(
            "cline-pass",
            "unofficial",
            "Cline plan usage-limits API endpoint",
            "api_key",
            "user_key",
            "https://cline.bot/tos",
            "cline-api",
            vec!["type", "percentUsed", "resetsAt"],
            "fixture",
            Some("Unverified"),
        ));
        providers.push(ProviderRecord {
            id: "cline".into(),
            name: "Cline".into(),
            quota_route: "user_key",
            log_sources: vec![],
            adapters: vec![api],
            capabilities: caps,
        });
    }

    // Remaining bundled local log sources from tools.json (one provider row per source).
    for (tool_id, name, terms) in [
        ("amp", "Amp", "https://ampcode.com/terms"),
        ("codebuff", "Codebuff", "https://codebuff.com/terms"),
        (
            "hermes",
            "Hermes",
            "https://github.com/NousResearch/hermes-agent",
        ),
        ("pi", "Pi", "https://github.com/badlogic/pi-mono"),
        ("goose", "Goose", "https://block.github.io/goose/"),
        ("kilo", "Kilo", "https://kilocode.ai/terms"),
        (
            "openclaw",
            "OpenClaw",
            "https://github.com/openclaw/openclaw",
        ),
        (
            "zcode",
            "ZCode",
            "https://docs.z.ai/legal-agreement/terms-of-service",
        ),
    ] {
        providers.push(local_only_provider(tool_id, tool_id, name, terms));
    }

    CapabilityRecord {
        schema_version: CAPABILITIES_SCHEMA_VERSION,
        providers,
    }
}

/// Maps each non-local-log adapter ID to its default enabled flag.
pub fn adapter_defaults() -> BTreeMap<String, bool> {
    let mut map = BTreeMap::new();
    for provider in capability_record().providers {
        for adapter in provider.adapters {
            if adapter.level != "local_log" {
                map.insert(adapter.id, adapter.default_enabled);
            }
        }
    }
    map
}

/// Returns the non-local-log adapter manifest for a provider ID, if one exists.
pub fn provider_adapter(provider_id: &str) -> Option<AdapterManifest> {
    let normalized = match provider_id {
        "claude" => "claude-code",
        "gemini" => "gemini-cli",
        other => other,
    };
    capability_record()
        .providers
        .into_iter()
        .find(|p| p.id == normalized)
        .and_then(|p| p.adapters.into_iter().find(|a| a.level != "local_log"))
}

/// Returns the non-local-log adapter manifest by adapter ID.
pub fn adapter_by_id(adapter_id: &str) -> Option<AdapterManifest> {
    capability_record()
        .providers
        .into_iter()
        .flat_map(|p| p.adapters)
        .find(|a| a.id == adapter_id && a.level != "local_log")
}

//! Native-only adapter boundary. Time advances on demand. Admission, eligibility,
//! archives and quota commits go through the workspace.
use super::*;
use openusage_storage::{ProfileProvider, QuotaLimit, QuotaWindow};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::VecDeque, time::SystemTime};

fn default_window_mins() -> u64 {
    300
}

fn storage_provider(name: &str) -> ProfileProvider {
    match name {
        "claude" => ProfileProvider::Claude,
        _ => ProfileProvider::Codex,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    id: String,
    label: String,
    provider: String,
    plan: String,
    duration_ms: u64,
    used_percent: u8,
    #[serde(default = "default_window_mins")]
    window_mins: u64,
    #[serde(default)]
    reset_at_ms: Option<u64>,
    #[serde(default)]
    renews: bool,
    #[serde(default)]
    archived: bool,
    #[serde(default)]
    blocked: bool,
    #[serde(default)]
    floor_ms: u64,
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    verified_account_id: Option<String>,
    #[serde(default)]
    activity_tokens: Option<String>,
    #[serde(default)]
    outcomes: VecDeque<Outcome>,
    #[serde(skip)]
    finish: Option<Instant>,
    #[serde(skip)]
    slot: Option<provider::AdapterSlot>,
    #[serde(skip)]
    failures: u8,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Outcome {
    Status(String),
    Retry {
        #[serde(rename = "retryAtMs")]
        retry_at_ms: u64,
    },
    UsedPercent {
        #[serde(rename = "usedPercent")]
        used_percent: u8,
    },
}

pub(super) struct Simulation {
    origin: Instant,
    wall: SystemTime,
    elapsed: Duration,
    seed: u64,
    random: u64,
    adapters: BTreeMap<String, Account>,
    events: Vec<Value>,
}

impl Simulation {
    #[cfg(not(unix))]
    pub(super) fn from_environment() -> Option<Self> {
        None
    }

    #[cfg(unix)]
    pub(super) fn from_environment() -> Option<Self> {
        use std::os::unix::fs::MetadataExt;
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT")?)
            .canonicalize()
            .ok()?;
        let home = PathBuf::from(std::env::var_os("HOME")?)
            .canonicalize()
            .ok()?;
        let data = PathBuf::from(std::env::var_os("XDG_DATA_HOME")?)
            .canonicalize()
            .ok()?;
        let metadata = home.metadata().ok()?;
        if home.parent()? != root
            || data != home.join("data")
            || metadata.mode() & 0o077 != 0
            || metadata.uid() != unsafe { libc::geteuid() }
        {
            return None;
        }
        let wall = std::env::var("OPENUSAGE_NATIVE_CLOCK")
            .ok()?
            .parse::<jiff::Timestamp>()
            .ok()?;
        let seed = std::env::var("OPENUSAGE_NATIVE_SEED").ok()?.parse().ok()?;
        Some(Self {
            origin: Instant::now(),
            wall: wall.into(),
            elapsed: Duration::ZERO,
            seed,
            random: seed,
            adapters: BTreeMap::new(),
            events: Vec::new(),
        })
    }
    pub(super) fn archive(&mut self, id: &str) {
        if let Some(account) = self.adapters.get_mut(id) {
            account.finish = None;
            account.slot = None;
        }
    }
    pub(super) fn eligible(&self, id: &str) -> bool {
        self.adapters
            .get(id)
            .is_some_and(|account| !account.blocked)
    }
    pub(super) fn now(&self) -> Instant {
        self.origin + self.elapsed
    }
    pub(super) fn wall_time(&self) -> SystemTime {
        self.wall + self.elapsed
    }
    fn deadline(&self, ms: u64) -> Result<Instant, CommandError> {
        self.origin
            .checked_add(Duration::from_millis(ms))
            .ok_or(CommandError::InvalidArguments)
    }
}

fn parse_money_opt(value: &Value) -> Result<Option<openusage_storage::MoneyAmount>, CommandError> {
    if value.is_null() {
        return Ok(None);
    }
    let money: openusage_storage::MoneyAmount =
        serde_json::from_value(value.clone()).map_err(|_| CommandError::InvalidArguments)?;
    Ok(Some(money))
}

fn parse_opt_decimal(value: &Value) -> Result<Option<u128>, CommandError> {
    if value.is_null() {
        return Ok(None);
    }
    let text = value.as_str().ok_or(CommandError::InvalidArguments)?;
    text.parse::<u128>()
        .map(Some)
        .map_err(|_| CommandError::InvalidArguments)
}

fn parse_usage_evidence(
    input: &Value,
) -> Result<openusage_storage::UsageEvidenceBatch, CommandError> {
    let items = input["observations"]
        .as_array()
        .ok_or(CommandError::InvalidArguments)?;
    let mut observations = Vec::with_capacity(items.len());
    for item in items {
        let total = parse_opt_decimal(&item["total"])?.ok_or(CommandError::InvalidArguments)?;
        let channel = if item["channel"].is_null() {
            None
        } else {
            Some(
                item["channel"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
            )
        };
        let read_scope = if item["readScope"].is_null() {
            None
        } else {
            Some(
                item["readScope"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
            )
        };
        observations.push(openusage_storage::RawUsageObservation {
            tool: item["tool"]
                .as_str()
                .ok_or(CommandError::InvalidArguments)?
                .to_string(),
            model: item["model"]
                .as_str()
                .ok_or(CommandError::InvalidArguments)?
                .to_string(),
            local_date: item["date"]
                .as_str()
                .ok_or(CommandError::InvalidArguments)?
                .to_string(),
            channel,
            scope: item["scope"]
                .as_str()
                .ok_or(CommandError::InvalidArguments)?
                .to_string(),
            read_scope,
            input: parse_opt_decimal(&item["input"])?,
            reads: parse_opt_decimal(&item["reads"])?,
            writes: parse_opt_decimal(&item["writes"])?,
            output: parse_opt_decimal(&item["output"])?,
            reasoning: parse_opt_decimal(&item["reasoning"])?,
            total_tokens: total,
            input_includes_reads: item["inputIncludesReads"].as_bool(),
            input_includes_writes: item["inputIncludesWrites"].as_bool(),
            output_includes_reasoning: item["outputIncludesReasoning"].as_bool(),
            scanner_estimate: parse_money_opt(&item["scannerEstimate"])?,
            anomaly: None,
        });
    }
    let mut prices = Vec::new();
    if let Some(price_items) = input["prices"].as_array() {
        for p in price_items {
            let micros_per_million = p["micros"]
                .as_str()
                .ok_or(CommandError::InvalidArguments)?
                .parse::<u128>()
                .map_err(|_| CommandError::InvalidArguments)?;
            prices.push(openusage_storage::UsagePriceEntry {
                model: p["model"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
                date: p["date"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
                component: p["component"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
                currency: p["currency"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?
                    .to_string(),
                micros_per_million,
            });
        }
    }
    Ok(openusage_storage::UsageEvidenceBatch {
        observations,
        prices,
        subscription_price: parse_money_opt(&input["subscriptionPrice"])?,
        reported_balance: parse_money_opt(&input["reportedBalance"])?,
        metered_usage: parse_money_opt(&input["meteredUsage"])?,
    })
}

fn number(input: &Value, key: &str) -> Result<u64, CommandError> {
    input[key].as_u64().ok_or(CommandError::InvalidArguments)
}

impl Workspace {
    fn clock(&self) -> &Simulation {
        self.monitoring
            .simulation
            .as_ref()
            .expect("guarded native clock")
    }
    fn clock_mut(&mut self) -> &mut Simulation {
        self.monitoring
            .simulation
            .as_mut()
            .expect("guarded native clock")
    }

    pub(super) fn synthetic_account(&self, id: &str) -> bool {
        self.monitoring
            .simulation
            .as_ref()
            .is_some_and(|clock| clock.adapters.contains_key(id))
    }

    fn save_observation(&mut self, id: &str) -> Result<(), CommandError> {
        let elapsed_ms = u64::try_from(self.clock().elapsed.as_millis()).unwrap_or(u64::MAX);
        if let Some(adapter) = self.clock_mut().adapters.get_mut(id)
            && adapter.renews
            && let Some(reset) = adapter.reset_at_ms.as_mut()
        {
            let span_ms = adapter.window_mins.saturating_mul(60_000);
            if span_ms > 0 {
                while *reset <= elapsed_ms {
                    *reset = reset.saturating_add(span_ms);
                }
            }
        }
        let adapter = &self.clock().adapters[id];
        let provider = storage_provider(&adapter.provider);
        let provider_version = if provider == ProfileProvider::Claude {
            "statusLine"
        } else {
            "1.0.0"
        };
        let value = adapter.used_percent;
        let window_mins = adapter.window_mins;
        let resets_at_unix = adapter.reset_at_ms.and_then(|ms| {
            let reset_time = self.clock().wall.checked_add(Duration::from_millis(ms))?;
            jiff::Timestamp::try_from(reset_time)
                .ok()
                .map(jiff::Timestamp::as_second)
        });
        let plan = adapter.plan.clone();
        let observation = provider::multi::ParsedQuota {
            limits: vec![QuotaLimit {
                limit_id: adapter.provider.clone(),
                limit_name: Some(adapter.provider.clone()),
                primary: Some(QuotaWindow {
                    used_percent: value,
                    window_duration_mins: Some(window_mins),
                    resets_at_unix,
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            provider_version: provider_version.into(),
            observed_at_utc: restore::timestamp(self.wall_time())
                .ok_or(CommandError::InvalidArguments)?,
            redacted_payload: vec![value],
            format_tag: "usage-percent",
        };
        self.commit_cli_quota(id, provider, id, observation, Some(plan))?;
        self.monitoring.reading_revision = provider::new_id()?;
        Ok(())
    }

    fn install_adapter(&mut self, account: Account) -> Result<(), CommandError> {
        let id = account.id.clone();
        validate_profile_id(&id)?;
        if account.duration_ms == 0
            || account.used_percent > 100
            || account.window_mins == 0
            || account.provider.is_empty()
        {
            return Err(CommandError::InvalidArguments);
        }
        let updated_at =
            restore::timestamp(self.wall_time()).ok_or(CommandError::InvalidArguments)?;
        let activity_tokens = account
            .activity_tokens
            .as_deref()
            .map(|text| {
                text.parse::<u128>()
                    .map_err(|_| CommandError::InvalidArguments)
            })
            .transpose()?;
        let source_level = if account.verified_account_id.is_some() {
            "official"
        } else {
            "provisional"
        };
        let identity = openusage_storage::ProfileIdentityInput {
            profile_id: id.clone(),
            provider_group: account.provider.clone(),
            source_label: account.source.clone().unwrap_or_else(|| id.clone()),
            source_level: source_level.into(),
            returned_email: account.email.clone(),
            verified_account_id: account.verified_account_id.clone(),
            activity_tokens,
            updated_at,
        };
        let provider = storage_provider(&account.provider);
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .create_profile_for(
                &id,
                &account.label,
                &id,
                provider,
                openusage_storage::ProfileAuthMode::DeviceCode,
            )
            .map_err(profile_error)?;
        self.record_profile_identity(identity, false)?;
        let archived = account.archived;
        self.monitoring.entries.insert(
            id.clone(),
            Entry {
                state: if account.blocked {
                    MonitoringState::Paused
                } else {
                    MonitoringState::Running
                },
                due: Some(self.clock().now()),
                group: account.provider.clone(),
                floor: Duration::from_millis(account.floor_ms),
                ..Entry::default()
            },
        );
        self.clock_mut().adapters.insert(id.clone(), account);
        self.save_observation(&id)?;
        if archived {
            self.set_profile_archived(&id, true)?;
        }
        Ok(())
    }

    fn reset_scenario(&mut self, input: &Value) -> Result<(), CommandError> {
        let accounts: Vec<Account> = serde_json::from_value(input["accounts"].clone())
            .map_err(|_| CommandError::InvalidArguments)?;
        let previous = std::mem::take(&mut self.clock_mut().adapters);
        let store = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        for id in previous.into_keys() {
            let rev = store
                .restore_state()
                .map_err(|_| CommandError::StorageUnavailable)?
                .revision;
            store
                .remove_profile(
                    openusage_storage::ProfileRemovalRequest {
                        profile_id: id.clone(),
                        expected_home_reference: id,
                        history: openusage_storage::ProfileHistoryChoice::Delete,
                    },
                    &rev,
                )
                .map_err(|_| CommandError::ProfileRemovalFailed)?;
        }
        self.monitoring.reset_after_restore();
        let clock = self.clock_mut();
        clock.elapsed = Duration::ZERO;
        clock.events.clear();
        clock.random = clock.seed;
        for account in accounts {
            self.install_adapter(account)?;
        }
        Ok(())
    }

    fn finish_adapter(&mut self, id: &str) -> Result<(), CommandError> {
        let clock = self.clock_mut();
        let now = clock.now();
        let adapter = clock
            .adapters
            .get_mut(id)
            .ok_or(CommandError::ProfileNotFound)?;
        adapter.finish = None;
        adapter.slot = None;
        clock
            .events
            .push(json!({"kind":"finish","id":id,"atMs":clock.elapsed.as_millis()}));
        let outcome = adapter
            .outcomes
            .pop_front()
            .unwrap_or_else(|| Outcome::Status("success".into()));
        let retry = match outcome {
            Outcome::Retry { retry_at_ms } => Some(clock.deadline(retry_at_ms)?),
            Outcome::Status(ref status) if status == "transient" || status == "offline" => {
                adapter.failures = adapter.failures.saturating_add(1);
                clock.random = clock
                    .random
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1);
                Some(
                    now + provider::jittered_backoff(
                        provider::backoff_base(adapter.failures),
                        clock.random,
                    ),
                )
            }
            Outcome::Status(ref status) if status == "invalid_auth" => {
                self.revoke_monitoring_profile(id, MonitoringIssue::SignInRequired);
                None
            }
            Outcome::UsedPercent { used_percent } => {
                if used_percent > 100 {
                    return Err(CommandError::InvalidArguments);
                }
                adapter.failures = 0;
                adapter.used_percent = used_percent;
                self.save_observation(id)?;
                None
            }
            Outcome::Status(ref status) if status == "success" => {
                adapter.failures = 0;
                self.save_observation(id)?;
                None
            }
            _ => return Err(CommandError::InvalidArguments),
        };
        let entry = self
            .monitoring
            .entries
            .get_mut(id)
            .ok_or(CommandError::ProfileNotFound)?;
        entry.request = None;
        entry.retry = retry;
        Ok(())
    }

    fn advance(&mut self, target: Instant) -> Result<(), CommandError> {
        loop {
            let now = self.clock().now();
            let finished: Vec<_> = self
                .clock()
                .adapters
                .iter()
                .filter(|(_, a)| a.finish.is_some_and(|t| t <= now))
                .map(|(id, _)| id.clone())
                .collect();
            for id in finished {
                self.finish_adapter(&id)?;
            }
            self.poll_due_device_flows(now)?;
            while let Some(id) = self.monitoring.next(now) {
                if self.clock().adapters.contains_key(&id) {
                    let slot = self.provider.reserve_adapter(&id)?;
                    let clock = self.clock_mut();
                    let adapter = clock
                        .adapters
                        .get_mut(&id)
                        .ok_or(CommandError::MonitoringNotEligible)?;
                    adapter.slot = Some(slot);
                    adapter.finish = Some(
                        now.checked_add(Duration::from_millis(adapter.duration_ms))
                            .ok_or(CommandError::InvalidArguments)?,
                    );
                    clock
                        .events
                        .push(json!({"kind":"start","id":id,"atMs":clock.elapsed.as_millis()}));
                    self.monitoring
                        .admitted(&id, now, Some(provider::new_id()?));
                } else if let Some(provider) = self.live_adapter_provider(&id) {
                    let _slot = self.provider.reserve_adapter(&id)?;
                    let start_ms = self.clock().elapsed.as_millis();
                    self.clock_mut()
                        .events
                        .push(json!({"kind":"start","id":id,"atMs":start_ms}));
                    self.monitoring.admitted(&id, now, None);
                    let _ = self.execute_adapter_read(&id, provider, false);
                    let finish_ms = self.clock().elapsed.as_millis();
                    self.clock_mut()
                        .events
                        .push(json!({"kind":"finish","id":id,"atMs":finish_ms}));
                } else {
                    break;
                }
            }
            if now >= target {
                return Ok(());
            }
            let finish = self
                .clock()
                .adapters
                .values()
                .filter_map(|a| a.finish)
                .min();
            let poll = self
                .connections
                .device_flows
                .values()
                .map(|f| f.next_poll)
                .min();
            let due = self.next_scheduled_wait(now).map(|delay| now + delay);
            let next = finish
                .into_iter()
                .chain(poll)
                .chain(due)
                .min()
                .unwrap_or(target)
                .min(target);
            self.clock_mut().elapsed += next - now;
        }
    }

    fn inject(&mut self, input: &Value) -> Result<(), CommandError> {
        let id = input["id"].as_str().ok_or(CommandError::InvalidArguments)?;
        let now = self.clock().now();
        match input["kind"].as_str() {
            Some("manual" | "update") => {
                self.monitoring.request_early(id, now);
            }
            Some("reconnect") => {
                let e = self
                    .monitoring
                    .entries
                    .get_mut(id)
                    .ok_or(CommandError::ProfileNotFound)?;
                if e.issue == Some(MonitoringIssue::SignInRequired) {
                    e.state = MonitoringState::Running;
                    e.issue = None;
                    e.auth_required_confirmed = false;
                    e.due = Some(now);
                }
            }
            Some("wake" | "restart") => {
                self.clock_mut().elapsed += Duration::from_millis(number(input, "gapMs")?);
                if input["kind"] == "restart" {
                    let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
                    let profiles = storage.list_profiles().map_err(profile_error)?;
                    let paused = storage
                        .paused_profiles()
                        .map_err(|_| CommandError::StorageUnavailable)?;
                    self.monitoring.reset_after_restore();
                    let now = self.clock().now();
                    for profile in profiles.into_iter().filter(|p| !p.archived) {
                        let Some(a) = self.clock_mut().adapters.get_mut(&profile.id) else {
                            continue;
                        };
                        a.finish = None;
                        a.slot = None;
                        let is_paused = a.blocked
                            || paused.contains(&profile.id)
                            || profile.connection_state != ProfileConnectionState::Connected;
                        let entry = Entry {
                            group: a.provider.clone(),
                            floor: Duration::from_millis(a.floor_ms),
                            state: if is_paused {
                                MonitoringState::Paused
                            } else {
                                MonitoringState::Running
                            },
                            due: (!is_paused).then_some(now),
                            ..Entry::default()
                        };
                        self.monitoring.entries.insert(profile.id, entry);
                    }
                }
            }
            _ => return Err(CommandError::InvalidArguments),
        }
        Ok(())
    }

    pub fn native_step(&mut self, mut input: Value) -> Result<Value, CommandError> {
        if !self.driven_by_clock() {
            return Err(CommandError::InvalidArguments);
        }
        let mut delta = 0;
        let is_settle = input["op"].as_str() == Some("settle");
        let is_wake =
            input["op"].as_str() == Some("event") && input["kind"].as_str() == Some("wake");
        match input["op"].as_str() {
            Some("setup") => self.reset_scenario(&input)?,
            Some("advance") => delta = number(&input, "ms")?,
            Some("event") => self.inject(&input)?,
            Some("settle") => self.consume_captures(),
            Some("occupy") => {
                for group in ["first", "second"] {
                    self.install_adapter(Account {
                        id: provider::new_id()?,
                        label: format!("Collection {group}"),
                        provider: group.into(),
                        plan: "Synthetic".into(),
                        duration_ms: number(&input, "durationMs")?,
                        used_percent: 0,
                        window_mins: default_window_mins(),
                        reset_at_ms: None,
                        renews: false,
                        blocked: false,
                        archived: false,
                        floor_ms: 0,
                        source: None,
                        email: None,
                        verified_account_id: None,
                        activity_tokens: None,
                        outcomes: VecDeque::new(),
                        finish: None,
                        slot: None,
                        failures: 0,
                    })?;
                }
            }
            Some("routes") => self.configure_routes(
                input["declared"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?,
                input["redirect"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?,
            )?,
            Some("adapters") => self.configure_adapter_origin(
                input["origin"]
                    .as_str()
                    .ok_or(CommandError::InvalidArguments)?,
            )?,
            Some("authorize") => {
                let Value::String(token) = input["token"].take() else {
                    return Err(CommandError::InvalidArguments);
                };
                self.authorize_device(
                    input["id"].as_str().ok_or(CommandError::InvalidArguments)?,
                    Zeroizing::new(token.into_bytes()),
                )?;
            }
            Some("audit") => {
                let id = input["id"].as_str().ok_or(CommandError::InvalidArguments)?;
                validate_profile_id(id)?;
                return Ok(json!({"sync":self.connections.sent}));
            }
            Some("usageEvidence") => {
                let batch = parse_usage_evidence(&input)?;
                let recorded_at =
                    restore::timestamp(self.wall_time()).ok_or(CommandError::InvalidArguments)?;
                self.replace_usage_evidence(&batch, &recorded_at)?;
            }
            Some("seedBulkLocalUsage") => {
                return self.seed_bulk_local_usage(&input);
            }
            _ => return Err(CommandError::InvalidArguments),
        }
        let target = self
            .clock()
            .now()
            .checked_add(Duration::from_millis(delta))
            .ok_or(CommandError::InvalidArguments)?;
        self.advance(target)?;
        if is_settle || is_wake {
            self.drain_notifications();
        }
        let clock = self.clock();
        let pending: Vec<_> = self
            .monitoring
            .entries
            .iter()
            .filter(|(_, e)| {
                e.state == MonitoringState::Running
                    && e.request.is_none()
                    && e.due.is_some_and(|at| at <= target)
                    && e.retry.is_none_or(|at| at <= target)
            })
            .map(|(id, _)| id)
            .collect();
        let retry: BTreeMap<_, _> = self
            .monitoring
            .entries
            .iter()
            .filter_map(|(id, e)| Some((id, (e.retry? - clock.origin).as_millis())))
            .collect();
        let mut response = json!({"nowMs":clock.elapsed.as_millis(),
            "pending":pending, "retryAtMs":retry,"events":clock.events});
        if is_settle {
            let identities = self.load_account_identities()?;
            response["verifiedActivityTokens"] = json!(identities.verified_activity_tokens);
            response["combinedAccounts"] = json!(identities.combined_accounts);
            response["logAllocations"] = json!(identities.log_allocations);
        }
        Ok(response)
    }

    fn seed_bulk_local_usage(&mut self, input: &Value) -> Result<Value, CommandError> {
        use openusage_locallogs::{AgentPeriod, ModelDetail, TokenDetails, UsagePeriod};
        let tool = input["tool"]
            .as_str()
            .filter(|name| openusage_locallogs::tools::tool(name).is_some())
            .ok_or(CommandError::InvalidArguments)?;
        let days = number(input, "days")?;
        let models_per_day = number(input, "modelsPerDay")?;
        if !(1..=365).contains(&days) || !(1..=500).contains(&models_per_day) {
            return Err(CommandError::InvalidArguments);
        }
        let now_ts =
            restore::timestamp(self.wall_time()).ok_or(CommandError::StorageUnavailable)?;
        let today = now_ts
            .parse::<jiff::Timestamp>()
            .map_err(|_| CommandError::StorageUnavailable)?
            .in_tz("UTC")
            .map_err(|_| CommandError::StorageUnavailable)?
            .date();
        let start_date = today
            .checked_sub(jiff::Span::new().days((days - 1) as i64))
            .map_err(|_| CommandError::InvalidArguments)?;
        let log_dir = self.directory.join(format!("bulk-logs-{tool}"));
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let source = storage
            .set_log_source(
                tool,
                log_dir.to_str().ok_or(CommandError::InvalidArguments)?,
                openusage_storage::LogConsent::Granted,
                &now_ts,
            )
            .map_err(|_| CommandError::StorageUnavailable)?;
        const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let mut seed: u64 = 0x9e37_79b9_7f4a_7c15 ^ models_per_day;
        let mut periods = Vec::with_capacity(days as usize);
        for offset in 0..days {
            let day = start_date
                .checked_add(jiff::Span::new().days(offset as i64))
                .map_err(|_| CommandError::InvalidArguments)?
                .to_string();
            let mut models = Vec::with_capacity(models_per_day as usize);
            let mut total = 0u64;
            for _ in 0..models_per_day {
                let mut name = String::with_capacity(116);
                name.push_str("m-");
                for _ in 0..114 {
                    let mut x = seed;
                    x ^= x << 13;
                    x ^= x >> 7;
                    x ^= x << 17;
                    seed = x;
                    name.push(ALPHABET[(x as usize) % ALPHABET.len()] as char);
                }
                let t = 100 + (seed % 900);
                total += t;
                models.push(ModelDetail {
                    model: name,
                    total_tokens: Some(t),
                    details: TokenDetails {
                        input_tokens: Some(t),
                        output_tokens: Some(0),
                        cache_write_tokens: Some(0),
                        cache_read_tokens: Some(0),
                        reasoning_tokens: None,
                    },
                    estimated_value_micros: Some(t * 2),
                });
            }
            periods.push(AgentPeriod {
                period: UsagePeriod::Day(day),
                total_tokens: total,
                details: TokenDetails {
                    input_tokens: Some(total),
                    output_tokens: Some(0),
                    cache_write_tokens: Some(0),
                    cache_read_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: Some(total * 2),
                models,
            });
        }
        storage
            .save_grouped_local_scan(&openusage_storage::GroupedLocalScan {
                tool,
                source_ids: std::slice::from_ref(&source.id),
                time_zone: Some("UTC"),
                scanner_version: "20.0.48",
                observed_at_utc: &now_ts,
                periods: &periods,
                sessions: None,
            })
            .map_err(|_| CommandError::StorageUnavailable)?;
        Ok(json!({
            "fromDate": start_date.to_string(),
            "toDate": today.to_string(),
            "days": days,
        }))
    }
}

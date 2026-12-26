//! Unified sharing overview, Stop all sharing, and public profile controls
//! (OU-SEC-023, OU-LEAGUE-004, OU-BOARD-012/015/016, AT-132, AT-133).
use crate::{
    Request, WorkspaceService, arguments,
    leaderboard::{Issue, remote_issue, session_issue},
    private_sync, weather,
    workspace::CommandError,
};
use openusage_board::ClientContext;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfirmArgs {
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProfileToggleArgs {
    public: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharingServiceView {
    pub id: &'static str,
    pub enabled: Option<bool>,
    pub destination: String,
    pub last_sent_at_ms: Option<u64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharingOverviewView {
    pub services: Vec<SharingServiceView>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StopAllSharingView {
    pub stopped: bool,
    pub services: Vec<SharingServiceView>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicProfileDay {
    pub date: String,
    pub total_tokens: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicProfilePreview {
    pub login: String,
    pub total_tokens: String,
    pub estimated_value_micros: Option<String>,
    pub active_days: String,
    pub last_active: String,
    /// The UTC date of the snapshot. It ends the 30 days of `days`, and both are present or neither is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_end: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub days: Option<Vec<PublicProfileDay>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicProfileView {
    pub joined: bool,
    pub public: bool,
    pub login: Option<String>,
    pub url: Option<String>,
    pub preview: Option<PublicProfilePreview>,
}

fn trim_origin(origin: &str) -> String {
    origin.trim_end_matches('/').to_owned()
}

fn board_origin() -> String {
    ClientContext::from_current_build()
        .ok()
        .and_then(|ctx| ctx.client().service_origin().map(trim_origin))
        .unwrap_or_default()
}

fn sync_origin(service: &WorkspaceService) -> String {
    if let Ok(guard) = service.0.lock()
        && let Some(ws) = guard.as_ref()
        && let Some(storage) = ws.private_sync_storage()
        && let Ok(Some(state)) = storage.private_sync_enrollment()
    {
        return trim_origin(state.origin());
    }
    service.6.origin().map(trim_origin).unwrap_or_default()
}

fn rank_leave_pending(service: &WorkspaceService) -> bool {
    service
        .0
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(|ws| ws.rank_leave_pending()))
        .unwrap_or(true)
}

fn build_overview(service: &WorkspaceService) -> Result<SharingOverviewView, CommandError> {
    let b_origin = board_origin();
    let s_origin = sync_origin(service);

    let (rank_last, weather_last, sync_enabled, sync_last, weather_enabled, leave_pending) = {
        let guard = service
            .0
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let ws = guard.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let rank_last = ws.sharing_last_sent("rank");
        let weather_last = ws.sharing_last_sent("weather");
        let (sync_enabled, sync_last) = match ws.private_sync_storage() {
            Some(s) => match s.private_sync_enrollment() {
                Ok(Some(state)) => (Some(state.enabled), state.last_sync_at_ms),
                Ok(None) => (Some(false), None),
                Err(_) => (None, None),
            },
            None => (None, None),
        };
        let weather_enabled = Some(ws.weather_wanted());
        (
            rank_last,
            weather_last,
            sync_enabled,
            sync_last,
            weather_enabled,
            ws.rank_leave_pending(),
        )
    };

    let (rank_enabled, profile_enabled, leagues_enabled, login) =
        match ClientContext::from_current_build() {
            Ok(ctx) if ctx.client().service_origin().is_none() => {
                (Some(false), Some(false), Some(false), None)
            }
            Ok(ctx) => match ctx.open_session() {
                Ok(session) => match session.enrollment() {
                    Ok(enrollment) => {
                        let login = enrollment.login().to_owned();
                        if leave_pending {
                            (None, None, None, Some(login))
                        } else {
                            match ctx.client().listing_status(enrollment.token()) {
                                Ok((listed, profile_public)) => {
                                    (Some(listed), Some(profile_public), Some(true), Some(login))
                                }
                                Err(_) => (None, None, Some(true), Some(login)),
                            }
                        }
                    }
                    Err(openusage_board::SessionError::NotJoined) => {
                        (Some(false), Some(false), Some(false), None)
                    }
                    Err(_) => (None, None, None, None),
                },
                Err(_) => (None, None, None, None),
            },
            Err(_) => (None, None, None, None),
        };

    let profile_dest = match (&login, b_origin.is_empty()) {
        (Some(login), false) => format!("{b_origin}/u/{login}"),
        _ => b_origin.clone(),
    };

    Ok(SharingOverviewView {
        services: vec![
            SharingServiceView {
                id: "rank",
                enabled: rank_enabled,
                destination: b_origin.clone(),
                last_sent_at_ms: rank_last,
            },
            SharingServiceView {
                id: "public_profile",
                enabled: profile_enabled,
                destination: profile_dest,
                last_sent_at_ms: rank_last,
            },
            SharingServiceView {
                id: "private_sync",
                enabled: sync_enabled,
                destination: s_origin,
                last_sent_at_ms: sync_last,
            },
            SharingServiceView {
                id: "leagues",
                enabled: leagues_enabled,
                destination: b_origin.clone(),
                last_sent_at_ms: rank_last,
            },
            SharingServiceView {
                id: "weather",
                enabled: weather_enabled,
                destination: b_origin,
                last_sent_at_ms: weather_last,
            },
        ],
    })
}

pub fn load_sharing_overview(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SharingOverviewView, CommandError> {
    let _: NoArgs = arguments(&request)?;
    build_overview(service)
}

pub fn stop_all_sharing(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<StopAllSharingView, CommandError> {
    let args: ConfirmArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }

    let mut all_ok = true;

    // 1. Turn off Community Weather opt-in locally and invalidate background sender.
    if let Ok(mut guard) = service.0.lock()
        && let Some(ws) = guard.as_mut()
    {
        if ws.disable_all_weather().is_err() {
            all_ok = false;
        } else {
            ws.clear_sharing_receipt("weather");
        }
    } else {
        all_ok = false;
    }
    weather::invalidate();

    // 2. Leave Rank (also cascades Leagues, Public Profile, and Weather votes on the server).
    let ctx_res = ClientContext::from_current_build();
    if let Ok(ref ctx) = ctx_res
        && ctx.client().service_origin().is_none()
    {
        // Unconfigured build has no Rank service to leave.
    } else {
        // Persist pending-leave BEFORE probing keyring/session/network so locked
        // keyrings or crashes fail closed across unlocks and restarts (R2c / SEC-02).
        if let Ok(mut guard) = service.0.lock()
            && let Some(ws) = guard.as_mut()
        {
            if ws.mark_rank_leave_pending().is_err() {
                all_ok = false;
            }
        } else {
            all_ok = false;
        }
        match ctx_res {
            Ok(ctx) => match ctx.open_session() {
                Ok(mut session) => match session.enrollment() {
                    Ok(enrollment) => {
                        let remote = ctx.client().leave(enrollment.token());
                        match remote {
                            Ok(()) | Err(openusage_board::Error::NotJoined) => {
                                if session.clear_after_leave().is_err() {
                                    all_ok = false;
                                } else if let Ok(mut guard) = service.0.lock()
                                    && let Some(ws) = guard.as_mut()
                                {
                                    let _ = ws.clear_rank_leave_pending();
                                    ws.clear_sharing_receipt("rank");
                                } else {
                                    all_ok = false;
                                }
                                service.5.mark_not_joined();
                            }
                            Err(_) => {
                                all_ok = false;
                            }
                        }
                    }
                    Err(openusage_board::SessionError::NotJoined) => {
                        if let Ok(mut guard) = service.0.lock()
                            && let Some(ws) = guard.as_mut()
                        {
                            let _ = ws.clear_rank_leave_pending();
                        }
                    }
                    Err(_) => {
                        all_ok = false;
                    }
                },
                Err(_) => {
                    all_ok = false;
                }
            },
            Err(_) => {
                all_ok = false;
            }
        }
    }

    // 3. Unlink Private Sync (halting local uploads immediately even if remote DELETE returns 503).
    if private_sync::stop_sharing(service).is_err() {
        all_ok = false;
    }

    let overview = build_overview(service)?;
    Ok(StopAllSharingView {
        stopped: all_ok,
        services: overview.services,
    })
}

fn build_preview(
    service: &WorkspaceService,
    device_id: &str,
    login: &str,
) -> Option<PublicProfilePreview> {
    let guard = service.0.lock().ok()?;
    let ws = guard.as_ref()?;
    if !ws.leaderboard_ready() {
        return None;
    }
    let dur = ws.wall_time().duration_since(std::time::UNIX_EPOCH).ok()?;
    let now = jiff::Timestamp::new(dur.as_secs() as i64, dur.subsec_nanos() as i32).ok()?;
    let body = ws.leaderboard_upload(device_id, 30, now).ok()?;
    let parsed: serde_json::Value = serde_json::from_str(&body).ok()?;
    let rows = parsed["rows"].as_array()?;
    if rows.is_empty() {
        return None;
    }
    let mut total_tokens: u128 = 0;
    let mut total_value: Option<u128> = Some(0);
    let mut by_date = BTreeMap::<jiff::civil::Date, u128>::new();
    for row in rows {
        let tokens = row["totalTokens"].as_u64()? as u128;
        total_tokens = total_tokens.checked_add(tokens)?;
        match (total_value, row["estimatedValueMicros"].as_u64()) {
            (Some(acc), Some(v)) => total_value = acc.checked_add(v as u128),
            _ => total_value = None,
        }
        let day = by_date
            .entry(row["date"].as_str()?.parse().ok()?)
            .or_default();
        *day = day.checked_add(tokens)?;
    }
    let window_end = now.to_zoned(jiff::tz::TimeZone::UTC).date();
    let window_start = window_end.checked_sub(jiff::Span::new().days(29)).ok()?;
    let (first, last) = (*by_date.keys().next()?, *by_date.keys().next_back()?);
    // An upload date keeps its own time zone, so it can fall outside the UTC window.
    let in_window = first >= window_start && last <= window_end;
    let active_days = by_date.values().filter(|&&tokens| tokens > 0).count();
    Some(PublicProfilePreview {
        login: login.to_owned(),
        total_tokens: total_tokens.to_string(),
        estimated_value_micros: total_value.map(|v| v.to_string()),
        active_days: active_days.to_string(),
        last_active: last.to_string(),
        window_end: in_window.then(|| window_end.to_string()),
        days: in_window.then(|| {
            by_date
                .iter()
                .map(|(date, tokens)| PublicProfileDay {
                    date: date.to_string(),
                    total_tokens: tokens.to_string(),
                })
                .collect()
        }),
    })
}

pub fn load_public_profile(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<PublicProfileView, Issue> {
    let _: NoArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    if rank_leave_pending(service) {
        return Err(Issue::Unavailable);
    }
    let ctx = ClientContext::from_current_build().map_err(|_| Issue::Unconfigured)?;
    let Some(origin) = ctx.client().service_origin().map(trim_origin) else {
        return Ok(PublicProfileView {
            joined: false,
            public: false,
            login: None,
            url: None,
            preview: None,
        });
    };
    let session = ctx.open_session().map_err(session_issue)?;
    let Ok(enrollment) = session.enrollment() else {
        return Ok(PublicProfileView {
            joined: false,
            public: false,
            login: None,
            url: None,
            preview: None,
        });
    };
    let login = enrollment.login().to_owned();
    let device_id = enrollment.device_id().as_str().to_owned();
    let (_, public) = ctx
        .client()
        .listing_status(enrollment.token())
        .map_err(remote_issue)?;
    drop(session);
    let preview = build_preview(service, &device_id, &login);
    Ok(PublicProfileView {
        joined: true,
        public,
        url: Some(format!("{origin}/u/{login}")),
        login: Some(login),
        preview,
    })
}

pub fn set_public_profile(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<PublicProfileView, Issue> {
    let args: ProfileToggleArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    if rank_leave_pending(service) {
        return Err(Issue::Unavailable);
    }
    let ctx = ClientContext::from_current_build().map_err(|_| Issue::Unconfigured)?;
    let origin = ctx
        .client()
        .service_origin()
        .map(trim_origin)
        .ok_or(Issue::Unconfigured)?;
    let session = ctx.open_session().map_err(session_issue)?;
    let enrollment = session.enrollment().map_err(|_| Issue::NotJoined)?;
    let login = enrollment.login().to_owned();
    let device_id = enrollment.device_id().as_str().to_owned();
    let public = ctx
        .client()
        .set_profile(enrollment.token(), args.public)
        .map_err(remote_issue)?;
    drop(session);
    let preview = build_preview(service, &device_id, &login);
    Ok(PublicProfileView {
        joined: true,
        public,
        url: Some(format!("{origin}/u/{login}")),
        login: Some(login),
        preview,
    })
}

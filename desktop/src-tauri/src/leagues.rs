//! Friends and Leagues (WB-28). The board worker runs each request with the Rank credential.
//! Counts reach the renderer as decimal text. Members appear only by their group alias.
use crate::{
    WorkspaceService, arguments,
    leaderboard::{
        Failure, Issue, Shared, check_cancel, ready, remote_issue, session_issue, update_status,
    },
    workspace::Workspace,
};
use openusage_board::{
    ClientContext, InviteCode, LeagueId, LeagueStandings, MemberAction, ReportReason,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use tauri::State;

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum LeagueArgs {
    List {},
    Standings {
        league: String,
        week: Option<String>,
    },
    Create {
        name: String,
        alias: String,
    },
    Invite {
        league: String,
    },
    Preview {
        code: String,
    },
    Accept {
        code: String,
        alias: String,
    },
    Decline {
        code: String,
    },
    Leave {
        league: String,
    },
    Remove {
        league: String,
        alias: String,
    },
    Block {
        league: String,
        alias: String,
    },
    Report {
        league: String,
        alias: String,
        reason: ReportReason,
    },
    Listing {},
    SetListing {
        listed: bool,
    },
}

fn league(id: &str) -> Result<LeagueId, Issue> {
    LeagueId::parse(id).map_err(|_| Issue::InvalidArguments)
}
fn code(text: &str) -> Result<InviteCode, Issue> {
    InviteCode::parse(text).map_err(|_| Issue::InvalidArguments)
}
fn text(value: &str, max: usize) -> Result<&str, Issue> {
    let value = value.trim();
    if openusage_board::valid_text(value, max) {
        Ok(value)
    } else {
        Err(Issue::InvalidArguments)
    }
}
fn decimal(value: Option<u64>) -> Value {
    value.map_or(Value::Null, |n| Value::String(n.to_string()))
}
fn standings_view(standings: LeagueStandings) -> Value {
    json!({
        "title": standings.title,
        "league": { "id": standings.league.id.as_str(), "name": standings.league.name },
        "week": { "start": standings.week.start, "end": standings.week.end },
        "snapshotAt": standings.snapshot_at,
        "members": standings.members.into_iter().map(|m| json!({
            "rank": decimal(m.rank),
            "alias": m.alias,
            "organizer": m.organizer,
            "you": m.you,
            "totalTokens": decimal(m.total_tokens),
            "estimatedValueMicros": decimal(m.estimated_value_micros),
            "activeDays": m.active_days.to_string(),
            "tiles": m.tiles,
        })).collect::<Vec<_>>(),
    })
}

/// Arguments are checked before any credential or network use.
fn validate(args: &LeagueArgs) -> Result<(), Issue> {
    match args {
        LeagueArgs::List {} | LeagueArgs::Listing {} | LeagueArgs::SetListing { .. } => Ok(()),
        LeagueArgs::Standings { league: id, week } => {
            league(id)?;
            if week
                .as_deref()
                .is_some_and(|w| w.parse::<jiff::civil::Date>().is_err())
            {
                return Err(Issue::InvalidArguments);
            }
            Ok(())
        }
        LeagueArgs::Create { name, alias } => text(name, 40).and(text(alias, 24)).map(drop),
        LeagueArgs::Invite { league: id } | LeagueArgs::Leave { league: id } => {
            league(id).map(drop)
        }
        LeagueArgs::Preview { code: c } | LeagueArgs::Decline { code: c } => code(c).map(drop),
        LeagueArgs::Accept { code: c, alias } => code(c).and(text(alias, 24).map(drop)),
        LeagueArgs::Remove { league: id, alias }
        | LeagueArgs::Block { league: id, alias }
        | LeagueArgs::Report {
            league: id, alias, ..
        } => league(id).and(text(alias, 24).map(drop)),
    }
}

pub(crate) fn run(
    workspace: &Arc<Mutex<Option<Workspace>>>,
    shared: &Shared,
    args: LeagueArgs,
) -> Result<Value, Issue> {
    let stopped = || match check_cancel(shared) {
        Ok(()) => Ok(()),
        Err(Failure::Cancelled) => Err(Issue::Stopped),
        Err(Failure::Issue(issue, _)) => Err(issue),
    };
    stopped()?;
    ready(workspace)?;
    let context = ClientContext::from_current_build().map_err(remote_issue)?;
    let session = context.open_session().map_err(session_issue)?;
    ready(workspace)?;
    update_status(shared, &session);
    let enrollment = session.enrollment().map_err(session_issue)?;
    let token = enrollment.token();
    let client = context.client();
    stopped()?;
    let remote = remote_issue;
    let reply = match args {
        LeagueArgs::List {} => {
            let leagues = client.leagues(token).map_err(remote)?;
            json!({ "leagues": leagues.into_iter().map(|l| json!({
                "id": l.id.as_str(), "name": l.name, "alias": l.alias,
                "organizer": l.organizer, "members": l.members.to_string(),
            })).collect::<Vec<_>>() })
        }
        LeagueArgs::Standings { league: id, week } => standings_view(
            client
                .league_standings(token, &league(&id)?, week.as_deref())
                .map_err(remote)?,
        ),
        LeagueArgs::Create { name, alias } => {
            let created = client
                .create_league(token, text(&name, 40)?, text(&alias, 24)?)
                .map_err(remote)?;
            json!({ "league": { "id": created.id.as_str(), "name": created.name } })
        }
        LeagueArgs::Invite { league: id } => {
            let invitation = client.invite(token, &league(&id)?).map_err(remote)?;
            json!({ "code": invitation.code.expose(), "expiresAt": invitation.expires_at })
        }
        LeagueArgs::Preview { code: c } => {
            let preview = client.preview_invite(token, &code(&c)?).map_err(remote)?;
            json!({
                "league": { "id": preview.league.id.as_str(), "name": preview.league.name },
                "members": preview.members.to_string(), "roster": preview.roster,
                "expiresAt": preview.expires_at,
                "week": { "start": preview.week.start, "end": preview.week.end },
                "shared": preview.shared, "full": preview.full,
            })
        }
        LeagueArgs::Accept { code: c, alias } => {
            let joined = client
                .accept_invite(token, &code(&c)?, text(&alias, 24)?)
                .map_err(remote)?;
            json!({ "league": { "id": joined.id.as_str(), "name": joined.name } })
        }
        LeagueArgs::Decline { code: c } => {
            client.decline_invite(token, &code(&c)?).map_err(remote)?;
            json!({ "declined": true })
        }
        LeagueArgs::Leave { league: id } => {
            client.leave_league(token, &league(&id)?).map_err(remote)?;
            json!({ "left": true })
        }
        LeagueArgs::Remove { league: id, alias } => {
            client
                .member_action(
                    token,
                    &league(&id)?,
                    text(&alias, 24)?,
                    MemberAction::Remove,
                )
                .map_err(remote)?;
            json!({ "removed": true })
        }
        LeagueArgs::Block { league: id, alias } => {
            client
                .member_action(token, &league(&id)?, text(&alias, 24)?, MemberAction::Block)
                .map_err(remote)?;
            json!({ "blocked": true })
        }
        LeagueArgs::Report {
            league: id,
            alias,
            reason,
        } => {
            client
                .member_action(
                    token,
                    &league(&id)?,
                    text(&alias, 24)?,
                    MemberAction::Report(reason),
                )
                .map_err(remote)?;
            json!({ "reported": true })
        }
        LeagueArgs::Listing {} => json!({ "listed": client.listing(token).map_err(remote)? }),
        LeagueArgs::SetListing { listed } => {
            json!({ "listed": client.set_listing(token, listed).map_err(remote)? })
        }
    };
    stopped()?;
    Ok(reply)
}

#[tauri::command]
pub(crate) async fn league_request(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Value, Issue> {
    let args: LeagueArgs = arguments(&request).map_err(|_| Issue::InvalidArguments)?;
    validate(&args)?;
    let worker = service.5.clone();
    tauri::async_runtime::spawn_blocking(move || worker.league(args))
        .await
        .map_err(|_| Issue::Unavailable)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(value: Value) -> Result<LeagueArgs, Issue> {
        let args: LeagueArgs =
            serde_json::from_value(value).map_err(|_| Issue::InvalidArguments)?;
        validate(&args)?;
        Ok(args)
    }

    #[test]
    fn league_arguments_are_checked_before_any_request() {
        let id = "0123456789abcdef01234567";
        let code = "0123456789abcdef0123456789abcdef";
        for good in [
            json!({ "action": "list" }),
            json!({ "action": "standings", "league": id }),
            json!({ "action": "standings", "league": id, "week": "2026-12-14" }),
            json!({ "action": "create", "name": "Night owls", "alias": "Al" }),
            json!({ "action": "accept", "code": code, "alias": "Bee" }),
            json!({ "action": "report", "league": id, "alias": "Bee", "reason": "spam" }),
            json!({ "action": "setListing", "listed": false }),
        ] {
            assert!(parse(good.clone()).is_ok(), "{good}");
        }
        for bad in [
            json!({ "action": "list", "token": "x" }),
            json!({ "action": "standings", "league": "../x" }),
            json!({ "action": "standings", "league": id, "week": "soon" }),
            json!({ "action": "create", "name": "", "alias": "Al" }),
            json!({ "action": "create", "name": "Ok", "alias": "<b>" }),
            json!({ "action": "accept", "code": "short", "alias": "Bee" }),
            json!({ "action": "report", "league": id, "alias": "Bee", "reason": "because" }),
            json!({ "action": "delete" }),
        ] {
            assert!(parse(bad.clone()).is_err(), "{bad}");
        }
    }
}

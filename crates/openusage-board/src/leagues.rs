//! Friends and Leagues (WB-28): private invite-only groups on the Rank service.
//! Members appear by a group alias. Every reply is checked before it reaches a caller.
use crate::{BoardClient, Error, ServiceToken, transport::Transport};
use jiff::{Timestamp, civil::Date};
use reqwest::Method;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::fmt;
use zeroize::Zeroizing;

pub const MAX_MEMBERS: usize = 32;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

/// Why the service refused a league request. None of these carries a person or a number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LeagueRefusal {
    NotFound,
    InviteUnavailable,
    AlreadyMember,
    LeagueFull,
    AliasTaken,
    OrganizerOnly,
    MemberNotFound,
    TooManyLeagues,
}
impl LeagueRefusal {
    pub(crate) fn from_reply(status: u16, code: &str) -> Option<Self> {
        Some(match (status, code) {
            (404, "not_found") => Self::NotFound,
            (404, "invite_unavailable") => Self::InviteUnavailable,
            (409, "already_member") => Self::AlreadyMember,
            (409, "league_full") => Self::LeagueFull,
            (409, "alias_taken") => Self::AliasTaken,
            (403, "organizer_only") => Self::OrganizerOnly,
            (404, "member_not_found") => Self::MemberNotFound,
            (409, "too_many_leagues") => Self::TooManyLeagues,
            _ => return None,
        })
    }
}

/// A league handle, 24 lowercase hex digits.
#[derive(Clone, PartialEq, Eq)]
pub struct LeagueId(String);
impl LeagueId {
    pub fn parse(value: &str) -> Result<Self, Error> {
        if value.len() == 24
            && value
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            Ok(Self(value.into()))
        } else {
            Err(Error::InvalidRequest)
        }
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
impl fmt::Debug for LeagueId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LeagueId([redacted])")
    }
}
impl<'de> Deserialize<'de> for LeagueId {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Self::parse(&String::deserialize(d)?)
            .map_err(|_| serde::de::Error::custom("invalid league"))
    }
}

/// A one-use invitation code, 32 lowercase hex digits.
pub struct InviteCode(Zeroizing<String>);
impl InviteCode {
    pub fn parse(value: &str) -> Result<Self, Error> {
        let value = value.trim();
        if value.len() == 32
            && value
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            Ok(Self(Zeroizing::new(value.into())))
        } else {
            Err(Error::InvalidRequest)
        }
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
}
impl fmt::Debug for InviteCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("InviteCode([redacted])")
    }
}
impl<'de> Deserialize<'de> for InviteCode {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Self::parse(&String::deserialize(d)?).map_err(|_| serde::de::Error::custom("invalid code"))
    }
}

/// Shown text: a league name or an alias. The service applies the same rule.
pub fn valid_text(value: &str, max: usize) -> bool {
    let count = value.chars().count();
    (1..=max).contains(&count)
        && value.trim() == value
        && value
            .chars()
            .all(|c| c.is_alphanumeric() || " '’._-".contains(c))
        && value.chars().next().is_some_and(char::is_alphanumeric)
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReportReason {
    Implausible,
    Alias,
    Spam,
    Other,
}
impl ReportReason {
    fn as_str(self) -> &'static str {
        match self {
            Self::Implausible => "implausible",
            Self::Alias => "alias",
            Self::Spam => "spam",
            Self::Other => "other",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum MemberAction {
    Remove,
    Block,
    Report(ReportReason),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeagueName {
    pub id: LeagueId,
    pub name: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeagueSummary {
    pub id: LeagueId,
    pub name: String,
    pub alias: String,
    pub organizer: bool,
    pub members: u64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Week {
    pub start: String,
    pub end: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LeagueMember {
    pub rank: Option<u64>,
    pub alias: String,
    pub organizer: bool,
    pub you: bool,
    pub total_tokens: Option<u64>,
    pub estimated_value_micros: Option<u64>,
    pub active_days: u64,
    pub tiles: Vec<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LeagueStandings {
    pub title: String,
    pub league: LeagueName,
    pub week: Week,
    pub snapshot_at: String,
    pub members: Vec<LeagueMember>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Invitation {
    pub code: InviteCode,
    pub expires_at: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct InvitePreview {
    pub league: LeagueName,
    pub members: u64,
    pub roster: Vec<String>,
    pub expires_at: String,
    pub week: Week,
    pub shared: Vec<String>,
    pub full: bool,
}
impl fmt::Debug for LeagueStandings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LeagueStandings([redacted])")
    }
}

fn date(value: &str) -> Option<Date> {
    value
        .parse::<Date>()
        .ok()
        .filter(|d| d.to_string() == value)
}
fn instant(value: &str) -> bool {
    value.len() <= 40 && value.ends_with('Z') && value.parse::<Timestamp>().is_ok()
}
impl Week {
    /// A Monday to Sunday UTC week.
    fn valid(&self) -> bool {
        match (date(&self.start), date(&self.end)) {
            (Some(start), Some(end)) => {
                start.weekday() == jiff::civil::Weekday::Monday
                    && start.checked_add(jiff::Span::new().days(6)).ok() == Some(end)
            }
            _ => false,
        }
    }
}
impl LeagueName {
    fn valid(&self) -> bool {
        valid_text(&self.name, 40)
    }
}
impl LeagueStandings {
    pub(crate) fn validate(&self, league: &LeagueId) -> Result<(), Error> {
        let mut aliases = std::collections::BTreeSet::new();
        let ranked = self.members.iter().filter(|m| m.rank.is_some()).count();
        let ok = self.title == "Self-reported"
            && &self.league.id == league
            && self.league.valid()
            && self.week.valid()
            && instant(&self.snapshot_at)
            && self.members.len() <= MAX_MEMBERS
            && self.members.iter().filter(|m| m.you).count() == 1
            && self.members.iter().all(|m| aliases.insert(m.alias.as_str()))
            // Ranked members come first, numbered 1, 2, 3 and so on. A member with no data has no rank.
            && self.members.iter().enumerate().all(|(n, m)| match m.rank {
                Some(rank) => n < ranked && rank == n as u64 + 1 && m.total_tokens.is_some(),
                None => n >= ranked && m.total_tokens.is_none() && m.estimated_value_micros.is_none(),
            })
            && self.members.iter().all(|m| {
                let mut days = std::collections::BTreeSet::new();
                valid_text(&m.alias, 24)
                    && m.total_tokens.is_none_or(|n| n <= MAX_SAFE_INTEGER)
                    && m.estimated_value_micros.is_none_or(|n| n <= MAX_SAFE_INTEGER)
                    && m.active_days <= 7
                    && m.tiles.len() as u64 <= m.active_days
                    && m.tiles.iter().all(|t| {
                        t.as_str() >= self.week.start.as_str()
                            && t.as_str() <= self.week.end.as_str()
                            && date(t).is_some()
                            && days.insert(t.as_str())
                    })
            });
        if ok {
            Ok(())
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
}
impl InvitePreview {
    fn validate(&self) -> Result<(), Error> {
        let ok = self.league.valid()
            && self.members as usize == self.roster.len()
            && self.roster.len() <= MAX_MEMBERS
            && self.roster.iter().all(|a| valid_text(a, 24))
            && self.full == (self.roster.len() >= MAX_MEMBERS)
            && instant(&self.expires_at)
            && self.week.valid()
            && self.shared == ["totalTokens", "estimatedValueMicros", "activeDays", "tiles"];
        if ok {
            Ok(())
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
}

fn body(value: &impl Serialize) -> Result<Option<Zeroizing<Vec<u8>>>, Error> {
    serde_json::to_vec(value)
        .map(|bytes| Some(Zeroizing::new(bytes)))
        .map_err(|_| Error::InvalidRequest)
}
#[derive(Serialize)]
struct Empty {}

impl Transport {
    fn league_json<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        token: &ServiceToken,
        payload: Option<Zeroizing<Vec<u8>>>,
    ) -> Result<T, Error> {
        let url = self
            .origin
            .join(path)
            .map_err(|_| Error::InvalidConfiguration)?;
        self.json(method, url, Some(token), payload, "application/json")
    }
}

impl BoardClient {
    pub fn leagues(&self, token: &ServiceToken) -> Result<Vec<LeagueSummary>, Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            leagues: Vec<LeagueSummary>,
        }
        let reply: Reply = self
            .transport()?
            .league_json(Method::GET, "v1/leagues", token, None)?;
        let ok = reply.leagues.len() <= 10
            && reply.leagues.iter().all(|l| {
                valid_text(&l.name, 40)
                    && valid_text(&l.alias, 24)
                    && (1..=MAX_MEMBERS as u64).contains(&l.members)
            });
        if ok {
            Ok(reply.leagues)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    pub fn create_league(
        &self,
        token: &ServiceToken,
        name: &str,
        alias: &str,
    ) -> Result<LeagueName, Error> {
        if !valid_text(name, 40) || !valid_text(alias, 24) {
            return Err(Error::InvalidRequest);
        }
        #[derive(Serialize)]
        struct Input<'a> {
            name: &'a str,
            alias: &'a str,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            league: LeagueName,
        }
        let reply: Reply = self.transport()?.league_json(
            Method::POST,
            "v1/leagues",
            token,
            body(&Input { name, alias })?,
        )?;
        if reply.league.name == name {
            Ok(reply.league)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    /// The current UTC week, or the Monday of one of the three weeks before it.
    pub fn league_standings(
        &self,
        token: &ServiceToken,
        league: &LeagueId,
        week: Option<&str>,
    ) -> Result<LeagueStandings, Error> {
        let mut path = format!("v1/leagues/{}", league.as_str());
        if let Some(week) = week {
            date(week).ok_or(Error::InvalidRequest)?;
            path.push_str(&format!("?week={week}"));
        }
        let reply: LeagueStandings =
            self.transport()?
                .league_json(Method::GET, &path, token, None)?;
        reply.validate(league)?;
        if week.is_some_and(|w| w != reply.week.start) {
            return Err(Error::UnexpectedResponse);
        }
        Ok(reply)
    }
    pub fn invite(&self, token: &ServiceToken, league: &LeagueId) -> Result<Invitation, Error> {
        let path = format!("v1/leagues/{}/invites", league.as_str());
        let reply: Invitation =
            self.transport()?
                .league_json(Method::POST, &path, token, body(&Empty {})?)?;
        if instant(&reply.expires_at) {
            Ok(reply)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    pub fn preview_invite(
        &self,
        token: &ServiceToken,
        code: &InviteCode,
    ) -> Result<InvitePreview, Error> {
        #[derive(Serialize)]
        struct Input<'a> {
            code: &'a str,
        }
        let reply: InvitePreview = self.transport()?.league_json(
            Method::POST,
            "v1/invites/preview",
            token,
            body(&Input {
                code: code.expose(),
            })?,
        )?;
        reply.validate()?;
        Ok(reply)
    }
    pub fn accept_invite(
        &self,
        token: &ServiceToken,
        code: &InviteCode,
        alias: &str,
    ) -> Result<LeagueName, Error> {
        if !valid_text(alias, 24) {
            return Err(Error::InvalidRequest);
        }
        #[derive(Serialize)]
        struct Input<'a> {
            code: &'a str,
            alias: &'a str,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            league: LeagueName,
        }
        let reply: Reply = self.transport()?.league_json(
            Method::POST,
            "v1/invites/accept",
            token,
            body(&Input {
                code: code.expose(),
                alias,
            })?,
        )?;
        if reply.league.valid() {
            Ok(reply.league)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    pub fn decline_invite(&self, token: &ServiceToken, code: &InviteCode) -> Result<(), Error> {
        #[derive(Serialize)]
        struct Input<'a> {
            code: &'a str,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            declined: bool,
        }
        let reply: Reply = self.transport()?.league_json(
            Method::POST,
            "v1/invites/decline",
            token,
            body(&Input {
                code: code.expose(),
            })?,
        )?;
        if reply.declined {
            Ok(())
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    pub fn leave_league(&self, token: &ServiceToken, league: &LeagueId) -> Result<(), Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            left: bool,
        }
        let path = format!("v1/leagues/{}/leave", league.as_str());
        let reply: Reply =
            self.transport()?
                .league_json(Method::POST, &path, token, body(&Empty {})?)?;
        if reply.left {
            Ok(())
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    /// Organizer removal, a block, or a report with a fixed reason. Each names one visible alias.
    pub fn member_action(
        &self,
        token: &ServiceToken,
        league: &LeagueId,
        alias: &str,
        action: MemberAction,
    ) -> Result<(), Error> {
        if !valid_text(alias, 24) {
            return Err(Error::InvalidRequest);
        }
        #[derive(Serialize)]
        struct Input<'a> {
            alias: &'a str,
            #[serde(skip_serializing_if = "Option::is_none")]
            reason: Option<&'static str>,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Reply {
            #[serde(alias = "blocked", alias = "reported")]
            removed: bool,
        }
        let (verb, reason) = match action {
            MemberAction::Remove => ("remove", None),
            MemberAction::Block => ("block", None),
            MemberAction::Report(reason) => ("report", Some(reason.as_str())),
        };
        let path = format!("v1/leagues/{}/{verb}", league.as_str());
        let reply: Reply = self.transport()?.league_json(
            Method::POST,
            &path,
            token,
            body(&Input { alias, reason })?,
        )?;
        if reply.removed {
            Ok(())
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    /// Whether the account appears on public Rank. Leagues never depend on it.
    pub fn listing(&self, token: &ServiceToken) -> Result<bool, Error> {
        self.listing_status(token).map(|(listed, _)| listed)
    }
    /// Returns `(listed, profile_public)` from `GET /v1/listing`.
    pub fn listing_status(&self, token: &ServiceToken) -> Result<(bool, bool), Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields, rename_all = "camelCase")]
        struct Reply {
            listed: bool,
            profile_public: bool,
        }
        let reply: Reply = self
            .transport()?
            .league_json(Method::GET, "v1/listing", token, None)?;
        Ok((reply.listed, reply.profile_public))
    }
    /// Sets whether `/u/<login>` is publicly visible (`POST /v1/profile`).
    pub fn set_profile(&self, token: &ServiceToken, public: bool) -> Result<bool, Error> {
        #[derive(Serialize, Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Profile {
            public: bool,
        }
        let reply: Profile = self.transport()?.league_json(
            Method::POST,
            "v1/profile",
            token,
            body(&Profile { public })?,
        )?;
        if reply.public == public {
            Ok(public)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
    pub fn set_listing(&self, token: &ServiceToken, listed: bool) -> Result<bool, Error> {
        #[derive(Serialize, Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Listing {
            listed: bool,
        }
        let reply: Listing = self.transport()?.league_json(
            Method::POST,
            "v1/listing",
            token,
            body(&Listing { listed })?,
        )?;
        if reply.listed == listed {
            Ok(listed)
        } else {
            Err(Error::UnexpectedResponse)
        }
    }
}

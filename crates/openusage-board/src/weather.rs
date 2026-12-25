//! Community Capacity Weather (WB-29, SC-041). A vote holds a group and a yes or no only.
use serde::{Deserialize, Serialize};

const PROVIDERS: [&str; 12] = [
    "codex",
    "claude",
    "gemini",
    "antigravity",
    "github-copilot",
    "kiro",
    "openrouter",
    "glm",
    "deepseek",
    "kimi",
    "minimax",
    "cline",
];

/// Provider, plan and window length. Plans are lower case, as the service groups them.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WeatherGroup {
    pub provider: String,
    pub plan: String,
    pub minutes: u32,
}
impl WeatherGroup {
    pub fn new(provider: &str, plan: &str, minutes: u32) -> Option<Self> {
        let plan = plan.trim().to_ascii_lowercase();
        let first = plan.chars().next()?;
        (PROVIDERS.contains(&provider)
            && first.is_ascii_alphanumeric()
            && plan.len() <= 32
            && plan
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || " ._+-".contains(c))
            && (1..=44_640).contains(&minutes))
        .then(|| Self {
            provider: provider.into(),
            plan,
            minutes,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct WeatherVote {
    #[serde(flatten)]
    pub group: WeatherGroup,
    pub unusual: bool,
}

/// What the service may publish: no count below its minimums and no person.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all_fields = "camelCase", tag = "status")]
pub enum WeatherReport {
    #[serde(rename = "not_enough")]
    NotEnough,
    #[serde(rename = "reported")]
    Reported {
        block_start: String,
        share_percent: u8,
        unusual: Option<bool>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WeatherReply {
    provider: String,
    plan: String,
    minutes: u32,
    status: String,
    block_start: Option<String>,
    share_percent: Option<u8>,
    #[serde(default, deserialize_with = "nullable")]
    unusual: Option<Option<bool>>,
}
fn nullable<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<bool>>, D::Error> {
    Option::<bool>::deserialize(d).map(Some)
}
impl WeatherReply {
    pub(crate) fn validate(self, group: &WeatherGroup) -> Option<WeatherReport> {
        if self.provider != group.provider
            || self.plan != group.plan
            || self.minutes != group.minutes
        {
            return None;
        }
        match (
            self.status.as_str(),
            self.block_start,
            self.share_percent,
            self.unusual,
        ) {
            ("not_enough", None, None, None) => Some(WeatherReport::NotEnough),
            ("reported", Some(start), Some(share), Some(unusual))
                if share <= 100 && share % 5 == 0 && start.parse::<jiff::Timestamp>().is_ok() =>
            {
                Some(WeatherReport::Reported {
                    block_start: start,
                    share_percent: share,
                    unusual,
                })
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn groups_follow_the_service_rules() {
        assert_eq!(
            WeatherGroup::new("codex", " Plus ", 300).unwrap().plan,
            "plus"
        );
        assert!(WeatherGroup::new("other", "plus", 300).is_none());
        assert!(WeatherGroup::new("codex", "", 300).is_none());
        assert!(WeatherGroup::new("codex", "plus/team", 300).is_none());
        assert!(WeatherGroup::new("codex", "plus", 0).is_none());
    }
    #[test]
    fn replies_must_match_the_group_and_the_publishing_rules() {
        let group = WeatherGroup::new("codex", "plus", 300).unwrap();
        let parse = |text: &str| {
            serde_json::from_str::<WeatherReply>(text)
                .unwrap()
                .validate(&group)
        };
        assert_eq!(
            parse(r#"{"provider":"codex","plan":"plus","minutes":300,"status":"not_enough"}"#),
            Some(WeatherReport::NotEnough)
        );
        assert_eq!(
            parse(
                r#"{"provider":"codex","plan":"plus","minutes":300,"status":"reported","blockStart":"2026-12-17T12:00:00.000Z","sharePercent":35,"unusual":null}"#
            ),
            Some(WeatherReport::Reported {
                block_start: "2026-12-17T12:00:00.000Z".into(),
                share_percent: 35,
                unusual: None
            })
        );
        assert_eq!(
            parse(
                r#"{"provider":"codex","plan":"plus","minutes":300,"status":"reported","blockStart":"2026-12-17T12:00:00.000Z","sharePercent":33,"unusual":true}"#
            ),
            None
        );
        assert_eq!(
            parse(r#"{"provider":"codex","plan":"pro","minutes":300,"status":"not_enough"}"#),
            None
        );
        assert_eq!(
            parse(
                r#"{"provider":"codex","plan":"plus","minutes":300,"status":"reported","sharePercent":35,"unusual":true}"#
            ),
            None
        );
    }

    #[test]
    fn report_serializes_as_the_renderer_contract() {
        let reported = WeatherReport::Reported {
            block_start: "2026-12-17T15:00:00.000Z".into(),
            share_percent: 40,
            unusual: None,
        };
        assert_eq!(
            serde_json::to_value(&reported).unwrap(),
            serde_json::json!({"status": "reported", "blockStart": "2026-12-17T15:00:00.000Z", "sharePercent": 40, "unusual": null})
        );
        assert_eq!(
            serde_json::to_value(WeatherReport::NotEnough).unwrap(),
            serde_json::json!({"status": "not_enough"})
        );
    }
}

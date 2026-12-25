//! Narrow preferences IPC. Queuing and submission remain Rust-owned.
use super::*;
use openusage_storage::{
    AlertQuietHours, OperationalAlertPreferences, ResetAlertOverride, ResetAlertPreferences,
    ThresholdAlertPreferences,
};
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NotificationPreferences {
    reset: ResetNotificationPreferences,
    usage: ThresholdNotificationPreferences,
    authentication: ThresholdNotificationPreferences,
    collection_failure: ThresholdNotificationPreferences,
}

#[derive(Clone, Debug, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ThresholdNotificationPreferences {
    enabled: bool,
    profile_overrides: Vec<ProfileOverride>,
}

#[derive(Clone, Debug, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResetNotificationPreferences {
    enabled: bool,
    time_zone: String,
    quiet_enabled: bool,
    quiet_start: String,
    quiet_end: String,
    profile_overrides: Vec<ProfileOverride>,
}
#[derive(Clone, Debug, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileOverride {
    profile_id: String,
    enabled: bool,
}
fn minute(value: &str) -> Result<u16, CommandError> {
    let bytes = value.as_bytes();
    if bytes.len() != 5
        || bytes[2] != b':'
        || ![bytes[0], bytes[1], bytes[3], bytes[4]]
            .iter()
            .all(u8::is_ascii_digit)
    {
        return Err(CommandError::InvalidArguments);
    }
    let hour = u16::from(bytes[0] - b'0') * 10 + u16::from(bytes[1] - b'0');
    let minute = u16::from(bytes[3] - b'0') * 10 + u16::from(bytes[4] - b'0');
    if hour > 23 || minute > 59 {
        return Err(CommandError::InvalidArguments);
    }
    Ok(hour * 60 + minute)
}
impl TryFrom<ResetNotificationPreferences> for ResetAlertPreferences {
    type Error = CommandError;
    fn try_from(value: ResetNotificationPreferences) -> Result<Self, Self::Error> {
        if value.profile_overrides.len() > 100 || value.time_zone.len() > 128 {
            return Err(CommandError::InvalidArguments);
        }
        let start_minute = minute(&value.quiet_start)?;
        let end_minute = minute(&value.quiet_end)?;
        if start_minute == end_minute {
            return Err(CommandError::InvalidArguments);
        }
        Ok(Self {
            enabled: value.enabled,
            quiet_enabled: value.quiet_enabled,
            quiet_hours: AlertQuietHours {
                time_zone: value.time_zone,
                start_minute,
                end_minute,
            },
            profile_overrides: value
                .profile_overrides
                .into_iter()
                .map(|item| ResetAlertOverride {
                    profile_id: item.profile_id,
                    enabled: item.enabled,
                })
                .collect(),
        })
    }
}
impl From<ResetAlertPreferences> for ResetNotificationPreferences {
    fn from(value: ResetAlertPreferences) -> Self {
        Self {
            enabled: value.enabled,
            quiet_enabled: value.quiet_enabled,
            time_zone: value.quiet_hours.time_zone,
            quiet_start: format!(
                "{:02}:{:02}",
                value.quiet_hours.start_minute / 60,
                value.quiet_hours.start_minute % 60
            ),
            quiet_end: format!(
                "{:02}:{:02}",
                value.quiet_hours.end_minute / 60,
                value.quiet_hours.end_minute % 60
            ),
            profile_overrides: value
                .profile_overrides
                .into_iter()
                .map(|item| ProfileOverride {
                    profile_id: item.profile_id,
                    enabled: item.enabled,
                })
                .collect(),
        }
    }
}
impl From<OperationalAlertPreferences> for ThresholdNotificationPreferences {
    fn from(value: OperationalAlertPreferences) -> Self {
        Self {
            enabled: value.enabled,
            profile_overrides: value
                .profile_overrides
                .into_iter()
                .map(|item| ProfileOverride {
                    profile_id: item.profile_id,
                    enabled: item.enabled,
                })
                .collect(),
        }
    }
}
impl TryFrom<ThresholdNotificationPreferences> for OperationalAlertPreferences {
    type Error = CommandError;
    fn try_from(value: ThresholdNotificationPreferences) -> Result<Self, Self::Error> {
        if value.profile_overrides.len() > 100 {
            return Err(CommandError::InvalidArguments);
        }
        Ok(Self {
            enabled: value.enabled,
            profile_overrides: value
                .profile_overrides
                .into_iter()
                .map(|item| ResetAlertOverride {
                    profile_id: item.profile_id,
                    enabled: item.enabled,
                })
                .collect(),
        })
    }
}
impl Workspace {
    pub fn load_notification_preferences(&self) -> Result<NotificationPreferences, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let usage = storage
            .load_threshold_alert_preferences()
            .map_err(|_| CommandError::StorageUnavailable)?;
        Ok(NotificationPreferences {
            reset: self.load_reset_notification_preferences()?,
            usage: OperationalAlertPreferences {
                enabled: usage.enabled,
                profile_overrides: usage.profile_overrides,
            }
            .into(),
            authentication: storage
                .load_authentication_alert_preferences()
                .map_err(|_| CommandError::StorageUnavailable)?
                .into(),
            collection_failure: storage
                .load_collection_failure_alert_preferences()
                .map_err(|_| CommandError::StorageUnavailable)?
                .into(),
        })
    }
    pub fn save_notification_preferences(
        &mut self,
        preferences: NotificationPreferences,
    ) -> Result<NotificationPreferences, CommandError> {
        let reset = preferences.reset.try_into()?;
        let usage: OperationalAlertPreferences = preferences.usage.try_into()?;
        let usage = ThresholdAlertPreferences {
            enabled: usage.enabled,
            profile_overrides: usage.profile_overrides,
        };
        let authentication = preferences.authentication.try_into()?;
        let collection = preferences.collection_failure.try_into()?;
        self.storage
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .save_notification_preferences(&reset, &usage, &authentication, &collection)
            .map_err(|error| match error {
                StorageError::InvalidAlertPreferences => CommandError::InvalidArguments,
                _ => CommandError::StorageUnavailable,
            })?;
        self.load_notification_preferences()
    }

    /// The time zone and the minute of the day when a pause until the morning ends.
    pub(crate) fn morning(&self) -> Result<(String, u16), CommandError> {
        let saved = self
            .storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_reset_alert_preferences()
            .map_err(|_| CommandError::StorageUnavailable)?;
        let minute = if saved.quiet_enabled {
            saved.quiet_hours.end_minute
        } else {
            8 * 60
        };
        Ok((saved.quiet_hours.time_zone, minute))
    }

    pub fn load_reset_notification_preferences(
        &self,
    ) -> Result<ResetNotificationPreferences, CommandError> {
        self.storage
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_reset_alert_preferences()
            .map(Into::into)
            .map_err(|_| CommandError::StorageUnavailable)
    }
    pub fn save_reset_notification_preferences(
        &mut self,
        preferences: ResetNotificationPreferences,
    ) -> Result<ResetNotificationPreferences, CommandError> {
        let preferences = preferences.try_into()?;
        let storage = self.storage.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        storage
            .save_reset_alert_preferences(&preferences)
            .map_err(|error| match error {
                StorageError::InvalidAlertPreferences => CommandError::InvalidArguments,
                _ => CommandError::StorageUnavailable,
            })?;
        self.load_reset_notification_preferences()
    }
}

pub(crate) enum ClaimedNotification {
    Quota {
        event_id: String,
        attempt_id: String,
        notification: Option<crate::notifications::ResetNotification>,
    },
    Workbench {
        event_id: String,
        notification: Option<crate::notifications::ResetNotification>,
    },
}

impl ClaimedNotification {
    pub(crate) fn deliver(
        &self,
        sink: &crate::notifications::NotificationSink,
    ) -> crate::notifications::DeliveryOutcome {
        let notification = match self {
            Self::Quota { notification, .. } | Self::Workbench { notification, .. } => {
                notification.as_ref()
            }
        };
        match notification {
            Some(notification) => sink.submit(notification),
            None => crate::notifications::DeliveryOutcome::Rejected,
        }
    }
}

impl Workspace {
    /// Atomically claims one eligible notification under the workspace lock so delivery
    /// runs outside the mutex (B4) and failed post-expiry snooze suppression never wedges
    /// fresh reminders or replays snoozed ones (B12).
    pub(crate) fn claim_next_notification(&mut self) -> Option<ClaimedNotification> {
        let now = crate::restore::timestamp(self.wall_time())?;
        let live = self.live_quota_ids();
        let storage = self.storage.as_mut()?;
        let mut not_before = None;
        if let Some(until) = crate::snooze::until() {
            let until_str = until.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
            let recorded = storage.suppress_snoozed(&now, &until_str, &live).is_ok();
            let snoozed = now.parse::<jiff::Timestamp>().is_ok_and(|now| now < until);
            if snoozed {
                return None;
            }
            if recorded {
                crate::snooze::finish(until);
            } else {
                // Retry suppression on later ticks while delivering only post-snooze events.
                not_before = Some(until_str);
            }
        }
        let event = match storage.claim_notification_since(&now, not_before.as_deref()) {
            Ok(Some(event)) => event,
            Ok(None) => {
                return self.claim_workbench_event(&now, not_before.as_deref());
            }
            Err(_) => return None,
        };
        let (event_id, attempt_id, notification) = match event {
            openusage_storage::PendingNotification::Quota(event) => {
                let notification = crate::notifications::ResetNotification::new(
                    &event.event_id,
                    &event.profile_id,
                    &event.profile_label,
                    event.window_duration_mins,
                    &event.evidence_at_utc,
                    event.threshold_percent,
                )
                .ok();
                (event.event_id, event.attempt_id, notification)
            }
            openusage_storage::PendingNotification::Operational(event) => {
                let notification =
                    crate::notifications::ResetNotification::operational(&event).ok();
                (event.event_id, event.attempt_id, notification)
            }
        };
        Some(ClaimedNotification::Quota {
            event_id,
            attempt_id,
            notification,
        })
    }

    pub(crate) fn finish_claimed_notification(
        &mut self,
        claimed: ClaimedNotification,
        outcome: crate::notifications::DeliveryOutcome,
    ) {
        use crate::notifications::DeliveryOutcome;
        // A request can reach the OS before its acknowledgement is lost.
        // Its durable uncertain receipt prevents automatic replay.
        if outcome == DeliveryOutcome::Uncertain {
            return;
        }
        let Some(storage) = self.storage.as_mut() else {
            return;
        };
        match claimed {
            ClaimedNotification::Quota {
                event_id,
                attempt_id,
                ..
            } => {
                let completion = match outcome {
                    DeliveryOutcome::Accepted => openusage_storage::NotificationOutcome::Submitted,
                    DeliveryOutcome::Unavailable | DeliveryOutcome::Rejected => {
                        openusage_storage::NotificationOutcome::Failed
                    }
                    DeliveryOutcome::Uncertain => return,
                };
                let _ = storage.complete_notification(&event_id, &attempt_id, completion);
            }
            ClaimedNotification::Workbench { event_id, .. } => {
                let _ = storage
                    .finish_workbench(&event_id, matches!(outcome, DeliveryOutcome::Accepted));
            }
        }
    }

    /// Returns true when a notification was claimed, regardless of delivery outcome.
    pub(crate) fn dispatch_next_reset_notification(
        &mut self,
        sink: &crate::notifications::NotificationSink,
    ) -> bool {
        let Some(claimed) = self.claim_next_notification() else {
            return false;
        };
        let outcome = claimed.deliver(sink);
        self.finish_claimed_notification(claimed, outcome);
        true
    }

    pub(crate) fn drain_notifications(&mut self) {
        let sink = crate::notifications::NotificationSink::default();
        for _ in 0..16 {
            if !self.dispatch_next_reset_notification(&sink) {
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quiet_times_are_exact_and_preferences_reject_extra_fields() {
        for value in ["0:00", "24:00", "23:60", "22:00:00", " 22:00", "２２:00"] {
            assert!(minute(value).is_err());
        }
        assert_eq!(minute("22:00"), Ok(1320));
        assert_eq!(minute("08:00"), Ok(480));
        let valid = serde_json::json!({"enabled":true,"timeZone":"Europe/London","quietEnabled":true,"quietStart":"22:00","quietEnd":"08:00","profileOverrides":[]});
        let parsed: ResetNotificationPreferences = serde_json::from_value(valid.clone()).unwrap();
        let domain: ResetAlertPreferences = parsed.clone().try_into().unwrap();
        assert_eq!(ResetNotificationPreferences::from(domain), parsed);
        let mut extra = valid.clone();
        extra["path"] = serde_json::json!("/external");
        assert!(serde_json::from_value::<ResetNotificationPreferences>(extra).is_err());
        let mut wrong = valid;
        wrong["enabled"] = serde_json::json!([true]);
        assert!(serde_json::from_value::<ResetNotificationPreferences>(wrong).is_err());
    }
}

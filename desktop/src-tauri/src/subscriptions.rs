//! Strict subscription commands. The workspace lock covers each storage transaction.
use crate::workspace::subscriptions::{
    SavedSubscription, SubscriptionDeletion, SubscriptionInput, SubscriptionsView,
};
use crate::{Request, WorkspaceService, arguments, workspace::CommandError};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListArgs {
    profile_id: String,
    after_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateArgs {
    profile_id: String,
    input: SubscriptionInput,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateArgs {
    profile_id: String,
    subscription_id: String,
    expected_revision: String,
    input: SubscriptionInput,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ArchiveArgs {
    profile_id: String,
    subscription_id: String,
    expected_revision: String,
    archived: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteArgs {
    profile_id: String,
    subscription_id: String,
    expected_revision: String,
    confirmed: bool,
}

pub fn list_subscriptions(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SubscriptionsView, CommandError> {
    let args: ListArgs = arguments(&request)?;
    service.access(|w| w.list_subscriptions(&args.profile_id, args.after_id.as_deref()))
}
pub fn create_subscription(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SavedSubscription, CommandError> {
    let args: CreateArgs = arguments(&request)?;
    service.access(|w| w.create_subscription(&args.profile_id, args.input))
}
pub fn update_subscription(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SavedSubscription, CommandError> {
    let args: UpdateArgs = arguments(&request)?;
    service.access(|w| {
        w.update_subscription(
            &args.profile_id,
            &args.subscription_id,
            &args.expected_revision,
            args.input,
        )
    })
}
pub fn set_subscription_archived(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SavedSubscription, CommandError> {
    let args: ArchiveArgs = arguments(&request)?;
    service.access(|w| {
        w.set_subscription_archived(
            &args.profile_id,
            &args.subscription_id,
            &args.expected_revision,
            args.archived,
        )
    })
}
pub fn delete_subscription(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<SubscriptionDeletion, CommandError> {
    let args: DeleteArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    service.access(|w| {
        w.delete_subscription(
            &args.profile_id,
            &args.subscription_id,
            &args.expected_revision,
        )
    })
}

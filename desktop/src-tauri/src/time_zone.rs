use crate::{Request, WorkspaceService, arguments, workspace::CommandError};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Args {
    time_zone: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeZone {
    time_zone: String,
}

fn access(service: &WorkspaceService, value: Option<String>) -> Result<TimeZone, CommandError> {
    service.access(|workspace| {
        Ok(TimeZone {
            time_zone: workspace.time_zone(value.as_deref())?,
        })
    })
}
pub fn load_time_zone(
    _: Request<'_>,
    service: &WorkspaceService,
) -> Result<TimeZone, CommandError> {
    access(service, None)
}
pub fn set_time_zone(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<TimeZone, CommandError> {
    let args: Args = arguments(&request)?;
    if !openusage_storage::valid_time_zone(&args.time_zone) {
        return Err(CommandError::InvalidArguments);
    }
    access(service, Some(args.time_zone))
}

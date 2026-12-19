//! Independent period totals for the additional tools under SC-022.

use crate::agent_report::{
    ModelDetail, TokenDetails, add, bounded, inconsistent, measured, merge_measured, model_name,
    model_names, shape,
};
use crate::report::{MAX_ROWS, Report, ReportError, Sum, counts, micros, valid_date};
use crate::tools::{SessionShape, tool};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UsagePeriod {
    /// A scanner day in the zone supplied by the caller. No activity time is inferred.
    Day(String),
    Unplaced,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentPeriod {
    pub period: UsagePeriod,
    pub total_tokens: u64,
    pub details: TokenDetails,
    pub estimated_value_micros: Option<u64>,
    pub models: Vec<ModelDetail>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentPeriodReport {
    pub tool: &'static str,
    /// Independent scanner total. Session totals must never be added to this value.
    pub total_tokens: u64,
    pub details: TokenDetails,
    pub estimated_value_micros: Option<u64>,
    pub models: Vec<ModelDetail>,
    pub periods: Vec<AgentPeriod>,
}

/// Reads daily-by-agent JSON. Rows dated before 2000 merge into one unplaced period.
/// Empty reports return None. The caller owns the pinned zone and consented scan scope.
/// This parser does not run the scanner, save data, or qualify a tool for enablement.
pub fn parse_agent_periods(
    id: &str,
    bytes: &[u8],
) -> Result<Option<AgentPeriodReport>, ReportError> {
    let tool = tool(id)
        .filter(|tool| tool.session_shape == Some(SessionShape::Agent))
        .ok_or_else(|| shape("no common period report for this tool"))?;
    let policy = tool
        .agent_report
        .as_ref()
        .ok_or_else(|| shape("missing report policy"))?;
    let report: Report =
        serde_json::from_slice(bytes).map_err(|error| shape(&error.to_string()))?;
    if report.daily.len() > MAX_ROWS {
        return Err(shape("too many days"));
    }
    let mut periods = Vec::new();
    let mut grand = Sum::default();
    let mut total = 0;
    let mut previous: Option<&str> = None;
    let mut model_count = 0usize;
    let mut unpriced = BTreeSet::new();
    let mut models: BTreeMap<String, ModelDetail> = BTreeMap::new();
    let mut all_models_attributed = true;
    // The scanner dates a record without a timestamp as 1970-01-01, or 1969-12-31 in a
    // zone west of UTC. That date is a placeholder. Merge these rows into one unplaced period.
    let mut unplaced_total: Option<u64> = None;
    let mut unplaced_models: BTreeMap<String, ModelDetail> = BTreeMap::new();
    let mut unplaced_attributed = true;
    for day in &report.daily {
        if day.agent != "all"
            || !valid_date(&day.period)
            || previous.is_some_and(|previous| previous >= day.period.as_str())
            || day.metadata.agents != [id]
            || day.agents.len() != 1
        {
            return Err(shape("day metadata or order"));
        }
        let agent = &day.agents[0];
        // ccusage can order the same model names differently at the two levels.
        // Validate both lists independently so duplicates still fail.
        let used = model_names(&agent.models_used, policy)?;
        if agent.agent != id
            || agent.input_tokens != day.input_tokens
            || agent.output_tokens != day.output_tokens
            || agent.cache_creation_tokens != day.cache_creation_tokens
            || agent.cache_read_tokens != day.cache_read_tokens
            || agent.total_tokens != day.total_tokens
            || agent.total_cost != day.total_cost
            || agent.model_breakdowns != day.model_breakdowns
            || used != model_names(&day.models_used, policy)?
        {
            return Err(inconsistent("day and tool details disagree"));
        }
        let stated = counts(
            agent.input_tokens,
            agent.output_tokens,
            agent.cache_creation_tokens,
            agent.cache_read_tokens,
        )?;
        bounded(agent.total_tokens, stated)?;
        micros(agent.total_cost)?;
        let mut seen = BTreeSet::new();
        let mut subtotal = Sum::default();
        let mut details = Vec::new();
        let mut day_unpriced = false;
        let mut resolved_day_unpriced = false;
        let mut resolved_day_cost: u64 = 0;
        for model in &agent.model_breakdowns {
            model_count += 1;
            if model_count > MAX_ROWS {
                return Err(shape("too many model rows"));
            }
            let name = model_name(&model.model_name, policy)?;
            if !seen.insert(name.clone()) {
                return Err(shape("repeated model"));
            }
            let sum = counts(
                model.input_tokens,
                model.output_tokens,
                model.cache_creation_tokens,
                model.cache_read_tokens,
            )?;
            subtotal.add(sum)?;
            let cost = micros(model.cost)?;
            let mut resolved_cost = (!model.missing_pricing).then_some(cost);
            if model.missing_pricing {
                unpriced.insert(name.clone());
                day_unpriced = true;
                resolved_cost = crate::pricing::estimate_micros(
                    tool.id.as_str(),
                    &name,
                    sum.input,
                    sum.output,
                    sum.write,
                    sum.read,
                )
                .map(|est| est.micros);
            }
            if let Some(c) = resolved_cost {
                resolved_day_cost = resolved_day_cost.saturating_add(c);
            } else {
                resolved_day_unpriced = true;
            }
            details.push(ModelDetail {
                model: name,
                total_tokens: Some(sum.total()?),
                details: if policy.measured_details {
                    measured(sum, None)?
                } else {
                    TokenDetails::default()
                },
                estimated_value_micros: policy.measured_details.then_some(resolved_cost).flatten(),
            });
        }
        if seen != used
            || subtotal.input > stated.input
            || subtotal.output > stated.output
            || subtotal.write > stated.write
            || subtotal.read > stated.read
        {
            return Err(inconsistent("model details disagree with the day"));
        }
        let complete = subtotal.total()? == agent.total_tokens;
        all_models_attributed &= complete;
        let placeholder = day.period.as_str() < "2000-01-01";
        for model in &mut details {
            if !complete {
                model.total_tokens = None;
            }
            merge_model(&mut models, model)?;
            if placeholder {
                merge_model(&mut unplaced_models, model)?;
            }
        }
        grand.add(stated)?;
        total = add(total, agent.total_tokens)?;
        previous = Some(&day.period);
        if placeholder {
            unplaced_total = Some(add(unplaced_total.unwrap_or(0), agent.total_tokens)?);
            unplaced_attributed &= complete;
            continue;
        }
        periods.push(AgentPeriod {
            period: UsagePeriod::Day(day.period.clone()),
            total_tokens: agent.total_tokens,
            details: if policy.measured_details {
                measured(stated, Some(agent.total_tokens))?
            } else {
                TokenDetails::default()
            },
            estimated_value_micros: if !policy.measured_details || resolved_day_unpriced {
                None
            } else if !day_unpriced {
                Some(micros(agent.total_cost)?)
            } else {
                Some(resolved_day_cost)
            },
            models: details,
        });
    }
    if let Some(total_tokens) = unplaced_total {
        if !unplaced_attributed {
            for model in unplaced_models.values_mut() {
                model.total_tokens = None;
            }
        }
        periods.insert(
            0,
            AgentPeriod {
                period: UsagePeriod::Unplaced,
                total_tokens,
                details: TokenDetails::default(),
                estimated_value_micros: None,
                models: unplaced_models.into_values().collect(),
            },
        );
    }
    let stated = counts(
        report.totals.input_tokens,
        report.totals.output_tokens,
        report.totals.cache_creation_tokens,
        report.totals.cache_read_tokens,
    )?;
    bounded(report.totals.total_tokens, stated)?;
    micros(report.totals.total_cost)?;
    if grand != stated
        || total != report.totals.total_tokens
        || model_names(&report.totals.unpriced_models, policy)? != unpriced
    {
        return Err(inconsistent("report totals"));
    }
    if periods.is_empty() {
        if report.totals.total_cost != 0.0 {
            return Err(inconsistent("empty report"));
        }
        return Ok(None);
    }
    if !all_models_attributed {
        for model in models.values_mut() {
            model.total_tokens = None;
        }
    }
    let all_periods_priced = !periods.is_empty()
        && periods
            .iter()
            .filter(|p| !matches!(p.period, UsagePeriod::Unplaced))
            .all(|p| p.estimated_value_micros.is_some());
    let resolved_total_micros = if !policy.measured_details || !all_periods_priced {
        None
    } else if unpriced.is_empty() {
        Some(micros(report.totals.total_cost)?)
    } else {
        periods
            .iter()
            .filter(|p| !matches!(p.period, UsagePeriod::Unplaced))
            .try_fold(0u64, |acc, p| acc.checked_add(p.estimated_value_micros?))
    };
    Ok(Some(AgentPeriodReport {
        tool: tool.id.as_str(),
        total_tokens: total,
        details: if policy.measured_details {
            measured(grand, Some(total))?
        } else {
            TokenDetails::default()
        },
        estimated_value_micros: resolved_total_micros,
        models: models.into_values().collect(),
        periods,
    }))
}

fn merge_model(
    models: &mut BTreeMap<String, ModelDetail>,
    model: &ModelDetail,
) -> Result<(), ReportError> {
    if let Some(saved) = models.get_mut(&model.model) {
        saved.total_tokens = match saved.total_tokens.zip(model.total_tokens) {
            Some((a, b)) => Some(add(a, b)?),
            None => None,
        };
        merge_measured(saved, model)?;
    } else {
        models.insert(model.model.clone(), model.clone());
    }
    Ok(())
}

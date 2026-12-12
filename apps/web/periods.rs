//! Bounded browser arithmetic. No imports, heap buffers, pointers or service calls.
//! One short-lived Wasm instance per comparison. Feed decimal digits and read
//! groups of nine digits, each exactly representable in the browser.
use std::cell::Cell;

#[derive(Default, Clone, Copy)]
struct Periods {
    earlier: u128,
    later: u128,
    input: u128,
}

thread_local! { static PERIODS: Cell<Periods> = Cell::default(); }

#[unsafe(no_mangle)]
pub fn digit(n: u32) -> bool {
    let mut state = PERIODS.get();
    if n > 9 {
        return false;
    }
    let Some(value) = state
        .input
        .checked_mul(10)
        .and_then(|v| v.checked_add(n.into()))
    else {
        return false;
    };
    state.input = value;
    PERIODS.set(state);
    true
}

#[unsafe(no_mangle)]
pub fn accept(later: bool) -> bool {
    let mut state = PERIODS.get();
    let slot = if later {
        &mut state.later
    } else {
        &mut state.earlier
    };
    let Some(value) = slot.checked_add(state.input) else {
        return false;
    };
    *slot = value;
    state.input = 0;
    PERIODS.set(state);
    true
}

#[unsafe(no_mangle)]
pub fn direction() -> i32 {
    let s = PERIODS.get();
    s.later.cmp(&s.earlier) as i32
}

// Absolute relative change in tenths of a percent. A zero baseline or
// overflow is unavailable. Round half up only for the final display.
fn relative(diff: u128, baseline: u128) -> Option<u128> {
    let numerator = diff.checked_mul(1000)?;
    numerator.checked_add(baseline / 2)?.checked_div(baseline)
}

#[unsafe(no_mangle)]
pub fn group(kind: u32, index: u32) -> i32 {
    let s = PERIODS.get();
    let diff = s.later.abs_diff(s.earlier);
    let value = match kind {
        0 => s.earlier,
        1 => s.later,
        2 => diff,
        3 => match relative(diff, s.earlier) {
            Some(result) => result,
            None => return -1,
        },
        _ => return -1,
    };
    if index > 4 {
        return -1;
    }
    ((value / 1_000_000_000u128.pow(index)) % 1_000_000_000) as i32
}

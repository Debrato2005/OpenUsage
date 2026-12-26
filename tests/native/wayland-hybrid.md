# Linux renderer acceptance

Run `bash tests/acceptance.sh native=wayland-hybrid,linux-env` as an unprivileged
user. Record the journey time against the runner's 300 s limit. The frozen
runner builds all verifiers for unlisted journeys. Each ordinary case uses
private Xvfb and checks workspace readiness, a visible heading and every
WebKitWebProcess environment. The two tray cases launch directly and check
the mapped dashboard and content processes on both sides of a full teardown.

Default leaves WEBKIT_DISABLE_DMABUF_RENDERER unset. Fallback sets it to 1
before WebKit starts. Frozen cases below live in [linux-env.mjs](linux-env.mjs).
All others live in [wayland-hybrid.mjs](wayland-hybrid.mjs).

| Path | Cases | Expected |
| --- | --- | --- |
| Successful import on higher or lower hybrid node | nvidia-active, intel-active, amd-active | Default |
| Successful import on NVIDIA alone | nvidia-only | Default |
| NVIDIA evidence without active observation | device-only, module-only, vendor-only, unknown-active, frozen wayland-nvidia | Fallback |
| No matching device or unidentifiable vendor | unmatched-active, unknown-vendor | Fallback |
| Failed import, with or without NVIDIA | failed-import, intel-import-failed, intel-only-failed | Fallback |
| Unsupported or invalid observation | unsupported-probe, empty, truncated, unexpected-result, extra-field | Fallback |
| Active node unusable despite another readable GPU | missing-active-node, intel-missing, directory-as-node, denied, read-only | Fallback |
| Explicit preference | user-disables, user-enables, frozen wayland-user-override | Preserve exact value |
| Failed import then success after tray reopen | reopen, reopen-explicit | Automatic 1 clears, explicit 1 stays |
| No Wayland display | x11-only | Default |
| No render nodes | frozen wayland-broken-dmabuf | Fallback |
| Healthy non-NVIDIA without observation | frozen wayland-healthy-non-nvidia | Default |

## Observation contract

Active means the render node WebKit will use for this display. Test DMA-BUF
import on the corresponding Wayland connection. The compositor's main device,
boot GPU and highest render number can all differ from WebKit's choice.
Only probe when creating a window without an explicit preference. A background
start or second launch that just activates an existing window must skip it.

Only under native-test with OPENUSAGE_NATIVE_GPU_ROOT set, regular files
represent nodes and dmabuf-probe supplies one line, for example
`renderD129 ok`. Only the exact two fields with outcome `ok` indicate success.
Apply the same device checks and policy to real and synthetic observations.
Require read/write access on the observed node. A missing observation alone
requires fallback only with NVIDIA evidence. An actual failed import on any
vendor requires fallback. A crashed or hung probe must yield fallback within
2 seconds. That deadline and caution for an unidentified vendor are reversible
engineering choices, not owner requirements.

## Required Step 4 evidence on real Wayland

Xvfb cannot prove presentation or import. Build the release desktop without
native-test. Use a private synthetic home, bus and test compositor, with the
same graphics devices as the measured laptop. In that isolated environment
run `env -u OPENUSAGE_NATIVE_GPU_ROOT -u WEBKIT_DISABLE_DMABUF_RENDERER "$desktop"`
with desktop set to the absolute executable path. Quit between runs. Record
the production probe's node and import outcome using local tracing. For each
fixture WebKitWebProcess PID inspect only the renderer key and render nodes.

```sh
tr '\0' '\n' < "/proc/$pid/environ" | grep '^WEBKIT_DISABLE_DMABUF_RENDERER='
readlink /proc/"$pid"/fd/* | grep '^/dev/dri/renderD'
```

- On the capable hybrid, require visible data, no key and the probed node
  among each content process's open render nodes. Repeat with native-test
  and no GPU root to prove it runs the production observation.
- Repeat on the NVIDIA host with WAYLAND_DISPLAY pointing to an absent socket
  and GDK_BACKEND=x11 on private Xvfb so a window can still open. Require
  fallback and visible data. Trace the failure and elapsed time.
- Plant a private OPENUSAGE_NATIVE_GPU_ROOT with a contradictory dmabuf-probe
  and synthetic devices. Repeat both release runs. Require unchanged decisions
  and no reads under the planted root. Trace background and duplicate launches
  for zero probes. Verify actual broken-device fallback when hardware permits.
- Compare the default release, explicit 0 control and Prototype 4 on ten
  synthetic accounts at 695×919 DPR 2 with motion enabled and matched load.
  Record startup, first visible response, transition completion and worst gap
  separately. Days, Year, Table and Total measured about 58/60/61/61 callbacks
  per second accelerated versus 10/7/11/12 disabled. Require visible content
  and at least 90% of the matched accelerated rate per view across the median
  of three runs. This relative margin is a proposed engineering check.
  Preserve SC-061 owner visual review.

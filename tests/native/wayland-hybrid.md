# Linux hybrid renderer acceptance

OU-PLAT-011 and AT-127 require visible content at ordinary startup. The measured
hybrid regression also requires leaving WebKit acceleration available when the
active path works. Opening a device, finding two vendors or reading boot_vga
alone cannot establish that DMA-BUF works.

Run [wayland-hybrid.mjs](wayland-hybrid.mjs) under private Xvfb with the same
native-test binary, driver, short fixture root and evidence directory as
[linux-env.mjs](linux-env.mjs). Each launch checks a ready workspace, a visible
heading and the initial environment of every WebKit content process. “Default”
means the launcher leaves WEBKIT_DISABLE_DMABUF_RENDERER unset. “Fallback”
means it sets 1 before WebKit starts.

| Launch path | Case | Expected |
| --- | --- | --- |
| Hybrid, successful active NVIDIA path | nvidia-active | Default |
| Hybrid, successful active Intel path, different node order and numbers | intel-active | Default |
| NVIDIA alone, even with a readable node | nvidia-only, frozen wayland-nvidia | Fallback |
| Both nodes present, no active evidence or unrelated device | unknown-active, unmatched-active | Fallback |
| Both nodes openable, import failed or capability unavailable | failed-import, unsupported-probe | Fallback |
| Active node gone or a directory, other GPU still readable | missing-active-node, directory-as-node | Fallback |
| Active vendor cannot be identified despite NVIDIA markers | unknown-vendor | Fallback |
| Explicit setting against automatic choice | user-disables, user-enables, frozen wayland-user-override | Preserve exact value |
| No Wayland display | x11-only | Default |
| No render nodes | frozen wayland-broken-dmabuf | Fallback |
| Healthy non-NVIDIA system | frozen wayland-healthy-non-nvidia | Default |

## Synthetic boundary and remaining proof

Proposed native-test contract for review under SC-048. Only inside the existing
OPENUSAGE_NATIVE_GPU_ROOT, regular files stand in for device nodes. A synthetic
dmabuf-probe file supplies the active render basename and observed DMA-BUF
import outcome (ok, failed or unsupported), separated by a space. Absence means
unknown. Use this in place of the platform observation only. Production must
obtain real evidence automatically, never read that file or require a setting.
Both paths must share device validation and the launch decision. The test does
not prescribe a probe API or treat the Intel adapter as the active one.

Xvfb cannot establish physical presentation, real device selection or timing.
Before acceptance, check the production path on real Wayland with a private
synthetic workspace and no override. Confirm visible data, identify the render
node held by WebKit and compare startup, input response, transition completion
and frame stalls against the accelerated control and Prototype 4 under matched
conditions (SC-061). Repeat Days, Year and Table with ten synthetic accounts,
695×919 at DPR 2 and motion enabled. Verify visible fallback on broken hardware
where available. Keep the owner’s visual review separate.

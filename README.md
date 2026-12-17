# OpenUsage

OpenUsage shows what you have used and what you have left across your AI coding tools.

It is free and open source. It runs on your machine, with no OpenUsage account and no telemetry.

## Status

OpenUsage is in development, and there is no release yet.

| | Today | Planned |
|---|---|---|
| Tools | Codex quotas and 18 enabled local log tools, with [known counting gaps](docs/provider-capabilities.md#source-matrix) | More qualified quota sources |
| Platforms | Linux development builds | Windows, macOS, and Linux |
| Interface | Desktop app, `openusage` CLI and a local web prototype | Desktop linking, private web access and opt-in public profiles |
| Install | Build from source, or build the npm and Debian packages | `npm install -g openusage` |

Testing so far mostly uses synthetic data. [Implementation status](docs/implementation-status.md) shows what works and how far each result reaches.

## Install

See [Install, upgrade and remove](docs/install.md). To build it yourself, see [Build from source](CONTRIBUTING.md#build-from-source).

## Documentation

- [Documentation map](docs/README.md)
- [Requirements](docs/SRS.md)
- [Full feature catalog](docs/feature-catalog.md)
- [Proposed workbench and website features](docs/workbench-requirements.md)
- [Architecture](docs/architecture.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## Credits

Local log reading is built on [ccusage](https://github.com/ryoppippi/ccusage) by ryoppippi, used under the [MIT License](packaging/licenses/ccusage/LICENSE). Releases bundle the official ccusage build. Fixes under test are kept as [patches](patches/ccusage/). Codex sign-in and quota readings use the [Codex app server](https://github.com/openai/codex) under the Apache License 2.0. Release builds include both licenses.

## License

[Apache License 2.0](LICENSE)

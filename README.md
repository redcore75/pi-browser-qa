# pi-browser-qa

English | [한국어](README.ko.md)

A Pi extension and skill package that tests websites, including web games, by operating them in a real Chrome window and saving the results to disk. It requires Pi 1.12.0 and pi-browser-harness 0.19.2. It uses whichever model you have selected in Pi, as long as that model supports tool calling. It does not touch server code, databases, or internal APIs. This is 0.1.0, an early release that is still being verified.

Output is in English. To get dialogs, notices, and reports in Korean, start Pi with `BROWSER_QA_LANG=ko`.

| Path | Contents |
|---|---|
| `extensions/` | The Pi extension. `index.ts` puts the parts together; what each file does is in the [architecture document](document/00_architecture/01_architecture.md#1-layout) |
| `skills/browser-qa/` | QA rules the model follows |
| `examples/` | Example settings files |
| `tests/` | Unit tests and an integration test with a mock model and mock harness |
| `document/` | Architecture, verification, and operation documents |

## Quick start

```bash
pi install npm:pi-browser-harness@0.19.2
pi install git:github.com/redcore75/pi-browser-qa
```

To install from an archive or prepare a settings file, see the [operation runbook](document/08_operation/01_runbook.md). Open Pi in a separate working directory for each site you test, then ask in plain language. If no test Chrome is running, one is launched for you; in WSL, that is Chrome on Windows. On a new computer, run `/bqa-doctor` first to check that Chrome and the harness work.

```text
Go to https://www.google.com/, search for "Seoul weather", and test that results appear
```

If the model does not start QA from a sentence, put the address and the request in one command. This does not depend on the model.

```text
/bqa-start https://www.google.com/ search for "Seoul weather" and check that results appear
```

A dialog shows the address and what will be checked. QA starts once you approve it, and the report location is shown when it ends. To repeat the same test from a settings file, use the commands instead.

```text
/bqa-setup browser-qa.json
/bqa-start
```

Use only test accounts and a dedicated Chrome profile.

## Development

```bash
npm install
npm run check      # formatting, types, unit tests, document links
npm run test:rpc   # integration test: real Pi with a mock model and mock harness
```

See [AGENTS.md](AGENTS.md) for the working rules and the [document index](document/00_INDEX.md) for all documents.

# pi-browser-qa working rules

English | [한국어](AGENTS.ko.md)

A Pi extension for testing websites, including web games. This file holds only pointers and rules; details are in the linked documents.

## Where to look

| To learn about | Document |
|---|---|
| Layout, tools, run limits, storage format | [Architecture](document/00_architecture/01_architecture.md) |
| What is verified and what is not | [Verification log](document/05_qa/01_verification_log.md) |
| Installation, Chrome connection, commands, recovery | [Operation runbook](document/08_operation/01_runbook.md) |

## Commands

```bash
npm run check      # formatting, types, unit tests, document links
npm run test:rpc   # integration test: real Pi with a mock model and mock harness
npm run format     # apply formatting
```

## Rules

1. During QA the model sees only two tools, `browser_qa_page` and `browser_qa_record`. Call harness tools only from inside them, through `ctx.executeTool`.
2. Check the dedicated tab and the origin before operating or reading a page. Do not add anything that skips this check.
3. Do not write the full raw DOM, response bodies, or credentials to disk. Pass every external string you store through `clean()`.
4. Do not record an item as passed if it was not run. Do not put scores in reports.
5. When adding or removing a harness tool, update `required` in `extensions/shared.ts` and the mock tool lists in `tests/fixtures/` together.
6. When you change code, update the affected `document/` files in the same task.

## Language

English is the default, and Korean is also supported. Add or change both in the same task.

- Documents, the README, and this file: `name.md` is English and `name.ko.md` is Korean.
- Output people read: write `t('English', '한국어')`. English is shown unless `BROWSER_QA_LANG=ko` is set.
- Text for the model (rules, tool results, `SKILL.md`), example settings, and commit messages: English only.

## How to work

- QA that uses a real Chrome, game, or site is run by the user. Agents go no further than the commands above.
- Commit and push only when told to.
- Do not use emoji in code or documents.
- Start behavior changes with a failing test. When done, record the commands you ran and their results in the [verification log](document/05_qa/01_verification_log.md).

# ADR 0004: "org" in the database and code, "camp" on screen

Status: accepted. Date: 2026-12-31.

## Context

Issue #503 planned to rename `orgs` to `camps`, `org_id` to `camp_id`, `org_members` to `camp_staff` and `current_org()` to `current_camp()`.

## Decision

Do not rename. The database and code keep `org`. Anything a person reads says "camp".

## Why

- People using the app never see the internal names.
- The rename touches row-level security policies, database functions and much of the code, where a mistake can expose one camp's data to another.
- Code that is already running would stop working against renamed columns during a deploy, so it would need a staged migration.

## Consequences

- New tables and code use `org_id`. "Organisation" and "camp" mean the same thing.
- "Camp-first keys" (#502) means keys that start with `org_id`.
- Renaming gets more expensive once real camps have data. Reopening this needs a new record.

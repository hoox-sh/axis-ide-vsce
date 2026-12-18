---
type: Reference
title: Architecture
description: The project shape and the OpenOrchestrate team.
tags: [architecture, openorchestrate]
status: stable
---

<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# Architecture

axis-ide uses OpenOrchestrate. Languages: TypeScript, JavaScript, Python, Shell.

## System shape

_Describe the main runtime surfaces here: the app, the data store, the
integrations, and the boundaries between them._

## The team

| Seat        | Title               | Agent        |
| ----------- | ------------------- | ------------ |
| Chief       | Chief of Staff      | `oo-chief`   |
| Ops         | Head of Operations  | `oo-ops`     |
| Checker     | Quality Gate        | `oo-checker` |
| Docs        | Head of Docs        | `oo-spec-1`  |
| Engineering | Head of Engineering | `oo-spec-2`  |
| Misc        | General Desk        | `oo-misc`    |

## The board

The board lives at `.openorchestrate/board.md`. It has five statuses:
Todo, Working, Blocked, Ready for Review, Done. A card moves to Done only with proof.

## Related

- [Development](development.md)
- [Security](security.md)

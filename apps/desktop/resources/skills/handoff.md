---
name: handoff
description: Define acceptance criteria, delegate scoped implementation, and independently verify what was delivered.
---

# Handoff

1. Act as the architect. Settle the goal, allowed edit paths, interfaces, and
   observable acceptance checks. Include the relevant files, constraints, and
   commands in the implementer's brief.
2. For edits, use an isolated session so a write-capable `Task` gets its own
   worktree. If isolation is unavailable in the current session, explain the
   prerequisite before dispatching edits. Start `fixer` or an available
   implementer and set `scope.write` to the agreed paths. Use `TaskWait` with
   its `delegationId` and check the worktree settlement in the report.
3. Start a separate `code-reviewer` or `test-runner` task against the delivered
   changes. Give it the acceptance criteria, relevant files, and checks. Keep
   review read-only and restrict any test outputs to the agreed paths. Wait for
   the verification report before summarizing.
4. Report the delivered changes, verification commands and results, and any
   unresolved findings or worktree conflicts.

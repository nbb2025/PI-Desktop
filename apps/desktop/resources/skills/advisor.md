---
name: advisor
description: Get one independent second opinion on a specific architecture or debugging question before making a high-impact change.
---

# Advisor

1. Form a specific question. Include the proposed approach, relevant files or
   observations, and the constraints that could change the decision.
2. Start one `Task` with `scope: { write: [] }`. Prefer `code-reviewer` for a
   critique or `explorer` for codebase evidence. Ask for the strongest objection,
   supporting evidence, and a practical alternative. Prefer an exact `model` key
   from a different model family in the delegation catalog when available.
3. Call `TaskWait` with the returned `delegationId` in `delegationIds`. Check the
   critique against the source and summarize the trade-offs and your decision
   before making the change.

Use a mode that exposes `Task` and `TaskWait`. If the consultation fails, state
what evidence is missing before proceeding.

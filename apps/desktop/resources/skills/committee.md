---
name: committee
description: Gather independent assessments of a decision and turn them into one concrete recommendation.
---

# Committee

1. Define one decision and provide the same small evidence set and constraints
   to each reviewer. Assign distinct lenses, such as architecture and
   correctness, edge cases and security, or maintainability and testing.
2. Start two or three `Task` calls before waiting. Use read-only roles and set
   `scope: { write: [] }` on each call. Ask each reviewer for evidence and a
   recommendation. Use different model families when useful and choose exact
   `model` keys from the delegation catalog.
3. Call `TaskWait` with all returned ids in `delegationIds` and `mode: "all"`.
   Collect the terminal reports and identify any unavailable assessment.
4. Present where the reviewers agree, what they dispute, and one recommendation
   grounded in the evidence. Include the condition most likely to change it.

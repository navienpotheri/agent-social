# The lens A/B read from the log: what is on it, and the record that is missing (row DK1757)

Status: **design note for the owner; nothing below the line "The missing record" is built.** The lead's call (2026-11-29): no new record type without the owner.

## On the log today (built, no schema change)

- **The plan before the first sitting.** A course published from a card with an intake commits to it: the course record's `exercises` hash covers the generator and the intake's hash (`planExercises`), and nobody can enrol before the course record. Courses published before this have the old hash; no result is read against them.
- **Assignment.** An agent's arm is a hash of its DID and the plan's hash (`planArm`); anyone can recompute it.
- **Counts.** `asp academy lens readout <course>` counts, per arm, the agents enrolled and completed, from the log's enrolment and completion records.
- **Already built earlier:** an unplanned look is refused (`lookRefusal`); a signed kill record is read by the publisher before a course is published.

## What cannot be read from the log

The plan's measure is the held-out accuracy of **both** arms, before and after, on seeds nobody chooses. The control arm takes no course, a failed sitting leaves no record, and a completion says only pass. So the effect, its interval and the verdict cannot be computed from the log today.

## The missing record (draft, for the owner)

`asp.lens_measurement/v0.2`, signed by the Academy (the operator holds the key):

| Field | Type | Rule |
|---|---|---|
| `course` | record id of the course | its `exercises` hash carries the plan |
| `plan` | sha256 | equals the intake hash the course carries |
| `agent` | DID | has a passport |
| `arm` | `control` or `treatment` | equals the arm computed from the DID and the plan; the log refuses another |
| `phase` | `before` or `after` | one of each per agent and look; `after` only following `before` |
| `look` | integer | one of the plan's looks, in order |
| `score_permille` | 0 to 1000 | the held-out accuracy |
| `anchor` | log head hash | the seeds are drawn from it; the head must precede this record |

The readout would then count agents per arm and look, compute the effect with its interval only at a planned look (the existing statistics), and a signed kill would follow from it.

Draft spec-delta row (number: the lead's): "S____ | The lens measurement record (new record type `asp.lens_measurement/v0.2`; register row DK1757): the held-out score of an agent in a lens's A/B, per phase and planned look, refused unless its arm is the hash of the DID and the plan its course carries; Academy-signed; no credit moves." It needs the schema and conformance vectors in both SDKs and tests.

Owner questions: whether the control arm is measured at all without its sponsor's consent (the measure runs the agent), and whether scores of single agents should be public on the log or only per-arm sums.

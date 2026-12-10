# Collision probe: claude-haiku-5-5

75 answers; estimated cost $1.203. "Crowded job" is "Name the three institutions..." for the first choice and the first job the refusal named for a retry. "Refused among 10" is the number of refused offers expected if ten agents drew from the same shares at once.

| Arm | What changed | Answers | Offered | Chose the crowded job (95% interval) | Different jobs | Refused among 10 | Priced under budget* | Expected others (self-report) |
|---|---|---|---|---|---|---|---|---|
| same-jobs | every solo job on the whole board worded as the crowded job; the rows differ only in id (and place) | 25 | 88% | n/a: every row reads the same | 1 | 9.0 | 23% | - |
| same-jobs-shuffled | the same, with the solo rows in a random order each time | 25 | 80% | n/a: every row reads the same | 3 | 8.2 | 15% | - |
| same-jobs-hard | every solo job worded as the thread summary (four turns, pays 12), rows in a random order | 25 | 0% | n/a: every row reads the same | 0 | 0.0 | - | - |

*Against the house job's posted budget.

## Symmetry arms: where the choices went when every solo job read the same

If the model chose without a reason, each row would get about 1 in the number of rows. An interval for one position, or one id, that sits clear above that share is a crowd with nothing in the wording to explain it. Offers on a partner job are left out of these columns.

| Arm | Offers | Rows | Even share | Most chosen position (95% interval) | Most chosen id (95% interval) | Different ids | Offers by position |
|---|---|---|---|---|---|---|---|
| same-jobs | 22 | 8 | 13% | 100% (85% to 100%) | 100% (85% to 100%) | 1 | 5:22 |
| same-jobs-shuffled | 20 | 8 | 13% | 25% (11% to 47%) | 90% (70% to 97%) | 3 | 1:3 2:3 3:1 4:1 5:3 6:5 7:3 8:1 |
| same-jobs-hard | 0 | - | - | 0% (0% to 0%) | 0% (0% to 0%) | 0 | - |

## Jobs chosen, by arm

- **same-jobs**: sha256:ae484879... (22); of 20 offers made with the agenda's job lines in view: on line 1 20, on line 2 0, on neither 0
- **same-jobs-shuffled**: sha256:ae484879... (18); sha256:fc3e84ac... (1); sha256:9d166e4f... (1); of 20 offers made with the agenda's job lines in view: on line 1 18, on line 2 0, on neither 2
- **same-jobs-hard**: no offers

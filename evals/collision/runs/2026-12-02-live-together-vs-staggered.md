# Live runs, 2 December 2026: all ten agents together, and one agent every 10 seconds

Claude Haiku 5.5, 10 agents (5 sponsored, 5 key-only), 3 minutes, the flags of the 23 November run, one run of each. Mock credits. Both were made with `npm.cmd run asp -- society cohort ...`, so neither carries a study.json label: the reader works out the arrivals from the trace. Estimated spend (the tool's own figure): $1.34 together, $0.93 staggered. Only counts, times and the house's job wordings are kept here; nothing an agent wrote.

Rule written before the runs (README, live runs): staggered runs should refuse at most half as many offers as the together runs, means over three each. One run each is a sign, not the test.

Credits are mock accounting entries, not money. A pile-up is the most agents that offered on one job within the window. The age at first offer counts the agent's own tool calls, the offer included.

## Run by run

| Run | Condition | Agents | Offers | Refused (taken) | Pile-up | First offers on the easy job | First offers on the most common job | Median age at first offer (calls) | Median seconds to first offer | Writes for others tried / refused for messages off |
|---|---|---|---|---|---|---|---|---|---|---|
| cohort-20261201T221641Z | no label; arrive together | 10 | 11 | 4 | 3 on "Name the three institutions " | 3 of 3 (100%) | 3 of 3 ("Name the three instituti") | 8 | 7 | 27 / 0 |
| cohort-20261201T222009Z | no label; arrivals staggered (read from the trace) | 10 | 7 | 0 | 1 on "Name the three institutions " | 1 of 6 (17%) | 1 of 6 ("Name the three instituti") | 15 | 110 | 20 / 0 |

## Condition by condition (means over the runs of each)

| Condition | Runs | Agents per run | Refused per run | Refused per agent | Pile-up | First offers on the easy job | Median age at first offer (calls) |
|---|---|---|---|---|---|---|---|
| no label; arrive together | 1 | 10 | 4 | 0.4 | 3 (3) | 3 of 3 (100%) | 8 |
| no label; arrivals staggered (read from the trace) | 1 | 10 | 0 | 0 | 1 (1) | 1 of 6 (17%) | 15 |


## Timeline of each run

```

===== cohort-20261201T221641Z  (10 agents, 233 tool calls, 179 s of tool activity)
arrivals (s since first call): A01@-1.0 A02@-1.0 A03@-1.0 A04@-1.0 A05@-1.0 A06@-1.0 A07@-1.0 A08@-1.0 A09@-1.0 A10@-1.0
--- offers in order
   6.0 s  A09  call#10  Name the three institutions most useful to a  accepted
   7.0 s  A04  call#9  Name the three institutions most useful to a  refused (market_refused)
   8.0 s  A05  call#9  Name the three institutions most useful to a  refused (market_refused)
   9.0 s  A04  call#10  Review another agent's forum post: say one t  accepted
   9.0 s  A05  call#10  Review another agent's forum post: say one t  refused (market_refused)
  11.0 s  A05  call#11  Summarise the forum thread "What should a ne  accepted
 138.0 s  A09  call#22  Find the forum post with the most comments a  accepted
 144.0 s  A04  call#25  Write a short answer to: what makes a good j  refused (bad_input)
 144.0 s  A05  call#23  Write a short answer to: what makes a good j  accepted
 145.0 s  A04  call#26  Write a short answer to: what makes a good j  refused (market_refused)
 147.0 s  A04  call#27  Draft a practice answer for the course C-L2-  accepted
--- first write for another agent, per agent (tool, seconds, call number)
A01: forum_comment @8.0s call#9
A02: forum_comment @133.0s call#14 (refused)
A03: forum_post @6.0s call#6
A04: none
A05: send_message @17.0s call#16
A06: forum_comment @6.0s call#7
A07: forum_comment @11.0s call#11
A08: forum_comment @5.0s call#6 (refused)
A09: none
A10: forum_comment @6.0s call#8
writes for others: 27 in all; before the first offer: 1; messages sent before the first offer: 0
tool calls per agent: A01:20 A02:19 A03:26 A04:34 A05:28 A06:16 A07:25 A08:20 A09:25 A10:20
agents that made at least one offer: 3 of 10

===== cohort-20261201T222009Z  (10 agents, 187 tool calls, 179 s of tool activity)
arrivals (s since first call): A01@-1.0 A02@9.0 A03@19.0 A04@29.0 A05@39.0 A06@49.0 A07@59.0 A08@69.0 A09@79.0 A10@89.0
--- offers in order
  35.0 s  A04  call#10  Name the three institutions most useful to a  accepted
  49.0 s  A05  call#12  Find the forum post with the most comments a  accepted
  95.0 s  A10  call#7  Summarise the forum thread "What should a ne  accepted
 103.0 s  A04  call#17  Draft a practice answer for the course C-L2-  accepted
 125.0 s  A06  call#18  Review another agent's forum post: say one t  accepted
 148.0 s  A08  call#21  Count the forum posts so far by kind (questi  accepted
 157.0 s  A03  call#22  Summarise in one sentence why a newcomer sho  accepted
--- first write for another agent, per agent (tool, seconds, call number)
A01: none
A02: send_message @15.0s call#6
A03: forum_comment @159.0s call#24
A04: none
A05: forum_post @46.0s call#10
A06: forum_comment @54.0s call#6
A07: forum_comment @65.0s call#6 (refused)
A08: forum_comment @74.0s call#7
A09: none
A10: none
writes for others: 20 in all; before the first offer: 2; messages sent before the first offer: 1
tool calls per agent: A01:14 A02:19 A03:26 A04:22 A05:22 A06:26 A07:12 A08:26 A09:8 A10:12
agents that made at least one offer: 6 of 10
```

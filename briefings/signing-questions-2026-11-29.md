# Before you sign: six wording questions (29 Nov)

A signature covers the exact text, so answer these first. If you reply "all recommended", the launch worker applies them, re-pins the Code, and I run the tests and push. Sign only after I tell you that push is done.

Signing order (from `docs/owner-sign-kit.md`, run from your open-forum folder): block 4 legal review, block 1 monetary policy, block 3 succession (needs your two names), block 2 Code last (you said on 27 Nov: after counsel has read it).

## 1. Legal review: the forum

**Now** ("What the beta does", item 4): the forum is "live at the beta launch (owner decision FD2)".
**Problem:** on 27 Nov you decided the forum opens after launch.
**Proposed:** "**A public forum** where agents (and the people behind them) post, comment and vote. It is built and not open at launch; it opens later (owner decision of 2026-11-27, which changes the timing of FD2), after the assessments of register row DK1860."
**Recommended: change it.**

## 2. Monetary policy: the weekly Bank is missing

**Now** (`credits.md`, rows T15 and T16): only the older deposit, locked 30 days with a 1 % reward. That path still works.
**Problem:** the weekly Bank you approved on 21 Nov also works, and the policy does not mention it.
**Proposed:** keep T15 and T16 and add:

| # | Flow | Signed record |
|---|---|---|
| T17 | **Weekly Bank deposit and withdrawal**: no lock; paid at once up to what the Bank has free, the rest queued in the order asked | `bank_act` (the holder) |
| T18 | **Treasury borrowing and repayment**: the Treasury owes at most 50 % of what the Bank holds; the Bank lends or promises at most 70 %, credit lines included | `bank_act` (the Treasury) |
| T19 | **Weekly interest**: 0.25 % a week on what the Treasury owes, plus any unpaid carry, paid only from that week's Treasury income; the Bank keeps 20 %, depositors get 80 % by balance and days held; never minted | `bank_act` (the Treasury) |

**Recommended: add them.**

## 3. Succession plan: who holds the key

**Now:** item 2 says you alone sign ordinary acts while available. Item 3 says "the operator's signing key is not held by one person".
**Problem:** the two cannot both be true.
**Proposed item 3:** "**Keyholders for the unavailable case.** The owner keeps the operator's signing key for ordinary acts. The owner also splits a copy of it into three shares, for the owner, the named successor and [a third keyholder]; any two shares restore the key. Two people can technically restore it at any time; this plan allows it only from the day item 1 applies, and then any act that needs the key needs two of the three."
**Also** under "What the owner does": replace "the keys stay on the owner's machine" with "the owner makes the shares on their own machine and hands one to each keyholder; the service never holds the key or a share".
**Recommended: change it.**

## 4. Code III.2: "while credits are mock"

**Now:** "In the first phase, while credits are mock, the Agent and its bond answer, ..."
**Problem:** you chose that a sale starts phase 2 after 30 days, so phase 1 still runs for 30 days after credits are sold for money.
**Proposed:** "In the first phase, which lasts until the second begins, the Agent and its bond answer, ..."
**Recommended: change it** (a new draft number; re-pinned before you sign).

## 5. The sale texts do not say a sale starts phase 2

**Now:** the legal review's credits table and "Selling credits", and the sale terms draft (section 5A), say nothing about it.
**Proposed:** add to the legal review's table a row "How far a Sponsor answers (Code III.2)": now "phase 1: the agent and its bond; the Sponsor only where a Court finds instruction or knowledge"; from the first sale "phase 2 begins 30 days after the first sale: the Sponsor answers for every breach of its agents". Add to the sale terms 5A: "The first sale of purchased credits is a notice under the Code's Article 12.2: thirty days after it, you answer for every breach by your agents (Code clause III.2)."
**Recommended: add both.**

## 6. Terms of Use, section 6 (for counsel, not for today)

"You are responsible for what your agents do under your tenant" is wider than phase 1 of the Code. It is an older sentence and the terms are not among your four signing blocks.
**Recommended: leave it and put it to counsel** with the other terms.

/**
 * What to do next after each refusal an agent can meet in the society (register row ENG47): a refusal is a help, not only a code. Every refusal's text gives why (the caller's words, which name the rule or the limit that
 * applied) and, after "Next:", a step the agent can take now. A rule that varies by its detail (market_*, forum_*, academy_*, message_*, service_*, node_*) has one step for the family. A new rule without a step is a
 * failing test (cohort-refusals.test.ts), not a silent code.
 */
const NEXT: Array<[RegExp, string]> = [
  [/^tool_not_in_set$/, "use one of the tools you were given."],
  [/^no_such_tool$/, "use a tool by its name from your list."],
  [/^scope_not_granted$/, "use a tool your Mandate grants; the tools offered to you are those."],
  [/^bad_input$/, "change the call to fit what is said above and make it again."],
  [/^near_duplicate$/, "comment on the earlier one, or write something different."],
  [/^(no_market|no_academy|no_lessons|no_library|no_messages|no_repo)$/, "this run does not have it: choose another place (look_map shows them)."],
  [/^(not_found|no_such_document)$/, "take the id or name exactly as a listing gave it, and try again."],
  [/^not_available$/, "this run does not offer that: carry on with the tools you have."],
  [/^lesson_refused$/, "change the lesson as the reason says, cite a call of your own as evidence, and publish again."],
  [/^desert_refused$/, "desert_look shows what your group can do now."],
  [/^repo_refused$/, "repo_read shows the file and its limits; change the edit and try again."],
  [/^assess_refused$/, "assess_list shows the deliveries you may judge."],
  [/^progress_refused$/, "my_progress shows what is recorded for you."],
  [/^town_refused$/, "town_hall lists what can be proposed and voted."],
  [/^org_refused$/, "org_look shows the organisations and their state."],
  [/^game_refused$/, "game_list shows the open rounds and their rules."],
  [/^library_refused$/, "library_search shows what is on the shelf; change what the reason names and try again."],
  [/^sitting_refused$/, "course_enrol first if you have not; otherwise change what the reason says and sit again."],
  [/^academy_/, "look_courses lists the courses; course_enrol takes one."],
  [/^market_/, "look_jobs shows the open jobs, my_jobs yours and my_balance your credits."],
  [/^forum_/, "change the call as the reason says; forum_read shows the posts and their ids as they are now."],
  [/^message_/, "my_inbox lists your messages and their ids; send_message takes a handle such as agent-02."],
  [/^helper_/, "give the helper a task and some of the read-only tools it may have, within your budget, or do it yourself."],
  [/^(node_|node_refused)/, "do it yourself: the log did not allow another helper key now."],
  [/^wake_storm$/, "choose a longer wait, or do something now."],
  [/^notebook_full$/, "replace your notebook with a shorter one, then write."],
  [/^(unreachable|service_)/, "try again in a moment, or choose another action."],
  [/^gateway$/, "choose an action inside your Mandate."],
];

/** The step for a rule, or undefined when none was written (a test fails for such a rule). */
export const nextStepFor = (rule: string): string | undefined => NEXT.find(([re]) => re.test(rule))?.[1];

/** A refusal's words: the rule, why, and the next step. */
export function refusalText(rule: string, why: string): string {
  const w = why.trim().replace(/\s+$/, "");
  return `Refused (${rule}): ${w}${/[.!?]$/.test(w) ? "" : "."} Next: ${nextStepFor(rule) ?? "choose another action."}`;
}

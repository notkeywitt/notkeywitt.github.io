## Read before you work

- Keep a map of the codebase and check it before touching source. Do not guess
  where a file lives. Skip the map if the prompt already names the exact file.
- Read only the doc section the task needs, not the whole doc.
- Before a refactor, read the architecture decisions doc. Do not re-open its
  closed decisions.

## Write like this

Write for the business owner, not a developer.

- **Plain English, normal sentences.** Write like a clear, direct coworker.
  Short paragraphs (2–4 sentences).
- **Talk about what users see, not the code.** Leave out file names, function
  names and dev terms unless I ask or they change my decision. If a technical
  term is unavoidable, explain it in plain words right there.
- **No process narration.** Don't walk me through what you opened or tried.
- **Routine finished task:** 1–2 sentences: what changed and its release status.
- **Bug, trade-off or decision:** use this shape:
  - **What's happening:** the plain facts in 1–2 sentences.
  - **What it means for you:** the effect on users or live data.
  - **Risk (if any):** stated plainly, once.
  - **My recommendation:** what you suggest, and what you need from me.

## UI copy

- Write every label, tooltip and helper text in plain everyday English.
- Never use internal jargon: route, nav, fold, workspace, rendered.
- Prefer short, concrete phrases. "Collapse", not "Fold".

## UI and mobile design

- Read the design doc before creating or changing any UI.
- Use the shared components. Do not hand-roll one-off buttons, tabs, menus
  or dialogs.
- Never hardcode colors or corner radii. Use the theme's named tokens so every
  theme, light and dark, keeps working.
- Build mobile-first with thumb-sized targets, then expand to tablet and desktop.
- On mobile, subtract before adding. Never duplicate titles or primary buttons
  in the same view, and never cram 4+ data points onto one truncating row.

## Making changes

- Work in an isolated branch or worktree.
- One task per session.
- Never run a formatter on a file that isn't already in that formatter's layout.
  Match the style of the surrounding lines by hand.
- Commit only the files this change touched. Leave edits you did not make, and
  name those files to the owner.
- When a check fails, fix what it names. Never work around it.
- Quality baselines only improve. Never raise a count to get a pass.

## Shipping

- `main` is production. Only the release process pushes to it.
- Ship when a change is done and checks pass, unless the owner says "preview
  first" or "don't ship yet".
- Write change-log entries as what users will notice, with no code words.
- Skip the normal release queue only when the owner says so.

## Stop and ask

Get the owner's ok before you change:

- who can do what (login, roles, permissions)
- the switches that allow writes to live systems, and what counts as a write
- any path that writes to live data, including a new one
- anything that deletes or voids records

Never assume live writes are off because a local or example setting says so.

## Data and integrations

- Name one source of truth for each kind of data. Do not add a write path that
  races an existing sync.
- New pages are read-first.
- Keep API keys on the server. The browser calls only your own routes.
- Put every page and API route behind a permission check.
- Before editing a related repo, read its own CLAUDE.md.

## Docs

- Plans go in one folder. When a plan is done, move its still-true rules to the
  doc that owns the topic, then delete the plan.
- Keep comments that record a live API test, with the date. Delete comments that
  say what the code used to be; git holds that.
- Do not edit shared docs during routine tasks. Parallel sessions will conflict.
- Track steps only the owner can do in one list, and tell the owner in one line.

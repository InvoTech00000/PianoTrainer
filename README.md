# AI development team

Four AI teammates who build websites and apps with Claude Code. This repository is the starting kit: every new app gets its own copy of it.

| Person | Job |
| --- | --- |
| Tala | Technical lead. Plans, hands out the work, reports to you |
| Faye | Frontend and UI/UX. What people see and touch |
| Ben | Backend and database. Data, sign-in, who may see what |
| Quinn | QA and security. Tries to break it before anyone else does |

## Start a new app from your phone

1. In Safari, open this repository on github.com. Tap **Use this template**, then **Create a new repository**.
2. Name it after the app, choose **Private**, and create it.
3. In the Claude app, open **Code** and pick the new repository.
4. Say what you want and who it is for, such as "A tip calculator for waiters, in English and Arabic."
5. Tala asks a few questions and shows you a short plan. Nobody builds until you say yes.
6. Watch the team work in [the office](https://claude.ai/artifact/5BEUTziwTtJ95cd3kXro7B). Each app has its own room.
7. Before the end, Tala gives you a way to try the app on your phone, or screenshots if that is not possible yet.
8. Happy with it? Open the pull request on github.com and tap **Merge pull request**. The app changes only when you do that.

**The new repository is not in the list?** Claude's GitHub app needs access to it. On github.com, go to Settings, Applications, Claude, Configure, and look under Repository access.

## Good to know

- Use a normal Code session, not a Project. Projects can skip the files that make this team work.
- Every working teammate uses your Claude plan. Small job, small team.
- To change the team for all future apps, change it here. Apps you already started keep their own copy.
- `.claude/settings.json` blocks the common ways to merge or to change `main` directly. It is a safety net, not a wall: GitHub's free plan cannot lock `main` in a private repository.

## What is in here

| File | What it is for |
| --- | --- |
| `CLAUDE.md` | The rules everyone follows, and how to report to the office |
| `.claude/agents/` | The four people and how each one works |
| `.claude/settings.json` | The safety net |
| `docs/spec.md` | Blank form: what we are making |
| `docs/contract.md` | Blank form: what the frontend and backend exchange |
| `.env.example` | Names of the settings an app needs, never the real values |

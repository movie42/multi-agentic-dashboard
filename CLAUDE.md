# sia — working rules for agents

Read `CONTEXT.md` for the product's terms before naming anything. The flow task documents live in `docs/agent-control/tasks/`.

## Settled decisions

The owner made each decision below, most of them more than once. Follow them without asking again. When a conversation settles a new one, add it here in the same turn, with the date and where it was said.

| # | Decision | Said |
|---|---|---|
| 1 | A 시아 does not do the work itself. It opens a worktree and a session there, and hands the work to that session. | 11/25, 12/10 |
| 2 | A new 시아 structure keeps every feature the old 시아 had, such as telling conversations apart by tag. Never drop one silently. | 12/10 |
| 3 | A 시아 is shown as `시아`. Do not split 시아 into separate spaces. Only a 시아 made from a worktree shows that worktree. | 12/10 |
| 4 | A 시아 is never labelled as owning a project or a domain (no `컴포즈 담당`). | 12/14 |
| 5 | Never move what sits on the canvas. Positions change only when the person drags them. | 12/02 |
| 6 | Agent questions and reviews always open in the one right-hand 에이전트 패널, like the Aside chat panel. | 12/11 |
| 7 | The file window follows VS Code: 파일, 변경 and 깃 그래프 are views in one row. Clicking a file under 변경 opens its diff side by side, not the explorer. | 12/11 |
| 8 | "새 세션 열어줘", "새 워크트리 열어줘", "빌드해줘", "개발 서버 실행해줘" open a new session, a new worktree, or a shell terminal inside the dashboard. Never run them in the agent's own shell. | 12/10 |
| 9 | A terminal opens next to the session it belongs to, never at a random spot. | 12/14 |
| 10 | 섹션 nesting follows what it encloses. A 섹션 around a 프로젝트 sits above it. A 섹션 inside a 프로젝트 groups worktrees. A 섹션 stays clickable and resizable. | 12/16 |
| 11 | Menus tell 시아 and agents apart by icon only, not by separate groups. | 12/13 |
| 12 | Text the person asks for to paste into Slack is answered in a `slack` block with its copy button, never in a plain code block. | 12/14 |
| 13 | Screen work follows the Figma frame when one exists. Read it before changing the screen. | 12/14 |
| 14 | A customization request applies to the one item it names. Make it global only when the person says so. | 11/24 |
| 15 | A 시아 moves a card to any status, the last one included, when the person tells it to in chat. On its own it follows the transitions and never reaches the last status. The card's activity says the person asked. | 12/23 |
| 16 | The canvas button "대답 대기 중 N" goes through the sessions waiting for the person's answer (the 내 차례 group, no terminals), latest first. It clears the focus when the next session is outside it. | 12/23 |
| 17 | The 포커스 button on a project frame, a worktree frame or a session card only moves the view. It never hides anything and never joins the focus list. | 12/23 |
| 18 | Tidy lines up only the direct children of the unit right-clicked (canvas, 프로젝트 or worktree) and leaves their insides alone. Neighbours stand one gap apart by the frame size as drawn, in sidebar order. Hand-set sizes stay, and a second tidy moves nothing. Tidying the canvas puts a 시아 that stands in no 프로젝트 right beside the 프로젝트 whose sessions she controls most, level with the worktree she controls. | 12/23 |
| 19 | A 프로젝트 or worktree always wraps the 섹션 that belongs to it, padding included, while it is dragged or resized too. Dragging the 섹션 out of the frame still releases it. A 섹션 makes and takes room like a worktree: what was already there stays, and the one put down moves to the nearest free spot, or back to where it came from when that is nearer. A 섹션 stops under the frame's title so the title never moves with it, and holds a worktree only when it goes all the way around it or the worktree is dropped into it. | 12/23 |
| 20 | Every box with a voice button takes up to 200,000 characters, from the one constant `MAX_SESSION_INPUT`. Text over it is refused with the length message, never cut silently, and unsent text goes back into its box. | 12/23 |
| 21 | A session's start_terminal uses a terminal that same session opened in that folder again once its command has finished, and opens a new one only when there is none. A finished terminal stays open, whether its command succeeded or failed, so its log can be read; a session closes one only when the person asks it to stop the server or to close the terminal, and only one it opened. When the session closes, its terminals at rest close with it; ones running a command stay. A terminal a person opened, or one whose state is not known, is never reused or closed this way. | 12/23 |
| 22 | A 섹션 holds the sessions and 시아 whose middle is in it, and they move with it, also when it is pushed aside. A 섹션 with a session in it stays in that session's worktree, which grows around it: take the session out first to move the 섹션 out. A session dropped into a 섹션 outside every worktree brings the 섹션 into its worktree. A 시아 goes to the 프로젝트 her 섹션 lands in. | 12/23 |
| 23 | A bypass session's Bash command that Claude Code cannot read (zsh-only syntax) goes back to the agent, denied, to be sent again in plain syntax. sia never allows one on its own. It waits for the person when it holds a hard-to-undo word, or when one already went back in that turn. The card leads with what the command does and why it asks, and keeps the command text folded unless it holds such a word. | 12/24 |
| 24 | A simulator on the canvas needs no other window. sia boots it without one, boots it again when it goes off while shown, and never opens the Simulator app. DeviceHub opens only from its button. | 12/24 |
| 25 | Screenshots and recordings of a simulator stay in a list on its card and go to the joined session from there. The person never has to find the file on the desktop. | 12/24 |
| 26 | "시뮬레이터 끄기" on a simulator card shuts the simulator down, and sia does not boot it again until someone turns it on. Closing the card leaves it running. | 12/24 |
| 27 | Sessions and 시아 show an iOS simulator on the canvas with `show_simulator`, beside the session that works on the app and joined to it by an arrow, instead of opening the Simulator app or DeviceHub. A 시아 joins it to the session she handed the work to. | 12/24 |
| 28 | A line that does something is drawn by the same rules as 맡김, 보고 and 끝나면 다음: square cable, a tag that says what it does, and a panel that explains it once picked. A simulator's line is `맡김 · 화면 코멘트`: the person writes the work on it, which goes to the session at once and along with every comment and capture sent after that. It never watches the screen or sends on its own. It goes to whichever session the person joins or drags it to, one session at a time. Picking a line never draws a box around it. | 12/24 |
| 29 | Lines are one system, whoever makes them: an agent, 시아, the arrow tool or 잇기. The same function gets the same color, tag, panel and end handles. An arrow between two agent shapes is a `끝나면` line. With a session box at either end the person picks the kind, as between two sessions. A memo's arrow keeps its own color but runs by the same rules. | 12/24 |
| 30 | How lines are laid (`routeCables`): each line has its own place on a box's side, in the order the lines part. A line runs down the middle of the gap between boxes and never into one. Lines sharing a run lie side by side. A tag covers no other tag, box or frame title. 맡김 and 보고 between the same two boxes are one line in one color with both tags. | 12/24 |
| 31 | An Android emulator on the canvas does everything the iOS simulator card does: live screen, touch, comments, captures, recordings, turning on and off, turning, and folding with an animation. Sessions show it with the same `show_simulator`. A real phone is not shown or touched yet. | 12/29 |
| 32 | The device list of a simulator card keeps Android and iOS in sections of their own, with a search box and a filter by kind above them. | 12/29 |
| 33 | Each simulator card opens an agent of its own with its 에이전트 button. It works like the agent in the file window and talks in the right-hand panel. It sees and works that one device, makes emulators, never touches a real phone, never deletes a device, and waits while the person touches the screen. | 12/29 |
| 34 | Deleting a simulator card deletes the arrows joined to it. | 12/29 |
| 35 | The canvas button "켜진 기기 N" lists every simulator and emulator that runs, also ones no card shows, and turns off one at a time, by force when it does not go by itself. There is no button for all at once: another session may use one. | 12/29 |

## Applying a change to the running app

After a change is merged to `main`, open a shell terminal inside the dashboard in the main checkout (`~/projects/multi-agentic-dashboard`), as decision 8 says, and run:

```bash
bun run desktop:redeploy
```

Never run it in the agent's own shell: it restarts the session daemon, which ends the agent's turn.

The script pulls `main`, builds and installs the app, then restarts the session daemon and the app. The daemon restores the open sessions. The script stops before building when the checkout is not on `main` or has uncommitted changes. `dist/app-build.json` shows the result. The in-app "앱 빌드 · 재설치" button runs the same script without the pull and the daemon restart.

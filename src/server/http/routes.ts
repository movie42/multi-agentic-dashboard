import type { Route } from "./app";
import * as actions from "./routes/actions";
import * as activity from "./routes/activity";
import * as appStatus from "./routes/app-status";
import * as attachments from "./routes/attachments";
import * as board from "./routes/board";
import * as branchStatus from "./routes/branch-status";
import * as chat from "./routes/chat";
import * as conversation from "./routes/conversation";
import * as devPorts from "./routes/dev-ports";
import * as doc from "./routes/doc";
import * as filesGrep from "./routes/files/grep";
import * as filesList from "./routes/files/list";
import * as filesOp from "./routes/files/op";
import * as filesPage from "./routes/files/page";
import * as filesRaw from "./routes/files/raw";
import * as filesRead from "./routes/files/read";
import * as filesSearch from "./routes/files/search";
import * as filesStat from "./routes/files/stat";
import * as filesWrite from "./routes/files/write";
import * as flowAnswers from "./routes/flow-answers";
import * as folderPicker from "./routes/folder-picker";
import * as gitGraph from "./routes/git-graph";
import * as gitGraphCommit from "./routes/git-graph/commit";
import * as gitGraphCommitDiff from "./routes/git-graph/commit/diff";
import * as gitGraphStage from "./routes/git-graph/stage";
import * as gitGraphSwitch from "./routes/git-graph/switch";
import * as gitGraphSync from "./routes/git-graph/sync";
import * as gitGraphWorking from "./routes/git-graph/working";
import * as gitGraphWorkingBase from "./routes/git-graph/working/base";
import * as gitGraphWorkingBaseRaw from "./routes/git-graph/working/baseRaw";
import * as gitGraphWorkingDiff from "./routes/git-graph/working/diff";
import * as health from "./routes/health";
import * as hooksPermission from "./routes/hooks/permission";
import * as intentDiff from "./routes/intent-diff";
import * as intentDiffAsk from "./routes/intent-diff/ask";
import * as intentDiffHighlight from "./routes/intent-diff/highlight";
import * as intentDiffSymbol from "./routes/intent-diff/symbol";
import * as projectCommands from "./routes/project-commands";
import * as projectOverlaps from "./routes/project-overlaps";
import * as sessions from "./routes/sessions";
import * as settings from "./routes/settings";
import * as simulatorAgent from "./routes/simulatorAgent";
import * as simulators from "./routes/simulators";
import * as sketches from "./routes/sketches";
import * as canvasAgents from "./routes/canvasAgents";
import * as roles from "./routes/roles";
import * as secrets from "./routes/secrets";
import * as templateDraft from "./routes/template-draft";
import * as todos from "./routes/todos";
import * as todosAgent from "./routes/todos/agent";
import * as todosJira from "./routes/todos/jira";
import * as tokens from "./routes/tokens";
import * as usage from "./routes/usage";
import * as worktreeWizard from "./routes/worktree-wizard";

export const routes: Route[] = [
  { method: "POST", path: "/api/actions", handler: actions.POST },
  { method: "GET", path: "/api/activity", handler: activity.GET },
  { method: "GET", path: "/api/app-status", handler: appStatus.GET },
  { method: "POST", path: "/api/app-status", handler: appStatus.POST },
  { method: "POST", path: "/api/attachments", handler: attachments.POST },
  { method: "GET", path: "/api/attachments/raw", handler: attachments.GET },
  { method: "GET", path: "/api/board", handler: board.GET },
  { method: "GET", path: "/api/branch-status", handler: branchStatus.GET },
  { method: "GET", path: "/api/chat", handler: chat.GET },
  { method: "GET", path: "/api/conversation", handler: conversation.GET },
  { method: "GET", path: "/api/dev-ports", handler: devPorts.GET },
  { method: "GET", path: "/api/doc/:path{.+}", handler: doc.GET },
  { method: "GET", path: "/api/files/grep", handler: filesGrep.GET },
  { method: "GET", path: "/api/files/list", handler: filesList.GET },
  { method: "POST", path: "/api/files/op", handler: filesOp.POST },
  { method: "GET", path: "/api/files/page/:path{.+}", handler: filesPage.GET },
  { method: "GET", path: "/api/files/raw", handler: filesRaw.GET },
  { method: "GET", path: "/api/files/read", handler: filesRead.GET },
  { method: "GET", path: "/api/files/search", handler: filesSearch.GET },
  { method: "GET", path: "/api/files/stat", handler: filesStat.GET },
  { method: "POST", path: "/api/files/write", handler: filesWrite.POST },
  { method: "POST", path: "/api/flow-answers", handler: flowAnswers.POST },
  { method: "POST", path: "/api/folder-picker", handler: folderPicker.POST },
  { method: "GET", path: "/api/git-graph/commit/diff", handler: gitGraphCommitDiff.GET },
  { method: "GET", path: "/api/git-graph/commit", handler: gitGraphCommit.GET },
  { method: "GET", path: "/api/git-graph", handler: gitGraph.GET },
  { method: "POST", path: "/api/git-graph/stage", handler: gitGraphStage.POST },
  { method: "POST", path: "/api/git-graph/switch", handler: gitGraphSwitch.POST },
  { method: "POST", path: "/api/git-graph/sync", handler: gitGraphSync.POST },
  { method: "GET", path: "/api/git-graph/working/base", handler: gitGraphWorkingBase.GET },
  { method: "GET", path: "/api/git-graph/working/base/raw", handler: gitGraphWorkingBaseRaw.GET },
  { method: "GET", path: "/api/git-graph/working/diff", handler: gitGraphWorkingDiff.GET },
  { method: "GET", path: "/api/git-graph/working", handler: gitGraphWorking.GET },
  { method: "GET", path: "/api/health", handler: health.GET },
  { method: "POST", path: "/api/hooks/permission", handler: hooksPermission.POST },
  { method: "GET", path: "/api/intent-diff/ask", handler: intentDiffAsk.GET },
  { method: "POST", path: "/api/intent-diff/ask", handler: intentDiffAsk.POST },
  { method: "POST", path: "/api/intent-diff/highlight", handler: intentDiffHighlight.POST },
  { method: "GET", path: "/api/intent-diff", handler: intentDiff.GET },
  { method: "GET", path: "/api/intent-diff/symbol", handler: intentDiffSymbol.GET },
  { method: "GET", path: "/api/project-commands", handler: projectCommands.GET },
  { method: "POST", path: "/api/project-commands", handler: projectCommands.POST },
  { method: "GET", path: "/api/project-overlaps", handler: projectOverlaps.GET },
  { method: "GET", path: "/api/sessions", handler: sessions.GET },
  { method: "GET", path: "/api/settings", handler: settings.GET },
  { method: "PUT", path: "/api/settings", handler: settings.PUT },
  { method: "POST", path: "/api/canvas-agents", handler: canvasAgents.POST },
  { method: "POST", path: "/api/canvas-agents/handoff", handler: canvasAgents.handoff },
  { method: "GET", path: "/api/roles", handler: roles.GET },
  { method: "PUT", path: "/api/roles", handler: roles.PUT },
  { method: "GET", path: "/api/secrets", handler: secrets.GET },
  { method: "PUT", path: "/api/secrets", handler: secrets.PUT },
  { method: "DELETE", path: "/api/secrets", handler: secrets.DELETE },
  { method: "GET", path: "/api/simulators", handler: simulators.GET },
  { method: "GET", path: "/api/simulators/:id/stream", handler: simulators.STREAM },
  { method: "GET", path: "/api/simulators/:id/body", handler: simulators.BODY },
  { method: "GET", path: "/api/simulators/:id/shape", handler: simulators.SHAPE },
  { method: "GET", path: "/api/simulators/:id/bezel", handler: simulators.BEZEL },
  { method: "POST", path: "/api/simulators/:id/touch", handler: simulators.TOUCH },
  { method: "POST", path: "/api/simulators/:id/boot", handler: simulators.BOOT },
  { method: "POST", path: "/api/simulators/:id/shutdown", handler: simulators.SHUTDOWN },
  { method: "POST", path: "/api/simulators/:id/fold", handler: simulators.FOLD },
  { method: "POST", path: "/api/simulators/:id/repair", handler: simulators.REPAIR },
  { method: "POST", path: "/api/simulators/:id/press", handler: simulators.PRESS },
  { method: "POST", path: "/api/simulators/:id/scroll", handler: simulators.SCROLL },
  { method: "POST", path: "/api/simulators/:id/turn", handler: simulators.TURN },
  { method: "POST", path: "/api/simulators/:id/recording", handler: simulators.RECORD },
  { method: "POST", path: "/api/simulators/:id/recording/stop", handler: simulators.STOP_RECORDING },
  { method: "GET", path: "/api/simulators/:id/agent", handler: simulatorAgent.GET },
  { method: "POST", path: "/api/simulators/:id/agent", handler: simulatorAgent.POST },
  { method: "GET", path: "/api/simulators/:id/agent/tools", handler: simulatorAgent.NO_STREAM },
  { method: "POST", path: "/api/simulators/:id/agent/tools", handler: simulatorAgent.TOOLS },
  { method: "POST", path: "/api/simulators/:id/capture", handler: simulatorAgent.CAPTURE },
  { method: "POST", path: "/api/simulators/recordings/scenes", handler: simulators.SCENES },
  { method: "POST", path: "/api/simulators/device-hub", handler: simulators.DEVICE_HUB },
  { method: "GET", path: "/api/sketches", handler: sketches.GET },
  { method: "PUT", path: "/api/sketches", handler: sketches.PUT },
  { method: "POST", path: "/api/template-draft", handler: templateDraft.POST },
  { method: "POST", path: "/api/todos/agent", handler: todosAgent.POST },
  { method: "GET", path: "/api/todos/jira", handler: todosJira.GET },
  { method: "POST", path: "/api/todos/jira", handler: todosJira.POST },
  { method: "GET", path: "/api/todos", handler: todos.GET },
  { method: "POST", path: "/api/todos", handler: todos.POST },
  { method: "GET", path: "/api/tokens", handler: tokens.GET },
  { method: "GET", path: "/api/usage", handler: usage.GET },
  { method: "POST", path: "/api/worktree-wizard", handler: worktreeWizard.POST },
];

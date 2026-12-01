/** A worker that only reads: it may run commands and read files, never edit them. */
export const READONLY_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/**
 * Tools a bot session is never given: every connector tool that writes outside Agent Control, and
 * pushing or merging. Claude Code deny rules name tools exactly, so each one is listed.
 */
const SLACK = ["slack_send_message", "slack_send_message_draft", "slack_schedule_message", "slack_create_canvas", "slack_update_canvas", "slack_add_reaction"];

const ATLASSIAN = [
  "addCommentToJiraIssue",
  "addWorklogToJiraIssue",
  "createJiraIssue",
  "editJiraIssue",
  "transitionJiraIssue",
  "createIssueLink",
  "createConfluencePage",
  "updateConfluencePage",
  "createConfluenceFooterComment",
  "createConfluenceInlineComment",
  "createCompassComponent",
  "createCompassComponentRelationship",
  "createCompassCustomFieldDefinition",
];

const NOTION = [
  "notion-create-pages",
  "notion-update-page",
  "notion-delete-pages",
  "notion-move-pages",
  "notion-duplicate-page",
  "notion-create-database",
  "notion-delete-databases",
  "notion-update-data-source",
  "notion-create-view",
  "notion-update-view",
  "notion-create-comment",
  "notion-update-comment",
  "notion-delete-comment",
  "notion-set-comment-reaction",
  "notion-set-discussion-resolved",
  "notion-create-suggested-edit",
  "notion-resolve-suggested-edit",
  "notion-create-attachment",
  "notion-create-file-upload",
  "notion-create-folder",
  "notion-update-folder",
  "notion-restore-pages",
  "notion-restore-version",
  "notion-create-meeting-note",
  "notion-link-meeting-note-to-calendar-event",
  "notion-convert-to-meetings-database",
  "notion-convert-page-to-skill",
  "notion-upload-skill",
  "notion-update-skill-settings",
  "notion-update-page-favorites",
  "notion-update-sidebar-tabs",
  "notion-calendar-create-events",
  "notion-calendar-update-events",
  "notion-calendar-cancel-events",
  "notion-spawn-session",
  "notion-send-message-to-session",
  "notion-stop-session",
];

const FIGMA = ["use_figma", "create_new_file", "generate_diagram", "create_generative_plugin", "update_generative_plugin", "create_shader", "update_shader", "upload_assets"];

export const BOT_DISALLOWED_TOOLS: readonly string[] = [
  ...SLACK.map((tool) => `mcp__claude_ai_Slack__${tool}`),
  ...ATLASSIAN.map((tool) => `mcp__claude_ai_Atlassian_Rovo__${tool}`),
  ...ATLASSIAN.map((tool) => `mcp__claude_ai_Atlassian__${tool}`),
  ...NOTION.map((tool) => `mcp__claude_ai_Notion__${tool}`),
  ...FIGMA.map((tool) => `mcp__plugin_figma_figma__${tool}`),
  ...FIGMA.map((tool) => `mcp__claude_ai_Figma__${tool}`),
  "Bash(git push:*)",
  "Bash(gh pr merge:*)",
  "Bash(gh pr create:*)",
];

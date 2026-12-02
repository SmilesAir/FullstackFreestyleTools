import type { Dictionary } from './i18n/dictionaries';
import { PERMISSIONS, type PermissionKey } from './permissions';

// Each tool's name and description are in the dictionaries (lib/i18n/*/tools.ts), under
// the tool's key.
// Every permission but the ones that add to another tool instead of opening one of
// their own (Judge Trainer Editor: editing the Judging Trainer's examples). Those are
// named in the dictionaries too, for the Permissions Editor.
type ToolPermissionKey = Exclude<PermissionKey, 'judge_trainer_editor'>;

export type ToolKey = ToolPermissionKey | 'permissions' | 'settings' | 'backups' | 'public_api' | 'profile' | 'activity' | 'judging_trainer' | 'wiki';
type ToolInfo = { key: ToolKey; href: string };

// TypeScript enforces an entry here for every permission that opens a tool.
const TOOL_HREF: Record<ToolPermissionKey, string> = {
  player_editor: '/players',
  data_bridge: '/data-bridge',
  event_creator: '/events',
  event_editor: '/event-editor',
  head_judge: '/head-judge',
  event_music: '/event-music',
  pool_review: '/pool-review',
  rankings_generator: '/rankings-generator',
  results_parser: '/results-parser',
  event_registration: '/event-registration',
};

export const FLAGGED_TOOLS: ToolInfo[] = PERMISSIONS.flatMap((p) =>
  p.key === 'judge_trainer_editor' ? [] : [{ key: p.key, href: TOOL_HREF[p.key] }]
);

// Not permission-flag-gated (the Permissions Editor is intentionally
// admin-only, not assignable via a group) — shown only when access.isAdmin.
export const ADMIN_ONLY_TOOLS: ToolInfo[] = [
  { key: 'permissions', href: '/permissions' },
  { key: 'settings', href: '/settings' },
  { key: 'backups', href: '/backups' },
  { key: 'public_api', href: '/public-api' },
];

// Available to any logged-in user regardless of permissions/admin status (the Wiki
// needs no sign-in at all; it's listed here so the Control Panel shows it).
export const ALWAYS_AVAILABLE_TOOLS: ToolInfo[] = [
  { key: 'profile', href: '/profile' },
  { key: 'activity', href: '/activity' },
  { key: 'judging_trainer', href: '/judging-trainer' },
  { key: 'wiki', href: '/wiki' },
];

const ALL_TOOLS = [...FLAGGED_TOOLS, ...ADMIN_ONLY_TOOLS, ...ALWAYS_AVAILABLE_TOOLS];

export function isToolKey(key: string): key is ToolKey {
  return ALL_TOOLS.some((x) => x.key === key);
}

// The browser tab title for a tool's pages: its name in the Control Panel.
export function toolTitle(t: Dictionary, href: string): string {
  const tool = ALL_TOOLS.find((x) => x.href === href);
  if (!tool) throw new Error(`No tool at ${href}`);
  return t.tools[tool.key].label;
}

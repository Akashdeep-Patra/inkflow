// Shared types for the local package server layer.

export type CommandMeta = {
  title: string;
  description: string;
  readOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
};

export type CommandContext = {
  now: () => number;
  emit: (event: string, payload: unknown) => void;
  library?: Array<{ id: string; name: string; elements: unknown[]; createdAt: number }>;
  settings?: Record<string, unknown>;
};

export type CommandResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
  revision?: number;
  affectedIds?: string[];
  undoToken?: string;
};

export type CommandHandler<TInput = unknown, TOutput = unknown> = (
  input: TInput,
  ctx: CommandContext,
) => Promise<CommandResult<TOutput>> | CommandResult<TOutput>;

export type CommandDefinition<TInput = unknown, TOutput = unknown> = {
  name: string;
  meta: CommandMeta;
  inputSchema: unknown; // Zod schema or JSON schema
  handler: CommandHandler<TInput, TOutput>;
};

export type SceneNode = {
  id: string;
  type: "rect" | "ellipse" | "diamond" | "text" | "arrow" | "line" | "frame";
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  strokeColor?: string;
  backgroundColor?: string;
  opacity?: number;
};

export type Scene = {
  id: string;
  name: string;
  nodes: SceneNode[];
  revision: number;
  createdAt: number;
  updatedAt: number;
};

export type SceneStore = {
  list: () => Scene[];
  get: (id: string) => Scene | undefined;
  create: (name: string) => Scene;
  update: (id: string, patch: Partial<Scene>) => Scene | undefined;
  delete: (id: string) => boolean;
  addNode: (sceneId: string, node: SceneNode) => Scene | undefined;
  updateNode: (sceneId: string, nodeId: string, patch: Partial<SceneNode>) => Scene | undefined;
  deleteNodes: (sceneId: string, nodeIds: string[]) => Scene | undefined;
};
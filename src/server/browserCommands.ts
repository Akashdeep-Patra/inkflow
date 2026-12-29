import { z } from "zod";
import type { AgentBridge } from "./agentBridge";
import type { TunnelManager } from "./tunnel";
import type { CommandDefinition, CommandResult } from "./types";

type Registry = { register: (command: CommandDefinition) => void };

const sceneId = z.string().min(1);
const patch = z.record(z.string(), z.unknown());

const elementInput = z.object({
  type: z.string().describe("rectangle, diamond, ellipse, arrow, line, freedraw, text, stickynote, image, frame, or embed. Legacy aliases rect, box, circle, sticky, and note are accepted."),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  angle: z.number().optional(),
  strokeColor: z.string().optional(),
  backgroundColor: z.string().optional(),
  fillStyle: z.enum(["hachure", "cross-hatch", "solid"]).optional(),
  strokeWidth: z.number().optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  roughness: z.number().optional(),
  opacity: z.number().min(0).max(100).optional(),
  seed: z.number().optional(),
  text: z.string().optional(),
  fontSize: z.number().optional(),
  fontFamily: z.string().optional(),
  fontWeight: z.enum(["normal", "bold"]).optional(),
  fontStyle: z.enum(["normal", "italic"]).optional(),
  letterSpacing: z.number().optional(),
  lineHeight: z.number().optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
  points: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  startBinding: z.string().nullable().optional(),
  endBinding: z.string().nullable().optional(),
  startArrowhead: z.enum(["none", "arrow", "triangle", "dot", "bar"]).optional(),
  endArrowhead: z.enum(["none", "arrow", "triangle", "dot", "bar"]).optional(),
  arrowType: z.enum(["sharp", "round", "elbow"]).optional(),
  roundness: z.number().optional(),
  hachureGap: z.number().optional(),
  locked: z.boolean().optional(),
  frameId: z.string().nullable().optional(),
  imageUrl: z.string().optional(),
  embedUrl: z.string().optional(),
});

function ok(data: unknown): CommandResult {
  return { ok: true, data };
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; "));
  }
  return parsed.data;
}

/**
 * MCP tools backed by the browser app. The names match the handlers in
 * src/client/lib/agentBridge.ts and the Editor/AgentHost adapters.
 */
export function createBrowserCommands(bridge: AgentBridge, tunnel?: TunnelManager): CommandDefinition[] {
  const command = (
    name: string,
    meta: CommandDefinition["meta"],
    schema: z.ZodTypeAny,
    handler: (input: unknown) => Promise<CommandResult> | CommandResult,
  ): CommandDefinition => ({
    name,
    meta,
    inputSchema: schema,
    handler: (input) => handler(input),
  });

  const forwardTo = (
    name: string,
    meta: CommandDefinition["meta"],
    schema: z.ZodTypeAny,
    target: "any" | "editor" = "any",
  ): CommandDefinition =>
    command(name, meta, schema, async (input) => {
      const parsed = parse(schema, input);
      const data = parsed as Record<string, unknown>;
      const value = await bridge.request(name, data, {
        target,
        sceneId: typeof data.sceneId === "string" ? data.sceneId : undefined,
      });
      return ok(value);
    });

  return [
    command(
      "app_status",
      {
        title: "App status",
        description: "Check whether an Inkflow browser tab is connected and which route it shows.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
      () => ok(bridge.status()),
    ),
    forwardTo(
      "get_workspace",
      {
        title: "Get workspace",
        description: "Read workspace settings, scenes, collections, libraries, and members from the browser app.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),

    forwardTo(
      "list_scenes",
      {
        title: "List scenes",
        description: "List scenes in the real Inkflow workspace. Optional query filters by title.",
        readOnly: true,
        idempotent: true,
      },
      z.object({ query: z.string().optional() }),
    ),
    forwardTo(
      "get_scene",
      {
        title: "Get scene",
        description: "Get one scene with its full elements and app state. Uses the live editor state when that scene is open.",
        readOnly: true,
        idempotent: true,
      },
      z.object({ sceneId }),
    ),
    forwardTo(
      "create_scene",
      {
        title: "Create scene",
        description: "Create a scene in the browser workspace. Pass open=true to open it in the editor.",
      },
      z.object({
        name: z.string().optional(),
        title: z.string().optional(),
        collectionId: z.string().nullable().optional(),
        content: z.record(z.string(), z.unknown()).optional(),
        open: z.boolean().optional(),
      }),
    ),
    forwardTo(
      "update_scene",
      {
        title: "Update scene",
        description: "Update a scene title, favorite flag, collection, thumbnail, or content.",
      },
      z.object({
        sceneId,
        title: z.string().optional(),
        name: z.string().optional(),
        favorite: z.boolean().optional(),
        collectionId: z.string().nullable().optional(),
        thumbnail: z.string().nullable().optional(),
        content: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
    forwardTo(
      "delete_scene",
      {
        title: "Delete scene",
        description: "Delete a scene from the browser workspace.",
        destructive: true,
      },
      z.object({ sceneId }),
    ),
    forwardTo(
      "duplicate_scene",
      {
        title: "Duplicate scene",
        description: "Copy a scene in the browser workspace.",
      },
      z.object({ sceneId }),
    ),
    forwardTo(
      "move_scene",
      {
        title: "Move scene",
        description: "Move a scene into a collection, or pass null to remove it from a collection.",
      },
      z.object({ sceneId, collectionId: z.string().nullable() }),
    ),
    forwardTo(
      "open_scene",
      {
        title: "Open scene",
        description: "Open a scene in the browser editor.",
      },
      z.object({ sceneId }),
    ),
    forwardTo(
      "open_view",
      {
        title: "Open view",
        description: "Navigate the browser to a dashboard view: all, favorites, shapes, settings, team, developer, or collection.",
      },
      z.object({
        view: z.enum(["all", "favorites", "shapes", "settings", "team", "developer", "collection"]),
        collectionId: z.string().optional(),
      }),
    ),

    forwardTo(
      "list_collections",
      {
        title: "List collections",
        description: "List collections in the workspace.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),
    forwardTo(
      "create_collection",
      {
        title: "Create collection",
        description: "Create a collection for grouping scenes.",
      },
      z.object({ name: z.string().min(1) }),
    ),
    forwardTo(
      "rename_collection",
      {
        title: "Rename collection",
        description: "Rename a collection.",
      },
      z.object({ id: z.string().min(1), name: z.string().min(1) }),
    ),
    forwardTo(
      "delete_collection",
      {
        title: "Delete collection",
        description: "Delete a collection. Its scenes stay in the workspace.",
        destructive: true,
      },
      z.object({ id: z.string().min(1) }),
    ),

    forwardTo(
      "list_library",
      {
        title: "List library",
        description: "List saved shape packs in the shapes library.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),
    forwardTo(
      "save_to_library",
      {
        title: "Save to library",
        description: "Save a list of elements as a reusable shape pack in the shapes library.",
      },
      z.object({ name: z.string().min(1), elements: z.array(z.record(z.string(), z.unknown())) }),
    ),
    forwardTo(
      "delete_library",
      {
        title: "Delete from library",
        description: "Delete a shape pack from the shapes library.",
        destructive: true,
      },
      z.object({ id: z.string().min(1) }),
    ),
    forwardTo(
      "insert_library_item",
      {
        title: "Insert library item",
        description: "Insert a shape pack into the open editor scene.",
      },
      z.object({ libraryItemId: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "save_selection_to_library",
      {
        title: "Save selection to library",
        description: "Save the selected shapes in the open editor as a shape pack.",
      },
      z.object({ name: z.string().optional() }),
      "editor",
    ),

    forwardTo(
      "list_comments",
      {
        title: "List comments",
        description: "List comments on a scene.",
        readOnly: true,
        idempotent: true,
      },
      z.object({ sceneId }),
    ),
    forwardTo(
      "add_comment",
      {
        title: "Add comment",
        description: "Add a comment to a scene. x and y are canvas coordinates when given.",
      },
      z.object({
        sceneId,
        body: z.string().min(1),
        x: z.number().optional(),
        y: z.number().optional(),
        elementId: z.string().nullable().optional(),
      }),
    ),
    forwardTo(
      "update_comment",
      {
        title: "Update comment",
        description: "Resolve or edit a comment.",
      },
      z.object({
        commentId: z.string().min(1),
        resolved: z.boolean().optional(),
        body: z.string().min(1).optional(),
      }),
    ),
    forwardTo(
      "delete_comment",
      {
        title: "Delete comment",
        description: "Delete a comment.",
        destructive: true,
      },
      z.object({ commentId: z.string().min(1) }),
    ),

    forwardTo(
      "get_settings",
      {
        title: "Get settings",
        description: "Read workspace settings, theme, grid size, and browser preferences.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),
    forwardTo(
      "set_settings",
      {
        title: "Set settings",
        description: "Change the workspace name, theme, or default grid size.",
      },
      z.object({
        theme: z.enum(["light", "dark"]).optional(),
        gridSize: z.number().min(1).max(500).nullable().optional(),
        workspaceName: z.string().min(1).optional(),
      }),
    ),

    forwardTo(
      "create_backup",
      {
        title: "Create backup",
        description: "Return a full backup of browser IndexedDB data: index, scenes, comments, libraries, and preferences.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),
    forwardTo(
      "restore_backup",
      {
        title: "Restore backup",
        description: "Replace browser data with a backup object returned by create_backup. This replaces local scenes.",
        destructive: true,
      },
      z.object({ backup: z.record(z.string(), z.unknown()) }),
    ),
    forwardTo(
      "export_backup_zip",
      {
        title: "Export backup ZIP",
        description: "Build the same ZIP backup that the dashboard downloads. Returns base64 bytes and the filename.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
    ),
    forwardTo(
      "restore_backup_zip",
      {
        title: "Restore backup ZIP",
        description: "Restore browser data from base64 ZIP bytes produced by export_backup_zip. This replaces local scenes.",
        destructive: true,
      },
      z.object({ base64: z.string().min(1) }),
    ),

    forwardTo(
      "get_editor_state",
      {
        title: "Get editor state",
        description: "Read the live editor state: elements, selection, tool, view, style, theme, lock, history, presenting, and live session info.",
        readOnly: true,
        idempotent: true,
      },
      z.object({ sceneId: sceneId.optional() }),
      "editor",
    ),
    forwardTo(
      "run_editor_action",
      {
        title: "Run editor action",
        description: "Run a built-in editor command palette action by id, such as theme, export, share, present, templateFlow, or selectAll.",
      },
      z.object({ action: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "set_tool",
      {
        title: "Set tool",
        description: "Select an editor tool: hand, select, rectangle, diamond, ellipse, arrow, line, freedraw, text, stickynote, lasso, eraser, frame, laser, image, bucket, or embed.",
      },
      z.object({ tool: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "select_elements",
      {
        title: "Select elements",
        description: "Set the editor selection to these element ids.",
      },
      z.object({ ids: z.array(z.string().min(1)) }),
      "editor",
    ),
    forwardTo(
      "select_all",
      {
        title: "Select all",
        description: "Select every unlocked element in the open scene.",
      },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "clear_selection",
      {
        title: "Clear selection",
        description: "Clear the current editor selection.",
      },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "get_selection",
      {
        title: "Get selection",
        description: "Return the currently selected elements.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "add_element",
      {
        title: "Add element",
        description: "Add one element to the open editor scene, such as a rectangle, text, arrow, frame, sticky note, or freedraw shape.",
      },
      elementInput,
      "editor",
    ),
    forwardTo(
      "add_elements",
      {
        title: "Add elements",
        description: "Add several elements to the open editor scene in one edit.",
      },
      z.object({ elements: z.array(elementInput) }),
      "editor",
    ),
    forwardTo(
      "update_elements",
      {
        title: "Update elements",
        description: "Patch one or more elements by id, or patch the current selection when ids are omitted.",
      },
      z.object({
        id: z.string().optional(),
        ids: z.array(z.string().min(1)).optional(),
        patch,
      }),
      "editor",
    ),
    forwardTo(
      "delete_elements",
      {
        title: "Delete elements",
        description: "Delete elements by id. Locked elements stay unless unlocked first.",
        destructive: true,
      },
      z.object({ ids: z.array(z.string().min(1)).min(1) }),
      "editor",
    ),
    forwardTo(
      "delete_selection",
      {
        title: "Delete selection",
        description: "Delete the selected elements.",
        destructive: true,
      },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "duplicate_elements",
      {
        title: "Duplicate elements",
        description: "Duplicate elements by id, or the current selection when ids are omitted.",
      },
      z.object({ ids: z.array(z.string().min(1)).optional(), offset: z.number().optional() }),
      "editor",
    ),
    forwardTo(
      "move_elements",
      {
        title: "Move elements",
        description: "Move elements by dx and dy, or move the current selection when ids are omitted.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        dx: z.number().optional(),
        dy: z.number().optional(),
      }),
      "editor",
    ),
    forwardTo(
      "resize_elements",
      {
        title: "Resize elements",
        description: "Set x, y, width, or height on elements by id, or on the current selection when ids are omitted.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().min(0).optional(),
        height: z.number().min(0).optional(),
        keepAspect: z.boolean().optional(),
      }),
      "editor",
    ),
    forwardTo(
      "rotate_elements",
      {
        title: "Rotate elements",
        description: "Set the rotation angle in radians on elements or the current selection.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        angle: z.number(),
      }),
      "editor",
    ),
    forwardTo(
      "align_elements",
      {
        title: "Align elements",
        description: "Align elements to their combined bounds: left, center, right, top, middle, or bottom.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        alignment: z.enum(["left", "center", "right", "top", "middle", "bottom"]),
      }),
      "editor",
    ),
    forwardTo(
      "distribute_elements",
      {
        title: "Distribute elements",
        description: "Space three or more elements evenly on the horizontal or vertical axis.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        axis: z.enum(["horizontal", "vertical"]),
      }),
      "editor",
    ),
    forwardTo(
      "set_style",
      {
        title: "Set style",
        description: "Update current editor style defaults and apply them to the selection. Use currentItem* keys such as currentItemStrokeColor or currentItemFontSize.",
      },
      z.object({ patch }),
      "editor",
    ),
    forwardTo(
      "lock_elements",
      {
        title: "Lock elements",
        description: "Lock or unlock elements by id.",
      },
      z.object({ ids: z.array(z.string().min(1)).min(1), locked: z.boolean() }),
      "editor",
    ),
    forwardTo(
      "set_scene_lock",
      {
        title: "Lock scene",
        description: "Lock or unlock the whole scene.",
      },
      z.object({ locked: z.boolean() }),
      "editor",
    ),
    forwardTo(
      "layer_order",
      {
        title: "Change layer order",
        description: "Move elements to the front, to the back, one step forward, or one step backward.",
      },
      z.object({
        ids: z.array(z.string().min(1)).optional(),
        order: z.enum(["front", "back", "forward", "backward"]),
      }),
      "editor",
    ),
    forwardTo(
      "undo",
      { title: "Undo", description: "Undo the last editor change.", idempotent: false },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "redo",
      { title: "Redo", description: "Redo the last undone editor change." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "copy_selection",
      { title: "Copy selection", description: "Copy the selected elements to the editor clipboard." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "cut_selection",
      { title: "Cut selection", description: "Copy and delete the selected elements." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "paste_clipboard",
      { title: "Paste clipboard", description: "Paste elements from the editor clipboard." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "add_template",
      {
        title: "Add template",
        description: "Add the welcome template or the flow template to the open scene.",
      },
      z.object({ template: z.enum(["welcome", "flow"]) }),
      "editor",
    ),
    forwardTo(
      "import_scene_data",
      {
        title: "Import scene data",
        description: "Import an array of elements, a SceneContent object, or an .inkflow/.excalidraw scene into the editor. mode=append is the default.",
      },
      z.object({
        data: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]),
        mode: z.enum(["append", "replace"]).optional(),
      }),
      "editor",
    ),
    forwardTo(
      "import_mermaid",
      {
        title: "Import Mermaid diagram",
        description: "Turn Mermaid flowchart text into diagram elements in the open scene.",
      },
      z.object({ source: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "generate_diagram",
      {
        title: "Generate diagram",
        description: "Turn a plain-text flow description into diagram elements in the open scene.",
      },
      z.object({ prompt: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "export_scene",
      {
        title: "Export scene",
        description: "Export a scene as json, inkflow, png, jpeg, webp, svg, or pdf. Returns text or base64 bytes.",
        readOnly: true,
        idempotent: true,
      },
      z.object({
        sceneId: sceneId.optional(),
        format: z.enum(["json", "inkflow", "png", "jpeg", "webp", "svg", "pdf"]),
        scale: z.number().min(0.5).max(4).optional(),
        background: z.string().optional(),
      }),
      "any",
    ),
    forwardTo(
      "export_wireframe_html",
      {
        title: "Export wireframe HTML",
        description: "Turn the selected elements (or frames when nothing is selected) into prototype HTML.",
        readOnly: true,
        idempotent: true,
      },
      z.object({ ids: z.array(z.string().min(1)).optional() }),
      "editor",
    ),
    forwardTo(
      "start_presentation",
      { title: "Start presentation", description: "Start the slide show from the open scene." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "set_presentation_slide",
      { title: "Set presentation slide", description: "Show a slide by zero-based index during a presentation." },
      z.object({ index: z.number().int().min(0) }),
      "editor",
    ),
    forwardTo(
      "end_presentation",
      { title: "End presentation", description: "Exit the slide show." },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "set_view",
      {
        title: "Set view",
        description: "Set editor zoom and scroll position, or fit all content when fit is true.",
      },
      z.object({
        zoom: z.number().min(0.1).max(8).optional(),
        scrollX: z.number().optional(),
        scrollY: z.number().optional(),
        fit: z.boolean().optional(),
      }),
      "editor",
    ),
    forwardTo(
      "set_grid_size",
      {
        title: "Set grid size",
        description: "Show or hide the canvas grid. Pass null to hide it.",
      },
      z.object({ gridSize: z.number().min(1).max(500).nullable() }),
      "editor",
    ),
    forwardTo(
      "set_minimap",
      { title: "Set minimap", description: "Show or hide the minimap." },
      z.object({ visible: z.boolean() }),
      "editor",
    ),
    forwardTo(
      "set_zen",
      { title: "Set zen mode", description: "Enter or leave zen mode in the editor." },
      z.object({ enabled: z.boolean() }),
      "editor",
    ),
    forwardTo(
      "set_properties_panel",
      { title: "Set properties panel", description: "Show or hide the editor properties panel." },
      z.object({ visible: z.boolean() }),
      "editor",
    ),
    forwardTo(
      "set_theme",
      { title: "Set theme", description: "Switch the app theme between light and dark." },
      z.object({ theme: z.enum(["light", "dark"]) }),
      "editor",
    ),
    forwardTo(
      "toggle_fullscreen",
      { title: "Fullscreen", description: "Enter, exit, or toggle browser fullscreen." },
      z.object({ enabled: z.boolean().optional() }),
      "editor",
    ),

    command(
      "get_share_tunnel",
      {
        title: "Get share tunnel",
        description:
          "Read the local share tunnel state: status, provider, public URL, local URL, and available providers.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
      () => {
        if (!tunnel) throw new Error("Share tunnel control is not available in this server.");
        return ok(tunnel.info());
      },
    ),
    command(
      "start_share_tunnel",
      {
        title: "Start share tunnel",
        description:
          "Start the tunnel that serves Inkflow from this machine. provider=auto picks cloudflared, localhost.run, or a LAN URL when available. The tunnel stops on its own when no host browser tab is sharing.",
      },
      z.object({
        provider: z.enum(["auto", "cloudflared", "localtunnel", "direct", "local"]).optional(),
      }),
      async (input) => {
        if (!tunnel) throw new Error("Share tunnel control is not available in this server.");
        const parsed = parse(
          z.object({
            provider: z
            .enum(["auto", "cloudflared", "localhostrun", "localtunnel", "direct", "local"])
            .optional(),
          }),
          input,
        );
        return ok(await tunnel.start(parsed.provider));
      },
    ),
    command(
      "stop_share_tunnel",
      {
        title: "Stop share tunnel",
        description: "Stop the local share tunnel. Shared links served through it stop working.",
        destructive: true,
      },
      z.object({}),
      async () => {
        if (!tunnel) throw new Error("Share tunnel control is not available in this server.");
        return ok(await tunnel.stop());
      },
    ),
    forwardTo(
      "start_live_session",
      {
        title: "Start live session",
        description:
          "Start a live collaboration session for the open scene. Starts the share tunnel if needed and returns the session token and tunneled guest link.",
      },
      z.object({
        permission: z.enum(["view", "edit"]).default("edit"),
        ttlMinutes: z.number().int().min(1).max(1440).optional(),
      }),
      "editor",
    ),
    forwardTo(
      "get_live_session",
      {
        title: "Get live session",
        description: "Read the live session state: token, tunneled link, role, permission, peers, and invites.",
        readOnly: true,
        idempotent: true,
      },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "end_live_session",
      { title: "End live session", description: "End the live session for the open scene.", destructive: true },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "create_live_invite",
      { title: "Create live invite", description: "Create a named, single-browser invite link for the live session." },
      z.object({ name: z.string().min(1).max(40) }),
      "editor",
    ),
    forwardTo(
      "list_live_invites",
      { title: "List live invites", description: "List named invites for the open live session.", readOnly: true, idempotent: true },
      z.object({}),
      "editor",
    ),
    forwardTo(
      "revoke_live_invite",
      { title: "Revoke live invite", description: "Revoke a named invite by seat token." },
      z.object({ seat: z.string().min(1) }),
      "editor",
    ),
    forwardTo(
      "take_host",
      { title: "Take host seat", description: "Take over the host seat in a live session when the host is away." },
      z.object({}),
      "editor",
    ),
  ];
}

export function registerBrowserCommands(registry: Registry, bridge: AgentBridge, tunnel?: TunnelManager): void {
  for (const command of createBrowserCommands(bridge, tunnel)) registry.register(command);
}

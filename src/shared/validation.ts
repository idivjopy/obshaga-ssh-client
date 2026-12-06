import { z } from "zod";
const id = z.uuid();
const name = z.string().trim().min(1).max(120);
export const profileSchema = z
  .object({
    id,
    name,
    folderId: id.nullable(),
    host: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .refine((s) => !/[\s/\\\x00-\x1f]/.test(s), "Некорректный адрес"),
    port: z.number().int().min(1).max(65535),
    username: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .refine((s) => !/[\x00-\x1f]/.test(s)),
    auth: z.enum(["password", "privateKey"]),
    keyPath: z.string().max(4096),
    initialPath: z.string().max(4096),
    favorite: z.boolean(),
    secretRef: id.optional(),
  })
  .strict();
export const profileInputSchema = profileSchema
  .omit({ secretRef: true })
  .extend({
    secret: z.string().max(16384).optional(),
    remember: z.boolean(),
    forgetSecret: z.boolean().optional(),
  });
export const folderSchema = z
  .object({ id, name, parentId: id.nullable() })
  .strict();
export const settingsSchema = z
  .object({
    theme: z.enum(["dark", "light", "system"]),
    appearance: z.enum(["graphite", "midnight", "oled"]).default("graphite"),
    fontSize: z.number().int().min(10).max(28),
    commandHints: z.boolean().default(true),
    layout: z
      .object({
        sidebarWidth: z.number().int().min(180).max(420),
        fileWidth: z.number().int().min(240).max(580),
        showConnections: z.boolean(),
        showFiles: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const librarySchema = z
  .object({
    version: z.literal(1),
    profiles: z.array(profileSchema).max(10000),
    folders: z.array(folderSchema).max(1000),
    settings: settingsSchema,
  })
  .strict();
export const remotePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((s) => !s.includes("\0"), "Недопустимый путь");
export const identifier = id;
export function validateTree(
  folders: { id: string; parentId: string | null }[],
  profiles: { id: string; folderId: string | null }[],
) {
  const ids = new Set(folders.map((f) => f.id));
  if (
    ids.size !== folders.length ||
    new Set(profiles.map((p) => p.id)).size !== profiles.length
  )
    throw new Error("Повторяющиеся идентификаторы");
  for (const folder of folders) {
    const visited = new Set([folder.id]);
    let parent = folder.parentId;
    while (parent) {
      if (!ids.has(parent) || visited.has(parent))
        throw new Error("Некорректная структура папок");
      visited.add(parent);
      parent = folders.find((f) => f.id === parent)!.parentId;
    }
  }
  for (const profile of profiles)
    if (profile.folderId && !ids.has(profile.folderId))
      throw new Error("Папка подключения не найдена");
}

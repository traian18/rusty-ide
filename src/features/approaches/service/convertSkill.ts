// Turning a prompt-style skill into an approach guide, and starting a new guide (spec 0003,
// R12): the guide goes to `<workspace>/.rusty/skills/<id>/SKILL.md` with `kind: approach`; the
// original skill is kept. An existing guide folder is never overwritten: the id gets a suffix.

import { approachesClient, type ApproachesClient } from "../client";

/** What a conversion reads from a skill. */
export interface PromptSkill {
  name: string;
  description?: string;
  systemPrompt: string;
}

export const GUIDES_FOLDER = ".rusty/skills";

/** A guide id: lowercase letters, digits and dashes, from a name. */
export function guideId(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return id || "guide";
}

function yamlText(value: string): string {
  const line = value.replace(/\s+/g, " ").trim();
  return /^[\w ,.()/'-]*$/.test(line) && line ? line : JSON.stringify(line);
}

export function guideFile(fields: { id: string; title: string; useWhen: string; body: string }): string {
  return [
    "---",
    `name: ${fields.id}`,
    `description: ${yamlText(fields.useWhen)}`,
    "kind: approach",
    `title: ${yamlText(fields.title)}`,
    "version: 1",
    "---",
    fields.body.trim(),
    "",
  ].join("\n");
}

/** The SKILL.md a skill becomes: its name and description, and its prompt as the body. */
export function guideFromSkill(skill: PromptSkill, id = guideId(skill.name)): string {
  return guideFile({
    id,
    title: skill.name,
    useWhen: skill.description?.trim() || `the task calls for the ${skill.name} way of working`,
    body: skill.systemPrompt,
  });
}

const NEW_GUIDE_BODY = `1. Say what the problem is and how you will know it is solved.
2. Gather what you need before you change anything.
3. Change one thing at a time and check it.
4. Stop and say what is blocking you if two attempts fail the same way.`;

async function exists(path: string, client: ApproachesClient): Promise<boolean> {
  try {
    await client.readFile(path);
    return true;
  } catch {
    return false;
  }
}

async function freeId(root: string, base: string, client: ApproachesClient): Promise<{ id: string; file: string }> {
  for (let n = 1; n < 100; n += 1) {
    const id = n === 1 ? base : `${base}-${n}`;
    const file = `${root.replace(/\/+$/, "")}/${GUIDES_FOLDER}/${id}/SKILL.md`;
    if (!(await exists(file, client))) return { id, file };
  }
  throw new Error(`Too many guides named ${base}.`);
}

/** Writes the skill as a new workspace guide; the skill itself is left as it is. */
export async function convertSkillToGuide(root: string, skill: PromptSkill, client: ApproachesClient = approachesClient): Promise<{ id: string; file: string }> {
  const target = await freeId(root, guideId(skill.name), client);
  await client.writeFile(target.file, guideFromSkill(skill, target.id));
  return target;
}

/** Starts a new workspace guide from a short template. */
export async function createGuide(root: string, client: ApproachesClient = approachesClient): Promise<{ id: string; file: string }> {
  const target = await freeId(root, "new-guide", client);
  await client.writeFile(target.file, guideFile({ id: target.id, title: "New guide", useWhen: "describe the situation this guide is for", body: NEW_GUIDE_BODY }));
  return target;
}

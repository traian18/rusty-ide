// Reading and saving a guide's SKILL.md from the Guides page. Saving a changed body bumps the
// guide's version so later outcomes are counted against the new text (C36).

import { approachesClient, type ApproachesClient } from "../client";
import { savedGuideText } from "../model";

export function readGuide(file: string, client: ApproachesClient = approachesClient): Promise<string> {
  return client.readFile(file);
}

/** Writes the edit and returns the text written (with the bumped version when the body changed). */
export async function saveGuide(file: string, original: string, edited: string, client: ApproachesClient = approachesClient): Promise<string> {
  const text = savedGuideText(original, edited);
  await client.writeFile(file, text);
  return text;
}

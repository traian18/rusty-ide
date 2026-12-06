// Approach guides (spec 0003): the Guides page's data, the outcome store runs write to, and the
// author and conversion flows. Views are in ./ui.

export {
  badgeCount,
  editedOutsideApp,
  guideRuns,
  guideVersion,
  savedGuideText,
  splitGuideFile,
  versionStats,
  withBumpedVersion,
  withVersion,
  type GuideEntry,
  type GuideList,
  type GuideSource,
  type OutcomeRecord,
  type RunOutcome,
  type VersionStats,
} from "./model";
export { approachesClient, type ApproachesClient } from "./client";
export { loadOutcomes, recordApproachOutcome, type OutcomeContext, type OutcomeEvent } from "./service/outcomeStore";
export { readGuide, saveGuide } from "./service/guideFiles";
export { GUIDE_AUTHOR_SYSTEM_PROMPT, chatExcerpt, guideAuthorPrompt, type RunExcerpt } from "./service/guideAuthorPrompt";
export { approveProposal, approvedText, lineDiff, parseProposal, runsForProposal, type DiffLine, type GuideProposal } from "./service/guideAuthor";
export { GUIDES_FOLDER, convertSkillToGuide, createGuide, guideFromSkill, guideId, type PromptSkill } from "./service/convertSkill";
export { notifyGuidesChanged, onGuidesChanged } from "./service/guideEvents";

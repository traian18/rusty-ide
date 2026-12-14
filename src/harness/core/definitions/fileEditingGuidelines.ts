/** How the chat prompt tells the model to change files, by the file tools it has. With
 * apply_changes (offered with run_check, in place of edit_file) all of a step's edits go in one
 * call that checks them; with edit_file, small edits; otherwise whole files with write_file. */
export function fileEditingGuidelines(toolNames: string[]): string {
  return toolNames.includes("apply_changes")
    ? `- Use 'read_file' to read a file before changing it.
- Change files with 'apply_changes': all the edits of one step in one call, which then runs the project's check. Give a new file, or a file under about 300 lines you change in many places, as complete content in that call (overwrite: true for an existing file).`
    : toolNames.includes("edit_file")
    ? `- Use 'read_file' to read a file before changing it.
- Change an existing file with 'edit_file' for a small, targeted change. When you change much of a file under about 300 lines, read it whole once and write its complete new content with 'write_file' in one call (overwrite: true, since the file has content) instead of many small edits. Use 'write_file' for new files too, and always with the complete content: never placeholders or diffs.`
    : `- Use 'read_file' to read a file before editing it.
- Use 'write_file' to write the updated content back.`;
}

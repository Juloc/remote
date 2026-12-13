/* The form's "pick an existing folder" list copies its choice into the folder field (without script the server takes the pick when the field is empty). */
export function wireFolderPick(form) {
  const field = form && form.querySelector('input[name="folder"]');
  const pick = form && form.querySelector('select[name="folderPick"]');
  if (!field || !pick) return;
  pick.addEventListener('change', () => { if (pick.value) { field.value = pick.value; pick.value = ''; } });
}

/** Normalize an email or username entered in the single login field. */
export function normalizeLoginIdentifier(value: string): string {
  return value.trim().toLowerCase();
}

/** Usernames are lowercase handles; email addresses remain lowercase too. */
export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

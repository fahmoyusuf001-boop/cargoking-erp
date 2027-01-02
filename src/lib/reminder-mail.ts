/** One message per alert. Staff share the To line. Owner addresses are copied once, and never if they are already in To. */
export function oneReminderMail(staff: string[], owners: string[]): { to: string; cc: string[] } {
  const unique = (emails: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const email of emails) {
      const trimmed = email.trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
    return out;
  };
  const toList = unique(staff);
  const ownerList = unique(owners);
  if (!toList.length) return { to: ownerList.join(", "), cc: [] };
  const toKeys = new Set(toList.map((email) => email.toLowerCase()));
  return { to: toList.join(", "), cc: ownerList.filter((email) => !toKeys.has(email.toLowerCase())) };
}

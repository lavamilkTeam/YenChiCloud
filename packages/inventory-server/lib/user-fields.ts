// Only identity/profile columns from structurally recognised user tables are eligible.
// Never query arbitrary account-related tables such as sessions or identities.
export function userFields(table: string, columns: string[]): Record<string, string> | null {
  if (!/(?:^|_)(?:users?|accounts?)$/i.test(table.split('.').at(-1) || '')) return null
  const aliases: Record<string, string[]> = {
    id: ['id', 'user_id', 'uid', 'github_id'],
    name: ['display_name', 'username', 'user_name', 'login', 'name', 'nickname'],
    email: ['email', 'email_address'], status: ['status'], createdAt: ['created_at', 'created'],
  }
  const fields: Record<string, string> = {}
  for (const [key, names] of Object.entries(aliases)) {
    const found = names.find(name => columns.includes(name))
    if (found) fields[key] = found
  }
  return fields.id && (fields.name || fields.email) ? fields : null
}

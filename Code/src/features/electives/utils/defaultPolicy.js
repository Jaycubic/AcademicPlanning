// The Program Change default approval policy: Majority Vote, MORE THAN 50% of the approver pool.
// It is seeded by server/db/migrations/20261202_program_change_default_policy.sql under this exact name.
export const DEFAULT_POLICY_NAME = 'Default - Majority Vote (more than 50%)'

const norm = (v) => String(v ?? '').trim().toLowerCase()

/** The policy a new submission window should start with: the default if it exists and is active, else the first one. */
export function pickDefaultPolicyId(policies) {
  const list = Array.isArray(policies) ? policies : []
  const preferred = list.find((p) => p.isActive !== false && norm(p.name) === norm(DEFAULT_POLICY_NAME))
  if (preferred) return preferred.id
  return (list.find((p) => p.isActive !== false) ?? list[0])?.id ?? ''
}

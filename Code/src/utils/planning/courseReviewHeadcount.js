// What the Course Review headcount cell shows. A course where every student is blocked by a negative prerequisite is
// flagged as such instead of showing a bare 0, and partially blocked courses keep their count plus a note.

export function describeHeadcount(row = {}) {
  const headcount = Number(row.headcount) || 0
  const blocked = Number(row.blocked_negative) || 0

  if (headcount > 0) {
    return { value: headcount, flag: null, note: blocked > 0 ? `${blocked} blocked by negative prerequisite` : null }
  }
  if (blocked > 0) {
    return { value: null, flag: 'Negative prerequisite', note: `${blocked} ${blocked === 1 ? 'student' : 'students'} blocked` }
  }
  return { value: 0, flag: null, note: null }
}

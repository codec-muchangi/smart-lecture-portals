import { readAssignment, readPerformance, summariseUnit } from '../src/utils/reports.js'

const attendance = {
  summary: { students: 3 },
  students: [
    { student_id: 'a', full_name: 'Ann', registration_number: 'R1', present: 4, late: 0, absent: 0, excused: 0 },
    { student_id: 'b', full_name: 'Ben', registration_number: 'R2', present: 1, late: 0, absent: 3, excused: 2 },
    { student_id: 'c', full_name: 'Cat', registration_number: 'R3', present: 2, late: 1, absent: 1, excused: 0 },
  ],
  sessions: [{ session_id: 's1' }, { session_id: 's2' }, { session_id: 's3' }, { session_id: 's4' }],
}
const performance = {
  students: [
    { student_id: 'a', full_name: 'Ann', registration_number: 'R1', weighted_total: 45, weight_graded: 50, weighted_percent: 90 },
    { student_id: 'b', full_name: 'Ben', registration_number: 'R2', weighted_total: 20, weight_graded: 50, weighted_percent: 40 },
    { student_id: 'c', full_name: 'Cat', registration_number: 'R3', weighted_total: 0, weight_graded: 0, weighted_percent: null },
  ],
  assessments: [{ assessment_id: 'x' }, { assessment_id: 'y' }],
}
const submissions = {
  assignments: [
    { assignment_id: 'g1', title: 'One', enrolled: 3, total_submissions: 2, late: 1, missing: 1, graded: 1, max_marks: 10, due_at: '2026-01-02T00:00:00Z' },
    { assignment_id: 'g2', title: 'Two', enrolled: 3, total_submissions: 3, late: 0, missing: 0, graded: 3, max_marks: 10, due_at: '2026-01-03T00:00:00Z' },
  ],
}

test('works every unit figure out from the report rows', () => {
  const unit = summariseUnit({ attendance, performance, submissions })
  expect(unit.students).toBe(3)
  expect(unit.attendance).toMatchObject({ students: 3, sessions: 4, attended: 4 + 1 + 3, counted: 4 + 4 + 4 })
  expect(unit.attendance.pct).toBeCloseTo((8 / 12) * 100)
  expect(unit.attendance.below).toBe(1)
  expect(unit.marks).toMatchObject({ assessments: 2, count: 2, mean: 65, highest: 90, lowest: 40, below: 1, withoutMarks: 1 })
  expect(unit.submissions).toMatchObject({ assignments: 2, expected: 6, received: 5, late: 1, missing: 1, graded: 4 })
  expect(unit.submissions.pct).toBeCloseTo((5 / 6) * 100)
})

test('flags students who are under the attendance limit or the pass mark', () => {
  const { flagged } = summariseUnit({ attendance, performance, submissions })
  expect(flagged.map((row) => [row.name, row.standing.id])).toEqual([['Ben', 'both']])
  expect(flagged[0]).toMatchObject({ reg: 'R2', attendancePct: 25, resultPct: 40 })
})

test('leaves out any report that has not loaded instead of guessing', () => {
  const unit = summariseUnit({ attendance: undefined, performance, submissions: undefined })
  expect(unit.attendance).toBeNull()
  expect(unit.submissions).toBeNull()
  expect(unit.marks.mean).toBe(65)
  expect(unit.students).toBe(3)
  expect(summariseUnit({})).toEqual({ students: null, attendance: null, marks: null, submissions: null, flagged: [] })
})

test('an empty class has no percentages and no flagged students', () => {
  const unit = summariseUnit({ attendance: { students: [], sessions: [] }, performance: { students: [], assessments: [] }, submissions: { assignments: [] } })
  expect(unit.students).toBe(0)
  expect(unit.attendance.pct).toBeNull()
  expect(unit.marks.mean).toBeNull()
  expect(unit.submissions.pct).toBeNull()
  expect(unit.flagged).toEqual([])
})

test('reads the real performance and submission field names', () => {
  expect(readPerformance({ student_id: 'a', weighted_total: 30, weight_graded: 40 }).pct).toBe(75)
  expect(readPerformance({ student_id: 'a', weighted_percent: 61.5 }).pct).toBe(61.5)
  const row = readAssignment({ assignment_id: 'g', enrolled: 10, total_submissions: 7, missing: 2 }, 0, null)
  expect(row).toMatchObject({ key: 'g', expected: 10, received: 7, missing: 2 })
  expect(row.pct).toBe(70)
})

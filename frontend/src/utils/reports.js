import { trimNumber } from '../components/courseKit.jsx'
import { toList } from './format.js'

/*
 * Shared pieces of the lecturer report pages (LecturerReports.jsx and LecturerReportsHub.jsx).
 * Everything here is worked out from the rows the report endpoints return (docs/API.md, Reports), so the
 * numbers on every report page reconcile with the same source rows.
 */

export const NOT_READY = [404, 405, 501]
export const ATTENDANCE_MIN = 75
export const PASS_PERCENT = 50
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const attendanceKey = (courseId) => ['attendance-report', courseId]
export const performanceKey = (courseId) => ['performance-report', courseId]
export const submissionsKey = (courseId) => ['submissions-report', courseId]
export const isNotReady = (error) => NOT_READY.includes(error?.status)


export const numberOr = (value) => (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null)
export const pctText = (value) => (value === null || value === undefined ? '—' : `${trimNumber(value)}%`)
export const num = (value) => (value === null || value === undefined ? '—' : trimNumber(value))

export function pickList(data, keys) {
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key]
  }
  return Array.isArray(data) ? data : toList(data)
}

export function parseDay(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? ''))
  return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), iso: `${match[1]}-${match[2]}-${match[3]}` } : null
}

export const shortDay = (day) => (day ? `${day.day} ${MONTHS[day.month - 1]}` : '')
export const fullDay = (day) => (day ? `${day.day} ${MONTHS[day.month - 1]} ${day.year}` : '—')

export function readAttendance(raw) {
  const id = raw?.student_id ?? raw?.id
  if (!id) return null
  const present = numberOr(raw.present)
  const late = numberOr(raw.late)
  const absent = numberOr(raw.absent)
  const excused = numberOr(raw.excused)
  const haveCounts = present !== null || late !== null || absent !== null
  const attended = haveCounts ? (present ?? 0) + (late ?? 0) : numberOr(raw.attended)
  const counted = haveCounts ? (present ?? 0) + (late ?? 0) + (absent ?? 0) : numberOr(raw.counted_sessions ?? raw.counted)
  const pct = counted > 0 && attended !== null ? (attended / counted) * 100 : numberOr(raw.attendance_pct)
  return { id: String(id), name: raw.full_name ?? raw.name ?? '', reg: raw.registration_number ?? raw.reg_no ?? '', present, late, absent, excused, attended, counted, pct }
}

export function readPerformance(raw) {
  const id = raw?.student_id ?? raw?.id
  if (!id) return null
  const total = numberOr(raw.weighted_total ?? raw.total)
  const covered = numberOr(raw.weight_graded ?? raw.weight_covered ?? raw.covered)
  const direct = numberOr(raw.weighted_percent ?? raw.percentage ?? raw.percent)
  const pct = covered > 0 && total !== null ? (total / covered) * 100 : direct
  const published = numberOr(raw.weight_published)
  const entered = numberOr(raw.marks_entered)
  return { id: String(id), name: raw.full_name ?? raw.name ?? '', reg: raw.registration_number ?? raw.reg_no ?? '', total, covered, pct, published, entered }
}

export function readSession(raw, index) {
  const present = numberOr(raw?.present) ?? 0
  const late = numberOr(raw?.late) ?? 0
  const absent = numberOr(raw?.absent) ?? 0
  const excused = numberOr(raw?.excused) ?? 0
  const attended = present + late
  const counted = attended + absent
  return { key: String(raw?.id ?? raw?.session_id ?? index), date: parseDay(raw?.session_date), topic: raw?.topic ?? '', present, late, absent, excused, attended, counted, pct: counted > 0 ? (attended / counted) * 100 : null }
}

export function readAssessment(raw, index) {
  return {
    key: String(raw?.id ?? raw?.assessment_id ?? index),
    name: raw?.name ?? raw?.title ?? 'Assessment',
    type: raw?.type ?? '',
    maxMarks: numberOr(raw?.max_marks),
    weight: numberOr(raw?.weight),
    published: typeof raw?.published === 'boolean' ? raw.published : null,
    entered: numberOr(raw?.marks_entered ?? raw?.count),
    mean: numberOr(raw?.mean ?? raw?.average ?? raw?.avg),
    min: numberOr(raw?.min ?? raw?.lowest),
    max: numberOr(raw?.max ?? raw?.highest),
  }
}

export function readAssignment(raw, index, enrolled) {
  const submitted = numberOr(raw?.submitted) ?? 0
  const late = numberOr(raw?.late) ?? 0
  const graded = numberOr(raw?.graded) ?? 0
  const missing = numberOr(raw?.missing) ?? 0
  const total = numberOr(raw?.total ?? raw?.enrolled ?? raw?.expected) ?? enrolled
  const handedIn = numberOr(raw?.total_submissions)
  const received = handedIn !== null ? handedIn : total !== null && total !== undefined ? Math.max(0, total - missing) : submitted + late + graded
  const expected = total !== null && total !== undefined ? total : received + missing
  return {
    key: String(raw?.id ?? raw?.assignment_id ?? index),
    title: raw?.title ?? raw?.name ?? 'Assignment',
    due: parseDay(raw?.due_at),
    maxMarks: numberOr(raw?.max_marks),
    averagePct: numberOr(raw?.average_percent),
    averageMark: numberOr(raw?.average_mark),
    returned: numberOr(raw?.returned) ?? 0,
    notSubmitted: numberOr(raw?.not_submitted) ?? 0,
    submitted,
    late,
    graded,
    missing,
    received,
    expected,
    pct: expected > 0 ? (received / expected) * 100 : null,
  }
}

// A student's standing combines the attendance rule and the pass mark on the weight marked so far.
export function standingOf(student) {
  const lowAttendance = student.attendance && student.attendance.counted > 0 && student.attendance.pct !== null && student.attendance.pct < ATTENDANCE_MIN
  const lowMarks = student.performance && student.performance.pct !== null && student.performance.pct < PASS_PERCENT
  if (lowAttendance && lowMarks) return { id: 'both', label: 'Needs attention', tone: 'risk', flagged: true, reason: `Attendance is under ${ATTENDANCE_MIN}% and marks are under ${PASS_PERCENT}% of the weight marked so far.` }
  if (lowMarks) return { id: 'marks', label: 'Marks at risk', tone: 'risk', flagged: true, reason: `Marks are under ${PASS_PERCENT}% of the weight marked so far.` }
  if (lowAttendance) return { id: 'attendance', label: 'Attendance warning', tone: 'warn', flagged: true, reason: `Attendance is under the ${ATTENDANCE_MIN}% minimum.` }
  const hasData = (student.attendance && student.attendance.pct !== null) || (student.performance && student.performance.pct !== null)
  return hasData ? { id: 'good', label: 'Good standing', tone: 'ok', flagged: false, reason: 'Attendance and marks are both within the portal thresholds.' } : { id: 'none', label: 'No data yet', tone: 'none', flagged: false, reason: 'Nothing has been recorded for this student yet.' }
}

export function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(header, rows) {
  return [header, ...rows].map((line) => line.map(csvCell).join(',')).join('\n')
}

export function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}


const meanOf = (values) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null)

/*
 * One unit's figures, worked out from the three report answers. Pass `undefined` for an answer that has
 * not loaded (or failed); that part comes back as null so the page can say so instead of guessing.
 */
export function summariseUnit({ attendance, performance, submissions }) {
  const attendanceRows = attendance ? pickList(attendance, ['students', 'per_student', 'items']).map(readAttendance).filter(Boolean) : null
  const performanceRows = performance ? pickList(performance, ['students', 'per_student', 'items']).map(readPerformance).filter(Boolean) : null
  const assignmentRows = submissions ? pickList(submissions, ['assignments', 'per_assignment', 'items']).map((raw, index) => readAssignment(raw, index, null)) : null

  let attendanceFigures = null
  if (attendanceRows) {
    const attended = attendanceRows.reduce((sum, row) => sum + (row.attended ?? 0), 0)
    const counted = attendanceRows.reduce((sum, row) => sum + (row.counted ?? 0), 0)
    const sessions = pickList(attendance?.sessions ? attendance : { sessions: attendance?.per_session }, ['sessions'])
    attendanceFigures = {
      students: attendanceRows.length,
      sessions: sessions.length,
      attended,
      counted,
      pct: counted > 0 ? (attended / counted) * 100 : null,
      below: attendanceRows.filter((row) => row.counted > 0 && row.pct !== null && row.pct < ATTENDANCE_MIN).length,
    }
  }

  let marksFigures = null
  if (performanceRows) {
    const marked = performanceRows.map((row) => row.pct).filter((value) => value !== null)
    const assessments = pickList(performance?.assessments ? performance : { assessments: performance?.per_assessment }, ['assessments'])
    marksFigures = {
      students: performanceRows.length,
      assessments: assessments.length,
      sum: marked.reduce((sum, value) => sum + value, 0),
      count: marked.length,
      mean: meanOf(marked),
      highest: marked.length > 0 ? Math.max(...marked) : null,
      lowest: marked.length > 0 ? Math.min(...marked) : null,
      below: marked.filter((value) => value < PASS_PERCENT).length,
      withoutMarks: performanceRows.length - marked.length,
    }
  }

  let submissionFigures = null
  if (assignmentRows) {
    const expected = assignmentRows.reduce((sum, row) => sum + row.expected, 0)
    const received = assignmentRows.reduce((sum, row) => sum + row.received, 0)
    submissionFigures = {
      assignments: assignmentRows.length,
      expected,
      received,
      late: assignmentRows.reduce((sum, row) => sum + row.late, 0),
      missing: assignmentRows.reduce((sum, row) => sum + row.missing, 0),
      graded: assignmentRows.reduce((sum, row) => sum + row.graded, 0),
      pct: expected > 0 ? (received / expected) * 100 : null,
    }
  }

  const byId = new Map()
  for (const row of attendanceRows ?? []) byId.set(row.id, { attendance: row })
  for (const row of performanceRows ?? []) byId.set(row.id, { ...(byId.get(row.id) ?? {}), performance: row })
  const flagged = []
  for (const [id, parts] of byId) {
    const standing = standingOf(parts)
    if (standing.flagged) {
      flagged.push({
        id,
        name: parts.attendance?.name || parts.performance?.name || '',
        reg: parts.attendance?.reg || parts.performance?.reg || '',
        standing,
        attendancePct: parts.attendance?.pct ?? null,
        resultPct: parts.performance?.pct ?? null,
      })
    }
  }
  flagged.sort((a, b) => (a.standing.id === 'both' ? 0 : 1) - (b.standing.id === 'both' ? 0 : 1) || a.name.localeCompare(b.name))

  const students = attendanceFigures?.students ?? marksFigures?.students ?? null
  return { students, attendance: attendanceFigures, marks: marksFigures, submissions: submissionFigures, flagged }
}

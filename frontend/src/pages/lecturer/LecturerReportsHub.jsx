import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { api } from '../../services/apiClient.js'
import { COURSES_KEY, COURSE_STYLES, ErrorCard, Skeleton, fetchCourses, renderIcon, trimNumber, useCourseFonts } from '../../components/courseKit.jsx'
import { formatSemester, sentenceCase, toList } from '../../utils/format.js'
import { ATTENDANCE_MIN, PASS_PERCENT, attendanceKey, downloadText, isNotReady, pctText, performanceKey, submissionsKey, summariseUnit, toCsv } from '../../utils/reports.js'

/*
 * Smart Lecture Portal: lecturer Academic Reports, all units
 * Place at: src/pages/lecturer/LecturerReportsHub.jsx
 *
 * Routes (see routes.jsx):
 *   /lecturer/reports              every unit you teach, side by side (this page)
 *   /lecturer/reports/:courseId    one unit in full (LecturerReports.jsx)
 *
 * - Renders inside AppShell. The sidebar's "Academic Reports" entry points at /lecturer/reports, so it stays
 *   lit here and on the single-unit page.
 * - Built on docs/API.md (Reports): GET /courses, then for each unit
 *     GET /courses/{id}/reports/attendance | submissions | performance
 *   Those three answers use the same query keys as the single-unit page, so opening a unit from here is
 *   instant and nothing is fetched twice.
 * - Every figure is worked out from the rows the server returned (summariseUnit in utils/reports.js), so the
 *   totals reconcile with the unit's own report. Nothing is invented: a report the server has not switched on
 *   or could not answer is said so on that unit's card.
 * - The report endpoints are rate limited (60 requests a minute per signed-in session, three per unit), so
 *   the first LOAD_LIMIT units load automatically and any further unit loads when you ask for it.
 * - Thresholds: attendance below ATTENDANCE_MIN % and weighted marks below PASS_PERCENT % (of the weight
 *   marked so far) flag a student, the same rules as the single-unit page.
 * - Export builds the two tables you can see (units, students needing attention) in the browser as CSV.
 */

const LOAD_LIMIT = 8
const MAX_FLAGGED_SHOWN = 4
const SORTS = [
  { id: 'code', label: 'Sort: Unit code (A–Z)' },
  { id: 'attention', label: 'Sort: Most students needing attention' },
  { id: 'attendance', label: 'Sort: Attendance (lowest first)' },
  { id: 'result', label: 'Sort: Average result (lowest first)' },
]

const HUB_STYLES = `
.slph-head { display: flex; flex-direction: column; gap: 1rem; }
.slph-title { font-size: 26px; line-height: 34px; font-weight: 800; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.slph-lead { margin-top: 0.25rem; max-width: 46rem; font-size: 14px; line-height: 22px; color: var(--on-surface-variant); }
.slph-head-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.slph-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
.slph-stat { display: flex; flex-direction: column; gap: 0.5rem; min-width: 0; padding: 1rem; overflow: hidden; }
.slph-stat-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem; }
.slph-eyebrow { font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--on-surface-variant); }
.slph-icon { width: 30px; height: 30px; flex: 0 0 auto; border-radius: 10px; background: var(--surface-low); color: var(--primary); display: inline-flex; align-items: center; justify-content: center; }
.slph-big { font-size: 30px; line-height: 36px; font-weight: 800; letter-spacing: -0.025em; }
.slph-foot { font-size: 12px; line-height: 16px; color: var(--on-surface-variant); overflow-wrap: anywhere; }
.slph-bar { height: 6px; border-radius: 999px; background: var(--surface-high); overflow: hidden; }
.slph-bar > span { display: block; height: 100%; border-radius: 999px; background: var(--primary); transition: width 0.4s; }
.slph-bar.is-ok > span { background: var(--ok); }
.slph-bar.is-low > span { background: var(--tertiary); }
.slph-tools { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.5rem; padding: 0.75rem; background: var(--surface-low); align-items: center; }
.slph-tools .slpc-search { height: 40px; border-radius: 12px; background: var(--surface-lowest); }
.slph-tools .slpc-select { height: 40px; border-radius: 12px; background: var(--surface-lowest); width: 100%; min-width: 0; }
.slph-units { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
.slph-unit { display: flex; flex-direction: column; gap: 1rem; min-width: 0; padding: 1.25rem; overflow: hidden; }
.slph-unit-head { display: flex; flex-direction: column; gap: 0.75rem; }
.slph-unit-id { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.75rem; min-width: 0; }
.slph-code { display: inline-flex; padding: 2px 10px; border-radius: 999px; background: var(--primary-fixed); color: var(--primary); font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 13px; line-height: 20px; font-weight: 600; }
.slph-name { margin: 0; font-size: 18px; line-height: 26px; font-weight: 700; overflow-wrap: anywhere; }
.slph-badges { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.slph-badge { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 999px; background: var(--surface-high); color: var(--on-surface-variant); font-size: 11px; line-height: 16px; font-weight: 700; }
.slph-badge.is-ok { background: var(--ok-bg); color: var(--ok); }
.slph-metrics { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }
.slph-metric { display: flex; flex-direction: column; gap: 0.5rem; min-width: 0; padding: 0.875rem; border-radius: 12px; background: var(--surface-low); }
.slph-metric-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
.slph-metric .slph-big { font-size: 26px; line-height: 32px; }
.slph-chip { display: inline-flex; padding: 2px 8px; border-radius: 999px; background: var(--ok-bg); color: var(--ok); font-size: 11px; line-height: 16px; font-weight: 700; white-space: nowrap; }
.slph-chip.is-risk { background: var(--error-container); color: var(--on-error-container); }
.slph-chip.is-warn { background: var(--warn-bg); color: var(--warn); }
.slph-attention { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.875rem; border-radius: 12px; background: rgba(255, 218, 214, 0.4); }
.slph-attention.is-clear { background: var(--ok-bg); color: var(--ok); font-size: 13px; line-height: 18px; font-weight: 600; flex-direction: row; align-items: center; gap: 0.5rem; }
.slph-attention h3 { margin: 0; font-size: 13px; line-height: 18px; font-weight: 700; color: var(--on-error-container); }
.slph-people { display: flex; flex-direction: column; gap: 0.375rem; margin: 0; padding: 0; list-style: none; }
.slph-person { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.25rem 0.75rem; font-size: 13px; line-height: 18px; }
.slph-person strong { font-weight: 700; overflow-wrap: anywhere; }
.slph-person small { display: block; font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 11px; color: var(--outline); }
.slph-more { font-size: 12px; line-height: 16px; color: var(--on-surface-variant); }
.slph-unit-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.slph-wait { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; padding: 0.875rem; border-radius: 12px; background: var(--surface-low); font-size: 13px; line-height: 18px; color: var(--on-surface-variant); }
.slph-note { display: flex; align-items: flex-start; gap: 0.5rem; font-size: 12px; line-height: 18px; color: var(--on-surface-variant); }
.slph-note .material-symbols-outlined { color: var(--outline); }
@media (min-width: 640px) {
  .slph-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slph-tools { grid-template-columns: minmax(0, 1fr) 300px; }
  .slph-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slph-unit-head { flex-direction: row; align-items: flex-start; justify-content: space-between; }
}
@media (min-width: 1024px) {
  .slph-head { flex-direction: row; align-items: flex-start; justify-content: space-between; }
  .slph-title { font-size: 30px; line-height: 38px; }
}
@media (min-width: 1280px) {
  .slph-stats { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
@media (max-width: 479px) {
  .slph-unit { padding: 1rem; }
  .slph-big { font-size: 26px; line-height: 32px; }
}
@media (prefers-reduced-motion: reduce) { .slph-bar > span { transition: none; } }
`

const toneOfAttendance = (value) => (value !== null && value < ATTENDANCE_MIN ? 'is-low' : '')
const barWidth = (value) => `${Math.max(0, Math.min(100, value ?? 0))}%`
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

function Waiting({ children, action }) {
  return (
    <div className="slph-wait">
      {renderIcon('hourglass_top', 18)}
      <span>{children}</span>
      {action}
    </div>
  )
}

function UnitCard({ course, answers, summary, enabled, onLoad }) {
  const { attendance, performance, submissions } = answers
  const all = [attendance, performance, submissions]
  const loading = enabled && all.some((query) => query.isLoading)
  const notReady = enabled && all.every((query) => query.isError && isNotReady(query.error))
  const failed = all.filter((query) => query.isError && !isNotReady(query.error))
  const limited = failed.some((query) => query.error?.status === 429)
  const hasAny = Boolean(summary.attendance || summary.marks || summary.submissions)

  const att = summary.attendance
  const marks = summary.marks
  const subs = summary.submissions

  return (
    <article className="slpc-card slph-unit" aria-label={`${course.course_code} report`}>
      <div className="slph-unit-head">
        <div className="slph-unit-id" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem 0.75rem' }}>
            <span className="slph-code">{course.course_code}</span>
            <h2 className="slph-name">{course.course_name}</h2>
          </span>
          <div className="slph-badges">
            {course.status && <span className={`slph-badge ${course.status === 'active' ? 'is-ok' : ''}`}>{course.status === 'active' ? 'Active course' : sentenceCase(course.status)}</span>}
            {(course.academic_year || course.semester) && <span className="slph-badge">{[course.academic_year, formatSemester(course.semester)].filter(Boolean).join(' • ')}</span>}
            {course.credit_hours ? <span className="slph-badge">{course.credit_hours} Credit Hours</span> : null}
            {summary.students !== null && <span className="slph-badge">{plural(summary.students, 'student', 'students')}</span>}
          </div>
        </div>
        <Link to={`/lecturer/reports/${course.id}`} className="slpc-btn slpc-btn-primary" aria-label={`Open full report for ${course.course_code}`}>
          {renderIcon('open_in_new', 18)}
          Open full report
        </Link>
      </div>

      {!enabled && (
        <Waiting
          action={
            <button type="button" className="slpc-btn slpc-btn-soft" onClick={onLoad}>
              Load this unit&apos;s report
            </button>
          }
        >
          To keep the report service from being overloaded, only your first {LOAD_LIMIT} units load automatically.
        </Waiting>
      )}

      {loading && <Skeleton height={120} label={`Loading ${course.course_code} report`} />}

      {notReady && <Waiting>Reports are not switched on for this unit yet. Nothing is shown until the server can answer, so no figure here is ever a guess.</Waiting>}

      {failed.length > 0 && (
        <div className="slpc-alert" role="alert">
          {limited ? 'Too many report requests just now. Wait a moment, then try again.' : `The ${failed.length === 1 ? 'report' : 'reports'} for this unit could not be loaded, so the figures that depend on ${failed.length === 1 ? 'it are' : 'them are'} hidden.`}
          <button type="button" className="slpc-btn slpc-btn-soft" style={{ marginLeft: 8 }} onClick={() => failed.forEach((query) => query.refetch())}>
            Try again
          </button>
        </div>
      )}

      {hasAny && (
        <>
          <div className="slph-metrics">
            <div className="slph-metric" aria-label={`${course.course_code} attendance`} role="group">
              <div className="slph-metric-top">
                <span className="slph-eyebrow">Attendance</span>
                {att && att.below > 0 && (
                  <span className="slph-chip is-risk">
                    {att.below} &lt; {ATTENDANCE_MIN}%
                  </span>
                )}
              </div>
              <strong className="slph-big">{att ? pctText(att.pct === null ? null : Math.round(att.pct * 10) / 10) : '—'}</strong>
              <div className={`slph-bar ${toneOfAttendance(att?.pct ?? null)}`} aria-hidden="true">
                <span style={{ width: barWidth(att?.pct) }} />
              </div>
              <span className="slph-foot">{att ? `${plural(att.sessions, 'session', 'sessions')} held` : 'Not available'}</span>
            </div>

            <div className="slph-metric" aria-label={`${course.course_code} submissions`} role="group">
              <div className="slph-metric-top">
                <span className="slph-eyebrow">Submissions</span>
                {subs && subs.missing > 0 && <span className="slph-chip is-warn">{subs.missing} missing</span>}
              </div>
              <strong className="slph-big">{subs ? pctText(subs.pct === null ? null : Math.round(subs.pct * 10) / 10) : '—'}</strong>
              <div className="slph-bar is-ok" aria-hidden="true">
                <span style={{ width: barWidth(subs?.pct) }} />
              </div>
              <span className="slph-foot">{subs ? `${plural(subs.assignments, 'assignment', 'assignments')} • ${subs.received}/${subs.expected} received • ${subs.late} late` : 'Not available'}</span>
            </div>

            <div className="slph-metric" aria-label={`${course.course_code} marks`} role="group">
              <div className="slph-metric-top">
                <span className="slph-eyebrow">Average result</span>
                {marks && marks.below > 0 && (
                  <span className="slph-chip is-risk">
                    {marks.below} &lt; {PASS_PERCENT}%
                  </span>
                )}
              </div>
              <strong className="slph-big">{marks ? pctText(marks.mean === null ? null : Math.round(marks.mean * 10) / 10) : '—'}</strong>
              <div className="slph-bar" aria-hidden="true">
                <span style={{ width: barWidth(marks?.mean) }} />
              </div>
              <span className="slph-foot">
                {marks
                  ? `${plural(marks.assessments, 'assessment', 'assessments')}${marks.highest !== null ? ` • high ${trimNumber(Math.round(marks.highest * 10) / 10)}% • low ${trimNumber(Math.round(marks.lowest * 10) / 10)}%` : ''}${marks.withoutMarks > 0 ? ` • ${marks.withoutMarks} without marks` : ''}`
                  : 'Not available'}
              </span>
            </div>
          </div>

          {summary.flagged.length > 0 ? (
            <section className="slph-attention" aria-label={`${course.course_code} students needing attention`}>
              <h3>Needs attention ({summary.flagged.length})</h3>
              <ul className="slph-people">
                {summary.flagged.slice(0, MAX_FLAGGED_SHOWN).map((student) => (
                  <li key={student.id} className="slph-person">
                    <span style={{ minWidth: 0 }}>
                      <strong>{student.name || 'Student'}</strong>
                      {student.reg && <small>#{student.reg}</small>}
                    </span>
                    <span className={`slph-chip ${student.standing.tone === 'risk' ? 'is-risk' : 'is-warn'}`}>{student.standing.label}</span>
                  </li>
                ))}
              </ul>
              {summary.flagged.length > MAX_FLAGGED_SHOWN && <span className="slph-more">and {summary.flagged.length - MAX_FLAGGED_SHOWN} more in the full report</span>}
            </section>
          ) : summary.students === 0 ? (
            <p className="slph-wait">No students are actively enrolled in this unit yet, so there is nothing to report.</p>
          ) : (
            att &&
            marks && (
              <p className="slph-attention is-clear">
                {renderIcon('check_circle', 18)}
                Everyone is within the attendance and pass thresholds.
              </p>
            )
          )}
        </>
      )}
    </article>
  )
}

export default function LecturerReportsHub() {
  useCourseFonts()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('code')
  const [extra, setExtra] = useState([])

  const coursesQuery = useQuery({ queryKey: COURSES_KEY, queryFn: fetchCourses })
  const courses = toList(coursesQuery.data)
  const enabledFor = (course, index) => index < LOAD_LIMIT || extra.includes(course.id)

  const results = useQueries({
    queries: courses.flatMap((course, index) => {
      const enabled = enabledFor(course, index)
      return [
        { queryKey: attendanceKey(course.id), queryFn: () => api(`/courses/${course.id}/reports/attendance`), enabled, retry: false },
        { queryKey: performanceKey(course.id), queryFn: () => api(`/courses/${course.id}/reports/performance`), enabled, retry: false },
        { queryKey: submissionsKey(course.id), queryFn: () => api(`/courses/${course.id}/reports/submissions`), enabled, retry: false },
      ]
    }),
  })

  const units = courses.map((course, index) => {
    const answers = { attendance: results[index * 3], performance: results[index * 3 + 1], submissions: results[index * 3 + 2] }
    const summary = summariseUnit({
      attendance: answers.attendance?.isSuccess ? answers.attendance.data : undefined,
      performance: answers.performance?.isSuccess ? answers.performance.data : undefined,
      submissions: answers.submissions?.isSuccess ? answers.submissions.data : undefined,
    })
    return { course, answers, summary, enabled: enabledFor(course, index) }
  })

  // ----- all units together -----
  const withData = units.filter((unit) => unit.summary.attendance || unit.summary.marks || unit.summary.submissions)
  const attendanceUnits = units.filter((unit) => unit.summary.attendance)
  const attended = attendanceUnits.reduce((sum, unit) => sum + unit.summary.attendance.attended, 0)
  const counted = attendanceUnits.reduce((sum, unit) => sum + unit.summary.attendance.counted, 0)
  const overallAttendance = counted > 0 ? (attended / counted) * 100 : null
  const belowAttendance = attendanceUnits.reduce((sum, unit) => sum + unit.summary.attendance.below, 0)
  const submissionUnits = units.filter((unit) => unit.summary.submissions)
  const expectedTotal = submissionUnits.reduce((sum, unit) => sum + unit.summary.submissions.expected, 0)
  const receivedTotal = submissionUnits.reduce((sum, unit) => sum + unit.summary.submissions.received, 0)
  const overallSubmissions = expectedTotal > 0 ? (receivedTotal / expectedTotal) * 100 : null
  const missingTotal = submissionUnits.reduce((sum, unit) => sum + unit.summary.submissions.missing, 0)
  const markUnits = units.filter((unit) => unit.summary.marks)
  const markCount = markUnits.reduce((sum, unit) => sum + unit.summary.marks.count, 0)
  const markSum = markUnits.reduce((sum, unit) => sum + unit.summary.marks.sum, 0)
  const overallResult = markCount > 0 ? markSum / markCount : null
  const belowMarks = markUnits.reduce((sum, unit) => sum + unit.summary.marks.below, 0)
  const flaggedTotal = units.reduce((sum, unit) => sum + unit.summary.flagged.length, 0)
  const enrolments = units.reduce((sum, unit) => sum + (unit.summary.students ?? 0), 0)
  const activeUnits = courses.filter((course) => course.status === 'active').length
  const pending = units.filter((unit) => unit.enabled && [unit.answers.attendance, unit.answers.performance, unit.answers.submissions].some((query) => query.isLoading)).length

  // ----- list -----
  const needle = search.trim().toLowerCase()
  const shown = units
    .filter((unit) => !needle || `${unit.course.course_code} ${unit.course.course_name}`.toLowerCase().includes(needle))
    .sort((a, b) => {
      if (sort === 'attention') return b.summary.flagged.length - a.summary.flagged.length || String(a.course.course_code).localeCompare(String(b.course.course_code))
      const key = sort === 'attendance' ? (unit) => unit.summary.attendance?.pct : sort === 'result' ? (unit) => unit.summary.marks?.mean : null
      if (key) {
        const left = key(a) ?? Infinity
        const right = key(b) ?? Infinity
        if (left !== right) return left - right
      }
      return String(a.course.course_code).localeCompare(String(b.course.course_code))
    })

  const round = (value) => (value === null || value === undefined ? '' : trimNumber(Math.round(value * 100) / 100))

  const exportUnits = () => {
    const rows = shown.map(({ course, summary }) => [
      course.course_code,
      course.course_name,
      [course.academic_year, formatSemester(course.semester)].filter(Boolean).join(' '),
      course.status ?? '',
      summary.students ?? '',
      summary.attendance?.sessions ?? '',
      round(summary.attendance?.pct),
      summary.attendance?.below ?? '',
      summary.submissions?.assignments ?? '',
      round(summary.submissions?.pct),
      summary.submissions?.late ?? '',
      summary.submissions?.missing ?? '',
      summary.marks?.assessments ?? '',
      round(summary.marks?.mean),
      summary.marks?.below ?? '',
      summary.flagged.length,
    ])
    downloadText('academic-reports-all-units.csv', toCsv(['Unit code', 'Unit name', 'Term', 'Status', 'Students', 'Sessions held', 'Attendance %', `Students below ${ATTENDANCE_MIN}% attendance`, 'Assignments', 'Submission rate %', 'Late', 'Missing', 'Assessments', 'Average result %', `Students below ${PASS_PERCENT}% result`, 'Students needing attention'], rows), 'text/csv')
  }

  const exportAttention = () => {
    const rows = shown.flatMap(({ course, summary }) => summary.flagged.map((student) => [course.course_code, course.course_name, student.name, student.reg, student.standing.label, round(student.attendancePct), round(student.resultPct)]))
    downloadText('students-needing-attention.csv', toCsv(['Unit code', 'Unit name', 'Student', 'Registration number', 'Standing', 'Attendance %', 'Result % (of weight marked)'], rows), 'text/csv')
  }

  return (
    <div className="slpc" aria-label="Academic reports for all units">
      <style>{COURSE_STYLES}</style>
      <style>{HUB_STYLES}</style>

      <div className="slpc-stack slpc-gap-lg">
        <nav className="slpc-trail" aria-label="Breadcrumb">
          <Link to="/lecturer" className="slpc-trail-link">
            {renderIcon('home', 16)}
            Dashboard
          </Link>
          <span className="slpc-trail-sep">{renderIcon('chevron_right', 16)}</span>
          <span className="slpc-trail-current">Academic Reports</span>
        </nav>

        <div className="slph-head">
          <div>
            <h1 className="slph-title">Academic Reports</h1>
            <p className="slph-lead">Attendance, assignment delivery and results for every unit you teach, worked out from the records of the students enrolled in each one. Open a unit for its full report.</p>
          </div>
          <div className="slph-head-actions">
            <button type="button" className="slpc-btn slpc-btn-soft" onClick={exportUnits} disabled={withData.length === 0}>
              {renderIcon('table_view', 18)}
              Export units CSV
            </button>
            <button type="button" className="slpc-btn slpc-btn-soft" onClick={exportAttention} disabled={flaggedTotal === 0}>
              {renderIcon('person_alert', 18)}
              Export attention list
            </button>
          </div>
        </div>

        {coursesQuery.isPending && <Skeleton height={160} label="Loading your units" />}
        {coursesQuery.isError && <ErrorCard message="Your units could not be loaded." onRetry={() => coursesQuery.refetch()} />}
        {coursesQuery.isSuccess && courses.length === 0 && <p className="slpc-empty">You are not assigned to any unit yet, so there are no reports to show.</p>}

        {courses.length > 0 && (
          <>
            <section className="slph-stats" aria-label="All units summary">
              <div className="slpc-card slph-stat">
                <div className="slph-stat-top">
                  <span className="slph-eyebrow">Units taught</span>
                  <span className="slph-icon">{renderIcon('menu_book', 18)}</span>
                </div>
                <strong className="slph-big" aria-label="Units taught">
                  {courses.length}
                </strong>
                <span className="slph-foot">
                  {activeUnits} active • {enrolments} {enrolments === 1 ? 'enrolment' : 'enrolments'}
                </span>
              </div>

              <div className="slpc-card slph-stat">
                <div className="slph-stat-top">
                  <span className="slph-eyebrow">Attendance</span>
                  <span className="slph-icon">{renderIcon('fact_check', 18)}</span>
                </div>
                <strong className="slph-big" aria-label="Overall attendance">
                  {pctText(overallAttendance === null ? null : Math.round(overallAttendance * 10) / 10)}
                </strong>
                <div className={`slph-bar ${toneOfAttendance(overallAttendance)}`} aria-hidden="true">
                  <span style={{ width: barWidth(overallAttendance) }} />
                </div>
                <span className="slph-foot">{attendanceUnits.length > 0 ? `${belowAttendance} under ${ATTENDANCE_MIN}% across all units` : '—'}</span>
              </div>

              <div className="slpc-card slph-stat">
                <div className="slph-stat-top">
                  <span className="slph-eyebrow">Submissions</span>
                  <span className="slph-icon">{renderIcon('assignment_turned_in', 18)}</span>
                </div>
                <strong className="slph-big" aria-label="Overall submission rate">
                  {pctText(overallSubmissions === null ? null : Math.round(overallSubmissions * 10) / 10)}
                </strong>
                <div className="slph-bar is-ok" aria-hidden="true">
                  <span style={{ width: barWidth(overallSubmissions) }} />
                </div>
                <span className="slph-foot">{submissionUnits.length > 0 ? `${receivedTotal}/${expectedTotal} received • ${missingTotal} missing` : '—'}</span>
              </div>

              <div className="slpc-card slph-stat">
                <div className="slph-stat-top">
                  <span className="slph-eyebrow">Average result</span>
                  <span className="slph-icon">{renderIcon('grade', 18)}</span>
                </div>
                <strong className="slph-big" aria-label="Overall average result">
                  {pctText(overallResult === null ? null : Math.round(overallResult * 10) / 10)}
                </strong>
                <div className="slph-bar" aria-hidden="true">
                  <span style={{ width: barWidth(overallResult) }} />
                </div>
                <span className="slph-foot">{markUnits.length > 0 ? `${belowMarks} under ${PASS_PERCENT}% across all units` : '—'}</span>
              </div>

              <div className="slpc-card slph-stat">
                <div className="slph-stat-top">
                  <span className="slph-eyebrow">Needs attention</span>
                  <span className="slph-icon">{renderIcon('person_alert', 18)}</span>
                </div>
                <strong className="slph-big" aria-label="Students needing attention">
                  {withData.length > 0 ? flaggedTotal : '—'}
                </strong>
                <span className="slph-foot">{pending > 0 ? `Loading ${plural(pending, 'unit', 'units')}…` : withData.length > 0 ? `Across ${plural(withData.length, 'unit', 'units')} with reports` : 'No reports available yet'}</span>
              </div>
            </section>

            <section className="slpc-card slph-tools" aria-label="Find a unit">
              <label className="slpc-search">
                {renderIcon('search', 18)}
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by unit code or name…" aria-label="Search units" />
              </label>
              <select className="slpc-select" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort units">
                {SORTS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </section>

            <section className="slph-units" aria-label="Unit reports">
              {shown.map((unit) => (
                <UnitCard key={unit.course.id} course={unit.course} answers={unit.answers} summary={unit.summary} enabled={unit.enabled} onLoad={() => setExtra((current) => [...current, unit.course.id])} />
              ))}
              {shown.length === 0 && <p className="slpc-empty">No unit matches &ldquo;{search}&rdquo;.</p>}
            </section>

            <p className="slph-note">
              {renderIcon('info', 16)}
              <span>
                A student is flagged when attendance is under {ATTENDANCE_MIN}% or the result is under {PASS_PERCENT}% of the weight marked so far. Reports cover actively enrolled students only, and every figure is worked out from the unit&apos;s own report rows.
              </span>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
